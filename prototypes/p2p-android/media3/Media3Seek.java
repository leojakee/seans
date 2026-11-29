package app.seans.p2pprobe;

import android.app.Instrumentation;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.video.PlaceholderSurface;
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector;
import android.net.Uri;
import android.os.Bundle;
import android.view.Surface;
import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.BaseDataSource;
import androidx.media3.datasource.DataSpec;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.source.ProgressiveMediaSource;
import java.io.IOException;
import java.nio.file.Path;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.libtorrent4j.TorrentHandle;
import org.libtorrent4j.TorrentInfo;

@OptIn(markerClass = UnstableApi.class)
final class Media3Seek {
    static void check(Instrumentation instrumentation, TorrentHandle video, Path file, TorrentInfo info,
                      Bundle output) throws Exception {
        CompletableFuture<Long> first = new CompletableFuture<>();
        CompletableFuture<Long> rendered = new CompletableFuture<>();
        Probe.TorrentMediaInput input = new Probe.TorrentMediaInput(video, file, info);
        ExoPlayer[] player = new ExoPlayer[1];

        Surface[] surface = new Surface[1];
        java.util.concurrent.atomic.AtomicLong frameTime = new java.util.concurrent.atomic.AtomicLong(C.TIME_UNSET);
        try {
            instrumentation.runOnMainSync(() -> {
                surface[0] = PlaceholderSurface.newInstanceV17(instrumentation.getTargetContext(), false);
                ExoPlayer exo = new ExoPlayer.Builder(instrumentation.getTargetContext(),
                        new DefaultRenderersFactory(instrumentation.getTargetContext()).setMediaCodecSelector((mime, secure, tunneled) -> {
                            java.util.List<androidx.media3.exoplayer.mediacodec.MediaCodecInfo> codecs =
                                    MediaCodecSelector.DEFAULT.getDecoderInfos(mime, secure, tunneled);
                            java.util.List<androidx.media3.exoplayer.mediacodec.MediaCodecInfo> software =
                                    new java.util.ArrayList<>();
                            for (androidx.media3.exoplayer.mediacodec.MediaCodecInfo codec : codecs)
                                if (codec.softwareOnly) software.add(codec);
                            return software.isEmpty() ? codecs : software;
                        })).setLoadControl(new DefaultLoadControl.Builder()
                                .setBufferDurationsMs(500, 1500, 250, 250).build()).build();
                player[0] = exo;
                exo.setVideoSurface(surface[0]);
                exo.setVideoFrameMetadataListener((time, releaseTime, format, mediaFormat) -> {
                    frameTime.set(time);
                });
                exo.addListener(new Player.Listener() {
                    @Override public void onRenderedFirstFrame() {
                        long time = frameTime.get();
                        if (time >= 14_950_000L) rendered.complete(time);
                        else first.complete(time);
                    }
                    @Override public void onPlayerError(PlaybackException failure) {
                        first.completeExceptionally(failure);
                        rendered.completeExceptionally(failure);
                    }
                });
                Uri uri = Uri.parse("torrent://fixture/video.mp4");
                exo.setMediaSource(new ProgressiveMediaSource.Factory(() -> new TorrentDataSource(input))
                        .createMediaSource(MediaItem.fromUri(uri)));
                exo.prepare();
            });
            long initial = first.get(45, TimeUnit.SECONDS);
            int initialWaits = input.waits;
            instrumentation.runOnMainSync(() -> player[0].seekTo(15000L));
            long time = rendered.get(45, TimeUnit.SECONDS);
            if (time < 14_950_000L || video.status().isSeeding() || input.waits <= initialWaits)
                throw new AssertionError("Missing partial playback at seek time " + time + ", waits " + input.waits);
            output.putLong("media3_rendered_frame_us", time);
            output.putLong("media3_initial_frame_us", initial);
            output.putInt("media3_missing_piece_waits", input.waits - initialWaits);
        } finally {
            input.close();
            instrumentation.runOnMainSync(() -> {
                if (player[0] != null) player[0].release();
                if (surface[0] != null) surface[0].release();

            });
        }
    }

    private static final class TorrentDataSource extends BaseDataSource {
        private final Probe.TorrentMediaInput input;
        private Uri uri;
        private long position;
        private long remaining;

        TorrentDataSource(Probe.TorrentMediaInput input) {
            super(false);
            this.input = input;
        }

        @Override public long open(DataSpec spec) throws IOException {
            transferInitializing(spec);
            position = spec.position;
            if (position > input.getSize()) throw new IOException("Offset outside video");
            remaining = input.getSize() - position;
            if (spec.length != C.LENGTH_UNSET) remaining = Math.min(remaining, spec.length);
            uri = spec.uri;
            transferStarted(spec);
            return remaining;
        }

        @Override public int read(byte[] buffer, int offset, int length) throws IOException {
            if (length == 0) return 0;
            if (remaining == 0) return C.RESULT_END_OF_INPUT;
            int count = input.readAt(position, buffer, offset, (int) Math.min(remaining, length));
            if (count > 0) {
                position += count;
                remaining -= count;
                bytesTransferred(count);
            }
            return count;
        }

        @Override public Uri getUri() { return uri; }
        @Override public void close() {
            if (uri != null) {
                uri = null;
                transferEnded();
            }
        }
    }
}
