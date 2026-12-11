package app.seans.cinema;

import android.content.Context;
import java.io.File;
import java.io.IOException;
import org.json.JSONArray;
import org.json.JSONObject;

/** Torrent playback inside the app through the built-in engine «Сеанс Торрент» ({@link TorrentEngine}). */
final class LocalTorrServe {
    /** The engine waits this long at most for a torrent's file list. */
    static final int METADATA_TIMEOUT = 100_000;
    private static final String VIDEO = "(?i).+\\.(mp4|mkv|webm|avi|mov|m4v|ts|m2ts|mpg|mpeg)$";
    private static Context app;

    /** The engine found no peers that could send the torrent's file list. */
    static final class NoPeersException extends IOException {
        NoPeersException() { super("Раздача не отвечает: не нашлось участников. Выберите другую раздачу."); }
    }

    /** Called from MainActivity and PlayerActivity: the engine keeps its cache in this app's folders. */
    static synchronized void init(Context context) { if (app == null) app = context.getApplicationContext(); }

    private static TorrentEngine engine() throws IOException {
        Context context = app;
        if (context == null) throw new IOException("Торрент-движок ещё не готов.");
        File cache = context.getExternalCacheDir();
        if (cache == null || !(cache.isDirectory() || cache.mkdirs())) cache = context.getCacheDir();
        return TorrentEngine.get(new File(cache, "torrents"));
    }

    /** waitMs: how long to wait for the torrent's file list; the automatic picker waits less per release. */
    static JSONObject files(String magnet, int waitMs) throws Exception {
        if (magnet.length() > 8192 || !magnet.startsWith("magnet:?")
                || !magnet.matches("(?is).*[:?&]xt=urn:btih:(?:[a-f0-9]{40}|[a-z2-7]{32})(?:&[^\\s]*)?$"))
            throw new IOException("Не удалось прочитать ссылку на раздачу.");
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

    static String stream(String hash, int index) {
        if (hash == null || !hash.matches("(?i)[a-f0-9]{40}") || index < 0) return "";
        try {
            return engine().streamUrl(hash, index);
        } catch (IOException e) {
            return "";
        }
    }

    private LocalTorrServe() {}
}
