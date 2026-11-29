package app.seans.cinema;

import android.net.Uri;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONArray;
import org.json.JSONObject;

/** Client for a TorrServe instance already running on this device. */
final class LocalTorrServe {
    private static final String BASE = "http://127.0.0.1:8090/stream";
    private static final String VIDEO = "(?i).+\\.(mp4|mkv|webm|avi|mov|m4v|ts|m2ts|mpg|mpeg)$";

    static JSONObject files(String magnet) throws Exception {
        if (magnet.length() > 8192 || !magnet.startsWith("magnet:?")
                || !magnet.matches("(?is).*[:?&]xt=urn:btih:(?:[a-f0-9]{40}|[a-z2-7]{32})(?:&[^\\s]*)?$"))
            throw new IOException("Не удалось прочитать ссылку на раздачу.");
        String address = Uri.parse(BASE).buildUpon().appendQueryParameter("link", magnet)
                .appendQueryParameter("stat", "").build().toString();
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        connection.setConnectTimeout(1500);
        connection.setReadTimeout(20000);
        connection.setInstanceFollowRedirects(false);
        try {
            int code = connection.getResponseCode();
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
            throw new IOException("Локальный TorrServe не запущен. Запустите сервер и повторите.");
        } catch (java.net.SocketTimeoutException e) {
            throw new IOException("TorrServe не успел получить файлы раздачи. Повторите попытку.");
        } finally {
            connection.disconnect();
        }
    }

    static String stream(String hash, int index) {
        if (!validHash(hash) || index < 0) return "";
        return Uri.parse(BASE).buildUpon().appendPath("video").appendQueryParameter("link", hash)
                .appendQueryParameter("index", Integer.toString(index)).appendQueryParameter("play", "").build().toString();
    }

    private static boolean validHash(String hash) {
        return hash.matches("(?i)[a-f0-9]{40}");
    }

    private LocalTorrServe() {}
}
