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
        if (args.length > 0) {
            new HttpDownloadFile(Path.of(args[1])).run(URI.create(args[0]), 3 * 1024 * 1024, state -> {
                Runtime.getRuntime().halt(23);
                return false;
            });
            throw new AssertionError("checkpoint not written");
        }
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
            String javaExecutable = Path.of(System.getProperty("java.home"), "bin", "java").toString();
            Process child = new ProcessBuilder(javaExecutable, "--add-modules", "jdk.httpserver", "-cp",
                    System.getProperty("java.class.path"), HttpResumeProbe.class.getName(), source.toString(),
                    folder.toString()).inheritIO().start();
            if (child.waitFor() != 23 || Files.size(partial) != 1024 * 1024)
                throw new AssertionError("durable pause");
            try {
                new HttpDownloadFile(folder).run(URI.create(source + "?changed"), bytes.length, state -> true);
                throw new AssertionError("changed source accepted");
            } catch (HttpTransfer.RestartRequired expected) {
                if (Files.size(partial) != 1024 * 1024) throw new AssertionError("partial file changed");
            }
            try {
                HttpTransfer.transfer(URI.create(source + "?changed"), partial.toFile(),
                        new HttpTransfer.Checkpoint(1024 * 1024, "\"v1\"", bytes.length),
                        bytes.length, state -> true);
                throw new AssertionError("changed ETag accepted");
            } catch (HttpTransfer.RestartRequired expected) {
                if (Files.size(partial) != 1024 * 1024) throw new AssertionError("partial file changed");
            }
            Files.write(partial, new byte[257], java.nio.file.StandardOpenOption.APPEND);
            HttpTransfer.Checkpoint complete = new HttpDownloadFile(folder).run(source, bytes.length, state -> true);
            if (complete.bytes != complete.total) throw new AssertionError("resume incomplete");
            Files.move(finished, partial, StandardCopyOption.ATOMIC_MOVE);
            new HttpDownloadFile(folder).run(source, bytes.length, state -> {
                throw new AssertionError("attempted network transfer for a complete checkpoint");
            });
            if (!Arrays.equals(bytes, Files.readAllBytes(finished))) throw new AssertionError("file mismatch");
            HttpDownloadFile replacement = new HttpDownloadFile(folder);
            replacement.delete();
            if (Files.exists(finished) || Files.exists(partial) || Files.exists(folder.resolve("checkpoint")))
                throw new AssertionError("previous download files survived reset");
            replacement.run(URI.create(source + "?changed"), bytes.length, state -> true);
            if (!Arrays.equals(bytes, Files.readAllBytes(finished)))
                throw new AssertionError("new download after explicit reset failed");
            System.out.println("Process termination, safe 206 resume, recovered publication and explicit restart passed");
        } finally {
            server.stop(0);
            Files.deleteIfExists(finished);
            Files.deleteIfExists(partial);
            Files.deleteIfExists(folder.resolve("checkpoint"));
            Files.deleteIfExists(folder.resolve("checkpoint.tmp"));
            Files.deleteIfExists(folder.resolve("transfer.lock"));
            Files.deleteIfExists(folder);
        }
    }
}
