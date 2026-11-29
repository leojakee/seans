package app.seans.cinema;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.view.WindowInsetsController;
import android.view.WindowInsets;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import androidx.webkit.WebViewCompat;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private static final String BASE = "https://appassets.androidplatform.net/";
    private static final int TORRSERVE_INSTALL_PERMISSION = 46;
    private static final int MIN_WEBVIEW = 80;
    private static final Set<String> FILES = new java.util.HashSet<>(java.util.Arrays.asList("index.html","screen.css","material.js","sources.js","playback.js","search.js","feed.js","cinema.js"));
    private static final Set<String> TRAILER_HOSTS = new java.util.HashSet<>(java.util.Arrays.asList(
            "rutube.ru","www.rutube.ru","vk.com","vkvideo.ru","www.youtube.com","youtube.com","youtu.be"));
    private final ExecutorService network = Executors.newFixedThreadPool(8);
    private final ExecutorService details = Executors.newFixedThreadPool(2);
    private final ExecutorService offline = Executors.newSingleThreadExecutor();
    private WebView web;
    private boolean tvMode;
    private volatile String pendingLaunch;
    private int pendingImport;
    private static final int PICK_LOCAL_VIDEO=47;
    private void readLaunch(Intent intent) {
        if (intent == null) return;
        if (OfflineDownload.OPEN_DOWNLOADS.equals(intent.getAction())) {
            pendingLaunch = "{\"section\":\"downloads\"}";
            return;
        }
        if (intent.getStringExtra("page") == null || intent.getStringExtra("item") == null) return;
        try {
            pendingLaunch = new JSONObject().put("page", intent.getStringExtra("page"))
                    .put("item", new JSONObject(intent.getStringExtra("item"))).toString();
        } catch (Exception ignored) { pendingLaunch = null; }
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        readLaunch(intent);
        if (web != null && pendingLaunch != null) web.evaluateJavascript("window.openLaunch && openLaunch()", null);
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        readLaunch(getIntent());
        PackageInfo provider = WebViewCompat.getCurrentWebViewPackage(this);
        if (provider == null || webViewMajor(provider) < MIN_WEBVIEW) {
            showWebViewRecovery(provider);
            return;
        }
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(18,20,19));
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setTextZoom(100);
        String styleNonce=java.util.UUID.randomUUID().toString();
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                String uri = r.getUrl().toString();
                if (uri.startsWith(BASE)) {
                    String name = uri.substring(BASE.length());
                    if (FILES.contains(name)) try {
                        if("index.html".equals(name)){
                            try(java.util.Scanner reader=new java.util.Scanner(getAssets().open(name),"UTF-8")){
                                String html=reader.useDelimiter("\\A").next().replace("__STYLE_NONCE__",styleNonce);
                                return new WebResourceResponse("text/html","UTF-8",new ByteArrayInputStream(
                                        html.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
                            }
                        }
                        String type = name.endsWith(".js") ? "application/javascript" : name.endsWith(".css") ? "text/css" : "text/html";
                        return new WebResourceResponse(type, "UTF-8", getAssets().open(name));
                    } catch (IOException ignored) { }
                } else if (!r.isForMainFrame() && "https".equals(r.getUrl().getScheme())
                        && r.getRequestHeaders().getOrDefault("Accept","").contains("image/")) return null;
                return new WebResourceResponse("text/plain","UTF-8",new ByteArrayInputStream(new byte[0]));
            }
        });
        web.addJavascriptInterface(new Bridge(),"Cinema");
        FrameLayout surface = new FrameLayout(this);
        surface.setBackgroundColor(Color.rgb(18,20,19));
        surface.addView(web, new FrameLayout.LayoutParams(-1,-1));
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            // WebView lays HTML out across its viewport even when it has native padding.
            // Its parent must size the viewport to the unobstructed rectangle.
            surface.setOnApplyWindowInsetsListener((view,insets) -> {
                android.graphics.Insets safe = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe.left,safe.top,safe.right,safe.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(surface);
        surface.requestApplyInsets();
        web.loadUrl(BASE + "index.html");
    }

    private static int webViewMajor(PackageInfo provider) {
        if (provider.versionName == null) return Integer.MAX_VALUE;
        try { return Integer.parseInt(provider.versionName.split("\\.", 2)[0]); }
        catch (NumberFormatException ignored) { return Integer.MAX_VALUE; }
    }

    private void showWebViewRecovery(PackageInfo provider) {
        boolean tv = getPackageManager().hasSystemFeature("android.software.leanback");
        PlayerDesign design = new PlayerDesign(this,tv);
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER_VERTICAL);
        int inset = design.dp(tv ? 40 : 24);
        content.setPadding(inset,inset,inset,inset);

        TextView title = new TextView(this);
        title.setText(provider == null ? R.string.webview_missing_title : R.string.webview_old_title);
        title.setTextColor(PlayerDesign.TEXT);
        title.setTextSize(tv ? 30 : 26);
        content.addView(title);
        TextView help = new TextView(this);
        help.setText(provider == null
                ? getString(R.string.webview_missing_help)
                : getString(R.string.webview_old_help,MIN_WEBVIEW,webViewMajor(provider)));
        help.setTextColor(PlayerDesign.MUTED);
        help.setTextSize(tv ? 19 : 15);
        help.setPadding(0,design.dp(10),0,design.dp(16));
        content.addView(help);

        View action = design.action(R.drawable.player_external,
                getString(provider == null ? R.string.webview_app_settings : R.string.webview_update),true,true);
        action.setOnClickListener(view -> {
            if (provider == null || !openProviderStore(provider.packageName)) openApplicationSettings();
        });
        content.addView(action,new LinearLayout.LayoutParams(-2,-2));
        ScrollView page = new ScrollView(this);
        page.setFillViewport(true);
        page.setBackgroundColor(PlayerDesign.BACKGROUND);
        page.addView(content);
        setContentView(page);
        if (tv) action.requestFocus();
    }

    private boolean openProviderStore(String packageName) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("market://details?id=" + packageName)));
            return true;
        } catch (ActivityNotFoundException noMarket) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://play.google.com/store/apps/details?id=" + packageName)));
                return true;
            } catch (ActivityNotFoundException noBrowser) { return false; }
        }
    }

    private void openApplicationSettings() {
        try { startActivity(new Intent(Settings.ACTION_APPLICATION_SETTINGS)); }
        catch (ActivityNotFoundException noSettings) {
            android.widget.Toast.makeText(this,R.string.webview_settings_unavailable,android.widget.Toast.LENGTH_LONG).show();
        }
    }
    final class Bridge {
        @JavascriptInterface public void downloadNotificationSettings() {
            runOnUiThread(() -> openSettings(OfflineDownload.settingsForNotifications(MainActivity.this)));
        }
        @JavascriptInterface public void downloadStorageSettings() {
            runOnUiThread(() -> openSettings(new Intent(Settings.ACTION_INTERNAL_STORAGE_SETTINGS)));
        }
        @JavascriptInterface public boolean isTelevision() {
            return getPackageManager().hasSystemFeature("android.software.leanback");
        }
        @JavascriptInterface public void layout(boolean tv) {
            runOnUiThread(() -> {
                tvMode = tv;
                if (android.os.Build.VERSION.SDK_INT >= 30) {
                    WindowInsetsController controller = getWindow().getInsetsController();
                    if (controller != null) {
                        if (tv) {
                            controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                            controller.hide(WindowInsets.Type.systemBars());
                        } else {
                            controller.show(WindowInsets.Type.systemBars());
                        }
                    }
                    getWindow().getDecorView().requestApplyInsets();
                } else {
                    getWindow().getDecorView().setSystemUiVisibility(tv ? 5894 : 0);
                }
                setRequestedOrientation(tv ? android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
            });
        }
        @JavascriptInterface public String mirror() { return getPreferences(0).getString("mirror",Catalog.DEFAULT); }
        @JavascriptInterface public String history() { return History.all(MainActivity.this).toString(); }
        @JavascriptInterface public void forgetViewing(String page) { History.forget(MainActivity.this,page); }
        @JavascriptInterface public void clearHistory() { History.clear(MainActivity.this); }
        @JavascriptInterface public void setProfile(String id) {
            String safe = id == null || !id.matches("[a-z0-9-]{1,24}") ? "main" : id;
            getSharedPreferences("settings",0).edit().putString("profile",safe).commit();
        }
        @JavascriptInterface public void syncFavorites(String json) { EpisodeAlerts.syncFavorites(MainActivity.this,json); }
        @JavascriptInterface public boolean episodeAlerts() { return EpisodeAlerts.enabled(MainActivity.this); }
        @JavascriptInterface public boolean betaUpdates() { return getPreferences(0).getBoolean("betaUpdates",false); }
        @JavascriptInterface public void setBetaUpdates(boolean enabled) {
            getPreferences(0).edit().putBoolean("betaUpdates",enabled).apply();
        }
        @JavascriptInterface public void setEpisodeAlerts(boolean on) {
            EpisodeAlerts.setEnabled(MainActivity.this,on);
            if (on && android.os.Build.VERSION.SDK_INT >= 33
                    && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED)
                runOnUiThread(() -> requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 44));
        }
        /** Favourites as a file to keep or move to another device (share sheet). */
        @JavascriptInterface public void shareText(String title,String text) {
            runOnUiThread(() -> {
                Intent send = new Intent(Intent.ACTION_SEND).setType("application/json").putExtra(Intent.EXTRA_TEXT,text).putExtra(Intent.EXTRA_SUBJECT,title);
                try { startActivity(Intent.createChooser(send,title)); } catch (android.content.ActivityNotFoundException ignored) { }
            });
        }
        @JavascriptInterface public void pickImport(int token) {
            runOnUiThread(() -> {
                pendingImport=token;
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try { startActivityForResult(pick,45); } catch (android.content.ActivityNotFoundException e) {
                    web.evaluateJavascript("window.finishFileImport && finishFileImport("+token+",'', 'На устройстве нет выбора файлов. Вставьте текст вручную.')",null);
                }
            });
        }
        @JavascriptInterface public void pickLocalVideo() {
            runOnUiThread(MainActivity.this::chooseLocalVideo);
        }
        @JavascriptInterface public void resumeLocalVideo(String raw,String title) {
            details.execute(()->{
                Uri uri=Uri.parse(raw);
                boolean ownDownload = (getPackageName() + ".updates").equals(uri.getAuthority());
                boolean readable = "content".equals(uri.getScheme()) && (ownDownload
                        ? OfflineDownload.isOwnVideo(MainActivity.this,uri) : canReadSavedVideo(uri));
                runOnUiThread(()->{
                    if(isFinishing() || isDestroyed())return;
                    if(readable)openLocalVideo(uri,title);
                    else showLocalVideoRecovery(ownDownload);
                });
            });
        }
        /** A title opened from the Android TV "Play next" row, handed to the page once. */
        @JavascriptInterface public String takeLaunch() {
            String value = pendingLaunch; pendingLaunch = null; return value == null ? "" : value;
        }
        @JavascriptInterface public boolean canVoiceSearch() {
            return new Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH).resolveActivity(getPackageManager()) != null;
        }
        @JavascriptInterface public void voiceSearch() {
            runOnUiThread(() -> {
                Intent i = new Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                        .putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL, android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                        .putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE, "ru-RU")
                        .putExtra(android.speech.RecognizerIntent.EXTRA_PROMPT, "Скажите название фильма или сериала");
                try { startActivityForResult(i, 43); } catch (android.content.ActivityNotFoundException ignored) { }
            });
        }
        @JavascriptInterface public boolean maximumQuality() { return VideoQuality.maximum(MainActivity.this); }
        @JavascriptInterface public void setMaximumQuality(boolean value) {
            VideoQuality.preferences(MainActivity.this).edit().putBoolean(VideoQuality.MAXIMUM,value).apply();
        }
        @JavascriptInterface public int savedQuality(String season) {
            return VideoQuality.preferences(MainActivity.this).getInt(VideoQuality.seasonKey(season),VideoQuality.ASK);
        }
        @JavascriptInterface public void forgetQuality(String season) {
            VideoQuality.preferences(MainActivity.this).edit().remove(VideoQuality.seasonKey(season)).apply();
        }
        @JavascriptInterface public void setMirror(String raw) {
            String origin = Catalog.origin(raw);
            getPreferences(0).edit().putString("mirror",origin).apply();
        }
        @JavascriptInterface public boolean metadataEnabled() {
            return !getPreferences(0).getString("poiskkinoKey","").isEmpty();
        }
        @JavascriptInterface public boolean tmdbEnabled() { return !getString(R.string.catalog_url).isEmpty(); }
        @JavascriptInterface public void setMetadataKey(String key) {
            if (key.isEmpty() || key.matches("[A-Za-z0-9_-]{8,256}"))
                getPreferences(0).edit().putString("poiskkinoKey",key).apply();
        }
        @JavascriptInterface public void openTrailer(String url) {
            Uri uri=Uri.parse(url);
            String host=uri.getHost();
            if (!"https".equals(uri.getScheme()) || uri.getUserInfo()!=null || host==null ||
                    !TRAILER_HOSTS.contains(host)) return;
            runOnUiThread(()->{
                try { startActivity(new Intent(Intent.ACTION_VIEW,uri).addCategory(Intent.CATEGORY_BROWSABLE)); }
                catch (ActivityNotFoundException e) {
                    android.widget.Toast.makeText(MainActivity.this,"Нет приложения для открытия трейлера",android.widget.Toast.LENGTH_SHORT).show();
                }
            });
        }
        @JavascriptInterface public void request(int id,String method,String data) {
            ExecutorService executor = method.equals("offlineDownload") ? offline
                    : method.equals("detail") || method.equals("kinopoisk") ? details : network;
            executor.execute(() -> {
                JSONObject result = null;
                String error = "";
                try {
                    JSONObject a = new JSONObject(data);
                    if (method.equals("detail")) result = Catalog.details(a.getString("url"));
                    else if (method.equals("kinopoisk")) result = Rukino.lookup(a.getString("path"));
                    else if (method.equals("tmdbNew") || method.equals("tmdbTitle")) {
                        String base=getString(R.string.catalog_url);
                        String type=a.optString("type"), movieId=a.optString("id");
                        if (base.isEmpty()) throw new IllegalStateException("Каталог TMDB не подключён.");
                        if (method.equals("tmdbTitle") && !(("movie".equals(type) || "tv".equals(type)) && movieId.matches("[1-9][0-9]{0,8}")))
                            throw new IllegalArgumentException("Неверный ID фильма.");
                        String path=method.equals("tmdbNew")?"/new":"/title/"+type+"/"+movieId;
                        result=new JSONObject(org.jsoup.Jsoup.connect(base+"/v1"+path).ignoreContentType(true)
                                .followRedirects(false).timeout(10000).maxBodySize(500_000).execute().body());
                    }
                    else if (method.equals("metadata")) {
                        String key=getPreferences(0).getString("poiskkinoKey","");
                        int movieId=a.getInt("id");
                        if (key.isEmpty() || movieId<=0) result=new JSONObject();
                        else {
                            org.jsoup.Connection.Response response=org.jsoup.Jsoup.connect("https://api.poiskkino.dev/v1.5/movie/"+movieId)
                                    .header("X-API-KEY",key).ignoreContentType(true).ignoreHttpErrors(true).followRedirects(false)
                                    .timeout(8000).maxBodySize(1_000_000).execute();
                            result=response.statusCode()==200?new JSONObject(response.body()):new JSONObject();
                        }
                    }
                    else if (method.equals("collaps")) result = PlaybackSources.collaps(a);
                    else if (method.equals("vibix")) result = PlaybackSources.vibix(a);
                    else if (method.equals("torrents")) result = PlaybackSources.torrents(a);
                    else if (method.equals("torrentFiles")) result = LocalTorrServe.files(a.getString("magnet"));
                    else if (method.equals("update")) result = Updater.check(MainActivity.this,a.optBoolean("beta"));
                    else if (method.equals("offlineDownload")) {
                        if ("play".equals(a.optString("action"))) {
                            Uri uri = OfflineDownload.videoUri(MainActivity.this, a.optString("id"));
                            if (uri == null) throw new IOException("Видео ещё не скачано.");
                            String title = OfflineDownload.title(MainActivity.this, a.optString("id"));
                            runOnUiThread(() -> { if (!isDestroyed()) openLocalVideo(uri, title); });
                        }
                        result = OfflineDownload.command(MainActivity.this, a);
                    }
                    else if (method.equals("releaseHistory")) result = Updater.history(MainActivity.this,a.getInt("page"));
                    else if (method.equals("saveRelease")) { Updater.saveRelease(MainActivity.this,a.getString("url")); result = new JSONObject().put("ok",true); }
                    else if (method.equals("install")) { Updater.install(MainActivity.this,a.getString("url")); result = new JSONObject().put("ok",true); }
                    else result = Catalog.list(a.optString("mirror",mirror()),a.optString("page"),a.optString("query"));
                } catch (Exception e) {
                    if (e instanceof org.jsoup.HttpStatusException)
                        error = "Сайт ответил HTTP " + ((org.jsoup.HttpStatusException)e).getStatusCode() + ". Попробуйте другое зеркало.";
                    else if (e instanceof javax.net.ssl.SSLException)
                        error = "Android не смог подтвердить сертификат зеркала. Выберите другой HTTPS-адрес.";
                    else if (e instanceof java.net.UnknownHostException || e instanceof java.net.SocketTimeoutException)
                        error = "Не удалось связаться с зеркалом. Проверьте сеть или выберите другой адрес.";
                    else error = e.getMessage() != null ? e.getMessage() : "Не удалось загрузить страницу";
                }
                String js = "window.reply(" + id + "," + JSONObject.quote(error) + "," + (result == null ? "null" : JSONObject.quote(result.toString())) + ")";
                runOnUiThread(() -> { if (!isDestroyed()) web.evaluateJavascript(js,null); });
            });
        }
        @JavascriptInterface public void play(String item,String detail,int selected,boolean external) {
            runOnUiThread(() -> {
                Intent i = new Intent(MainActivity.this,PlayerActivity.class);
                i.putExtra("tv",tvMode).putExtra("item",item).putExtra("detail",detail).putExtra("selected",selected).putExtra("external",external);
                startActivityForResult(i,42);
            });
        }
        @JavascriptInterface public void openTorrent(String magnet) { launchTorrent(magnet, true); }
        @JavascriptInterface public void openDefaultTorrent(String magnet) { launchTorrent(magnet, false); }
        private void launchTorrent(String magnet, boolean chooser) {
            if (!PlaybackSources.validMagnet(magnet)) return;
            runOnUiThread(() -> {
                Intent target = new Intent(Intent.ACTION_VIEW,android.net.Uri.parse(magnet));
                try {
                    if (target.resolveActivity(getPackageManager()) != null) {
                        startActivity(chooser ? Intent.createChooser(target,"Открыть раздачу") : target);
                        return;
                    }
                } catch (android.content.ActivityNotFoundException ignored) { }
                new AlertDialog.Builder(MainActivity.this).setTitle("Нужен торрент-клиент")
                        .setMessage("Установите TorrServe MatriX для просмотра раздач.")
                        .setPositiveButton("Скачать TorrServe",(dialog,which)->downloadTorrServe())
                        .setNegativeButton("Назад",null).show();
            });
        }
    }
    private File torrServeApk;
    private void downloadTorrServe() {
        AlertDialog progress=new AlertDialog.Builder(this).setTitle("TorrServe MatriX")
                .setMessage("Скачиваю APK…").setCancelable(false).show();
        network.execute(()->{
            try {
                File file=Updater.downloadTorrServe(this);
                runOnUiThread(()->{
                    if(isFinishing() || isDestroyed())return;
                    progress.dismiss();
                    torrServeApk=file;
                    installTorrServe();
                });
            } catch (Exception e) {
                runOnUiThread(()->{
                    if(isFinishing() || isDestroyed())return;
                    progress.dismiss();
                    new AlertDialog.Builder(this).setTitle("Не удалось скачать TorrServe")
                            .setMessage(e.getMessage())
                            .setPositiveButton("Повторить",(dialog,which)->downloadTorrServe())
                            .setNegativeButton("Назад",null).show();
                });
            }
        });
    }
    private void installTorrServe() {
        try {
            if(getPackageManager().canRequestPackageInstalls())Updater.openInstaller(this,torrServeApk);
            else startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:"+getPackageName())),TORRSERVE_INSTALL_PERMISSION);
        } catch (ActivityNotFoundException e) {
            new AlertDialog.Builder(this).setTitle("Не удалось открыть установщик")
                    .setPositiveButton("Закрыть",null).show();
        }
    }
    private void localVideoError(String message) {
        android.widget.Toast.makeText(this,message,android.widget.Toast.LENGTH_LONG).show();
    }
    private void openSettings(Intent intent) {
        try { startActivity(intent); }
        catch (ActivityNotFoundException unavailable) { openApplicationSettings(); }
    }
    private void chooseLocalVideo() {
        if (getPackageManager().hasSystemFeature("android.software.leanback") && android.os.Build.VERSION.SDK_INT >= 33) {
            Intent media = new Intent(MediaStore.ACTION_PICK_IMAGES).setType("video/*").putExtra(Intent.EXTRA_LOCAL_ONLY,true);
            try {
                startActivityForResult(media,PICK_LOCAL_VIDEO);
                return;
            } catch (ActivityNotFoundException ignored) { /* Use the document picker on this device. */ }
        }
        Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("video/*");
        try { startActivityForResult(pick,PICK_LOCAL_VIDEO); }
        catch (ActivityNotFoundException e) { localVideoError("На устройстве нет выбора видеофайлов."); }
    }

    private boolean canReadSavedVideo(Uri uri) {
        boolean granted = getContentResolver().getPersistedUriPermissions().stream()
                .anyMatch(permission -> permission.isReadPermission() && uri.equals(permission.getUri()));
        if (!granted) return false;
        try (android.content.res.AssetFileDescriptor file = getContentResolver().openAssetFileDescriptor(uri,"r")) {
            return file != null;
        } catch (IOException | SecurityException e) { return false; }
    }

    private void showLocalVideoRecovery(boolean ownDownload) {
        PlayerDesign.Panel dialog = new PlayerDesign(this,tvMode).beginDialog("Видео недоступно");
        dialog.note(ownDownload ? "Файл больше не доступен в скачанном." : "Доступ к файлу утрачен. Выберите видео ещё раз.");
        dialog.addAction(ownDownload ? R.drawable.player_download : R.drawable.player_folder,
                ownDownload ? "К загрузкам" : "Выбрать файл",true,()->{
                    dialog.dismiss();
                    if (ownDownload) {
                        if (web != null) web.evaluateJavascript("openSection('downloads')",null);
                    } else chooseLocalVideo();
                });
        dialog.show();
    }

    private void openLocalVideo(Uri uri,String title) {
        if(!"content".equals(uri.getScheme())){localVideoError("Выберите видеофайл с устройства.");return;}
        try {
            JSONObject item=new JSONObject().put("url",uri.toString()).put("title",title).put("kind","Видео");
            JSONObject source=new JSONObject().put("url",uri.toString()).put("type","local").put("label","Файл на устройстве");
            JSONObject detail=new JSONObject().put("page",uri.toString()).put("title",title)
                    .put("players",new org.json.JSONArray().put(source));
            Intent intent=new Intent(this,PlayerActivity.class).setData(uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.putExtra("tv",tvMode).putExtra("item",item.toString()).putExtra("detail",detail.toString())
                    .putExtra("local",true);
            startActivityForResult(intent,42);
        } catch (org.json.JSONException | SecurityException e) {
            localVideoError("Не удалось открыть файл.");
        }
    }
    @Override protected void onActivityResult(int requestCode,int resultCode,Intent data) {
        super.onActivityResult(requestCode,resultCode,data);
        if (web == null) return;
        if(requestCode==PICK_LOCAL_VIDEO){
            if(resultCode!=RESULT_OK || data==null || data.getData()==null)return;
            Uri uri=data.getData();
            if(!"content".equals(uri.getScheme())){localVideoError("Выберите видеофайл с устройства.");return;}
            try { getContentResolver().takePersistableUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION); }
            catch (SecurityException ignored) { /* The picker can give a temporary grant only. */ }
            details.execute(()->{
                String title="Видео с устройства";
                String[] columns={android.provider.OpenableColumns.DISPLAY_NAME};
                try(android.database.Cursor row=getContentResolver().query(uri,columns,null,null,null)){
                    if(row!=null && row.moveToFirst() && !row.isNull(0)) title=row.getString(0);
                }catch(RuntimeException ignored){}
                String displayName=title;
                runOnUiThread(()->{if(!isFinishing() && !isDestroyed())openLocalVideo(uri,displayName);});
            });
            return;
        }
        if(requestCode==TORRSERVE_INSTALL_PERMISSION){
            if(torrServeApk!=null && getPackageManager().canRequestPackageInstalls())installTorrServe();
            return;
        }
        if (requestCode==42 && resultCode==RESULT_OK && data!=null && data.getBooleanExtra("torrentFiles",false))
            web.evaluateJavascript("window.reopenTorrentFiles && reopenTorrentFiles()",null);
        else if (requestCode==42 && resultCode==RESULT_OK && data!=null && data.getBooleanExtra("otherSites",false))
            web.evaluateJavascript("window.otherSites && otherSites("+data.getBooleanExtra("external",false)+")",null);
        else if (requestCode==43 && resultCode==RESULT_OK && data!=null) {
            java.util.ArrayList<String> heard = data.getStringArrayListExtra(android.speech.RecognizerIntent.EXTRA_RESULTS);
            if (heard != null && !heard.isEmpty())
                web.evaluateJavascript("window.voiceResult && voiceResult(" + JSONObject.quote(heard.get(0)) + ")", null);
        }
        else if (requestCode==45 && resultCode==RESULT_OK && data!=null && data.getData()!=null) {
            Uri uri = data.getData();
            int token = pendingImport;
            network.execute(()->{
                String text = "", error = "";
                try (java.io.InputStream in = getContentResolver().openInputStream(uri)) {
                    if (in==null) throw new IOException("Файл недоступен.");
                    text=StreamIo.readUtf8(in,2_000_000);
                } catch (StreamIo.LimitExceededException e) {
                    error="Файл избранного слишком большой. Максимум 2 МБ.";
                } catch (IOException | SecurityException e) {
                    error="Не удалось прочитать файл избранного.";
                }
                String script="window.finishFileImport && finishFileImport("+token+","+JSONObject.quote(text)+","+JSONObject.quote(error)+")";
                runOnUiThread(()->{if(!isDestroyed())web.evaluateJavascript(script,null);});
            });
        }
        else if (requestCode==42 && resultCode==RESULT_OK && data!=null && data.getBooleanExtra("nextTorrentEpisode",false))
            web.evaluateJavascript("window.playNextTorrentEpisode && playNextTorrentEpisode()",null);
        else if (requestCode==42 && resultCode==RESULT_OK && data!=null && data.getBooleanExtra("nextEpisode",false))
            web.evaluateJavascript("window.playNextEpisode && playNextEpisode()",null);
    }
    @Override public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript("typeof back==='function' && back()", value -> { if (!"true".equals(value)) super.onBackPressed(); });
    }
    @Override protected void onResume() {
        super.onResume();
        if (web != null) {
            web.evaluateJavascript("window.refreshHistory && refreshHistory()",null);
        } else {
            PackageInfo provider = WebViewCompat.getCurrentWebViewPackage(this);
            if (provider != null && webViewMajor(provider) >= MIN_WEBVIEW) recreate();
        }
    }
    @Override protected void onDestroy() {
        network.shutdownNow();
        details.shutdownNow();
        offline.shutdownNow();
        if (web != null) {
            web.removeJavascriptInterface("Cinema");
            web.destroy();
        }
        super.onDestroy();
    }
}
