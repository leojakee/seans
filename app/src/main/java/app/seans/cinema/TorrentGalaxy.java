package app.seans.cinema;

import org.json.JSONArray;
import org.json.JSONObject;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import java.io.IOException;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Search on TorrentGalaxy. Its TV releases usually hold one episode per torrent, so releases of one uploader
 * whose titles differ only in the episode number are joined into one release with an episode list.
 */
final class TorrentGalaxy {
    static final String ROOT = "https://torrentgalaxy.net";
    static final String NAME = "TorrentGalaxy";
    private static final Pattern EPISODE = Pattern.compile("(?i)(?<![a-z0-9])S(\\d{1,2})[ ._-]?E(\\d{1,3})(?![0-9])(?:[ ._-]+Episode[ ._-]?\\d{1,3}(?![0-9]))?");
    private static final Pattern RANGE = Pattern.compile("(?i)(?<![a-z0-9])S\\d{1,2}[ ._-]?E\\d{1,3}[ ._]*-[ ._]*E?\\d{1,3}(?![0-9])");
    private static final Pattern YEAR = Pattern.compile("(?<![0-9])(19[0-9]{2}|20[0-9]{2})(?![0-9])");
    private static final Pattern SIZE = Pattern.compile("(?i)([0-9]+(?:[.,][0-9]+)?)\\s*([KMGT])i?B");

    private TorrentGalaxy() {}

    /** Releases for an English title; pages are fetched in parallel by the caller's executor. */
    static List<JSONObject> search(String title, String year, boolean series, int season) throws Exception {
        title = title.replace("&", " and ").replaceAll("\\s+", " ").trim();
        String query = URLEncoder.encode(title, "UTF-8");
        int pages = series ? 3 : 1;
        List<java.util.concurrent.Future<Document>> requests = new ArrayList<>();
        java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(pages);
        try {
            for (int page = 1; page <= pages; page++) {
                String link = ROOT + "/get-posts/?" + (page > 1 ? "page=" + page + "&" : "") + "keywords=" + query;
                requests.add(pool.submit(() -> fetch(link)));
            }
            List<JSONObject> rows = new ArrayList<>();
            Exception failure = null;
            for (int i = 0; i < requests.size(); i++) {
                try { rows.addAll(parse(requests.get(i).get(20, java.util.concurrent.TimeUnit.SECONDS))); }
                catch (Exception e) { if (i == 0) failure = e; }
            }
            if (failure != null && rows.isEmpty()) throw failure;
            return releases(rows, title, year, series, season);
        } finally {
            pool.shutdownNow();
        }
    }

    private static Document fetch(String link) throws IOException {
        Document doc = Jsoup.connect(link).userAgent(Catalog.UA).timeout(12000).maxBodySize(3 * 1024 * 1024).get();
        if (!Catalog.localLink(ROOT, doc.location())) throw new IOException("TorrentGalaxy сменил адрес");
        return doc;
    }

    /** Table rows of a search page: title, category, uploader, size, seeders and magnet. */
    static List<JSONObject> parse(Document doc) throws Exception {
        List<JSONObject> rows = new ArrayList<>();
        for (Element row : doc.select("div.tgxtablerow")) {
            Element link = row.selectFirst("a[href^=/post-detail/][title]");
            Element magnet = row.selectFirst("a[href^=magnet:]");
            if (link == null || magnet == null) continue;
            String title = link.attr("title").trim();
            String href = magnet.attr("href");
            if (title.isEmpty() || !PlaybackSources.validMagnet(href)) continue;
            Element category = row.selectFirst("a[href*=category:] small");
            Element uploader = row.selectFirst("span.username");
            Element size = row.selectFirst("span.badge-secondary[style*=border-radius]");
            Element seeds = row.selectFirst("span[title=Seeders/Leechers] font b");
            String sizeName = size == null ? "" : size.text().trim();
            rows.add(new JSONObject().put("title", title).put("magnet", href)
                    .put("category", category == null ? "" : category.text().trim())
                    .put("uploader", uploader == null ? "" : uploader.text().trim())
                    .put("size", sizeName).put("bytes", bytes(sizeName))
                    .put("seeds", seeds == null ? 0 : parseInt(seeds.text())));
        }
        return rows;
    }

    /** Keeps the releases of this title and joins single episodes of one uploader into a season. */
    static List<JSONObject> releases(List<JSONObject> rows, String title, String year, boolean series, int season) throws Exception {
        String wanted = words(title);
        Map<String, List<JSONObject>> groups = new LinkedHashMap<>();
        List<JSONObject> result = new ArrayList<>();
        java.util.Set<String> hashes = new java.util.HashSet<>();
        for (JSONObject row : rows) {
            String name = row.getString("title"), category = row.optString("category");
            if (!matchesTitle(words(name), wanted)) continue;
            if (series ? category.equalsIgnoreCase("Movies") : category.equalsIgnoreCase("TV")) continue;
            if (!yearFits(name, year, series)) continue;
            String hash = hash(row.getString("magnet"));
            if (hash == null || !hashes.add(hash)) continue;
            Matcher episode = EPISODE.matcher(name);
            if (series && !RANGE.matcher(name).find() && episode.find()) {
                int s = Integer.parseInt(episode.group(1)), e = Integer.parseInt(episode.group(2));
                if (season > 0 && s != season) continue;
                row.put("season", s).put("episode", e);
                String key = row.optString("uploader").toLowerCase(Locale.ROOT) + "\n" + s + "\n"
                        + words(name.substring(0, episode.start()) + " " + name.substring(episode.end()))
                                .replaceAll("\\b(?:final|finale|repack|proper|real)\\b", " ").replaceAll("\\s+", " ").trim();
                groups.computeIfAbsent(key, k -> new ArrayList<>()).add(row);
                continue;
            }
            if (series && season > 0) {
                Matcher packSeason = Pattern.compile("(?i)(?<![a-z0-9])S(\\d{1,2})(?![0-9])").matcher(name);
                if (packSeason.find() && Integer.parseInt(packSeason.group(1)) != season) continue;
            }
            result.add(release(row));
        }
        for (List<JSONObject> group : groups.values()) {
            if (group.size() == 1) { result.add(release(group.get(0))); continue; }
            result.add(season(group));
        }
        result.sort((a, b) -> Integer.compare(b.optInt("seeds"), a.optInt("seeds")));
        return result;
    }

    private static JSONObject release(JSONObject row) throws Exception {
        return new JSONObject().put("title", row.getString("title")).put("size", row.optString("size"))
                .put("bytes", row.optLong("bytes")).put("seeds", row.optInt("seeds"))
                .put("tracker", NAME).put("uploader", row.optString("uploader")).put("magnet", row.getString("magnet"));
    }

    /** One release per season of an uploader: the best seeded torrent of every episode. */
    private static JSONObject season(List<JSONObject> group) throws Exception {
        TreeMap<Integer, JSONObject> episodes = new TreeMap<>();
        for (JSONObject row : group) {
            JSONObject known = episodes.get(row.getInt("episode"));
            if (known == null || row.optInt("seeds") > known.optInt("seeds")) episodes.put(row.getInt("episode"), row);
        }
        JSONArray list = new JSONArray();
        long bytes = 0;
        int seeds = Integer.MAX_VALUE, s = group.get(0).getInt("season");
        for (JSONObject row : episodes.values()) {
            bytes += Math.max(0, row.optLong("bytes"));
            seeds = Math.min(seeds, row.optInt("seeds"));
            list.put(new JSONObject().put("season", s).put("episode", row.getInt("episode"))
                    .put("title", row.getString("title")).put("magnet", row.getString("magnet"))
                    .put("size", row.optString("size")).put("bytes", row.optLong("bytes")).put("seeds", row.optInt("seeds")));
        }
        JSONObject sample = episodes.firstEntry().getValue();
        String name = sample.getString("title");
        Matcher episode = EPISODE.matcher(name);
        if (episode.find()) {
            boolean contiguous = episodes.lastKey() - episodes.firstKey() + 1 == episodes.size();
            StringBuilder range = new StringBuilder(String.format(Locale.ROOT, "S%02dE%02d", s, episodes.firstKey()));
            if (contiguous) range.append(String.format(Locale.ROOT, "-E%02d", episodes.lastKey()));
            else for (int number : episodes.tailMap(episodes.firstKey(), false).keySet())
                range.append(String.format(Locale.ROOT, "+E%02d", number));
            name = (name.substring(0, episode.start()) + range + name.substring(episode.end())).replaceAll("\\s{2,}", " ").trim();
        }
        return new JSONObject().put("title", name).put("size", sizeName(bytes)).put("bytes", bytes)
                .put("seeds", seeds == Integer.MAX_VALUE ? 0 : seeds).put("tracker", NAME)
                .put("uploader", sample.optString("uploader")).put("magnet", sample.getString("magnet"))
                .put("episodes", list);
    }

    /** Lower-case latin words and digits: "Pride.and.Prejudice-2026" and "Pride and Prejudice 2026" are equal. */
    static String words(String text) {
        return text.toLowerCase(Locale.ROOT).replace("&", " and ").replaceAll("['’]", "")
                .replaceAll("[^\\p{L}\\p{N}]+", " ").trim();
    }

    /** The title is followed by a year, season, quality or nothing, so "Pride and Prejudice and Zombies" is left out. */
    static boolean matchesTitle(String name, String wanted) {
        if (wanted.isEmpty() || !(name + " ").startsWith(wanted + " ")) return false;
        String rest = name.substring(wanted.length()).trim();
        return rest.isEmpty() || rest.matches("(?:(?:19|20)\\d{2}|s\\d{1,2}(?:e\\d{1,3})?|season|complete|the complete|\\d{3,4}p|4k|uhd|us|uk|multi|extended|remastered|directors|web|bluray|hdtv)(?:\\s.*)?");
    }

    private static boolean yearFits(String name, String year, boolean series) {
        if (!year.matches("(?:19|20)[0-9]{2}")) return true;
        Matcher m = YEAR.matcher(name);
        if (!m.find()) return true;
        int found = Integer.parseInt(m.group(1)), wanted = Integer.parseInt(year);
        return series ? found >= wanted - 1 : Math.abs(found - wanted) <= 1;
    }

    private static String hash(String magnet) {
        Matcher m = Pattern.compile("(?i)urn:btih:([a-z0-9]+)").matcher(magnet);
        return m.find() ? m.group(1).toLowerCase(Locale.ROOT) : null;
    }

    private static int parseInt(String text) {
        try { return Integer.parseInt(text.replaceAll("[^0-9]", "")); } catch (NumberFormatException e) { return 0; }
    }

    static long bytes(String size) {
        Matcher m = SIZE.matcher(size);
        if (!m.find()) return 0;
        double value = Double.parseDouble(m.group(1).replace(',', '.'));
        int power = "KMGT".indexOf(m.group(2).toUpperCase(Locale.ROOT)) + 1;
        return (long) (value * Math.pow(1024, power));
    }

    static String sizeName(long bytes) {
        if (bytes <= 0) return "";
        String[] units = {"KB", "MB", "GB", "TB"};
        double value = bytes / 1024.0;
        int unit = 0;
        while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
        return String.format(Locale.ROOT, "%.1f %s", value, units[unit]);
    }

    /** "Гордость и предубеждение / Pride and Prejudice / 2026" → "Pride and Prejudice": the latin name JacRed rows carry. */
    static String englishTitle(JSONArray jacRed) {
        Map<String, Integer> votes = new LinkedHashMap<>();
        for (int i = 0; jacRed != null && i < jacRed.length(); i++) {
            JSONObject row = jacRed.optJSONObject(i);
            if (row == null) continue;
            String[] parts = row.optString("title").split("\\s*/\\s*");
            for (int p = 1; p < parts.length; p++) {
                String part = parts[p].replaceAll("\\s*[\\[(].*$", "").replaceAll("\\s+(?:S\\d{1,2}|Season|Сезон)\\b.*$", "").trim();
                if (part.length() < 2 || !part.matches("[A-Za-z0-9][A-Za-z0-9 .,:;!?'’&-]*") || part.matches("[0-9 -]+")) continue;
                votes.merge(part, 1, Integer::sum);
                break;
            }
        }
        String best = "";
        int count = 0;
        for (Map.Entry<String, Integer> vote : votes.entrySet()) if (vote.getValue() > count) { best = vote.getKey(); count = vote.getValue(); }
        return best;
    }

    static boolean latin(String text) {
        return text != null && text.matches(".*[A-Za-z].*") && !text.matches(".*[\\p{IsCyrillic}].*");
    }
}
