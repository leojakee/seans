package app.seans.cinema;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Single progressive HTTP transfer. The caller owns scheduling and durable checkpoints. */
final class HttpTransfer {
    private static final Pattern RANGE = Pattern.compile("bytes ([0-9]+)-([0-9]+)/([0-9]+)");

    static final class Checkpoint {
        final long bytes;
        final String etag;
        final long total;

        Checkpoint(long bytes, String etag, long total) {
            this.bytes = bytes;
            this.etag = etag;
            this.total = total;
        }
    }

    interface Progress {
        /** Persist the checkpoint before returning. Return false to pause. */
        boolean save(Checkpoint checkpoint) throws IOException;
    }

    static final class RestartRequired extends IOException {
        RestartRequired() { super("Сервер не подтвердил версию и диапазон недокачанного файла."); }
    }

    static Checkpoint transfer(URI source, File partial, Checkpoint previous, long maxBytes,
                               Progress progress) throws IOException {
        if (!"http".equalsIgnoreCase(source.getScheme()) && !"https".equalsIgnoreCase(source.getScheme()))
            throw new IOException("Для загрузки нужен HTTP или HTTPS.");
        if (source.getHost() == null || source.getUserInfo() != null)
            throw new IOException("Недопустимый адрес загрузки.");
        long offset = previous == null ? 0 : previous.bytes;
        if (offset < 0 || (previous != null && (offset >= previous.total || !strong(previous.etag)))
                || partial.length() < offset) throw new RestartRequired();
        HttpURLConnection connection = (HttpURLConnection) source.toURL().openConnection();
        connection.setConnectTimeout(15000);
        connection.setReadTimeout(15000);
        connection.setInstanceFollowRedirects(false);
        connection.setRequestProperty("Accept-Encoding", "identity");
        if (previous != null) {
            connection.setRequestProperty("Range", "bytes=" + offset + "-");
            connection.setRequestProperty("If-Range", previous.etag);
        }
        try {
            int status = connection.getResponseCode();
            String etag = connection.getHeaderField("ETag");
            long length = connection.getContentLengthLong();
            long total = previous == null ? length : previous.total;
            if (previous != null) {
                verifyRange(connection, status, previous, etag, length);
            } else if (status != 200) {
                throw new IOException("HTTP " + status);
            }
            if (total <= 0 || total > maxBytes) throw new IOException("Недопустимый размер файла.");
            String encoding = connection.getHeaderField("Content-Encoding");
            if (encoding != null && !"identity".equalsIgnoreCase(encoding))
                throw new IOException("Сервер изменил кодирование файла.");
            long remaining = total - offset;
            long growth = Math.max(0, total - partial.length());
            if (partial.getParentFile().getUsableSpace() < growth)
                throw new IOException("Недостаточно места для загрузки.");
            try (InputStream input = connection.getInputStream();
                 FileOutputStream output = new FileOutputStream(partial, true)) {
                output.getChannel().truncate(offset);
                byte[] buffer = new byte[32768];
                long received = 0;
                long lastSaved = 0;
                while (received < remaining) {
                    int count = input.read(buffer, 0, (int) Math.min(buffer.length, remaining - received));
                    if (count < 0) throw new IOException("Загрузка прервана до конца файла.");
                    output.write(buffer, 0, count);
                    received += count;
                    if (received - lastSaved >= 1024 * 1024 && received < remaining) {
                        output.getFD().sync();
                        Checkpoint checkpoint = new Checkpoint(offset + received, etag, total);
                        if (!progress.save(checkpoint)) return checkpoint;
                        lastSaved = received;
                    }
                }
                output.getFD().sync();
                Checkpoint complete = new Checkpoint(total, etag, total);
                progress.save(complete);
                return complete;
            }
        } finally {
            connection.disconnect();
        }
    }

    private static void verifyRange(HttpURLConnection connection, int status, Checkpoint previous,
                                    String etag, long length) throws RestartRequired {
        if (status != 206 || !previous.etag.equals(etag) || length != previous.total - previous.bytes)
            throw new RestartRequired();
        Matcher range = RANGE.matcher(String.valueOf(connection.getHeaderField("Content-Range")));
        if (!range.matches()) throw new RestartRequired();
        try {
            if (Long.parseLong(range.group(1)) != previous.bytes
                    || Long.parseLong(range.group(2)) != previous.total - 1
                    || Long.parseLong(range.group(3)) != previous.total) throw new RestartRequired();
        } catch (NumberFormatException e) {
            throw new RestartRequired();
        }
    }

    private static boolean strong(String etag) {
        return etag != null && etag.length() >= 2 && etag.startsWith("\"") && etag.endsWith("\"");
    }

    private HttpTransfer() {}
}
