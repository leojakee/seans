package app.seans.cinema;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.TrackSelectionParameters;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.PlayerView;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.ByteArrayInputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;

public class PlayerActivity extends Activity {
    private final Handler ui = new Handler(Looper.getMainLooper());
    private FrameLayout screen;
    private LinearLayout tools;
    private LinearLayout actions;
    private View backTool, sourceTool;
    private PlayerDesign design;
    private boolean tv, showToolLabels;
    private TextView status;
    private WebView browser;
    private ExoPlayer player;
    private PlayerView playerView;
    private View episodePrompt;
    private Runnable nextEpisodeTick;
    private VideoQuality quality;
    private WebQuality webQuality;
    private JSONObject item, detail;
    private JSONArray sources;
    private int selected, generation;
    private boolean local;
    private boolean external, started, completed, resumePlay, foreground, chooserOpened;
    private boolean webPlaybackActivated, collapsPlayback, vibixStarted, webFailed;
    private final Runnable hideWebTools = () -> {
        if (browser!=null && tools!=null && !webFailed) {
            if (tools.hasFocus()) browser.requestFocus();
            tools.setVisibility(View.GONE);
        }
    };
    private ImageView cursor;
    private String stream = "", mime = "";
    private Map<String,String> headers = new HashMap<>();
    private boolean resumeChosen;
    private long seek;
    private final Runnable save = new Runnable() {
        public void run() { record(); if (player != null) ui.postDelayed(this,5000); }
    };
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        local=getIntent().getBooleanExtra("local",false);
        if(local)OfflineDownload.playing(getIntent().getData());
        tv=getIntent().getBooleanExtra("tv",false);
        design=new PlayerDesign(this,tv);
        if (tv) setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().getDecorView().setSystemUiVisibility(5894);
        try {
            item = new JSONObject(getIntent().getStringExtra("item"));
            detail = new JSONObject(getIntent().getStringExtra("detail"));
            quality = new VideoQuality(this,detail,design);
            sources = detail.getJSONArray("players");
            selected = state == null ? getIntent().getIntExtra("selected",0) : state.getInt("source");
            external = getIntent().getBooleanExtra("external",false);
            seek = History.position(this,detail.getString("page"));
        } catch (Exception e) { finish(); return; }
        screen = new FrameLayout(this);
        screen.setBackgroundColor(PlayerDesign.BACKGROUND);
        setContentView(screen);
        if(seek>0 && state==null && !"channel".equals(item.optString("kind"))){
            PlayerDesign.Panel choice=design.beginDialog("Продолжить просмотр?");
            String time=android.text.format.DateUtils.formatElapsedTime(seek/1000);
            choice.options(Arrays.asList("Продолжить с "+time,"С начала"),0,index->{
                resumeChosen=true;choice.dismiss();
                if(index==1){
                    seek=0;
                    History.save(this,item,detail.optString("page"),detail.optString("title"),0,0,false);
                }
                resolve();
            });
            choice.setOnDismissListener(d->{if(!resumeChosen)finish();});
            choice.show();
        }else resolve();
    }
    private int dp(int value) { return Math.round(getResources().getDisplayMetrics().density * value); }
    private void toolbar(boolean showStatus) {
        int width=getResources().getConfiguration().screenWidthDp;
        boolean wide=tv || getResources().getConfiguration().smallestScreenWidthDp>=600;
        showToolLabels=tv && width>=920;
        tools = new LinearLayout(this);
        tools.setOrientation(wide ? LinearLayout.HORIZONTAL : LinearLayout.VERTICAL);
        tools.setGravity(Gravity.CENTER_VERTICAL);
        int inset=dp(tv ? 40 : wide ? 24 : 16);
        tools.setPadding(inset,dp(tv ? 12 : 8),inset,dp(tv ? 12 : 8));
        tools.setBackgroundColor(PlayerDesign.SURFACE);
        actions=new LinearLayout(this);
        actions.setGravity(Gravity.CENTER_VERTICAL | (wide ? Gravity.END : Gravity.CENTER_HORIZONTAL));
        backTool=design.action(R.drawable.player_back,"Назад",false,false);
        backTool.setOnClickListener(v -> finish());
        // Phone: back and title on the first line, the tools under them, read left to right.
        LinearLayout heading=new LinearLayout(this);
        heading.setGravity(Gravity.CENTER_VERTICAL);
        if(wide)tools.addView(backTool);else heading.addView(backTool);
        status=new TextView(this);
        status.setTextColor(PlayerDesign.TEXT);
        status.setTextSize(tv ? 19 : 15);
        status.setSingleLine();
        status.setEllipsize(TextUtils.TruncateAt.END);
        if(wide){
            status.setPadding(dp(12),0,dp(12),0);
            tools.addView(status,new LinearLayout.LayoutParams(0,-2,1));
            tools.addView(actions);
        }else{
            status.setPadding(dp(12),0,0,0);
            heading.addView(status,new LinearLayout.LayoutParams(0,-2,1));
            tools.addView(heading,new LinearLayout.LayoutParams(-1,-2));
            actions.setGravity(Gravity.CENTER_VERTICAL | Gravity.START);
            actions.setPadding(0,dp(6),0,0);
            HorizontalScrollView scroll=new HorizontalScrollView(this);
            scroll.setFillViewport(true);
            scroll.setHorizontalScrollBarEnabled(false);
            scroll.addView(actions);
            tools.addView(scroll,new LinearLayout.LayoutParams(-1,-2));
        }
        boolean torrent=detail.optBoolean("torrentPicker");
        sourceTool=addTool(torrent ? R.drawable.player_folder : R.drawable.player_source,torrent ? "Раздача" : "Источник");
        sourceTool.setOnClickListener(v -> chooseSource());
        if(local)sourceTool.setVisibility(View.GONE);
        screen.addView(tools,new FrameLayout.LayoutParams(-1,-2,Gravity.TOP));
        status.setText(showStatus ? "Открываю плеер…" : detail.optString("title"));
    }
    private View addTool(int icon, String label) {
        View button=design.action(icon,label,showToolLabels,false);
        LinearLayout.LayoutParams layout=new LinearLayout.LayoutParams(-2,-2);
        layout.setMarginStart(dp(tv ? 6 : 4));
        int end=actions.indexOfChild(sourceTool);
        actions.addView(button,end,layout);
        return button;
    }
    private void focusToolbar() {
        (sourceTool.getVisibility()==View.VISIBLE ? sourceTool : backTool).requestFocus();
    }
    private void chooseSource() {
        if (detail.optBoolean("torrentPicker")) {
            setResult(RESULT_OK, new Intent().putExtra("torrentFiles",true));
            finish();
            return;
        }
        if(detail.optBoolean("seriesChoice")) { otherSources(); return; }
        String[] labels = new String[sources.length()];
        for (int i=0;i<labels.length;i++) labels[i] = sources.optJSONObject(i).optString("label");
        PlayerDesign.Panel dialog=design.beginDialog("Источник видео");
        dialog.options(Arrays.asList(labels),selected,which -> {
            dialog.dismiss();
            selected=which;
            resolve();
        });
        dialog.addAction(R.drawable.player_source,"Другие сайты",false,()->{
            dialog.dismiss();
            otherSources();
        });
        dialog.show();
    }
    private void otherSources() {
        setResult(RESULT_OK,new Intent().putExtra("otherSites",true).putExtra("external",external));
        finish();
    }
    private String trackSeries() {
        return "Сериал".equals(item.optString("kind"))?item.optString("url"):"";
    }
    private String sourcePage() {
        return detail.optString("sourcePage",detail.optString("page"));
    }
    private void showWebTools() {
        if(browser==null || tools==null)return;
        tools.setVisibility(View.VISIBLE);
        ui.removeCallbacks(hideWebTools);
        if(!webFailed)ui.postDelayed(hideWebTools,4500);
    }
    @SuppressLint("SetJavaScriptEnabled")
    private void resolve() {
        quality.close();
        releasePlayer(); destroyBrowser(); screen.removeAllViews();
        stream=""; chooserOpened=false; completed=false; started=false; webPlaybackActivated=false; vibixStarted=false; webFailed=false;
        final int attempt=++generation;
        JSONObject source=sources.optJSONObject(selected);
        if (source==null) { finish(); return; }
        if(local){
            Uri uri=getIntent().getData();
            if(uri==null || !"content".equals(uri.getScheme())){finish();return;}
            accept(attempt,uri.toString(),"",new HashMap<>());
            return;
        }
        if ("torrentLocal".equals(source.optString("type"))) {
            String streamUrl = LocalTorrServe.stream(source.optString("hash"), source.optInt("index", -1));
            toolbar(true);
            if (streamUrl.isEmpty()) { status.setText("Файл раздачи недоступен"); return; }
            accept(attempt, streamUrl, "", new HashMap<>());
            return;
        }
        String url=Catalog.https(source.optString("url"));
        if (url.isEmpty()) { toolbar(true); status.setText("Источник недоступен"); return; }
        if ("direct".equals(source.optString("type"))) {
            Map<String,String> requestHeaders=new HashMap<>();
            requestHeaders.put("Referer",sourcePage().split("#",2)[0]);
            toolbar(true); accept(attempt,url,mediaType(Uri.parse(url)),requestHeaders); return;
        }
        if ("kinonox".equals(source.optString("type")) || "kinonoxWeb".equals(source.optString("type"))) {
            toolbar(true);
            new Thread(()->{
                try {
                    String frame=ExtraCatalog.kinonoxFrame(url);
                    if ("kinonoxWeb".equals(source.optString("type")) && !PlaybackSources.isVibixFrame(frame))
                        throw new java.io.IOException("Источник изменился");
                    ui.post(()->{
                        if (attempt!=generation || isFinishing() || isDestroyed()) return;
                        screen.removeAllViews(); openWebPlayer(attempt,source,frame);
                    });
                } catch (Exception e) {
                    ui.post(()->{if (attempt==generation && !isDestroyed()) status.setText("Плеер недоступен. Выберите другой источник.");});
                }
            }).start();
            return;
        }
        openWebPlayer(attempt,source,url);
    }
    @SuppressLint("SetJavaScriptEnabled")
    private void openWebPlayer(int attempt,JSONObject source,String url) {
        boolean widgetMenu="widgetMenu".equals(source.optString("type"));
        boolean website=widgetMenu || "site".equals(source.optString("type")) || "kinonoxWeb".equals(source.optString("type"));
        boolean collaps="Collaps".equals(source.optString("label"));
        String trackSeries=trackSeries();
        browser=new WebView(this);
        browser.setBackgroundColor(Color.BLACK);
        browser.getSettings().setJavaScriptEnabled(true);
        browser.getSettings().setDomStorageEnabled(true);
        browser.getSettings().setAllowFileAccess(false);
        browser.getSettings().setAllowContentAccess(false);
        browser.getSettings().setMediaPlaybackRequiresUserGesture(false);
        browser.getSettings().setSupportMultipleWindows(false);
        browser.setWebChromeClient(new WebChromeClient());
        final String ua=browser.getSettings().getUserAgentString();
        browser.setWebViewClient(new WebViewClient() {
            private void failed(WebResourceRequest r) {
                if(attempt!=generation || browser==null || !r.isForMainFrame())return;
                if(detail.optBoolean("reusedSource") && !isFinishing()){ otherSources(); return; }
                webFailed=true;showWebTools();status.setText("Плеер недоступен. Выберите другой источник.");
            }
            @Override public void onPageFinished(WebView view,String url){
                if(collaps && attempt==generation && view==browser)AudioMenu.restoreWeb(PlayerActivity.this,view,trackSeries);
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, android.webkit.WebResourceError e){failed(r);}
            @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse response){failed(r);}
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (r.isForMainFrame() && "Zona".equals(source.optString("label")) && Catalog.localLink(WebCatalog.ZONA,r.getUrl().toString())) return false;
                return r.isForMainFrame() || !"https".equals(r.getUrl().getScheme()) || advertising(r.getUrl());
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                Uri u=r.getUrl();
                if (!"https".equals(u.getScheme()) || advertising(u))
                    return new WebResourceResponse("text/plain","UTF-8",new ByteArrayInputStream(new byte[0]));
                String type=mediaType(u);
                if (!website && !type.isEmpty() && !MimeTypes.VIDEO_MP4.equals(type) && "GET".equals(r.getMethod())) {
                    Map<String,String> h=new HashMap<>();
                    h.put("User-Agent",ua);
                    for (Map.Entry<String,String> e:r.getRequestHeaders().entrySet())
                        if (e.getKey().equalsIgnoreCase("Referer") || e.getKey().equalsIgnoreCase("Origin")) h.put(e.getKey(),e.getValue());
                    ui.post(()->accept(attempt,u.toString(),type,h));
                }
                return null;
            }
        });
        toolbar(true);
        if (website && tv) {
            // Keep the site's own controls below the app toolbar on TV.
            LinearLayout webLayout=new LinearLayout(this);
            webLayout.setOrientation(LinearLayout.VERTICAL);
            screen.removeView(tools);
            webLayout.addView(tools,new LinearLayout.LayoutParams(-1,-2));
            webLayout.addView(browser,new LinearLayout.LayoutParams(-1,0,1));
            screen.addView(webLayout,new FrameLayout.LayoutParams(-1,-1));
        } else {
            screen.addView(browser,0,new FrameLayout.LayoutParams(-1,-1));
        }
        showWebTools();
        if (website) {
            status.setText("Плеер сайта · "+source.optString("label"));
            if(detail.optBoolean("seriesChoice"))History.opened(this,item,detail.optString("page"),detail.optString("title"));
            String label=source.optString("label");
            if("Collaps".equals(label)){
                View audio=addTool(R.drawable.player_voice,"Озвучка");
                audio.setOnClickListener(v->AudioMenu.collaps(this,browser,design,trackSeries));
            }else if(tv){
                View pointer=addTool(R.drawable.player_pointer,"Курсор");
                pointer.setOnClickListener(v->enableCursor());
            }
            if (tv && ("Collaps".equals(label) || "Vibix".equals(label))) {
                collapsPlayback="Collaps".equals(label);
                View playback=addTool(R.drawable.player_play,collapsPlayback ? "Пуск / пауза" : "Запустить видео");
                playback.setFocusableInTouchMode(true);
                playback.setOnClickListener(v->{
                    if (collapsPlayback) togglePageVideo();
                    else { browser.requestFocus(); tapPlayerCenter(); vibixStarted=true; }
                    webPlaybackActivated=true;
                    showWebTools();
                });
                webPlaybackActivated=true;
                playback.requestFocus();
            } else browser.requestFocus();
            if((widgetMenu || "Collaps".equals(label)) && quality.beforePlayback()){
                webQuality=new WebQuality(this,screen,quality,design,this::otherSources);
                webQuality.install(browser,widgetMenu);webQuality.setResumed(foreground);
            }
            if(!widgetMenu){browser.loadUrl(url);return;}
        }
        String attr=TextUtils.htmlEncode(url);
        String content;
        if (widgetMenu || "widget".equals(source.optString("type"))) {
            String season = source.has("season") ? " season=\""+escape(source,"season")+"\"" : "";
            String episode = source.has("episode") ? " episode=\""+escape(source,"episode")+"\"" : "";
            String tv = getIntent().getBooleanExtra("tv",false) ? " tv-mode=\"true\"" : "";
            content="<script defer src=\""+attr+"\"></script><video-player data-title-id=\""+escape(source,"titleId")+
                    "\" data-publisher-id=\""+escape(source,"publisher")+"\" data-aggregator=\""+escape(source,"aggregator")+
                    "\" is-show-banner=\"false\""+season+episode+tv+"></video-player>";
        } else {
            content="<iframe sandbox=\"allow-scripts allow-same-origin allow-forms allow-presentation\" allow=\"autoplay; fullscreen\" src=\""+attr+"\"></iframe>";
        }
        browser.loadDataWithBaseURL(sourcePage(),"<!doctype html><html><head><meta name=viewport content='width=device-width,initial-scale=1'><style>*{box-sizing:border-box}html,body,iframe,video-player{margin:0;width:100%;height:100%;border:0;background:#080908;display:block}</style></head><body>"+content+"</body></html>","text/html","UTF-8",null);
        browser.requestFocus();
        if(widgetMenu)return;
        ui.postDelayed(()->{if(attempt==generation && stream.isEmpty()) status.setText("Запустите видео в плеере сайта");},3000);
        ui.postDelayed(()->{if(attempt==generation && stream.isEmpty()) status.setText(external ? "Нет внешней ссылки. Выберите другой источник." : "Плеер сайта");},25000);
    }
    @androidx.annotation.OptIn(markerClass = androidx.media3.common.util.UnstableApi.class)
    @Override public boolean dispatchKeyEvent(KeyEvent event) {
        int key=event.getKeyCode();
        if(webQuality!=null && webQuality.blocking() && key!=KeyEvent.KEYCODE_BACK)return true;
        if(cursor!=null && handleCursor(event))return true;
        if(tv && player!=null && episodePrompt==null && playerView.getUseController() && event.getAction()==KeyEvent.ACTION_DOWN
                && key>=KeyEvent.KEYCODE_DPAD_UP && key<=KeyEvent.KEYCODE_DPAD_CENTER){
            if(tools.hasFocus())playerView.showController();
            View transport=playerView.findViewById(androidx.media3.ui.R.id.exo_center_controls);
            if(key==KeyEvent.KEYCODE_DPAD_UP && (playerView.isFocused() || transport.hasFocus()
                    || !playerView.isControllerFullyVisible())){
                playerView.showController();
                tools.setVisibility(View.VISIBLE);
                focusToolbar();
                return true;
            }
        }
        if(browser!=null && tools!=null){
            if(key==KeyEvent.KEYCODE_DPAD_UP && tools.getVisibility()!=View.VISIBLE){
                showWebTools();focusToolbar();return true;
            }
            if(event.getAction()==KeyEvent.ACTION_DOWN)showWebTools();
        }
        if (webPlaybackActivated && browser!=null && browser.hasFocus()) {
            if (key>=KeyEvent.KEYCODE_DPAD_UP && key<=KeyEvent.KEYCODE_DPAD_RIGHT) webPlaybackActivated=false;
            else if (key==KeyEvent.KEYCODE_DPAD_CENTER || key==KeyEvent.KEYCODE_ENTER || key==KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE) {
                if (collapsPlayback) {
                    if (event.getAction()==KeyEvent.ACTION_UP) togglePageVideo();
                    return true;
                }
                if (!vibixStarted) {
                    if (event.getAction()==KeyEvent.ACTION_UP) { tapPlayerCenter(); vibixStarted=true; }
                    return true;
                }
                return super.dispatchKeyEvent(new KeyEvent(event.getDownTime(),event.getEventTime(),event.getAction(),
                        KeyEvent.KEYCODE_SPACE,event.getRepeatCount(),event.getMetaState(),event.getDeviceId(),0,event.getFlags(),event.getSource()));
            }
        }
        return super.dispatchKeyEvent(event);
    }
    @Override public boolean dispatchTouchEvent(MotionEvent event) {
        boolean handled=super.dispatchTouchEvent(event);
        if(event.getActionMasked()==MotionEvent.ACTION_UP)showWebTools();
        return handled;
    }
    private void enableCursor() {
        if(browser==null || cursor!=null)return;
        cursor=new ImageView(this);cursor.setImageResource(R.drawable.player_pointer);
        cursor.setScaleType(ImageView.ScaleType.CENTER);
        cursor.setBackground(design.surface(PlayerDesign.SECONDARY,19));
        screen.addView(cursor,new FrameLayout.LayoutParams(dp(38),dp(38)));
        cursor.setX((browser.getWidth()-dp(38))/2f);cursor.setY((browser.getHeight()-dp(38))/2f);
        ui.removeCallbacks(hideWebTools);tools.setVisibility(View.GONE);browser.requestFocus();
        android.widget.Toast.makeText(this,"Стрелки — курсор, OK — нажать, Назад — выйти",android.widget.Toast.LENGTH_SHORT).show();
    }
    private boolean handleCursor(KeyEvent event) {
        int key=event.getKeyCode();
        if(key==KeyEvent.KEYCODE_BACK){
            if(event.getAction()==KeyEvent.ACTION_UP){screen.removeView(cursor);cursor=null;showWebTools();focusToolbar();}
            return true;
        }
        if(key==KeyEvent.KEYCODE_ENTER || key==KeyEvent.KEYCODE_DPAD_CENTER){
            if(event.getAction()==KeyEvent.ACTION_UP)tapPlayer(cursor.getX()+cursor.getWidth()/2f,cursor.getY()+cursor.getHeight()/2f);
            return true;
        }
        if(key<KeyEvent.KEYCODE_DPAD_UP || key>KeyEvent.KEYCODE_DPAD_RIGHT)return false;
        if(event.getAction()==KeyEvent.ACTION_DOWN){
            int step=dp(event.getRepeatCount()>3?20:8);
            float x=cursor.getX()+(key==KeyEvent.KEYCODE_DPAD_LEFT?-step:key==KeyEvent.KEYCODE_DPAD_RIGHT?step:0);
            float y=cursor.getY()+(key==KeyEvent.KEYCODE_DPAD_UP?-step:key==KeyEvent.KEYCODE_DPAD_DOWN?step:0);
            float radius=cursor.getWidth()/2f;
            cursor.setX(Math.max(1-radius,Math.min(x,browser.getWidth()-radius-1)));
            cursor.setY(Math.max(1-radius,Math.min(y,browser.getHeight()-radius-1)));
        }
        return true;
    }
    private void togglePageVideo() {
        browser.evaluateJavascript("(()=>{const v=document.querySelector('video');if(v){if(v.paused)v.play().catch(()=>{});else v.pause();}})()",null);
    }
    // Vibix exposes its initial play control in the middle of a cross-origin iframe.
    private void tapPlayerCenter() {
        if (browser==null || browser.getWidth()==0 || browser.getHeight()==0) return;
        tapPlayer(browser.getWidth()/2f,browser.getHeight()/2f);
    }
    private void tapPlayer(float x,float y) {
        long now=SystemClock.uptimeMillis();
        for (int action : new int[]{MotionEvent.ACTION_DOWN,MotionEvent.ACTION_UP}) {
            MotionEvent event=MotionEvent.obtain(now,SystemClock.uptimeMillis(),action,x,y,0);
            event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
            browser.dispatchTouchEvent(event);
            event.recycle();
        }
    }
    private static String escape(JSONObject p,String key) {return TextUtils.htmlEncode(p.optString(key));}
    private static boolean advertising(Uri u) {
        String h=String.valueOf(u.getHost()).toLowerCase(Locale.ROOT), path=String.valueOf(u.getPath()).toLowerCase(Locale.ROOT);
        return h.matches("(?:.*\\.)?(?:doubleclick\\.net|googlesyndication\\.com|adfox\\.ru|adriver\\.ru|googletagmanager\\.com|an\\.yandex\\.ru)")
                || path.matches(".*(?:/(?:adfox|load-xml|vast|vpaid|preroll|midroll|postroll|adserver|popunder|ads)(?:[./_-]|$)).*");
    }
    private static String mediaType(Uri u) {
        String p=String.valueOf(u.getPath()).toLowerCase(Locale.ROOT);
        if (p.endsWith(".m3u8")) return MimeTypes.APPLICATION_M3U8;
        if (p.endsWith(".mpd")) return MimeTypes.APPLICATION_MPD;
        // VideoHub also publishes DASH manifests on OK CDN with an extensionless path.
        String host=String.valueOf(u.getHost()).toLowerCase(Locale.ROOT);
        if (host.endsWith(".okcdn.ru") && "1".equals(u.getQueryParameter("type"))
                && "6".equals(u.getQueryParameter("ct")) && u.getQueryParameter("bytes")==null)
            return MimeTypes.APPLICATION_MPD;
        if (p.endsWith(".mp4") && !p.matches(".*(?:/seg[-_]|/init[-_.]|/chunk[-_]).*")) return MimeTypes.VIDEO_MP4;
        return "";
    }
    private void accept(int attempt,String url,String type,Map<String,String> h) {
        if (isFinishing() || isDestroyed() || attempt!=generation || !stream.isEmpty()) return;
        stream=url; mime=type; headers=h;
        destroyBrowser();
        if (!foreground) return;
        playResolvedStream();
    }
    private void playResolvedStream() {
        if (local || !external) { playNative(); return; }
        if (chooserOpened) return;
        Intent intent=new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(Uri.parse(stream),"video/*");
        intent.putExtra("title",detail.optString("title")).putExtra("position",(int)Math.min(Integer.MAX_VALUE,seek));
        Bundle bundle=new Bundle(); java.util.ArrayList<String> pairs=new java.util.ArrayList<>();
        for (Map.Entry<String,String> e:headers.entrySet()) {
            bundle.putString(e.getKey(),e.getValue()); pairs.add(e.getKey()); pairs.add(e.getValue());
        }
        intent.putExtra("headers",pairs.toArray(new String[0]));
        intent.putExtra("return_result",true);
        intent.putExtra("com.android.browser.headers",bundle);
        try {
            startActivityForResult(intent,51);
            chooserOpened=true;
        } catch (ActivityNotFoundException e) {
            playNative();
        }
    }
    @Override protected void onActivityResult(int code,int result,Intent data) {
        super.onActivityResult(code,result,data);
        if (code==51) {
            if (result==RESULT_OK && data!=null && data.getExtras()!=null) {
                Bundle info=data.getExtras();
                Object time=info.get(info.containsKey("extra_position") ? "extra_position" : "position");
                Object length=info.get(info.containsKey("extra_duration") ? "extra_duration" : "duration");
                if (time instanceof Number) {
                    long ms=Math.max(0,((Number)time).longValue());
                    long duration=length instanceof Number ? ((Number)length).longValue() : 0L;
                    boolean ended=duration>0 && ms>=duration;
                    History.save(this,item,detail.optString("page"),detail.optString("title"),ended ? 0 : ms,duration,ended);
                }
            }
            finish();
        }
    }
    @androidx.annotation.OptIn(markerClass = androidx.media3.common.util.UnstableApi.class)
    private void playNative() {
        if (player!=null) return;
        screen.removeAllViews();
        playerView=(PlayerView)getLayoutInflater().inflate(R.layout.player_view,screen,false);
        screen.addView(playerView);
        View progress = playerView.findViewById(androidx.media3.ui.R.id.exo_progress);
        if (progress instanceof androidx.media3.ui.DefaultTimeBar) {
            androidx.media3.ui.DefaultTimeBar timeBar = (androidx.media3.ui.DefaultTimeBar) progress;
            timeBar.setPlayedColor(PlayerDesign.ACCENT);
            timeBar.setScrubberColor(PlayerDesign.ACCENT);
            timeBar.setBufferedColor(PlayerDesign.MUTED);
            timeBar.setUnplayedColor(PlayerDesign.PRESSED);
        }
        View bottomBar=playerView.findViewById(androidx.media3.ui.R.id.exo_bottom_bar);
        // Over the picture the bars are shades, not panels: the video stays visible behind the controls.
        bottomBar.setBackgroundColor(0);
        View shade=playerView.findViewById(androidx.media3.ui.R.id.exo_controls_background);
        View center=playerView.findViewById(androidx.media3.ui.R.id.exo_center_controls);
        if(center!=null)center.setBackground(null);
        if(shade!=null)shade.setBackground(new android.graphics.drawable.GradientDrawable(
                android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM,new int[]{0xb3000000,0x33000000,0x33000000,0xcc000000}));
        if(tv){
            bottomBar.setPadding(dp(40),0,dp(40),0);
            if(progress!=null && progress.getLayoutParams() instanceof ViewGroup.MarginLayoutParams){
                ViewGroup.MarginLayoutParams layout=(ViewGroup.MarginLayoutParams)progress.getLayoutParams();
                layout.setMarginStart(dp(40));
                layout.setMarginEnd(dp(40));
                progress.setLayoutParams(layout);
            }
        }
        design.styleTransportButton(playerView.findViewById(androidx.media3.ui.R.id.exo_play_pause),true);
        int[] neutralControls={
                androidx.media3.ui.R.id.exo_prev, androidx.media3.ui.R.id.exo_next,
                androidx.media3.ui.R.id.exo_rew_with_amount, androidx.media3.ui.R.id.exo_ffwd_with_amount,
                androidx.media3.ui.R.id.exo_subtitle, androidx.media3.ui.R.id.exo_settings,
                androidx.media3.ui.R.id.exo_overflow_show, androidx.media3.ui.R.id.exo_overflow_hide
        };
        for(int id:neutralControls)design.styleTransportButton(playerView.findViewById(id),false);
        playerView.setShowSubtitleButton(false);
        playerView.setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING);
        toolbar(false);
        tools.setBackgroundColor(0);
        View resolution=addTool(R.drawable.player_quality,"Качество");
        if(local)resolution.setVisibility(View.GONE);
        resolution.setOnClickListener(v->nativeQuality(true));
        View audio=addTool(R.drawable.player_voice,"Озвучка");
        String trackSeries=trackSeries();
        audio.setOnClickListener(v->AudioMenu.nativeTracks(this,player,design,trackSeries,C.TRACK_TYPE_AUDIO));
        View subtitles=addTool(R.drawable.player_subtitles,"Субтитры");
        subtitles.setVisibility(View.GONE);
        subtitles.setOnClickListener(v->AudioMenu.nativeTracks(this,player,design,trackSeries,C.TRACK_TYPE_TEXT));
        View skip=addTool(R.drawable.player_skip,showToolLabels ? "85 с" : "Вперёд на 85 секунд");
        skip.setContentDescription("Вперёд на 85 секунд");
        skip.setOnClickListener(v->{if(player!=null)player.seekTo(Math.min(player.getCurrentPosition()+85000,Math.max(0,player.getDuration()-1000)));});
        // A plain MP4 over HTTPS can be kept for offline viewing; HLS/DASH and site players cannot be saved this way.
        boolean savable=!local && stream.startsWith("https://") && MimeTypes.VIDEO_MP4.equals(mime);
        if(!savable && detail.optBoolean("saveOffline") && !local)
            android.widget.Toast.makeText(this,"Это видео нельзя сохранить: сайт отдаёт его не одним MP4-файлом.",android.widget.Toast.LENGTH_LONG).show();
        if(savable){
            View save=addTool(R.drawable.player_download,"Скачать");
            save.setOnClickListener(v->{
                save.setEnabled(false);
                new Thread(()->{
                    String message;
                    try{
                        JSONObject request=new JSONObject().put("action","start").put("url",stream)
                                .put("title",detail.optString("title",item.optString("title"))).put("allowMetered",false)
                                .put("item",item).put("page",detail.optString("page"));
                        OfflineDownload.command(this,request);
                        message="Добавлено в «Загрузки». Скачивание начнётся при подключении к Wi-Fi.";
                    }catch(Exception e){message=e.getMessage()!=null?e.getMessage():"Не удалось добавить загрузку.";}
                    String text=message;
                    runOnUiThread(()->{save.setEnabled(true);android.widget.Toast.makeText(this,text,android.widget.Toast.LENGTH_LONG).show();});
                }).start();
            });
            if(detail.optBoolean("saveOffline"))save.performClick();
        }
        playerView.setControllerVisibilityListener((PlayerView.ControllerVisibilityListener) visibility-> tools.setVisibility(visibility));
        DefaultHttpDataSource.Factory http=new DefaultHttpDataSource.Factory().setUserAgent(headers.getOrDefault("User-Agent",Catalog.UA))
                .setDefaultRequestProperties(headers).setConnectTimeoutMs(12000).setReadTimeoutMs(18000);
        // Torrents often carry AC3, E-AC3 (DDP), DTS or TrueHD audio that phones cannot decode: FFmpeg takes over then.
        DefaultRenderersFactory renderers=new DefaultRenderersFactory(this)
                .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON);
        player=new ExoPlayer.Builder(this,renderers).setMediaSourceFactory(
                new DefaultMediaSourceFactory(new DefaultDataSource.Factory(this,http))).build();
        player.setAudioAttributes(AudioAttributes.DEFAULT,true);
        player.setHandleAudioBecomingNoisy(true);
        playerView.setPlayer(player);
        MediaItem.Builder media=new MediaItem.Builder().setUri(stream);
        if (!mime.isEmpty()) media.setMimeType(mime);
        player.setMediaItem(media.build(),seek);
        boolean gate=!local && quality.beforePlayback();
        if(gate){playerView.setUseController(false);tools.setVisibility(View.GONE);}
        player.addListener(AudioMenu.restore(this,player,trackSeries));
        player.addListener(new Player.Listener() {
            private boolean qualityRequested, silentReported, videoReported;
            @Override public void onTracksChanged(androidx.media3.common.Tracks tracks) {
                subtitles.setVisibility(tracks.isTypeSupported(C.TRACK_TYPE_TEXT)?View.VISIBLE:View.GONE);
                if(!videoReported && tracks.containsType(C.TRACK_TYPE_VIDEO) && !tracks.isTypeSupported(C.TRACK_TYPE_VIDEO)){
                    videoReported=true;
                    String codec="";
                    for(androidx.media3.common.Tracks.Group group:tracks.getGroups())
                        if(group.getType()==C.TRACK_TYPE_VIDEO && group.length>0){
                            androidx.media3.common.Format format=group.getTrackFormat(0);
                            String type=format.codecs!=null?format.codecs:format.sampleMimeType;
                            codec=type==null?"":" ("+type.replace("video/","")+")";break;
                        }
                    ErrorJournal.add(PlayerActivity.this,"video","Unsupported"+codec);
                    android.widget.Toast.makeText(PlayerActivity.this,"Устройство не умеет показывать это видео"+codec+". Выберите раздачу в H.264 или другом качестве.",android.widget.Toast.LENGTH_LONG).show();
                }
                if(!silentReported && tracks.containsType(C.TRACK_TYPE_AUDIO) && !tracks.isTypeSupported(C.TRACK_TYPE_AUDIO)){
                    silentReported=true;
                    String codec="";
                    for(androidx.media3.common.Tracks.Group group:tracks.getGroups())
                        if(group.getType()==C.TRACK_TYPE_AUDIO && group.length>0){
                            String type=group.getTrackFormat(0).sampleMimeType;
                            codec=type==null?"":" ("+type.replace("audio/","").toUpperCase(java.util.Locale.ROOT)+")";break;
                        }
                    ErrorJournal.add(PlayerActivity.this,"audio","Unsupported"+codec);
                    android.widget.Toast.makeText(PlayerActivity.this,"Устройство не воспроизводит звук этого видео"+codec+". Выберите другую раздачу или источник.",android.widget.Toast.LENGTH_LONG).show();
                }
            }
            @Override public void onPositionDiscontinuity(Player.PositionInfo oldPosition, Player.PositionInfo newPosition,
                                                          int reason) {
                if (completed && reason == Player.DISCONTINUITY_REASON_SEEK
                        && newPosition.positionMs < oldPosition.positionMs) {
                    completed=false;
                    dismissNextEpisodePrompt();
                }
            }
            @Override public void onPlaybackStateChanged(int state) {
                if(state==Player.STATE_READY && gate && !qualityRequested){
                    qualityRequested=true;nativeQuality(false);
                }
                if (state==Player.STATE_ENDED) {
                    completed=true; seek=0; record();
                    OfflineDownload.markWatched(PlayerActivity.this,getIntent().getData(),detail.optString("page"));
                    if (detail.optBoolean("seriesChoice") || detail.optBoolean("torrentNext")) nextEpisodeCountdown(); else playerView.showController();
                }
            }
            @Override public void onIsPlayingChanged(boolean playing){
                if(playing && !started){started=true;save.run();}
            }
            @Override public void onPlayerError(PlaybackException e) {
                ErrorJournal.add(PlayerActivity.this,"playback",e.getErrorCodeName());
                if (isFinishing() || isDestroyed()) return;
                if (!started && detail.optBoolean("reusedSource")) { otherSources(); return; }
                JSONObject source = sources.optJSONObject(selected);
                boolean torrent = source != null && "torrentLocal".equals(source.optString("type"));
                PlayerDesign.Panel error=design.beginDialog("Не удалось воспроизвести видео");
                error.note(local?"Файл недоступен или его формат не поддерживается.":
                        torrent?"TorrServe не смог открыть файл.":"Видеосервер не отдал поток.");
                boolean picker=detail.optBoolean("torrentPicker");
                if(picker || (!local && !torrent)){
                    error.addAction(picker ? R.drawable.player_folder : R.drawable.player_source,
                            picker ? "Файлы раздачи" : "Другой источник",true,()->{
                                error.dismiss();
                                chooseSource();
                            });
                }
                error.addAction(R.drawable.player_retry,"Повторить",!picker && (local || torrent),()->{
                    error.dismiss();
                    resolve();
                });
                error.setOnCancelListener(dialog -> finish());
                error.show();
            }
        });
        player.prepare(); if(!gate)player.play(); playerView.requestFocus();
    }
    @androidx.annotation.OptIn(markerClass = androidx.media3.common.util.UnstableApi.class)
    private void nativeQuality(boolean manual){
        if(player==null)return;
        ExoPlayer target=player;
        TreeMap<Integer,TrackSelectionOverride> tracks=VideoQuality.tracks(target);
        Format current=target.getVideoFormat();
        boolean fixed=target.getTrackSelectionParameters().overrides.values().stream().anyMatch(o->o.getType()==C.TRACK_TYPE_VIDEO);
        int selectedHeight=fixed && current!=null?current.height:0;
        quality.choose(new ArrayList<>(tracks.keySet()),selectedHeight,manual,"Авто",height->{
            if(target!=player || isFinishing())return;
            TrackSelectionParameters.Builder selection=target.getTrackSelectionParameters().buildUpon()
                    .clearOverridesOfType(C.TRACK_TYPE_VIDEO);
            if(tracks.containsKey(height))selection.setOverrideForType(tracks.get(height));
            target.setTrackSelectionParameters(selection.build());
            if(!manual){
                playerView.setUseController(true);
                if(foreground)target.play();else resumePlay=true;
            }
        },()->{if(!manual)finish();});
    }
    // At the end of an episode: count down 10 seconds, then hand over to the catalogue to start the next one.
    @androidx.annotation.OptIn(markerClass = androidx.media3.common.util.UnstableApi.class)
    private void nextEpisodeCountdown() {
        playerView.hideController();
        LinearLayout box=new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(20),dp(16),dp(20),dp(16));
        box.setBackground(design.surface(PlayerDesign.SURFACE,22));
        TextView text=new TextView(this);
        text.setTextColor(PlayerDesign.TEXT);
        text.setTextSize(tv ? 22 : 18);
        box.addView(text);
        LinearLayout row=new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(0,dp(12),0,0);
        View now=design.action(R.drawable.player_play,"Смотреть",true,true);
        View stop=design.action(R.drawable.player_close,"Отмена",false,false);
        row.addView(now);
        LinearLayout.LayoutParams stopLayout=new LinearLayout.LayoutParams(-2,-2);
        stopLayout.setMarginStart(dp(8));
        row.addView(stop,stopLayout);
        box.addView(row);
        int inset=dp(tv ? 40 : 16);
        FrameLayout.LayoutParams placement=new FrameLayout.LayoutParams(-2,-2,Gravity.BOTTOM|Gravity.END);
        placement.setMargins(inset,0,inset,inset);
        screen.addView(box,placement);
        episodePrompt=box;
        final int[] left={10};
        Runnable go=()->{setResult(RESULT_OK,new Intent().putExtra(detail.optBoolean("torrentNext") ? "nextTorrentEpisode" : "nextEpisode",true));finish();};
        nextEpisodeTick=()->{
            if(isFinishing())return;
            if(left[0]<=0){go.run();return;}
            text.setText("Следующая серия через "+left[0]+" с");left[0]--;ui.postDelayed(nextEpisodeTick,1000);
        };
        now.setOnClickListener(v->{dismissNextEpisodePrompt();go.run();});
        stop.setOnClickListener(v->{dismissNextEpisodePrompt();playerView.showController();});
        nextEpisodeTick.run();now.requestFocus();
    }
    private void dismissNextEpisodePrompt() {
        if(nextEpisodeTick!=null)ui.removeCallbacks(nextEpisodeTick);
        if(episodePrompt!=null)screen.removeView(episodePrompt);
        episodePrompt=null;
        nextEpisodeTick=null;
    }
    private void record() {
        if (player!=null && started) {
            seek=completed ? 0 : player.getCurrentPosition();
            History.save(this,item,detail.optString("page"),detail.optString("title"),seek,player.getDuration(),completed);
        }
    }
    private void destroyBrowser() {
        if(webQuality!=null){webQuality.close();webQuality=null;}
        ui.removeCallbacks(hideWebTools);
        if(cursor!=null){screen.removeView(cursor);cursor=null;}
        if (browser==null) return;
        WebView v=browser; browser=null;
        if (v.getParent() instanceof ViewGroup) ((ViewGroup)v.getParent()).removeView(v);
        v.stopLoading(); v.destroy();
    }
    private void releasePlayer() {
        dismissNextEpisodePrompt();
        ui.removeCallbacks(save); record();
        if (player!=null) { playerView.setPlayer(null); player.release(); player=null; }
    }
    @Override protected void onPause() {
        foreground=false;
        if(webQuality!=null)webQuality.setResumed(false);
        if (browser!=null) browser.onPause();
        if (player!=null) { resumePlay=player.getPlayWhenReady(); record(); player.pause(); }
        super.onPause();
    }
    @Override protected void onResume() {
        super.onResume(); foreground=true;
        if(webQuality!=null)webQuality.setResumed(true);
        if (browser!=null) browser.onResume();
        if (player!=null && resumePlay) player.play();
        else if (player==null && !stream.isEmpty()) playResolvedStream();
    }
    @Override protected void onSaveInstanceState(Bundle b) { super.onSaveInstanceState(b); b.putInt("source",selected); record(); }
    @Override protected void onDestroy() {
        if(local)OfflineDownload.stopped(getIntent().getData());
        if(quality!=null)quality.close();
        ++generation; ui.removeCallbacksAndMessages(null); releasePlayer(); destroyBrowser(); super.onDestroy();
    }
}
