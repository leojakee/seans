package app.seans.cinema;

import org.json.JSONArray;
import org.json.JSONObject;
import org.jsoup.Jsoup;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.List;

/** An actor's films and series from Wikidata by the Russian name, so a tap on a cast member can search for them. */
final class ActorFilms {
    private static final String UA = "Seans/2.2 (Android; https://github.com/leojakee/seans)";
    private static final String SERIES = "wd:Q5398426, wd:Q1259759, wd:Q526877, wd:Q581714";

    private ActorFilms() {}

    static JSONObject lookup(String name) throws Exception {
        name = name.trim();
        if (name.length() < 2 || name.length() > 120 || name.matches(".*[\"\\\\\\n\\r].*")) return new JSONObject().put("items", new JSONArray());
        String query = "SELECT ?work ?ru (MIN(?date) AS ?first) (SAMPLE(?type) AS ?kind) WHERE {"
                + "{ ?actor rdfs:label \"" + name + "\"@ru } UNION { ?actor skos:altLabel \"" + name + "\"@ru }"
                + " ?work wdt:P161 ?actor . ?work rdfs:label ?ru FILTER(lang(?ru)=\"ru\")"
                + " OPTIONAL { ?work wdt:P577 ?date }"
                + " OPTIONAL { ?work wdt:P31 ?type FILTER(?type IN (" + SERIES + ")) }"
                + "} GROUP BY ?work ?ru LIMIT 300";
        String body = Jsoup.connect("https://query.wikidata.org/sparql?format=json&query=" + URLEncoder.encode(query, "UTF-8"))
                .userAgent(UA).header("Accept", "application/sparql-results+json").ignoreContentType(true)
                .followRedirects(false).timeout(15000).maxBodySize(2_000_000).execute().body();
        JSONArray rows = new JSONObject(body).getJSONObject("results").getJSONArray("bindings");
        List<JSONObject> items = new ArrayList<>();
        for (int i = 0; i < rows.length(); i++) {
            JSONObject row = rows.getJSONObject(i);
            // "Перси Джексон и Олимпийцы (сериал)": the bracket only tells Wikidata entries apart.
            String title = value(row, "ru").replaceAll("\\s*\\((?:фильм|сериал|телесериал|мини-сериал|мультфильм)[^)]*\\)$", "").trim();
            if (title.isEmpty()) continue;
            String first = value(row, "first");
            items.add(new JSONObject().put("title", title).put("year", first.matches("\\d{4}-.*") ? first.substring(0, 4) : "")
                    .put("kind", value(row, "kind").isEmpty() ? "Фильм" : "Сериал"));
        }
        items.sort((a, b) -> b.optString("year").compareTo(a.optString("year")));
        return new JSONObject().put("items", new JSONArray(items));
    }

    private static String value(JSONObject row, String key) {
        JSONObject cell = row.optJSONObject(key);
        return cell == null ? "" : cell.optString("value");
    }
}
