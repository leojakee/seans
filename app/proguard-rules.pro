# Javascript method names and queued worker class names survive upgrades.
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class app.seans.cinema.** extends androidx.work.ListenableWorker {
    public <init>(android.content.Context, androidx.work.WorkerParameters);
}
# Media3 and jsoup supply consumer rules with their dependencies.
# DefaultRenderersFactory creates the FFmpeg audio renderer by reflection.
-keep class androidx.media3.decoder.ffmpeg.FfmpegAudioRenderer { <init>(...); }
