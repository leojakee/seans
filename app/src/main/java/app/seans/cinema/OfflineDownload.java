package app.seans.cinema;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import androidx.annotation.NonNull;
import androidx.work.Constraints;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkInfo;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.File;
import java.io.IOException;
import java.net.URI;
import java.util.List;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/** One offline download slot backed by WorkManager and a durable file checkpoint. */
public final class OfflineDownload extends Worker {
    private static final String WORK = "offline-video";
    private static final String CHANNEL = "offline-downloads";
    private static final int READY_NOTIFICATION = 37;
    private static final long LIMIT = 4L * 1024 * 1024 * 1024;

    public OfflineDownload(@NonNull Context context, @NonNull WorkerParameters parameters) {
        super(context, parameters);
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(WORK, Context.MODE_PRIVATE);
    }

    private static File folder(Context context) {
        return new File(context.getFilesDir(), WORK);
    }

    static File video(Context context) {
        return new File(folder(context), "video.mp4");
    }

    static String title(Context context) {
        return prefs(context).getString("title", "Скачанное видео");
    }

    static android.net.Uri videoUri(Context context) {
        File file = video(context);
        String key = prefs(context).getString("id", "");
        if (!file.isFile() || key.isEmpty()) return null;
        return androidx.core.content.FileProvider.getUriForFile(context, context.getPackageName() + ".updates", file)
                .buildUpon().appendQueryParameter("download", key).build();
    }

    private static WorkInfo active(Context context) throws Exception {
        List<WorkInfo> work = WorkManager.getInstance(context).getWorkInfosForUniqueWork(WORK)
                .get(5, TimeUnit.SECONDS);
        for (WorkInfo candidate : work) if (!candidate.getState().isFinished()) return candidate;
        return null;
    }

    static synchronized JSONObject command(Context context, JSONObject input) throws Exception {
        SharedPreferences state = prefs(context);
        WorkInfo work = active(context);
        String action = input.optString("action");
        switch (action) {
            case "start":
                if (work != null || state.contains("url")) throw new IOException("Сначала удалите текущую загрузку.");
                String url = input.getString("url").trim();
                if (url.length() > 8192) throw new IOException("Ссылка слишком длинная.");
                URI source = URI.create(url);
                if (!"https".equalsIgnoreCase(source.getScheme()) || source.getHost() == null
                        || source.getUserInfo() != null || source.getFragment() != null)
                    throw new IOException("Вставьте прямую HTTPS-ссылку на MP4.");
                boolean unmetered = !input.optBoolean("allowMetered");
                String title = input.optString("title").trim();
                if (title.length() > 120) throw new IOException("Название должно быть не длиннее 120 символов.");
                if (title.isEmpty()) title = "Скачанное видео";
                enqueue(context, state.edit().putString("url", url).putString("title", title).putBoolean("unmetered", unmetered)
                        .putString("id", java.util.UUID.randomUUID().toString()), unmetered);
                break;
            case "pause":
                if (work != null) {
                    persist(state.edit().putBoolean("pause", true));
                    if (work.getState() == WorkInfo.State.ENQUEUED) {
                        WorkManager.getInstance(context).cancelWorkById(work.getId())
                                .getResult().get(5, TimeUnit.SECONDS);
                    }
                }
                break;
            case "resume":
                if (work == null && state.contains("url") && !video(context).isFile()
                        && !state.getBoolean("restartRequired", false))
                    enqueue(context, state.edit(), state.getBoolean("unmetered", true));
                break;
            case "restart":
                if (work != null || !state.getBoolean("restartRequired", false))
                    throw new IOException("Загрузка сейчас не требует перезапуска.");
                new HttpDownloadFile(folder(context).toPath()).delete();
                enqueue(context, state.edit().remove("bytes").remove("total").remove("restartRequired")
                        .putString("id", java.util.UUID.randomUUID().toString()), state.getBoolean("unmetered", true));
                break;
            case "delete":
                if (work != null) throw new IOException("Сначала дождитесь паузы загрузки.");
                new HttpDownloadFile(folder(context).toPath()).delete();
                persist(state.edit().clear());
                NotificationManager notifications = context.getSystemService(NotificationManager.class);
                if (notifications != null) notifications.cancel(READY_NOTIFICATION);
                break;
        }
        work = active(context);
        String phase = !state.contains("url") ? "empty" : video(context).isFile() ? "ready"
                : work == null ? state.getBoolean("restartRequired", false) ? "restart"
                        : state.contains("error") ? "error" : "paused"
                : state.getBoolean("pause", false) ? "pausing"
                : work.getState() == WorkInfo.State.RUNNING ? "running" : "waiting";
        long size = "ready".equals(phase) ? video(context).length() : 0;
        return new JSONObject().put("phase", phase).put("title", title(context))
                .put("bytes", size > 0 ? size : state.getLong("bytes", 0))
                .put("total", size > 0 ? size : state.getLong("total", 0)).put("error", state.getString("error", ""))
                .put("unmetered", state.getBoolean("unmetered", true));
    }

    private static void enqueue(Context context, SharedPreferences.Editor editor, boolean unmetered) throws Exception {
        persist(editor.putBoolean("pause", false).remove("error"));
        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(OfflineDownload.class)
                .setConstraints(new Constraints.Builder().setRequiredNetworkType(unmetered ? NetworkType.UNMETERED : NetworkType.CONNECTED).build())
                .build();
        WorkManager.getInstance(context).enqueueUniqueWork(WORK, ExistingWorkPolicy.KEEP, request)
                .getResult().get(5, TimeUnit.SECONDS);
    }

    private static void persist(SharedPreferences.Editor editor) throws IOException {
        if (!editor.commit()) throw new IOException("Не удалось сохранить состояние загрузки.");
    }

    private static void notifyReady(Context context) {
        NotificationManager notifications = context.getSystemService(NotificationManager.class);
        if (notifications == null || !notifications.areNotificationsEnabled()) return;
        notifications.createNotificationChannel(new NotificationChannel(CHANNEL, "Загрузки",
                NotificationManager.IMPORTANCE_DEFAULT));
        PendingIntent open = PendingIntent.getActivity(context, 0, new Intent(context, MainActivity.class),
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification notification = new Notification.Builder(context, CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle("Видео скачано")
                .setContentText("Откройте «Избранное», чтобы смотреть без интернета.")
                .setContentIntent(open)
                .setAutoCancel(true)
                .build();
        try { notifications.notify(READY_NOTIFICATION, notification); }
        catch (SecurityException ignored) { /* Notification permission can change after the check. */ }
    }

    @NonNull @Override public Result doWork() {
        Context context = getApplicationContext();
        SharedPreferences state = prefs(context);
        String url = state.getString("url", "");
        if (isStopped() || url.isEmpty() || state.getBoolean("pause", false)) return Result.success();
        try {
            HttpTransfer.Checkpoint result = new HttpDownloadFile(folder(context).toPath())
                    .run(URI.create(url), LIMIT, checkpoint -> {
                        if (isStopped()) return false;
                        persist(state.edit().putLong("bytes", checkpoint.bytes).putLong("total", checkpoint.total));
                        return !isStopped() && !state.getBoolean("pause", false);
                    });
            persist(state.edit().putLong("bytes", result.bytes).putLong("total", result.total).remove("error"));
            if (!isStopped() && result.bytes == result.total) notifyReady(context);
            return Result.success();
        } catch (HttpTransfer.RestartRequired e) {
            if (!isStopped()) state.edit().putString("error", e.getMessage())
                    .putBoolean("restartRequired", true).commit();
            return Result.failure();
        } catch (HttpDownloadFile.Busy e) {
            return Result.retry();
        } catch (IOException | IllegalArgumentException e) {
            if (!isStopped()) state.edit().putString("error", e.getMessage()).commit();
            return Result.failure();
        }
    }
}
