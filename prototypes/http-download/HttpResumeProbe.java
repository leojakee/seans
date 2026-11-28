import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Arrays;
import java.util.Random;
import java.util.regex.Pattern;

/** Isolated experiment. The Android app does not ship this program. */
public final class HttpResumeProbe {
    private static final Pattern RANGE = Pattern.compile("bytes ([0-9]+)-([0-9]+)/([0-9]+)");
    private static final long MAX_BYTES = 32 * 1024 * 1024L;

    private record Checkpoint(long bytes, String etag, long total) {}
    private static final class RestartRequired extends IOException {
        RestartRequired() { super("The source did not confirm the previous file version and range"); }
    }

    private static Checkpoint transfer(URI source, Path partial, Checkpoint previous, long budget) throws IOException {
        long offset = previous == null ? 0 : previous.bytes();
        if ((Files.exists(partial) ? Files.size(partial) : 0) != offset) throw new RestartRequired();
        if (previous != null && (!strong(previous.etag()) || offset <= 0 || offset >= previous.total()))
            throw new RestartRequired();
        HttpURLConnection connection = (HttpURLConnection) source.toURL().openConnection();
        connection.setConnectTimeout(3000);
        connection.setReadTimeout(3000);
        connection.setInstanceFollowRedirects(false);
        connection.setRequestProperty("Accept-Encoding", "identity");
        if (previous != null) {
            connection.setRequestProperty("Range", "bytes=" + offset + "-");
            connection.setRequestProperty("If-Range", previous.etag());
        }
        try {
            int status = connection.getResponseCode();
            String etag = connection.getHeaderField("ETag");
            long length = connection.getContentLengthLong();
            long total = length;
            if (previous != null) {
                if (status != 206 || !previous.etag().equals(etag)) throw new RestartRequired();
                var range = RANGE.matcher(String.valueOf(connection.getHeaderField("Content-Range")));
                if (!range.matches() || Long.parseLong(range.group(1)) != offset ||
                        Long.parseLong(range.group(2)) != previous.total() - 1 ||
                        Long.parseLong(range.group(3)) != previous.total() || length != previous.total() - offset)
                    throw new RestartRequired();
                total = previous.total();
            } else if (status != 200) {
                throw new IOException("HTTP " + status);
            }
            if (total <= 0 || total > MAX_BYTES) throw new IOException("Unsupported response length");
            try (InputStream input = connection.getInputStream();
                 OutputStream output = Files.newOutputStream(partial,
                         java.nio.file.StandardOpenOption.CREATE, java.nio.file.StandardOpenOption.APPEND)) {
                long received = 0;
                long target = Math.min(length, budget);
                byte[] buffer = new byte[8192];
                while (received < target) {
                    int n = input.read(buffer, 0, (int) Math.min(buffer.length, target - received));
                    if (n < 0) throw new IOException("Unexpected EOF");
                    output.write(buffer, 0, n);
                    received += n;
                }
            }
            return new Checkpoint(Files.size(partial), etag, total);
        } finally {
            connection.disconnect();
        }
    }

    private static boolean strong(String etag) {
        return etag != null && etag.length() >= 2 && etag.startsWith("\"") && etag.endsWith("\"");
    }

    public static void main(String[] args) throws Exception {
        byte[] bytes = new byte[32768];
        new Random(26).nextBytes(bytes);
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/video", exchange -> {
            String range = exchange.getRequestHeaders().getFirst("Range");
            String etag = exchange.getRequestURI().getQuery() == null ? "\"v1\"" : "\"v2\"";
            String ifRange = exchange.getRequestHeaders().getFirst("If-Range");
            int offset = range != null && etag.equals(ifRange) ? Integer.parseInt(range.substring(6, range.length() - 1)) : 0;
            exchange.getResponseHeaders().set("ETag", etag);
            if (offset > 0) exchange.getResponseHeaders().set("Content-Range",
                    "bytes " + offset + "-" + (bytes.length - 1) + "/" + bytes.length);
            exchange.sendResponseHeaders(offset > 0 ? 206 : 200, bytes.length - offset);
            try (OutputStream output = exchange.getResponseBody()) {
                output.write(bytes, offset, bytes.length - offset);
            }
        });
        Path folder = Files.createTempDirectory("seans-http-resume-");
        Path partial = folder.resolve("video.part");
        Path finished = folder.resolve("video.mp4");
        server.start();
        try {
            URI source = URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/video");
            Checkpoint paused = transfer(source, partial, null, 9000);
            if (paused.bytes() != 9000 || paused.total() != bytes.length) throw new AssertionError("pause");
            try {
                transfer(URI.create(source + "?changed"), partial, paused, Long.MAX_VALUE);
                throw new AssertionError("changed source accepted");
            } catch (RestartRequired expected) {
                if (Files.size(partial) != paused.bytes()) throw new AssertionError("partial file changed");
            }
            Checkpoint complete = transfer(source, partial, paused, Long.MAX_VALUE);
            if (complete.bytes() != complete.total()) throw new AssertionError("resume incomplete");
            Files.move(partial, finished, StandardCopyOption.ATOMIC_MOVE);
            if (!Arrays.equals(bytes, Files.readAllBytes(finished))) throw new AssertionError("file mismatch");
            System.out.println("HTTP checkpoint, safe restart, 206 resume and final byte comparison passed");
        } finally {
            server.stop(0);
            Files.deleteIfExists(finished);
            Files.deleteIfExists(partial);
            Files.deleteIfExists(folder);
        }
    }
}
