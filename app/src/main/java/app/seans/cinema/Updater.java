package app.seans.cinema;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Checks the GitHub releases of the app and installs a newer APK through the system installer. */
final class Updater {
    static final String REPO = "leojakee/seans";
    private static final String API = "https://api.github.com/repos/" + REPO + "/releases";
    private static final String RELEASE_DOWNLOAD = "https://github.com/" + REPO + "/releases/download/";
    private static final java.util.regex.Pattern VERSION = java.util.regex.Pattern.compile(
            "\\d{1,9}(?:\\.\\d{1,9}){1,2}(?:-beta(?:[.-]\\d{1,9})?)?");
    private static final String TORRSERVE_APK = "https://github.com/YouROK/TorrServe/releases/download/"
            + "MatriX.145.Client/TorrServe_MatriX.145.Client.apk";

    /** {current, latest, newer, url, notes, page} or {error}. */
    static JSONObject check(Activity activity, boolean beta) throws Exception {
        String current = activity.getPackageManager().getPackageInfo(activity.getPackageName(), 0).versionName;
        JSONArray releases=beta?new JSONArray(releasesJson(API+"?per_page=30")):
                new JSONArray().put(new JSONObject(releasesJson(API+"/latest")));
        JSONObject release=new JSONObject();
        String latest="", apk="";
        for(int i=0;i<releases.length();i++){
            JSONObject candidate=releases.optJSONObject(i);
            if(candidate==null || candidate.optBoolean("draft"))continue;
            String version=candidate.optString("tag_name").replaceFirst("^[vV]","");
            if(!VERSION.matcher(version).matches())continue;
            boolean prerelease=version.contains("-beta");
            if(prerelease!=candidate.optBoolean("prerelease") || (!beta && prerelease))continue;
            String url=releaseApk(candidate);
            if(url.isEmpty() || (!latest.isEmpty() && compare(version,latest)<=0))continue;
            release=candidate;latest=version;apk=url;
        }
        return new JSONObject().put("current",current).put("latest",latest)
                .put("newer",!latest.isEmpty() && compare(latest,current)>0)
                .put("beta",release.optBoolean("prerelease")).put("betaChannel",beta)
                .put("url",apk).put("notes",release.optString("body")).put("page",release.optString("html_url"));
    }

    private static String releasesJson(String endpoint) throws Exception {
        HttpURLConnection c = open(endpoint);
        c.setRequestProperty("Accept", "application/vnd.github+json");
        try {
            int code=c.getResponseCode();
            if (code == 404) throw new Exception("Выпусков пока нет, или репозиторий закрыт для приложения (приватный).");
            if (code != 200) throw new Exception("GitHub ответил HTTP " + code + ".");
            try (InputStream in=c.getInputStream()) { return new String(in.readAllBytes(),StandardCharsets.UTF_8); }
        } finally {
            c.disconnect();
        }
    }

    private static String releaseApk(JSONObject release) throws Exception {
        JSONArray assets = release.optJSONArray("assets");
        for (int i = 0; assets != null && i < assets.length(); i++) {
            JSONObject a = assets.getJSONObject(i);
            String url=a.optString("browser_download_url");
            if(a.optString("name").endsWith(".apk") && url.startsWith(RELEASE_DOWNLOAD))return url;
        }
        return "";
    }

    /** Downloads the APK into the app cache and hands it to the system installer. */
    static void install(Activity activity, String url) throws Exception {
        if (!url.startsWith(RELEASE_DOWNLOAD))
            throw new Exception("Ссылка на обновление не из репозитория приложения.");
        if (Build.VERSION.SDK_INT >= 26 && !activity.getPackageManager().canRequestPackageInstalls()) {
            activity.runOnUiThread(() -> activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + activity.getPackageName()))));
            throw new Exception("Разрешите «Сеансу» устанавливать приложения и нажмите «Обновить» ещё раз.");
        }
        File file = downloadApk(activity, url, "seans-update.apk");
        activity.runOnUiThread(() -> openInstaller(activity, file));
    }

    static File downloadTorrServe(Activity activity) throws Exception {
        return downloadApk(activity, TORRSERVE_APK, "torrserve-matrix.apk");
    }

    private static File downloadApk(Activity activity, String url, String filename) throws Exception {
        File dir = new File(activity.getCacheDir(), "updates");
        dir.mkdirs();
        File file = new File(dir, filename);
        HttpURLConnection c = open(url);
        try {
            int code = c.getResponseCode();
            if (code != 200) throw new Exception("Не удалось скачать APK: HTTP " + code + ".");
            try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(file)) { in.transferTo(out); }
            return file;
        } finally {
            c.disconnect();
        }
    }

    static void openInstaller(Activity activity, File file) {
        Uri uri = FileProvider.getUriForFile(activity, activity.getPackageName() + ".updates", file);
        Intent intent = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        activity.startActivity(intent);
    }

    private static HttpURLConnection open(String address) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(address).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(60000);
        c.setInstanceFollowRedirects(true);
        c.setRequestProperty("User-Agent", "Seans-Android-Updater");
        return c;
    }

    /** Compares dotted versions, with stable releases above beta releases of the same version. */
    static int compare(String a, String b) {
        String[] left=a.split("-",2), right=b.split("-",2);
        int core=compareNumbers(left[0].split("\\."),right[0].split("\\."));
        if(core!=0)return core;
        if(left.length!=right.length)return Integer.compare(right.length,left.length);
        return left.length==1?0:compareNumbers(left[1].split("[^0-9]+"),right[1].split("[^0-9]+"));
    }

    private static int compareNumbers(String[] x, String[] y) {
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int p = i < x.length && !x[i].isEmpty() ? Integer.parseInt(x[i]) : 0;
            int q = i < y.length && !y[i].isEmpty() ? Integer.parseInt(y[i]) : 0;
            if (p != q) return Integer.compare(p, q);
        }
        return 0;
    }
}
