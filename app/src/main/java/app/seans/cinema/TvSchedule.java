package app.seans.cinema;

import org.json.JSONArray;
import org.json.JSONObject;
import org.jsoup.Jsoup;
import java.net.URLEncoder;
import java.util.Locale;

/** Episode air dates from TVmaze, a free schedule that needs no key and knows shows by their English names. */
final class TvSchedule {
    private static final String API = "https://api.tvmaze.com";
    private static final String UA = "Seans/2.2 (Android; https://github.com/leojakee/seans)";

    private TvSchedule() {}

    /** args: title (Russian), english (may be empty), year. Returns {name, status, episodes:[{season,episode,name,airdate}]} or {}. */
    static JSONObject lookup(JSONObject args) throws Exception {
        String title = args.optString("title").trim(), year = args.optString("year").trim();
        String english = args.optString("english").trim();
        if (!TorrentGalaxy.latin(english)) english = TorrentGalaxy.latin(title) ? title : "";
        if (english.isEmpty()) try { english = Wikidata.englishTitle(title, year, true); } catch (Exception ignored) { }
        if (english.isEmpty()) english = title;
        if (english.isEmpty() || english.length() > 200) return new JSONObject();
        JSONArray found = new JSONArray(get("/search/shows?q=" + URLEncoder.encode(english, "UTF-8")));
        JSONObject show = null;
        for (int i = 0; i < found.length() && show == null; i++) {
            JSONObject row = found.optJSONObject(i);
            JSONObject candidate = row == null ? null : row.optJSONObject("show");
            if (candidate == null) continue;
            String premiered = candidate.optString("premiered");
            boolean sameName = english.toLowerCase(Locale.ROOT).equals(candidate.optString("name").toLowerCase(Locale.ROOT));
            boolean sameYear = year.matches("\\d{4}") && premiered.matches("\\d{4}-.*")
                    && Math.abs(Integer.parseInt(premiered.substring(0, 4)) - Integer.parseInt(year)) <= 1;
            if (sameName && (sameYear || !year.matches("\\d{4}") || premiered.isEmpty())) show = candidate;
        }
        if (show == null) return new JSONObject();
        JSONArray raw = new JSONArray(get("/shows/" + show.getInt("id") + "/episodes"));
        JSONArray episodes = new JSONArray();
        for (int i = 0; i < raw.length(); i++) {
            JSONObject row = raw.optJSONObject(i);
            if (row == null || row.isNull("number") || !row.optString("airdate").matches("\\d{4}-\\d{2}-\\d{2}")) continue;
            episodes.put(new JSONObject().put("season", row.optInt("season")).put("episode", row.optInt("number"))
                    .put("name", row.optString("name")).put("airdate", row.optString("airdate")));
        }
        return new JSONObject().put("name", show.optString("name")).put("status", show.optString("status")).put("episodes", episodes);
    }

    private static String get(String path) throws Exception {
        return Jsoup.connect(API + path).userAgent(UA).ignoreContentType(true).followRedirects(false)
                .timeout(10000).maxBodySize(2_000_000).execute().body();
    }
}
