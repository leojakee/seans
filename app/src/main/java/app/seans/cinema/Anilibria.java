package app.seans.cinema;

import org.json.JSONArray;
import org.json.JSONObject;
import org.jsoup.Jsoup;
import java.io.IOException;
import java.net.URLEncoder;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * «Аниме»: AniLibria (AniLiberty), a Russian voice-over team with an open API (anilibria.top/api/docs/v1).
 * Titles and episodes get the site's own page addresses, so history, favourites and «Досмотреть» keep working;
 * an episode plays its HLS streams (1080p, 720p, 480p) in «Сеанс Видео».
 */
final class Anilibria {
    static final String SITE = "https://anilibria.top";
    /** The API answers on both domains; the second one is the team's new name and takes over if the first is blocked. */
    private static final String[] API = {"https://anilibria.top/api/v1", "https://aniliberty.top/api/v1"};
    private static final String UA = "Seans/2.2 (Android; https://github.com/leojakee/seans)";
    private static final Pattern RELEASE = Pattern.compile("^https://(?:anilibria|aniliberty)\\.top/anime/releases/release/([a-z0-9-]{1,160})(?:/episodes)?/?$");
    private static final Pattern EPISODE = Pattern.compile("^https://(?:anilibria|aniliberty)\\.top/anime/video/episode/([0-9a-f-]{36})$");
    private static final java.util.Set<String> SORTS = new java.util.HashSet<>(java.util.Arrays.asList(
            "FRESH_AT_DESC", "RATING_DESC", "YEAR_DESC"));
    private static volatile int preferred;

    private Anilibria() {}

    static boolean supports(String page) {
        return RELEASE.matcher(page).matches() || EPISODE.matcher(page).matches();
    }

    /** args: sort (FRESH_AT_DESC, RATING_DESC, YEAR_DESC), page (from 1), query. Returns {items, next}. */
    static JSONObject list(JSONObject args) throws Exception {
        String query = args.optString("query").trim();
        JSONArray items = new JSONArray();
        if (!query.isEmpty()) {
            if (query.length() > 120) query = query.substring(0, 120);
            JSONArray found = new JSONArray(get("/app/search/releases?query=" + URLEncoder.encode(query, "UTF-8")));
            for (int i = 0; i < found.length(); i++) addItem(items, found.optJSONObject(i));
            return new JSONObject().put("items", items).put("next", 0);
        }
        String sort = args.optString("sort", "FRESH_AT_DESC");
        if (!SORTS.contains(sort)) sort = "FRESH_AT_DESC";
        int page = Math.max(1, Math.min(2000, args.optInt("page", 1)));
        JSONObject data = new JSONObject(get("/anime/catalog/releases?limit=24&page=" + page + "&f%5Bsorting%5D=" + sort));
        JSONArray rows = data.optJSONArray("data");
        if (rows != null) for (int i = 0; i < rows.length(); i++) addItem(items, rows.optJSONObject(i));
        JSONObject pages = data.optJSONObject("meta") == null ? null : data.optJSONObject("meta").optJSONObject("pagination");
        int total = pages == null ? page : pages.optInt("total_pages", page);
        return new JSONObject().put("items", items).put("next", page < total ? page + 1 : 0);
    }

    static JSONObject details(String page) throws Exception {
        Matcher episode = EPISODE.matcher(page);
        if (episode.matches()) {
            JSONObject current = new JSONObject(get("/anime/releases/episodes/" + episode.group(1)));
            JSONObject release = current.optJSONObject("release");
            if (release == null) throw new IOException("AniLibria не вернула серию");
            JSONObject result = release(release);
            String url = episodeUrl(current);
            JSONArray players = new JSONArray();
            for (String quality : new String[]{"1080", "720", "480"}) {
                String stream = Catalog.https(current.optString("hls_" + quality));
                if (!stream.isEmpty()) players.put(new JSONObject().put("label", "AniLibria · " + quality + "p").put("type", "direct").put("url", stream));
            }
            JSONArray episodes = result.getJSONArray("episodes");
            boolean next = false;
            for (int i = 0; i < episodes.length() - 1; i++)
                if (url.equals(episodes.getJSONObject(i).optString("url"))) next = true;
            String name = current.optString("name").trim();
            return result.put("page", url).put("activeEpisode", url).put("players", players).put("animeNext", next)
                    .put("title", result.optString("title") + " · Серия " + ordinal(current) + (name.isEmpty() || "null".equals(name) ? "" : " · " + name))
                    .put("opening", current.optJSONObject("opening"));
        }
        Matcher m = RELEASE.matcher(page);
        if (!m.matches()) throw new IOException("Это не страница AniLibria");
        return release(new JSONObject(get("/anime/releases/" + m.group(1))));
    }

    private static JSONObject release(JSONObject r) throws Exception {
        JSONObject name = r.optJSONObject("name");
        String title = name == null ? "" : name.optString("main");
        if (title.isEmpty()) throw new IOException("AniLibria не вернула карточку");
        JSONArray genres = new JSONArray();
        JSONArray rawGenres = r.optJSONArray("genres");
        StringBuilder genreText = new StringBuilder();
        JSONObject type = r.optJSONObject("type");
        if (type != null && !type.optString("description").isEmpty()) genreText.append(type.optString("description"));
        if (rawGenres != null) for (int i = 0; i < rawGenres.length(); i++) {
            String genre = rawGenres.optJSONObject(i) == null ? "" : rawGenres.optJSONObject(i).optString("name");
            if (genre.isEmpty()) continue;
            genres.put(genre);
            if (genreText.length() > 0) genreText.append(" · ");
            genreText.append(genre);
        }
        JSONArray episodes = new JSONArray();
        JSONArray raw = r.optJSONArray("episodes");
        if (raw != null) for (int i = 0; i < raw.length(); i++) {
            JSONObject e = raw.optJSONObject(i);
            if (e == null || e.optString("id").isEmpty()) continue;
            if (Catalog.https(e.optString("hls_720")).isEmpty() && Catalog.https(e.optString("hls_480")).isEmpty()
                    && Catalog.https(e.optString("hls_1080")).isEmpty()) continue;
            String episodeName = e.optString("name").trim();
            episodes.put(new JSONObject().put("url", episodeUrl(e)).put("label", "Серия " + ordinal(e)).put("season", "1")
                    .put("name", "null".equals(episodeName) ? "" : episodeName).put("duration", e.optInt("duration")));
        }
        String backdrop = "";
        JSONArray covers = r.optJSONArray("background_covers");
        if (covers != null && covers.optJSONObject(0) != null) backdrop = image(covers.optJSONObject(0).optString("preview"));
        String alias = r.optString("alias");
        JSONObject result = new JSONObject().put("title", title).put("page", SITE + "/anime/releases/release/" + alias + "/episodes")
                .put("description", r.optString("description").replace("\r", "").trim()).put("genres", genreText.toString())
                .put("backdrop", backdrop).put("year", r.optInt("year") > 0 ? String.valueOf(r.optInt("year")) : "")
                .put("english", name.optString("english")).put("players", new JSONArray()).put("seasons", new JSONArray())
                .put("episodes", episodes).put("item", item(r)).put("anime", true)
                .put("ongoing", r.optBoolean("is_ongoing")).put("episodesTotal", r.optInt("episodes_total"));
        JSONObject day = r.optJSONObject("publish_day");
        if (r.optBoolean("is_ongoing") && day != null) result.put("publishDay", day.optString("description"));
        JSONObject age = r.optJSONObject("age_rating");
        if (age != null) result.put("age", age.optString("label"));
        if (r.optBoolean("is_blocked_by_copyrights") || r.optBoolean("is_blocked_by_geo"))
            result.put("blocked", "AniLibria убрала серии этого тайтла по требованию правообладателя.");
        return result;
    }

    private static void addItem(JSONArray items, JSONObject r) throws Exception {
        if (r == null || r.optString("alias").isEmpty()) return;
        JSONObject item = item(r);
        if (!item.optString("title").isEmpty()) items.put(item);
    }

    private static JSONObject item(JSONObject r) throws Exception {
        JSONObject name = r.optJSONObject("name"), poster = r.optJSONObject("poster");
        JSONObject shikimori = r.optJSONObject("shikimori");
        double score = shikimori == null ? 0 : shikimori.optDouble("rating", 0);
        JSONObject type = r.optJSONObject("type");
        String genres = type == null ? "" : type.optString("description");
        JSONObject item = new JSONObject().put("url", SITE + "/anime/releases/release/" + r.optString("alias") + "/episodes")
                .put("title", name == null ? "" : name.optString("main"))
                .put("originalTitle", name == null ? "" : name.optString("english"))
                .put("poster", poster == null ? "" : image(poster.optString("src")))
                .put("year", r.optInt("year") > 0 ? String.valueOf(r.optInt("year")) : "")
                .put("genres", genres).put("kind", "Аниме")
                .put("score", score > 0 && score <= 10 ? String.format(Locale.ROOT, "%.1f", score) : "");
        int total = r.optInt("episodes_total");
        if (total > 0) item.put("episodesTotal", total);
        return item;
    }

    private static String episodeUrl(JSONObject e) {
        return SITE + "/anime/video/episode/" + e.optString("id");
    }

    private static String ordinal(JSONObject e) {
        double n = e.optDouble("ordinal", 0);
        if (n == Math.rint(n)) return String.valueOf((long) n);
        return String.format(Locale.ROOT, "%s", n);
    }

    private static String image(String path) {
        if (path == null || !path.startsWith("/storage/")) return "";
        return SITE + path;
    }

    private static String get(String path) throws Exception {
        IOException last = null;
        for (int attempt = 0; attempt < API.length; attempt++) {
            int index = (preferred + attempt) % API.length;
            try {
                String body = Jsoup.connect(API[index] + path).userAgent(UA).ignoreContentType(true).followRedirects(false)
                        .header("Accept", "application/json").timeout(12000).maxBodySize(4_000_000).execute().body();
                preferred = index;
                return body;
            } catch (org.jsoup.HttpStatusException e) {
                // A missing title is the same on both domains.
                if (e.getStatusCode() == 404) throw new IOException("AniLibria не нашла этот тайтл");
                last = e;
            } catch (IOException e) { last = e; }
        }
        throw last == null ? new IOException("AniLibria не отвечает") : last;
    }
}
