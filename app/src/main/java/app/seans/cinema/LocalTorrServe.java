package app.seans.cinema;

import android.content.Context;
import android.net.Uri;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Torrent playback inside the app. By default it goes through the built-in engine «Сеанс Торрент»
 * ({@link TorrentEngine}); in Settings it can be switched to a TorrServe app already running on this device.
 */
final class LocalTorrServe {
    private static final String PREFERENCES = "torrentEngine";
    private static Context app;

    /** Called once from MainActivity and PlayerActivity: the built-in engine keeps its cache in this app's folders. */
    static synchronized void init(Context context) { if (app == null) app = context.getApplicationContext(); }

    /** true when the user chose an external TorrServe instead of the built-in engine. */
    static boolean external() {
        Context context = app;
        return context != null && context.getSharedPreferences(PREFERENCES, 0).getBoolean("external", false);
    }

    static void setExternal(boolean external) {
        Context context = app;
        if (context != null) context.getSharedPreferences(PREFERENCES, 0).edit().putBoolean("external", external).apply();
    }

    private static TorrentEngine engine() throws IOException {
        Context context = app;
        if (context == null) throw new IOException("Торрент-движок ещё не готов.");
        File cache = context.getExternalCacheDir();
        if (cache == null || !(cache.isDirectory() || cache.mkdirs())) cache = context.getCacheDir();
        return TorrentEngine.get(new File(cache, "torrents"));
    }

    private static final String ROOT = "http://127.0.0.1:8090";
    private static final String BASE = ROOT + "/stream";
    /** TorrServer waits for torrent metadata up to a minute plus its disconnect timeout (30 s by default). */
    static final int METADATA_TIMEOUT = 100_000;
    private static final String VIDEO = "(?i).+\\.(mp4|mkv|webm|avi|mov|m4v|ts|m2ts|mpg|mpeg)$";

    /** TorrServe is not running or not listening on 127.0.0.1:8090. */
    static final class UnavailableException extends IOException {
        UnavailableException(Throwable cause) { super("TorrServe не запущен.", cause); }
    }

    /** TorrServe is running, but found no peers that could send the torrent's file list. */
    static final class NoPeersException extends IOException {
        NoPeersException() { super("Раздача не отвечает: не нашлось участников. Выберите другую раздачу."); }
    }

    /** A quick request that answers at once whenever the server is up, whatever the torrents do. */
    private static void ping() throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(ROOT + "/echo").openConnection();
        connection.setConnectTimeout(2000);
        connection.setReadTimeout(5000);
        connection.setInstanceFollowRedirects(false);
        try {
            connection.getResponseCode();
        } catch (IOException e) {
            throw new UnavailableException(e);
        } finally {
            connection.disconnect();
        }
    }

    /** waitMs: how long to wait for the torrent's file list; the automatic picker waits less per release. */
    static JSONObject files(String magnet, int waitMs) throws Exception {
        if (magnet.length() > 8192 || !magnet.startsWith("magnet:?")
                || !magnet.matches("(?is).*[:?&]xt=urn:btih:(?:[a-f0-9]{40}|[a-z2-7]{32})(?:&[^\\s]*)?$"))
            throw new IOException("Не удалось прочитать ссылку на раздачу.");
        if (!external()) return builtInFiles(magnet, waitMs);
        ping();
        String address = Uri.parse(BASE).buildUpon().appendQueryParameter("link", magnet)
                .appendQueryParameter("stat", "").build().toString();
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        connection.setConnectTimeout(2000);
        connection.setReadTimeout(Math.max(5000, Math.min(waitMs, METADATA_TIMEOUT)));
        connection.setInstanceFollowRedirects(false);
        try {
            int code = connection.getResponseCode();
            if (code == 500 && errorBody(connection).contains("timeout")) throw new NoPeersException();
            if (code != 200) throw new IOException("TorrServe не вернул список файлов (HTTP " + code + ").");
            try (InputStream input = connection.getInputStream()) {
                JSONObject torrent = new JSONObject(StreamIo.readUtf8(input, 2_000_000));
                String hash = torrent.optString("hash");
                if (!validHash(hash)) throw new IOException("TorrServe не подтвердил раздачу.");
                JSONArray files = new JSONArray();
                JSONArray entries = torrent.optJSONArray("file_stats");
                for (int i = 0; entries != null && i < entries.length(); i++) {
                    JSONObject entry = entries.optJSONObject(i);
                    if (entry == null) continue;
                    String path = entry.optString("path");
                    int index = entry.optInt("id", -1);
                    if (index < 0 || !path.matches(VIDEO)) continue;
                    files.put(new JSONObject().put("id", index).put("path", path).put("bytes", entry.optLong("length")));
                }
                return new JSONObject().put("hash", hash).put("files", files);
            }
        } catch (java.net.ConnectException e) {
            throw new UnavailableException(e);
        } catch (java.net.SocketTimeoutException e) {
            throw new NoPeersException();
        } finally {
            connection.disconnect();
        }
    }

    private static JSONObject builtInFiles(String magnet, int waitMs) throws Exception {
        TorrentEngine engine = engine();
        java.util.List<TorrentEngine.Entry> entries;
        try {
            entries = engine.files(magnet, Math.max(5000, Math.min(waitMs, METADATA_TIMEOUT)));
        } catch (TorrentEngine.NoPeersException e) {
            throw new NoPeersException();
        }
        JSONArray files = new JSONArray();
        for (TorrentEngine.Entry entry : entries)
            if (entry.path.matches(VIDEO))
                files.put(new JSONObject().put("id", entry.index).put("path", entry.path).put("bytes", entry.length));
        return new JSONObject().put("hash", engine.hashFor(magnet)).put("files", files);
    }

    private static String errorBody(HttpURLConnection connection) {
        try (InputStream error = connection.getErrorStream()) {
            return error == null ? "" : StreamIo.readUtf8(error, 4096);
        } catch (IOException e) {
            return "";
        }
    }

    static String stream(String hash, int index) {
        if (!validHash(hash) || index < 0) return "";
        if (!external()) {
            try {
                return engine().streamUrl(hash, index);
            } catch (IOException e) {
                return "";
            }
        }
        return Uri.parse(BASE).buildUpon().appendPath("video").appendQueryParameter("link", hash)
                .appendQueryParameter("index", Integer.toString(index)).appendQueryParameter("play", "").build().toString();
    }

    private static boolean validHash(String hash) {
        return hash.matches("(?i)[a-f0-9]{40}");
    }

    private LocalTorrServe() {}
}
