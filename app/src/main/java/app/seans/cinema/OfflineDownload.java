package app.seans.cinema;

import android.content.Context;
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
                enqueue(context, state.edit().putString("url", url).putBoolean("unmetered", unmetered)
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
                if (work == null && state.contains("url") && !video(context).isFile())
                    enqueue(context, state.edit(), state.getBoolean("unmetered", true));
                break;
            case "delete":
                if (work != null) throw new IOException("Сначала дождитесь паузы загрузки.");
                new HttpDownloadFile(folder(context).toPath()).delete();
                persist(state.edit().clear());
                break;
        }
        work = active(context);
        String phase = !state.contains("url") ? "empty" : video(context).isFile() ? "ready"
                : work == null ? state.contains("error") ? "error" : "paused"
                : state.getBoolean("pause", false) ? "pausing"
                : work.getState() == WorkInfo.State.RUNNING ? "running" : "waiting";
        return new JSONObject().put("phase", phase).put("bytes", state.getLong("bytes", 0))
                .put("total", state.getLong("total", 0)).put("error", state.getString("error", ""));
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
            return Result.success();
        } catch (HttpDownloadFile.Busy e) {
            return Result.retry();
        } catch (IOException | IllegalArgumentException e) {
            if (!isStopped()) state.edit().putString("error", e.getMessage()).commit();
            return Result.failure();
        }
    }
}
