package app.seans.cinema;

import com.sun.net.httpserver.HttpServer;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Arrays;
import java.util.Random;

/** Isolated experiment. The Android app does not ship this program. */
public final class HttpResumeProbe {
    public static void main(String[] args) throws Exception {
        byte[] bytes = new byte[3 * 1024 * 1024];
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
            HttpTransfer.Checkpoint paused = HttpTransfer.transfer(source, partial.toFile(), null, bytes.length, state -> false);
            if (paused.bytes != 1024 * 1024 || paused.total != bytes.length) throw new AssertionError("pause");
            try {
                HttpTransfer.transfer(URI.create(source + "?changed"), partial.toFile(), paused, bytes.length, state -> true);
                throw new AssertionError("changed source accepted");
            } catch (HttpTransfer.RestartRequired expected) {
                if (Files.size(partial) != paused.bytes) throw new AssertionError("partial file changed");
            }
            Files.write(partial, new byte[257], java.nio.file.StandardOpenOption.APPEND);
            HttpTransfer.Checkpoint complete = HttpTransfer.transfer(source, partial.toFile(), paused, bytes.length, state -> true);
            if (complete.bytes != complete.total) throw new AssertionError("resume incomplete");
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
