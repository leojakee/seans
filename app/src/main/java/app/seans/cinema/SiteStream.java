package app.seans.cinema;

import android.content.Context;
import android.util.Base64;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Video from site players opened in «Сеанс Видео» instead of the site's own player. */
final class SiteStream {
    private SiteStream() {}
    private static final Pattern NAME=Pattern.compile("NAME=\"[a-z]{2,3}(\\d+)\"");
    private static final Pattern URI_ATTR=Pattern.compile("URI=\"([^\"]+)\"");

    static String hookScript(Context context) {
        try (java.io.InputStream in=context.getAssets().open("site-hook.js");
             java.util.Scanner scanner=new java.util.Scanner(in,"UTF-8")) {
            return scanner.useDelimiter("\\A").next();
        } catch (Exception e) { return ""; }
    }

    /** What the site player was about to play: address, type and subtitles for ExoPlayer. */
    static final class Found {
        final String url, mime; final JSONArray subtitles;
        Found(String url,String mime,JSONArray subtitles){this.url=url;this.mime=mime;this.subtitles=subtitles;}
    }

    /**
     * Collaps names its voice-overs only in the page («LostFilm», «Кубик в кубе»); the HLS playlist calls
     * them rus0, rus1… in the same order. The playlist is rewritten with the real names, and the tracks
     * the site hides («delete») are dropped. If the playlist cannot be read, its address is played as is.
     */
    static Found collaps(String json,java.util.Map<String,String> headers) throws Exception {
        JSONObject found=new JSONObject(json);
        String hls=https(found.optString("hls")), dash=https(found.optString("dash"));
        JSONArray subtitles=new JSONArray(), cc=found.optJSONArray("cc");
        if (cc!=null) for (int i=0;i<cc.length() && i<24;i++) {
            JSONObject row=cc.optJSONObject(i);
            String url=row==null?"":https(row.optString("url"));
            if (!url.isEmpty()) subtitles.put(new JSONObject().put("url",url).put("name",row.optString("name"))
                    .put("language",language(row.optString("name"))));
        }
        if (hls.isEmpty()) {
            if (dash.isEmpty()) throw new IOException("Сайт не отдал поток");
            return new Found(dash,androidx.media3.common.MimeTypes.APPLICATION_MPD,subtitles);
        }
        JSONArray names=found.optJSONArray("audio");
        if (names==null || names.length()==0) return new Found(hls,androidx.media3.common.MimeTypes.APPLICATION_M3U8,subtitles);
        try {
            org.jsoup.Connection request=org.jsoup.Jsoup.connect(hls).ignoreContentType(true).timeout(10000)
                    .maxBodySize(1024*1024).method(org.jsoup.Connection.Method.GET);
            for (java.util.Map.Entry<String,String> e:headers.entrySet()) request.header(e.getKey(),e.getValue());
            org.jsoup.Connection.Response response=request.execute();
            String playlist=rename(response.body(),response.url().toString(),names);
            if (playlist.isEmpty()) return new Found(hls,androidx.media3.common.MimeTypes.APPLICATION_M3U8,subtitles);
            String data="data:application/vnd.apple.mpegurl;base64,"+Base64.encodeToString(playlist.getBytes(StandardCharsets.UTF_8),Base64.NO_WRAP);
            return new Found(data,androidx.media3.common.MimeTypes.APPLICATION_M3U8,subtitles);
        } catch (Exception e) {
            return new Found(hls,androidx.media3.common.MimeTypes.APPLICATION_M3U8,subtitles);
        }
    }

    /** Package-visible for tests: the master playlist with voice-over names, every address absolute. */
    static String rename(String playlist,String base,JSONArray names) {
        if (!playlist.startsWith("#EXTM3U")) return "";
        URI root=URI.create(base);
        StringBuilder out=new StringBuilder();
        for (String line:playlist.split("\r?\n")) {
            if (line.startsWith("#EXT-X-MEDIA:") && line.contains("TYPE=AUDIO")) {
                Matcher m=NAME.matcher(line);
                if (m.find()) {
                    int index=Integer.parseInt(m.group(1));
                    String name=index<names.length()?names.optString(index).trim():"";
                    if ("delete".equalsIgnoreCase(name)) continue;
                    if (!name.isEmpty()) line=line.substring(0,m.start())+"NAME=\""+name.replace("\"","'")+"\""+line.substring(m.end());
                }
                Matcher u=URI_ATTR.matcher(line);
                if (u.find()) line=line.substring(0,u.start(1))+root.resolve(u.group(1))+line.substring(u.end(1));
            } else if (!line.isEmpty() && !line.startsWith("#")) {
                line=root.resolve(line.trim()).toString();
            }
            out.append(line).append('\n');
        }
        return out.toString();
    }

    private static String https(String url) {
        return url!=null && url.startsWith("https://") && url.length()<8192?url:"";
    }

    static String language(String name) {
        String n=name.toLowerCase(Locale.ROOT);
        if (n.startsWith("рус") || n.startsWith("rus")) return "ru";
        if (n.startsWith("eng") || n.startsWith("анг")) return "en";
        if (n.startsWith("укр") || n.startsWith("ukr")) return "uk";
        return "";
    }
}
