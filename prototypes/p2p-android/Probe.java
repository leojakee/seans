package app.seans.p2pprobe;
import android.app.Activity;
import android.app.Instrumentation;
import android.os.Bundle;
import android.media.MediaDataSource;
import android.media.MediaExtractor;
import java.io.IOException;
import java.io.RandomAccessFile;
import org.libtorrent4j.*;
import org.libtorrent4j.alerts.*;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.nio.file.*;
import java.util.*;

public final class Probe extends Instrumentation {
    @Override public void onCreate(Bundle arguments) { super.onCreate(arguments); start(); }
    private static SessionManager startSession(int port) {
        SettingsPack settings = new SettingsPack().listenInterfaces("127.0.0.1:" + port);
        settings.setEnableDht(false);
        settings.setEnableLsd(false);
        settings.setInteger(org.libtorrent4j.swig.settings_pack.int_types.min_reconnect_time.swigValue(), 1);
        settings.setBoolean(org.libtorrent4j.swig.settings_pack.bool_types.close_redundant_connections.swigValue(), false);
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
    private static void checkVideoSeek(Path root, SessionManager seed, SessionManager receive, byte[] fixture,
                                       Bundle output) throws Exception {
        Path from = Files.createDirectories(root.resolve("video-seed"));
        Path to = Files.createDirectories(root.resolve("video-received"));
        Path source = Files.write(from.resolve("fixture.mp4"), fixture);
        TorrentInfo info = new TorrentInfo(new TorrentBuilder().path(source.toFile()).pieceSize(16384)
                .setPrivate(true).flags(TorrentBuilder.V1_ONLY).generate().entry().bencode());
        seed.download(info, from.toFile());
        TorrentHandle publisher = await(seed, info.infoHash());
        long deadline = System.nanoTime() + 10_000_000_000L;
        while (!publisher.status().isSeeding() && System.nanoTime() < deadline) Thread.sleep(100);
        if (!publisher.status().isSeeding()) throw new AssertionError("Video seed not ready");
        receive.download(info, to.toFile());
        TorrentHandle video = await(receive, info.infoHash());
        video.unsetFlags(TorrentFlags.AUTO_MANAGED);
        Priority[] priorities = new Priority[info.numPieces()];
        Arrays.fill(priorities, Priority.IGNORE);
        video.prioritizePieces(priorities);
        video.resume();
        checkCancelledRead(video, to.resolve("fixture.mp4"), info, output);
        MediaExtractor extractor = new MediaExtractor();
        try (TorrentMediaInput input = new TorrentMediaInput(video, to.resolve("fixture.mp4"), info)) {
            extractor.setDataSource(input);
            for (int track = 0; track < extractor.getTrackCount(); track++) {
                String mime = extractor.getTrackFormat(track).getString("mime");
                if (mime != null && mime.startsWith("video/")) {
                    extractor.selectTrack(track);
                    break;
                }
            }
            int wantedBefore = input.waits;
            extractor.seekTo(15_000_000L, MediaExtractor.SEEK_TO_CLOSEST_SYNC);
            while (extractor.getSampleTime() >= 0 && extractor.getSampleTime() < 15_000_000L) extractor.advance();
            java.nio.ByteBuffer sample = java.nio.ByteBuffer.allocate(256 * 1024);
            if (extractor.getSampleTime() < 15_000_000L || extractor.readSampleData(sample, 0) <= 0)
                throw new AssertionError("No video frame after seek");
            if (input.waits <= wantedBefore || video.status().isSeeding())
                throw new AssertionError("Seek did not request missing pieces before full download");
            output.putLong("video_seek_sample_us", extractor.getSampleTime());
            output.putInt("video_seek_missing_piece_waits", input.waits - wantedBefore);
        } finally {
            extractor.release();
        }
    }

    private static void checkCancelledRead(TorrentHandle video, Path file, TorrentInfo info, Bundle output)
            throws Exception {
        int piece = info.numPieces() / 2;
        if (video.havePiece(piece)) throw new AssertionError("Cancellation needs a missing piece");
        try (TorrentMediaInput input = new TorrentMediaInput(video, file, info, false)) {
            CompletableFuture<Boolean> cancelled = new CompletableFuture<>();
            Thread reader = new Thread(() -> {
                try {
                    input.readAt((long) piece * info.pieceLength(), new byte[32], 0, 32);
                    cancelled.complete(false);
                } catch (java.io.InterruptedIOException expected) {
                    cancelled.complete(true);
                } catch (IOException e) {
                    cancelled.completeExceptionally(e);
                }
            }, "pending-piece");
            reader.start();
            try {
                if (!input.pendingRead.await(5, TimeUnit.SECONDS))
                    throw new AssertionError("Read did not enter missing-piece wait");
                long start = System.nanoTime();
                input.close();
                if (!cancelled.get(1, TimeUnit.SECONDS) || video.havePiece(piece))
                    throw new AssertionError("Read returned data after cancellation");
                output.putLong("cancel_wait_ms", TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - start));
            } finally {
                input.close();
                reader.join(1500);
            }
        }
    }

    private static final class TorrentMediaInput extends MediaDataSource {
        private final TorrentHandle video;
        private final Path file;
        private final TorrentInfo info;
        private volatile boolean closed;
        private final boolean connectPeer;
        final java.util.concurrent.CountDownLatch pendingRead = new java.util.concurrent.CountDownLatch(1);
        volatile int waits;

        TorrentMediaInput(TorrentHandle video, Path file, TorrentInfo info) {
            this(video, file, info, true);
        }

        TorrentMediaInput(TorrentHandle video, Path file, TorrentInfo info, boolean connectPeer) {
            this.video = video;
            this.file = file;
            this.info = info;
            this.connectPeer = connectPeer;
        }

        @Override public int readAt(long position, byte[] buffer, int offset, int size) throws IOException {
            if (closed) throw new java.io.InterruptedIOException("Read cancelled");
            if (size == 0) return 0;
            if (position >= info.totalSize()) return -1;
            int first = (int) (position / info.pieceLength());
            int length = (int) Math.min(size, info.totalSize() - position);
            int last = (int) ((position + length - 1) / info.pieceLength());
            for (int piece = first; piece <= last; piece++) {
                if (video.havePiece(piece)) continue;
                waits++;
                video.piecePriority(piece, Priority.DEFAULT);
                video.setPieceDeadline(piece, 0);
            }
            for (int piece = first; piece <= last; piece++) {
                if (!video.havePiece(piece)) pendingRead.countDown();
                long deadline = System.nanoTime() + 12_000_000_000L;
                while (!closed && !video.havePiece(piece) && System.nanoTime() < deadline) {
                    if (connectPeer) video.swig().connect_peer(new TcpEndpoint("127.0.0.1", 17841).swig());
                    try { Thread.sleep(50); }
                    catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                        throw new IOException("Read interrupted", e);
                    }
                }
                if (closed) {
                    for (int pending = first; pending <= last; pending++) {
                        video.resetPieceDeadline(pending);
                        if (!video.havePiece(pending)) video.piecePriority(pending, Priority.IGNORE);
                    }
                    throw new java.io.InterruptedIOException("Read cancelled");
                }
                if (!video.havePiece(piece)) {
                    android.util.Log.e("SeansP2PProbe", "Missing piece "+piece+" for offset "+position+" length "+length);
                    throw new IOException("Piece unavailable: " + piece);
                }
            }
            try (RandomAccessFile input = new RandomAccessFile(file.toFile(), "r")) {
                input.seek(position);
                input.readFully(buffer, offset, length);
            }
            return length;
        }

        @Override public long getSize() { return info.totalSize(); }
        @Override public void close() { closed = true; }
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
            int lastPiece = info.numPieces() - 1;
            Priority[] priorities = new Priority[info.numPieces()];
            Arrays.fill(priorities, Priority.IGNORE);
            priorities[lastPiece] = Priority.DEFAULT;
            download.unsetFlags(TorrentFlags.AUTO_MANAGED);
            download.pause();
            download.prioritizePieces(priorities);
            download.swig().connect_peer(new TcpEndpoint("127.0.0.1", 17841).swig());
            Thread.sleep(750);
            if (download.havePiece(lastPiece)) throw new AssertionError("Received a piece while paused");
            download.resume();
            download.setPieceDeadline(lastPiece, 0);
            deadline = System.nanoTime() + 15_000_000_000L;
            while (!download.havePiece(lastPiece) && System.nanoTime() < deadline) {
                download.swig().connect_peer(new TcpEndpoint("127.0.0.1", 17841).swig());
                Thread.sleep(200);
            }
            if (!download.havePiece(lastPiece) || download.havePiece(0))
                throw new AssertionError("Tail piece did not arrive independently");
            output.putInt("tail_piece_before_first", lastPiece);
            CompletableFuture<byte[]> saved = new CompletableFuture<>();
            receive.addListener(new AlertListener() {
                @Override public int[] types() { return new int[]{AlertType.SAVE_RESUME_DATA.swig()}; }
                @Override public void alert(Alert<?> alert) {
                    saved.complete(AddTorrentParams.writeResumeDataBuf(((SaveResumeDataAlert) alert).params()));
                }
            });
            download.saveResumeData(TorrentHandle.FLUSH_DISK_CACHE);
            Path resume = Files.write(root.resolve("fixture.resume"), saved.get(10, TimeUnit.SECONDS));
            receive.stop();
            receive = startSession(17843);
            receive.download(info, to.toFile(), resume.toFile(), null, Collections.emptyList(), TorrentFlags.PAUSED);
            download = await(receive, info.infoHash());
            deadline = System.nanoTime() + 10_000_000_000L;
            while (!download.havePiece(lastPiece) && System.nanoTime() < deadline) Thread.sleep(100);
            if (!download.havePiece(lastPiece) || download.havePiece(0))
                throw new AssertionError("Saved piece was not restored before connecting");
            output.putLong("resume_bytes", Files.size(resume));
            download.unsetFlags(TorrentFlags.AUTO_MANAGED);
            download.resume();
            Arrays.fill(priorities, Priority.DEFAULT);
            download.prioritizePieces(priorities);
            deadline = System.nanoTime() + 30_000_000_000L;
            while (!download.status().isSeeding() && System.nanoTime() < deadline) {
                download.swig().connect_peer(new TcpEndpoint("127.0.0.1", 17841).swig());
                Thread.sleep(350);
            }
            if (!download.status().isSeeding() ||
                    !Arrays.equals(expected, Files.readAllBytes(to.resolve("fixture.bin"))))
                throw new AssertionError("Loopback file mismatch");
            output.putInt("bytes_verified", expected.length);
            try (java.io.InputStream fixture = getTargetContext().getAssets().open("fixture.mp4");
                 java.io.ByteArrayOutputStream data = new java.io.ByteArrayOutputStream()) {
                byte[] buffer = new byte[32768];
                int count;
                while ((count = fixture.read(buffer)) != -1) data.write(buffer, 0, count);
                checkVideoSeek(root, seed, receive, data.toByteArray(), output);
            }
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
