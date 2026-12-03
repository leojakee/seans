package app.seans.cinema;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InterruptedIOException;
import java.net.HttpURLConnection;
import java.net.URI;
import java.util.function.BooleanSupplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Single progressive HTTP transfer. The caller owns scheduling and durable checkpoints. */
final class HttpTransfer {
    private static final Pattern RANGE = Pattern.compile("bytes ([0-9]+)-([0-9]+)/([0-9]+)");
    private static final int MAX_REDIRECTS = 5;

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

    static final class NoSpace extends IOException {
        NoSpace() { super("Недостаточно места для загрузки."); }
    }

    static Checkpoint transfer(URI source, File partial, Checkpoint previous, long maxBytes,
                               Progress progress) throws IOException {
        return transfer(source,partial,previous,maxBytes,progress,()->false);
    }

    static Checkpoint transfer(URI source, File partial, Checkpoint previous, long maxBytes,
                               Progress progress, BooleanSupplier stopped) throws IOException {
        if (!"http".equalsIgnoreCase(source.getScheme()) && !"https".equalsIgnoreCase(source.getScheme()))
            throw new IOException("Для загрузки нужен HTTP или HTTPS.");
        if (source.getHost() == null || source.getUserInfo() != null)
            throw new IOException("Недопустимый адрес загрузки.");
        long offset = previous == null ? 0 : previous.bytes;
        if (offset < 0 || (previous != null && (offset >= previous.total || !strong(previous.etag)))
                || partial.length() < offset) throw new RestartRequired();
        HttpURLConnection connection = open(source, previous, stopped);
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
                throw new NoSpace();
            try (InputStream input = connection.getInputStream();
                 FileOutputStream output = new FileOutputStream(partial, true)) {
                output.getChannel().truncate(offset);
                byte[] buffer = new byte[32768];
                long received = 0;
                long lastSaved = 0;
                while (received < remaining) {
                    checkStopped(stopped);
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

    private static void checkStopped(BooleanSupplier stopped) throws InterruptedIOException {
        if (stopped.getAsBoolean()) throw new InterruptedIOException("Загрузка остановлена.");
    }

    private static HttpURLConnection open(URI source, Checkpoint previous, BooleanSupplier stopped) throws IOException {
        return open(source,previous,stopped,false);
    }

    static long estimateSize(URI source) {
        if (!"https".equalsIgnoreCase(source.getScheme()) || source.getHost()==null
                || source.getUserInfo()!=null || source.getFragment()!=null) return 0;
        try {
            HttpURLConnection connection = open(source,null,()->false,true);
            try {
                if (connection.getResponseCode()!=HttpURLConnection.HTTP_OK) return 0;
                return Math.max(0,connection.getContentLengthLong());
            } finally {
                connection.disconnect();
            }
        } catch (IOException ignored) {
            return 0;
        }
    }

    private static HttpURLConnection open(URI source, Checkpoint previous, BooleanSupplier stopped, boolean head) throws IOException {
        for (int redirects = 0; ; redirects++) {
            checkStopped(stopped);
            HttpURLConnection connection = (HttpURLConnection) source.toURL().openConnection();
            boolean keep = false;
            try {
                connection.setConnectTimeout(head ? 2000 : 15000);
                connection.setReadTimeout(head ? 2000 : 15000);
                if (head) connection.setRequestMethod("HEAD");
                connection.setInstanceFollowRedirects(false);
                connection.setRequestProperty("Accept-Encoding", "identity");
                if (previous != null) {
                    connection.setRequestProperty("Range", "bytes=" + previous.bytes + "-");
                    connection.setRequestProperty("If-Range", previous.etag);
                }
                int status = connection.getResponseCode();
                if (status != 301 && status != 302 && status != 303 && status != 307 && status != 308) {
                    keep = true;
                    return connection;
                }
                if (redirects == MAX_REDIRECTS)
                    throw new IOException("Слишком много перенаправлений при загрузке.");
                source = redirectTarget(source, connection.getHeaderField("Location"));
            } finally {
                if (!keep) connection.disconnect();
            }
        }
    }

    private static URI redirectTarget(URI source, String location) throws IOException {
        if (location == null || location.trim().isEmpty())
            throw new IOException("Сервер не указал адрес перенаправления.");
        try {
            String address = location.trim();
            // A query-only Location keeps the current file path (including escapes).
            URI target = address.startsWith("?")
                    ? URI.create(source.toString().split("[?#]", 2)[0] + address)
                    : source.resolve(address);
            if (!"https".equalsIgnoreCase(target.getScheme()) || target.getHost() == null
                    || target.getUserInfo() != null)
                throw new IOException("Для перенаправления загрузки нужен адрес HTTPS без учётных данных.");
            return target;
        } catch (IllegalArgumentException error) {
            throw new IOException("Сервер указал недопустимый адрес перенаправления.", error);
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

    static boolean strong(String etag) {
        return etag != null && etag.length() >= 2 && etag.startsWith("\"") && etag.endsWith("\"");
    }

    private HttpTransfer() {}
}
