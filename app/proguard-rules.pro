# Javascript method names and queued worker class names survive upgrades.
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class app.seans.cinema.** extends androidx.work.ListenableWorker {
    public <init>(android.content.Context, androidx.work.WorkerParameters);
}
# Media3 and jsoup supply consumer rules with their dependencies.
# NextLib's FFmpeg decoders are reached from native code: keep their names and fields.
-keep class io.github.anilbeesetti.nextlib.media3ext.ffdecoder.** { *; }
# The error journal stores exception class names: keep them readable instead of "a".
-keepnames class * extends java.lang.Throwable
# «Сеанс Торрент»: jlibtorrent's SWIG classes are created and called from native code.
-keep class com.frostwire.jlibtorrent.** { *; }
-dontwarn com.frostwire.jlibtorrent.**
