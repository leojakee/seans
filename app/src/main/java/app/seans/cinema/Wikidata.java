package app.seans.cinema;

import org.json.JSONArray;
import org.json.JSONObject;
import org.jsoup.Jsoup;
import java.net.URLEncoder;
import java.util.Locale;

/** English titles of films and series from Wikidata, a free reference that needs no key. */
final class Wikidata {
    private static final String API = "https://www.wikidata.org/w/api.php?format=json&";
    private static final String UA = "Seans/2.2 (Android; https://github.com/leojakee/seans)";

    private Wikidata() {}

    static String englishTitle(String title, String year, boolean series) throws Exception {
        JSONArray found = get("action=wbsearchentities&type=item&limit=12&language=ru&uselang=ru&search="
                + URLEncoder.encode(title, "UTF-8")).optJSONArray("search");
        if (found == null || found.length() == 0) return "";
        StringBuilder ids = new StringBuilder();
        for (int i = 0; i < found.length(); i++) {
            JSONObject row = found.optJSONObject(i);
            if (row == null || !title.equalsIgnoreCase(row.optString("label").trim())) continue;
            if (ids.length() > 0) ids.append('|');
            ids.append(row.optString("id"));
        }
        if (ids.length() == 0) return "";
        JSONObject entities = get("action=wbgetentities&props=labels%7Cdescriptions&languages=en%7Cru&ids="
                + URLEncoder.encode(ids.toString(), "UTF-8")).optJSONObject("entities");
        if (entities == null) return "";
        String best = "";
        int bestScore = 0;
        for (String id : ids.toString().split("\\|")) {
            JSONObject entity = entities.optJSONObject(id);
            if (entity == null) continue;
            String english = text(entity, "labels", "en");
            String about = (text(entity, "descriptions", "ru") + " " + text(entity, "descriptions", "en")).toLowerCase(Locale.ROOT);
            if (!TorrentGalaxy.latin(english)) continue;
            boolean seriesLike = about.matches(".*(сериал|television series|tv series|miniseries|web series|мини-сериал).*");
            boolean filmLike = !seriesLike && about.matches(".*(фильм|film|movie|мультфильм|animated).*");
            if (series ? !seriesLike : !filmLike) continue;
            int score = 1 + (year.matches("\\d{4}") && about.contains(year) ? 2 : 0);
            if (score > bestScore) { best = english; bestScore = score; }
        }
        return best;
    }

    private static String text(JSONObject entity, String field, String language) {
        JSONObject values = entity.optJSONObject(field);
        JSONObject value = values == null ? null : values.optJSONObject(language);
        return value == null ? "" : value.optString("value").trim();
    }

    private static JSONObject get(String query) throws Exception {
        return new JSONObject(Jsoup.connect(API + query).userAgent(UA).timeout(8000).ignoreContentType(true)
                .maxBodySize(1024 * 1024).execute().body());
    }
}
