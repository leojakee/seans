package app.seans.cinema;

import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.tv.TvContract;
import android.media.tv.TvContract.WatchNextPrograms;
import android.net.Uri;
import org.json.JSONObject;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Keeps the Android TV home-screen row "Play next" in step with unfinished titles. */
final class WatchNext {
    private static final ExecutorService WRITES = Executors.newSingleThreadExecutor();

    private WatchNext() {}

    static void update(Context context, JSONObject item, String page, String title, long position, long duration, boolean finished) {
        if (finished || position <= 0) {
            remove(context, page);
            return;
        }
        if (!context.getPackageManager().hasSystemFeature("android.software.leanback")) return;
        Context app = context.getApplicationContext();
        String itemJson = item.toString();
        WRITES.execute(() -> {
            try { write(app, new JSONObject(itemJson), page, title, position, duration); }
            catch (Exception ignored) { } // The launcher may not offer a Play next row; the app works without it.
        });
    }

    static void remove(Context context, String page) {
        if (!context.getPackageManager().hasSystemFeature("android.software.leanback")) return;
        Context app = context.getApplicationContext();
        WRITES.execute(() -> {
            try {
                SharedPreferences ids = app.getSharedPreferences("watch-next", 0);
                long id = ids.getLong(page, -1);
                if (id >= 0) {
                    app.getContentResolver().delete(TvContract.buildWatchNextProgramUri(id), null, null);
                    ids.edit().remove(page).apply();
                }
            } catch (Exception ignored) { }
        });
    }

    private static void write(Context context, JSONObject item, String page, String title, long position, long duration) {
        SharedPreferences ids = context.getSharedPreferences("watch-next", 0);
        long id = ids.getLong(page, -1);
        Intent open = new Intent(context, MainActivity.class).setAction(Intent.ACTION_VIEW)
                .putExtra("page", page).putExtra("item", item.toString());
        boolean series = "Сериал".equals(item.optString("kind"));
        ContentValues values = new ContentValues();
        values.put(WatchNextPrograms.COLUMN_TYPE, series ? WatchNextPrograms.TYPE_TV_EPISODE : WatchNextPrograms.TYPE_MOVIE);
        values.put(WatchNextPrograms.COLUMN_WATCH_NEXT_TYPE, WatchNextPrograms.WATCH_NEXT_TYPE_CONTINUE);
        values.put(WatchNextPrograms.COLUMN_LAST_ENGAGEMENT_TIME_UTC_MILLIS, System.currentTimeMillis());
        values.put(WatchNextPrograms.COLUMN_TITLE, item.optString("title", title));
        values.put(WatchNextPrograms.COLUMN_SHORT_DESCRIPTION, title);
        values.put(WatchNextPrograms.COLUMN_LAST_PLAYBACK_POSITION_MILLIS, (int) Math.min(Integer.MAX_VALUE, position));
        values.put(WatchNextPrograms.COLUMN_DURATION_MILLIS, (int) Math.min(Integer.MAX_VALUE, Math.max(duration, position)));
        values.put(WatchNextPrograms.COLUMN_INTERNAL_PROVIDER_ID, page);
        values.put(WatchNextPrograms.COLUMN_INTENT_URI, open.toUri(Intent.URI_INTENT_SCHEME));
        String poster = item.optString("poster");
        if (poster.startsWith("https://")) {
            values.put(WatchNextPrograms.COLUMN_POSTER_ART_URI, poster);
            values.put(WatchNextPrograms.COLUMN_POSTER_ART_ASPECT_RATIO, WatchNextPrograms.ASPECT_RATIO_2_3);
        }
        if (id >= 0 && context.getContentResolver().update(TvContract.buildWatchNextProgramUri(id), values, null, null) > 0) return;
        Uri created = context.getContentResolver().insert(WatchNextPrograms.CONTENT_URI, values);
        if (created != null) ids.edit().putLong(page, android.content.ContentUris.parseId(created)).apply();
    }
}
