package app.seans.p2pprobe;
import android.app.Activity;
import android.app.Instrumentation;
import android.os.Bundle;
import org.libtorrent4j.*;
import java.nio.file.*;
import java.util.*;

public final class Probe extends Instrumentation {
    @Override public void onCreate(Bundle arguments) { super.onCreate(arguments); start(); }
    private static SessionManager startSession(int port) {
        SettingsPack settings = new SettingsPack().listenInterfaces("127.0.0.1:" + port);
        settings.setEnableDht(false);
        settings.setEnableLsd(false);
        SessionManager session = new SessionManager();
        session.start(new SessionParams(settings));
        return session;
    }
    private static TorrentHandle await(SessionManager session, Sha1Hash hash) throws Exception {
        long deadline = System.nanoTime() + 10_000_000_000L;
        TorrentHandle handle;
        do {
            handle = session.find(hash);
            if (handle != null && handle.isValid()) return handle;
            Thread.sleep(50);
        } while (System.nanoTime() < deadline);
        throw new IllegalStateException("Could not add torrent");
    }
    @Override public void onStart() {
        Bundle output = new Bundle();
        int result = Activity.RESULT_OK;
        SessionManager seed = null, receive = null;
        try {
            Path root = getTargetContext().getCacheDir().toPath();
            Path from = Files.createDirectories(root.resolve("seed"));
            Path to = Files.createDirectories(root.resolve("received"));
            byte[] expected = new byte[3 * 1024 * 1024];
            new Random(26).nextBytes(expected);
            Path file = Files.write(from.resolve("fixture.bin"), expected);
            TorrentInfo info = new TorrentInfo(new TorrentBuilder().path(file.toFile())
                    .setPrivate(true).flags(TorrentBuilder.V1_ONLY).generate().entry().bencode());
            seed = startSession(17841);
            receive = startSession(17842);
            seed.download(info, from.toFile());
            TorrentHandle source = await(seed, info.infoHash());
            long deadline = System.nanoTime() + 10_000_000_000L;
            while (!source.status().isSeeding() && System.nanoTime() < deadline) Thread.sleep(100);
            if (!source.status().isSeeding()) throw new IllegalStateException("Seed not ready");
            receive.download(info, to.toFile());
            TorrentHandle download = await(receive, info.infoHash());
            deadline = System.nanoTime() + 30_000_000_000L;
            while (!download.status().isSeeding() && System.nanoTime() < deadline) {
                download.swig().connect_peer(new TcpEndpoint("127.0.0.1", 17841).swig());
                Thread.sleep(350);
            }
            if (!download.status().isSeeding() ||
                    !Arrays.equals(expected, Files.readAllBytes(to.resolve("fixture.bin"))))
                throw new AssertionError("Loopback file mismatch");
            output.putInt("bytes_verified", expected.length);
        } catch (Throwable failure) {
            output.putString("failure", android.util.Log.getStackTraceString(failure));
            result = Activity.RESULT_CANCELED;
        } finally {
            if (receive != null) receive.stop();
            if (seed != null) seed.stop();
        }
        finish(result, output);
    }
}
