package app.seans.cinema;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.system.ErrnoException;
import android.system.OsConstants;
import androidx.annotation.NonNull;
import androidx.work.BackoffPolicy;
import androidx.work.Constraints;
import androidx.work.Data;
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
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Offline downloads: a queue of HTTP files, each with its own WorkManager task and durable checkpoint.
 * The first version kept a single slot in the root folder; it is migrated into the queue as the job "legacy".
 */
public final class OfflineDownload extends Worker {
    private static final String STORE = "offline-video";
    private static final String CHANNEL = "offline-downloads";
    static final String OPEN_DOWNLOADS = "app.seans.cinema.OPEN_DOWNLOADS";
    private static final String WORK_PREFIX = "offline-video:";
    private static final String LEGACY_WORK = "offline-video";
    private static final String DELETE_PREFIX = "offline-delete:";
    private static final long LIMIT = 8L * 1024 * 1024 * 1024;
    private static final int MAX_JOBS = 250;
    private static final String CLEANUP = "offline-cleanup";
    private static volatile android.net.Uri playing;

    private static final class AlreadyQueued extends IOException {
        AlreadyQueued() { super("Это видео уже есть в загрузках."); }
    }

    public OfflineDownload(@NonNull Context context, @NonNull WorkerParameters parameters) {
        super(context, parameters);
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(STORE, Context.MODE_PRIVATE);
    }

    private static File root(Context context) {
        return new File(context.getFilesDir(), STORE);
    }

    private static File folder(Context context, JSONObject job) {
        String sub = job.optString("folder");
        return sub.isEmpty() ? root(context) : new File(root(context), sub);
    }

    static File video(Context context, JSONObject job) {
        return new File(folder(context, job), "video.mp4");
    }

    // ---- job list -------------------------------------------------------------------------------

    private static synchronized JSONArray jobs(Context context) {
        SharedPreferences state = prefs(context);
        if (state.contains("url") && !state.contains("jobs")) migrateLegacy(context, state);
        try { return new JSONArray(state.getString("jobs", "[]")); }
        catch (JSONException e) { return new JSONArray(); }
    }

    private static void migrateLegacy(Context context, SharedPreferences state) {
        try {
            JSONObject job = new JSONObject().put("id", "legacy").put("folder", "")
                    .put("url", state.getString("url", "")).put("title", state.getString("title", "Скачанное видео"))
                    .put("unmetered", state.getBoolean("unmetered", true)).put("pause", state.getBoolean("pause", false))
                    .put("bytes", state.getLong("bytes", 0)).put("total", state.getLong("total", 0))
                    .put("error", state.getString("error", "")).put("restartRequired", state.getBoolean("restartRequired", false))
                    .put("key", state.getString("id", UUID.randomUUID().toString())).put("created", 0);
            state.edit().clear().putString("jobs", new JSONArray().put(job).toString()).commit();
        } catch (JSONException ignored) { }
    }

    private static synchronized void save(Context context, JSONArray list) throws IOException {
        if (!prefs(context).edit().putString("jobs", list.toString()).commit())
            throw new IOException("Не удалось сохранить состояние загрузок.");
    }

    private static JSONObject find(JSONArray list, String id) {
        for (int i = 0; i < list.length(); i++) {
            JSONObject job = list.optJSONObject(i);
            if (job != null && id.equals(job.optString("id"))) return job;
        }
        return null;
    }

    /** Applies a change to one job and stores the list; returns the updated job or null when it is gone. */
    private interface Change { void apply(JSONObject job) throws JSONException; }
    private static synchronized JSONObject update(Context context, String id, Change change) throws IOException {
        JSONArray list = jobs(context);
        JSONObject job = find(list, id);
        if (job == null) return null;
        try { change.apply(job); } catch (JSONException e) { throw new IOException(e.getMessage()); }
        save(context, list);
        return job;
    }

    // ---- public helpers ---------------------------------------------------------------------------

    static android.net.Uri videoUri(Context context, String id) {
        return videoUri(context,find(jobs(context),id));
    }

    private static android.net.Uri videoUri(Context context,JSONObject job) {
        if(job==null || job.optBoolean("deleting"))return null;
        File file = video(context, job);
        if (!file.isFile()) return null;
        return androidx.core.content.FileProvider.getUriForFile(context, context.getPackageName() + ".updates", file)
                .buildUpon().appendQueryParameter("download", job.optString("key")).build();
    }

    static String title(Context context, String id) {
        JSONObject job = find(jobs(context), id);
        return job == null ? "Скачанное видео" : job.optString("title", "Скачанное видео");
    }

    /** True when the content URI points at one of the finished downloads (used to reopen them from history). */
    static boolean isOwnVideo(Context context, android.net.Uri uri) {
        JSONArray list = jobs(context);
        for (int i = 0; i < list.length(); i++) {
            JSONObject job = list.optJSONObject(i);
            if (job != null && uri.equals(videoUri(context,job))) return true;
        }
        return false;
    }

    // ---- commands from the page ---------------------------------------------------------------------

    private static String workName(String id) { return "legacy".equals(id) ? LEGACY_WORK : WORK_PREFIX + id; }

    private static WorkInfo active(Context context, String id) throws Exception {
        return activeWork(context,workName(id));
    }

    private static WorkInfo activeWork(Context context, String name) throws Exception {
        List<WorkInfo> work = WorkManager.getInstance(context).getWorkInfosForUniqueWork(name).get(5, TimeUnit.SECONDS);
        for (WorkInfo candidate : work) if (!candidate.getState().isFinished()) return candidate;
        return null;
    }

    static JSONObject command(Context context, JSONObject input) throws Exception {
        String action = input.optString("action");
        String id = input.optString("id");
        switch (action) {
            case "start": id = start(context, input); break;
            case "startBatch": return startBatch(context,input.getJSONArray("items"));
            case "pause": {
                WorkInfo work = active(context, id);
                update(context, id, job -> job.put("pause", true));
                if (work != null && work.getState() == WorkInfo.State.ENQUEUED)
                    WorkManager.getInstance(context).cancelWorkById(work.getId()).getResult().get(5, TimeUnit.SECONDS);
                JSONObject paused=find(jobs(context),id);
                if(paused!=null && !video(context,paused).isFile())notifyTransfer(context,id,paused,true);
                break;
            }
            case "resume": {
                JSONObject job = find(jobs(context), id);
                if (job != null && !job.optBoolean("deleting") && active(context, id) == null
                        && !video(context, job).isFile() && !job.optBoolean("restartRequired"))
                    enqueue(context, id, job.optBoolean("unmetered", true));
                break;
            }
            case "restart": {
                JSONObject job = find(jobs(context), id);
                if (job == null || job.optBoolean("deleting") || active(context, id) != null || !job.optBoolean("restartRequired"))
                    throw new IOException("Загрузка сейчас не требует перезапуска.");
                new HttpDownloadFile(folder(context, job).toPath()).delete();
                update(context, id, j -> j.put("bytes", 0).put("total", 0).put("restartRequired", false).put("key", UUID.randomUUID().toString()));
                enqueue(context, id, job.optBoolean("unmetered", true));
                break;
            }
            case "delete": {
                JSONObject job = find(jobs(context), id);
                if (job == null || job.optBoolean("deleting")) break;
                WorkInfo work = active(context, id);
                if (work != null) {
                    update(context, id, j -> j.put("pause", true));
                    WorkManager.getInstance(context).cancelUniqueWork(workName(id)).getResult().get(5, TimeUnit.SECONDS);
                }
                try {
                    deleteFilesAndJob(context,id,job);
                } catch (HttpDownloadFile.Busy busy) {
                    update(context,id,j -> j.put("deleting",true).put("pause",true).put("error",""));
                    enqueueDelete(context,id);
                }
                break;
            }
        }
        return snapshot(context).put("started", "start".equals(action) ? id : "");
    }

    private static synchronized void deleteFilesAndJob(Context context, String id, JSONObject job) throws IOException {
        File dir = folder(context,job);
        new HttpDownloadFile(dir.toPath()).delete();
        java.nio.file.Files.deleteIfExists(thumbnail(context,job).toPath());
        if (!job.optString("folder").isEmpty()) {
            java.nio.file.Files.deleteIfExists(dir.toPath().resolve("transfer.lock"));
            java.nio.file.Files.deleteIfExists(dir.toPath());
        }
        JSONArray list = jobs(context), kept = new JSONArray();
        for (int i = 0; i < list.length(); i++) {
            JSONObject other = list.optJSONObject(i);
            if (other != null && !id.equals(other.optString("id"))) kept.put(other);
        }
        save(context,kept);
        NotificationManager notifications = context.getSystemService(NotificationManager.class);
        if (notifications != null) notifications.cancel(id.hashCode());
    }

    private static void enqueueDelete(Context context, String id) throws Exception {
        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(OfflineDownload.class)
                .setInputData(new Data.Builder().putString("id",id).putBoolean("delete",true).build())
                .setBackoffCriteria(BackoffPolicy.LINEAR,10,TimeUnit.SECONDS)
                .build();
        WorkManager.getInstance(context).enqueueUniqueWork(DELETE_PREFIX + id,ExistingWorkPolicy.KEEP,request)
                .getResult().get(5,TimeUnit.SECONDS);
    }

    private static String start(Context context, JSONObject input) throws Exception {
        String url = input.optString("url").trim();
        if (url.length() > 8192) throw new IOException("Ссылка слишком длинная.");
        URI source;
        try { source = URI.create(url); } catch (IllegalArgumentException e) { throw new IOException("Вставьте прямую HTTPS-ссылку на MP4."); }
        if (!"https".equalsIgnoreCase(source.getScheme()) || source.getHost() == null || source.getUserInfo() != null || source.getFragment() != null)
            throw new IOException("Вставьте прямую HTTPS-ссылку на MP4.");
        String title = input.optString("title").trim();
        if (title.length() > 120) title = title.substring(0, 120);
        if (title.isEmpty()) title = "Скачанное видео";
        boolean unmetered = !input.optBoolean("allowMetered");
        String id = UUID.randomUUID().toString().replace("-", "").substring(0, 16);
        synchronized (OfflineDownload.class) {
            JSONArray list = jobs(context);
            for (int i = 0; i < list.length(); i++) {
                JSONObject other = list.optJSONObject(i);
                if (other != null && (url.equals(other.optString("url")) ||
                        (!input.optString("page").isEmpty() && input.optString("page").equals(other.optString("page")))))
                    throw new AlreadyQueued();
            }
            if (list.length() >= MAX_JOBS) throw new IOException("В загрузках уже " + MAX_JOBS + " файлов. Удалите ненужные.");
            JSONObject job = new JSONObject().put("id", id).put("folder", "jobs/" + id).put("url", url).put("title", title)
                    .put("unmetered", unmetered).put("pause", false).put("bytes", 0).put("total", 0).put("error", "")
                    .put("restartRequired", false).put("key", UUID.randomUUID().toString()).put("created", System.currentTimeMillis());
            JSONObject item = input.optJSONObject("item");
            if (item != null) job.put("item", item).put("page", input.optString("page"));
            list.put(job);
            save(context, list);
        }
        try {
            enqueue(context, id, unmetered);
        } catch (Exception error) {
            update(context,id,job -> job.put("pause",true).put("error","Не удалось запланировать загрузку."));
            throw error;
        }
        return id;
    }

    private static JSONObject startBatch(Context context, JSONArray items) throws Exception {
        if (items.length()==0 || items.length()>MAX_JOBS) throw new IOException("Слишком большой список серий.");
        int added=0, existing=0;
        String error="";
        for (int i=0;i<items.length();i++) {
            try {
                start(context,items.getJSONObject(i));
                added++;
            } catch (AlreadyQueued duplicate) {
                existing++;
            } catch (Exception failure) {
                error=failure.getMessage()==null?"Часть серий не добавилась.":failure.getMessage();
                break;
            }
        }
        return new JSONObject().put("added",added).put("existing",existing).put("error",error);
    }

    static int cleanupDays(Context context) { return prefs(context).getInt("cleanupDays",0); }

    static void configureCleanup(Context context,int days) {
        prefs(context).edit().putInt("cleanupDays",days).apply();
        WorkManager manager=WorkManager.getInstance(context);
        if(days==0){
            manager.cancelUniqueWork(CLEANUP);
            return;
        }
        var request=new androidx.work.PeriodicWorkRequest.Builder(OfflineDownload.class,1,TimeUnit.DAYS)
                .setInputData(new Data.Builder().putBoolean("cleanup",true).build()).build();
        manager.enqueueUniquePeriodicWork(CLEANUP,androidx.work.ExistingPeriodicWorkPolicy.KEEP,request);
    }

    static void playing(android.net.Uri uri) { playing=uri; }
    static void stopped(android.net.Uri uri) { if(uri!=null && uri.equals(playing))playing=null; }

    static void markWatched(Context context,android.net.Uri uri,String page) {
        boolean local=uri!=null && (context.getPackageName()+".updates").equals(uri.getAuthority());
        if(!local && (page==null || page.isEmpty()))return;
        JSONArray list=jobs(context);
        for(int i=0;i<list.length();i++){
            JSONObject job=list.optJSONObject(i);
            if(job==null || job.optBoolean("deleting"))continue;
            if(local?uri.equals(videoUri(context,job)):page.equals(job.optString("page"))){
                try { update(context,job.optString("id"),row->row.put("watchedAt",System.currentTimeMillis())); }
                catch(IOException ignored){}
                return;
            }
        }
    }

    private Result cleanup(Context context) {
        int days=cleanupDays(context);
        if(days<=0)return Result.success();
        long cutoff=System.currentTimeMillis()-TimeUnit.DAYS.toMillis(days);
        JSONArray list=jobs(context);
        for(int i=0;i<list.length();i++){
            JSONObject job=list.optJSONObject(i);
            if(isStopped() || cleanupDays(context)!=days)break;
            if(job==null || job.optBoolean("deleting") || job.optLong("watchedAt")<=0 || job.optLong("watchedAt")>cutoff)continue;
            String id=job.optString("id");
            android.net.Uri uri=videoUri(context,id);
            if(uri==null || uri.equals(playing))continue;
            try{ deleteFilesAndJob(context,id,job); }
            catch(IOException error){return Result.retry();}
        }
        return Result.success();
    }

    private static File thumbnail(Context context,JSONObject job) {
        return new File(folder(context,job),"thumbnail.jpg");
    }

    static java.io.InputStream openThumbnail(Context context,String id) throws IOException {
        if(!id.matches("legacy|[a-f0-9]{16}"))throw new IOException("Unknown download");
        JSONObject job=find(jobs(context),id);
        if(job==null || job.optBoolean("deleting"))throw new IOException("Unknown download");
        return new java.io.FileInputStream(thumbnail(context,job));
    }

    private static boolean needsThumbnail(JSONObject job) {
        JSONObject item=job.optJSONObject("item");
        return (item==null || !item.optString("poster").startsWith("https://")) && !job.optBoolean("thumbnailFailed");
    }

    private static void captureThumbnail(Context context,String id,JSONObject job) {
        if(!needsThumbnail(job) || !video(context,job).isFile() || thumbnail(context,job).isFile())return;
        android.graphics.Bitmap frame=null;
        File target=thumbnail(context,job);
        android.util.AtomicFile output=new android.util.AtomicFile(target);
        java.io.FileOutputStream file=null;
        android.media.MediaMetadataRetriever reader=new android.media.MediaMetadataRetriever();
        try {
            reader.setDataSource(video(context,job).getPath());
            int option=android.media.MediaMetadataRetriever.OPTION_CLOSEST_SYNC;
            if(android.os.Build.VERSION.SDK_INT>=27)frame=reader.getScaledFrameAtTime(1_000_000,option,320,180);
            else frame=reader.getFrameAtTime(1_000_000,option);
            if(frame==null)throw new IOException("No video frame");
            android.graphics.Bitmap resized=frame;
            if(frame.getWidth()>320 || frame.getHeight()>180){
                float scale=Math.min(320f/frame.getWidth(),180f/frame.getHeight());
                resized=android.graphics.Bitmap.createScaledBitmap(frame,Math.max(1,Math.round(frame.getWidth()*scale)),
                        Math.max(1,Math.round(frame.getHeight()*scale)),true);
            }
            try {
                synchronized(OfflineDownload.class){
                    JSONObject current=find(jobs(context),id);
                    if(current==null || current.optBoolean("deleting") || !video(context,current).isFile())return;
                    file=output.startWrite();
                    if(!resized.compress(android.graphics.Bitmap.CompressFormat.JPEG,80,file))throw new IOException("Cannot encode video frame");
                    output.finishWrite(file);file=null;
                }
            } finally { if(resized!=frame)resized.recycle(); }
        } catch(IOException | RuntimeException error) {
            if(file!=null)output.failWrite(file);
            try { update(context,id,row->row.put("thumbnailFailed",true)); } catch(IOException ignored){}
        } finally {
            if(frame!=null)frame.recycle();
            try { reader.release(); } catch(IOException | RuntimeException ignored){}
        }
    }

    /** All jobs with their visible phase, newest first. */
    static JSONObject snapshot(Context context) throws Exception {
        JSONArray list = jobs(context), out = new JSONArray();
        boolean storageLow = list.length() > 0 && isStorageLow(context);
        for (int i = list.length() - 1; i >= 0; i--) {
            JSONObject job = list.optJSONObject(i);
            if (job == null) continue;
            String id = job.optString("id");
            boolean deleting = job.optBoolean("deleting");
            // Restore cleanup if the process died between saving the deletion flag and enqueueing it.
            if (deleting && activeWork(context,DELETE_PREFIX + id) == null) enqueueDelete(context,id);
            WorkInfo work = deleting ? null : active(context, id);
            File file = video(context, job);
            boolean ready = file.isFile();
            long size = ready ? file.length() : 0;
            JSONObject row = new JSONObject().put("id", id).put("phase", phase(job,work,ready,storageLow))
                    .put("title", job.optString("title"))
                    .put("bytes", size > 0 ? size : job.optLong("bytes")).put("total", size > 0 ? size : job.optLong("total"))
                    .put("error", job.optString("error")).put("unmetered", job.optBoolean("unmetered", true))
                    .put("created", job.optLong("created"));
            if (job.has("item")) row.put("item", job.optJSONObject("item")).put("page", job.optString("page"));
            if (ready && !deleting && needsThumbnail(job)) {
                if(thumbnail(context,job).isFile())row.put("thumbnail","/download-thumb/"+id);
                else {
                    row.put("thumbnailPending",true);
                    var capture=new OneTimeWorkRequest.Builder(OfflineDownload.class)
                            .setInputData(new Data.Builder().putString("id",id).putBoolean("thumbnail",true).build()).build();
                    WorkManager.getInstance(context).enqueueUniqueWork("offline-thumb:"+id,ExistingWorkPolicy.KEEP,capture);
                }
            }
            out.put(row);
        }
        return new JSONObject().put("jobs", out).put("free", context.getFilesDir().getUsableSpace());
    }

    private static String phase(JSONObject job, WorkInfo work, boolean ready, boolean storageLow) {
        if (job.optBoolean("deleting")) return "deleting";
        if (ready) return "ready";
        if (work != null) {
            if (job.optBoolean("pause")) return "pausing";
            if (work.getState() == WorkInfo.State.RUNNING) return "running";
            return storageLow ? "waitingStorage" : "waiting";
        }
        if (job.optBoolean("restartRequired")) return "restart";
        if (job.optBoolean("noSpace")) return "noSpace";
        return job.optString("error").isEmpty() ? "paused" : "error";
    }

    @SuppressWarnings("deprecation") // WorkManager uses the same protected storage signal.
    private static boolean isStorageLow(Context context) {
        return context.registerReceiver(null,new IntentFilter(Intent.ACTION_DEVICE_STORAGE_LOW)) != null;
    }

    private static void enqueue(Context context, String id, boolean unmetered) throws Exception {
        update(context, id, job -> job.put("pause", false).put("error", "").put("noSpace", false));
        OneTimeWorkRequest request = new OneTimeWorkRequest.Builder(OfflineDownload.class)
                .setInputData(new Data.Builder().putString("id", id).build())
                .setConstraints(new Constraints.Builder().setRequiredNetworkType(unmetered ? NetworkType.UNMETERED : NetworkType.CONNECTED)
                        .setRequiresStorageNotLow(true).build())
                .build();
        WorkManager.getInstance(context).enqueueUniqueWork(workName(id), ExistingWorkPolicy.KEEP, request)
                .getResult().get(5, TimeUnit.SECONDS);
    }

    static Intent settingsForNotifications(Context context) {
        NotificationManager notifications = context.getSystemService(NotificationManager.class);
        if (notifications != null && notifications.areNotificationsEnabled()) {
            ensureChannel(notifications);
            return new Intent(android.provider.Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                    .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,context.getPackageName())
                    .putExtra(android.provider.Settings.EXTRA_CHANNEL_ID,CHANNEL);
        }
        return new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE,context.getPackageName());
    }

    private static void ensureChannel(NotificationManager notifications) {
        notifications.createNotificationChannel(new NotificationChannel(CHANNEL,"Загрузки",NotificationManager.IMPORTANCE_DEFAULT));
    }

    private static PendingIntent control(Context context,String id,String action){
        Intent intent=new Intent(context,DownloadAction.class).setAction(action)
                .setData(new android.net.Uri.Builder().scheme("seans").authority("download").appendPath(id).build()).putExtra("id",id);
        return PendingIntent.getBroadcast(context,0,intent,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static void notifyTransfer(Context context,String id,JSONObject job,boolean paused){
        NotificationManager manager=context.getSystemService(NotificationManager.class);
        if(manager==null || !manager.areNotificationsEnabled())return;
        ensureChannel(manager);
        Notification.Builder builder=new Notification.Builder(context,CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_download).setOnlyAlertOnce(true)
                .setContentTitle(job.optString("title")).setContentText(paused?"Загрузка на паузе":"Идёт загрузка")
                .setContentIntent(PendingIntent.getActivity(context,0,new Intent(context,MainActivity.class).setAction(OPEN_DOWNLOADS),PendingIntent.FLAG_IMMUTABLE))
                .setOngoing(!paused)
                .addAction(0,paused?"Продолжить":"Пауза",control(context,id,paused?"resume":"pause"))
                .addAction(0,"Отмена",control(context,id,"delete"));
        try{manager.notify(id.hashCode(),builder.build());}catch(SecurityException ignored){}
    }

    private static void notifyReady(Context context, String id, String title) {
        NotificationManager notifications = context.getSystemService(NotificationManager.class);
        if (notifications == null || !notifications.areNotificationsEnabled()) return;
        ensureChannel(notifications);
        Intent downloads = new Intent(context,MainActivity.class).setAction(OPEN_DOWNLOADS);
        PendingIntent open = PendingIntent.getActivity(context, 0, downloads,
                PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification notification = new Notification.Builder(context, CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle("Скачано: " + title)
                .setContentText("Смотрите без интернета в разделе «Загрузки».")
                .setContentIntent(open).setAutoCancel(true).build();
        try { notifications.notify(id.hashCode(), notification); }
        catch (SecurityException ignored) { /* Notification permission can change after the check. */ }
    }

    @NonNull @Override public Result doWork() {
        Context context = getApplicationContext();
        if(getInputData().getBoolean("cleanup",false))return cleanup(context);
        String id = getInputData().getString("id");
        if (id == null) id = "legacy"; // A task queued by the single-slot version before the update.
        JSONObject job = find(jobs(context), id);
        if (isStopped() || job == null) return Result.success();
        String action=getInputData().getString("notificationAction");
        if(action!=null){
            if(job.optBoolean("deleting") || video(context,job).isFile())return Result.success();
            try{
                if("resume".equals(action) && job.optBoolean("pause") && active(context,id)!=null)return Result.retry();
                command(context,new JSONObject().put("action",action).put("id",id));
                return Result.success();
            }catch(Exception e){ErrorJournal.add(context,"download",e.getClass().getSimpleName());return Result.failure();}
        }
        if (getInputData().getBoolean("delete",false)) return finishDeletion(context,id,job);
        if (getInputData().getBoolean("thumbnail",false)) {
            if(!job.optBoolean("deleting")) captureThumbnail(context,id,job);
            return Result.success();
        }
        if (job.optBoolean("pause")) return Result.success();
        notifyTransfer(context,id,job,false);
        String jobId = id;
        try {
            HttpTransfer.Checkpoint result = new HttpDownloadFile(folder(context, job).toPath())
                    .run(URI.create(job.getString("url")), LIMIT, checkpoint -> {
                        if (isStopped()) return false;
                        JSONObject now = update(context, jobId, j -> j.put("bytes", checkpoint.bytes).put("total", checkpoint.total));
                        return now != null && !isStopped() && !now.optBoolean("pause");
                    },this::isStopped);
            JSONObject now = update(context, jobId, j -> j.put("bytes", result.bytes).put("total", result.total).put("error", ""));
            if (now != null && !isStopped() && result.bytes == result.total) notifyReady(context, jobId, now.optString("title"));
            return Result.success();
        } catch (HttpTransfer.RestartRequired e) {
            ErrorJournal.add(context,"download",e.getClass().getSimpleName());
            if (!isStopped()) try { update(context, jobId, j -> j.put("error", e.getMessage()).put("restartRequired", true)); } catch (IOException ignored) { }
            context.getSystemService(NotificationManager.class).cancel(jobId.hashCode());
            return Result.failure();
        } catch (HttpDownloadFile.Busy e) {
            return Result.retry();
        } catch (IOException | IllegalArgumentException | JSONException e) {
            if(!isStopped())ErrorJournal.add(context,"download",e.getClass().getSimpleName());
            boolean noSpace = hasNoSpace(e);
            if (!isStopped()) try {
                update(context,jobId,j -> j.put("noSpace",noSpace)
                        .put("error",noSpace ? "Недостаточно места для загрузки." : String.valueOf(e.getMessage())));
            } catch (IOException ignored) { }
            context.getSystemService(NotificationManager.class).cancel(jobId.hashCode());
            return Result.failure();
        }
    }

    private static boolean hasNoSpace(Throwable error) {
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            if (cause instanceof HttpTransfer.NoSpace || cause instanceof ErrnoException
                    && ((ErrnoException) cause).errno == OsConstants.ENOSPC) return true;
        }
        return false;
    }

    private Result finishDeletion(Context context, String id, JSONObject job) {
        try {
            deleteFilesAndJob(context,id,job);
            return Result.success();
        } catch (HttpDownloadFile.Busy busy) {
            return Result.retry();
        } catch (IOException error) {
            try { update(context,id,j -> j.put("deleting",false).put("error","Не удалось удалить файл: " + error.getMessage())); }
            catch (IOException ignored) { }
            return Result.failure();
        }
    }
}
