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
import android.webkit.JavascriptInterface;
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
    private WebView overlay;
    private boolean overlayReady, savable, askResume, holdForResume;
    private float userRate=1f;
    private volatile String trackSnapshot="{\"quality\":{\"options\":[],\"current\":0},\"audio\":[],\"text\":[]}";
    private final java.util.List<String[]> pendingEvents=new java.util.ArrayList<>();
    private VideoQuality quality;
    private WebQuality webQuality;
    private JSONObject item, detail;
    private JSONArray sources;
    private int selected, generation;
    private boolean local;
    private boolean external, started, completed, resumePlay, foreground, chooserOpened;
    private boolean webPlaybackActivated, collapsPlayback, vibixStarted, webFailed;
    // Site players hand their video to «Сеанс Видео»; siteOnly keeps the site's own player after a failure.
    private boolean siteOnly, fromSite;
    private volatile boolean hookPending;
    private JSONArray subtitles=new JSONArray();
    // «Следующая серия» over a site's own player: the page's <video> is read once a second.
    private View siteNext;
    private TextView siteNextLeft;
    private boolean siteNextDismissed;
    private static final int NEXT_LEAD_SECONDS=30;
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
        LocalTorrServe.init(this);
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
        boolean resumable=seek>0 && state==null && !"channel".equals(item.optString("kind"));
        // The built-in player asks inside the picture (AnixApp «Продолжить с …»); external players still get the dialog.
        if(resumable && !external){askResume=true;resolve();}
        else if(resumable){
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
            selected=which; siteOnly=false;
            resolve();
        });
        // An AniLibria episode has only its own qualities; there are no other sites to go to.
        if(!detail.optBoolean("anime"))dialog.addAction(R.drawable.player_source,"Другие сайты",false,()->{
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
        fromSite=false; hookPending=false; subtitles=new JSONArray();
        hideSiteNext(); siteNextDismissed=false; ui.removeCallbacks(siteClock);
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
        // Sites play in «Сеанс Видео» too: the stream is taken when the site's player asks for it.
        boolean handover=website && !siteOnly;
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
                if ((!website || (handover && !hookPending)) && !type.isEmpty() && !MimeTypes.VIDEO_MP4.equals(type) && "GET".equals(r.getMethod())) {
                    Map<String,String> h=new HashMap<>();
                    h.put("User-Agent",ua);
                    for (Map.Entry<String,String> e:r.getRequestHeaders().entrySet())
                        if (e.getKey().equalsIgnoreCase("Referer") || e.getKey().equalsIgnoreCase("Origin")) h.put(e.getKey(),e.getValue());
                    ui.post(()->{if(attempt==generation && stream.isEmpty())fromSite=website;accept(attempt,u.toString(),type,h);});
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
        if (handover && collaps) hookCollaps(attempt,url,ua);
        // A site's player is watched sideways on a phone, like «Сеанс Видео».
        if (website && !tv) setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        if (website && hasNextEpisode()) ui.postDelayed(siteClock,1000);
        if (website) {
            status.setText(hookPending ? "Открываю в «Сеанс Видео»…" : "Плеер сайта · "+source.optString("label"));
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
            if((widgetMenu || "Collaps".equals(label)) && !hookPending && quality.beforePlayback()){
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
        if(siteNext!=null){
            // The «Следующая серия» window owns the remote: arrows move between its two buttons, Back means «Нет».
            if(key==KeyEvent.KEYCODE_BACK){
                if(event.getAction()==KeyEvent.ACTION_UP)dismissSiteNext();
                return true;
            }
            View focused=getCurrentFocus();
            if(focused==null || !isInside(focused,siteNext)){
                if(event.getAction()==KeyEvent.ACTION_DOWN)siteNext.findViewWithTag("go").requestFocus();
                return true;
            }
            return super.dispatchKeyEvent(event);
        }
        if(webQuality!=null && webQuality.blocking() && key!=KeyEvent.KEYCODE_BACK)return true;
        if(cursor!=null && handleCursor(event))return true;
        if(overlay!=null && overlayReady && player!=null && event.getAction()==KeyEvent.ACTION_DOWN){
            String action=null;
            switch(event.getKeyCode()){
                case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: case KeyEvent.KEYCODE_HEADSETHOOK: action="toggle"; break;
                case KeyEvent.KEYCODE_MEDIA_PLAY: if(!player.getPlayWhenReady())action="toggle"; else return true; break;
                case KeyEvent.KEYCODE_MEDIA_PAUSE: if(player.getPlayWhenReady())action="toggle"; else return true; break;
                case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD: action="ff"; break;
                case KeyEvent.KEYCODE_MEDIA_REWIND: action="rew"; break;
            }
            if(action!=null){overlay.evaluateJavascript("window.SeansPlayer&&SeansPlayer.event('media','"+action+"')",null);return true;}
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
    /**
     * Collaps: a script at document start catches the options the site builds its player with
     * (stream, voice-over names, subtitles), see assets/site-hook.js. Until it answers the page stays
     * hidden under «Открываю…»; without an answer in 8 s the site's own player is shown as before.
     */
    @SuppressLint({"AddJavascriptInterface","RequiresFeature"})
    private void hookCollaps(int attempt,String url,String ua) {
        if (!androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.DOCUMENT_START_SCRIPT)) return;
        String script=SiteStream.hookScript(this);
        Uri page=Uri.parse(url);
        if (script.isEmpty() || page.getHost()==null) return;
        String origin="https://"+page.getHost();
        try {
            androidx.webkit.WebViewCompat.addDocumentStartJavaScript(browser,script,java.util.Collections.singleton(origin));
        } catch (Exception e) { return; }
        browser.addJavascriptInterface(new Object(){
            @JavascriptInterface public void found(String json){
                if (json==null || json.length()>256*1024) return;
                Map<String,String> h=new HashMap<>();
                h.put("User-Agent",ua); h.put("Referer",origin+"/"); h.put("Origin",origin);
                new Thread(()->{
                    SiteStream.Found video;
                    try { video=SiteStream.collaps(json,h); } catch (Exception e) { video=null; }
                    SiteStream.Found result=video;
                    ui.post(()->{
                        if (attempt!=generation || isFinishing() || isDestroyed() || !stream.isEmpty()) return;
                        if (result==null) { showSitePage(attempt); return; }
                        hookPending=false; fromSite=true; subtitles=result.subtitles;
                        accept(attempt,result.url,result.mime,h);
                    });
                }).start();
            }
        },"SeansSite");
        hookPending=true;
        browser.setAlpha(0f);
        ui.postDelayed(()->showSitePage(attempt),8000);
    }
    private void showSitePage(int attempt) {
        if (attempt!=generation || browser==null || !hookPending) return;
        hookPending=false;
        browser.animate().alpha(1f).setDuration(200).start();
        if (status!=null) status.setText("Плеер сайта · Collaps");
    }
    private boolean hasNextEpisode() {
        return detail.optBoolean("seriesChoice") || detail.optBoolean("torrentNext") || detail.optBoolean("animeNext");
    }
    private static boolean isInside(View view,View parent) {
        for(android.view.ViewParent p=view.getParent();p!=null;p=p.getParent())if(p==parent)return true;
        return view==parent;
    }
    private static final String SITE_VIDEO="(()=>{const find=d=>{const v=[...d.querySelectorAll('video')].find(x=>x.duration>0&&isFinite(x.duration));"+
            "if(v)return v;for(const f of d.querySelectorAll('iframe')){try{const r=f.contentDocument&&find(f.contentDocument);if(r)return r;}catch(e){}}return null;};"+
            "const v=find(document);return v?[v.currentTime,v.duration,v.ended?1:0].join(','):'';})()";
    /**
     * The site's player shows its own «next episode» button for a few seconds, which the remote cannot reach.
     * This clock reads the page's video instead: in the last {@link #NEXT_LEAD_SECONDS} seconds of the episode
     * a full-screen window counts down to its end, focus on «Смотреть». Cross-origin players (Vibix) cannot be read.
     */
    private final Runnable siteClock=new Runnable(){public void run(){
        if(browser==null || isFinishing())return;
        final int attempt=generation;
        browser.evaluateJavascript(SITE_VIDEO,value->{
            if(attempt!=generation || browser==null || isFinishing())return;
            String row=value==null?"":value.replace("\"","");
            String[] parts=row.split(",");
            if(parts.length==3)try{
                double position=Double.parseDouble(parts[0]), duration=Double.parseDouble(parts[1]);
                boolean ended="1".equals(parts[2]);
                if(duration>120){
                    int left=(int)Math.max(0,Math.ceil(duration-position));
                    if(left>NEXT_LEAD_SECONDS+5){siteNextDismissed=false;hideSiteNext();}
                    else if(!siteNextDismissed){
                        if(ended || left<=0){if(siteNext!=null){goNextEpisode();return;}}
                        else if(left<=NEXT_LEAD_SECONDS)showSiteNext(left);
                    }
                }
            }catch(NumberFormatException ignored){}
            ui.postDelayed(siteClock,1000);
        });
    }};
    private void showSiteNext(int left) {
        if(siteNext!=null){siteNextLeft.setText("Начнётся через "+left+" с");return;}
        FrameLayout shade=new FrameLayout(this);
        shade.setBackgroundColor(0x9e08090a);
        shade.setClickable(true);
        LinearLayout card=new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setBackground(design.surface(PlayerDesign.SURFACE,dp(20)));
        int pad=dp(tv?32:24);
        card.setPadding(pad,pad,pad,dp(tv?28:20));
        TextView kicker=new TextView(this);
        kicker.setText("СЛЕДУЮЩАЯ СЕРИЯ");kicker.setTextColor(PlayerDesign.ACCENT);kicker.setTextSize(tv?16:13);
        kicker.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);kicker.setLetterSpacing(0.04f);
        card.addView(kicker);
        siteNextLeft=new TextView(this);
        siteNextLeft.setTextColor(PlayerDesign.TEXT);siteNextLeft.setTextSize(tv?28:20);
        siteNextLeft.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        siteNextLeft.setFontFeatureSettings("tnum");
        siteNextLeft.setPadding(0,dp(8),0,dp(16));
        siteNextLeft.setText("Начнётся через "+left+" с");
        card.addView(siteNextLeft);
        LinearLayout buttons=new LinearLayout(this);
        View go=design.textButton("Смотреть",true), no=design.textButton("Нет",false);
        go.setTag("go");
        go.setOnClickListener(v->goNextEpisode());
        no.setOnClickListener(v->dismissSiteNext());
        LinearLayout.LayoutParams half=new LinearLayout.LayoutParams(0,-2,1);
        buttons.addView(go,half);
        LinearLayout.LayoutParams second=new LinearLayout.LayoutParams(0,-2,1);
        second.setMarginStart(dp(10));
        buttons.addView(no,second);
        card.addView(buttons,new LinearLayout.LayoutParams(-1,-2));
        shade.addView(card,new FrameLayout.LayoutParams(Math.min(getResources().getDisplayMetrics().widthPixels-dp(48),dp(tv?540:420)),-2,Gravity.CENTER));
        screen.addView(shade,new FrameLayout.LayoutParams(-1,-1));
        siteNext=shade;
        shade.setAlpha(0f);shade.animate().alpha(1f).setDuration(200).start();
        go.requestFocus();
    }
    private void hideSiteNext() {
        if(siteNext==null)return;
        View v=siteNext;siteNext=null;siteNextLeft=null;
        screen.removeView(v);
        if(browser!=null)browser.requestFocus();
    }
    private void dismissSiteNext() { siteNextDismissed=true; hideSiteNext(); }
    private void goNextEpisode() {
        boolean torrent=detail.optBoolean("torrentNext");
        switchEpisode(torrent?"nextTorrentEpisode":"nextEpisode",
                torrent?"window.playNextTorrentEpisode && playNextTorrentEpisode()":"window.playNextEpisode && playNextEpisode()",
                "Загружаем следующую серию…",torrent);
    }
    private void goPrevEpisode() {
        boolean torrent=detail.optBoolean("torrentPrev");
        switchEpisode(torrent?"prevTorrentEpisode":"prevEpisode",
                torrent?"window.playPrevTorrentEpisode && playPrevTorrentEpisode()":"window.playPrevEpisode && playPrevEpisode()",
                "Загружаем предыдущую серию…",torrent);
    }

    // ── Переход на соседнюю серию внутри плеера ─────────────────────────────────
    // Плеер не закрывается: он ставит видео на паузу, показывает загрузку и просит страницу
    // каталога (она жива под плеером) найти серию. Когда страница зовёт Cinema.play, MainActivity
    // отдаёт новый запуск сюда (handOff): новый плеер встаёт на место этого без анимации,
    // с тем же качеством и скоростью, а результат уходит прямо в MainActivity (FORWARD_RESULT).
    private static java.lang.ref.WeakReference<PlayerActivity> switching;
    private int carryHeight=-1;
    private final Runnable switchTimeout=()->{
        // Страница так и не запустила серию (нужен выбор источника, ошибка сети): показать карточку.
        if(takeSwitching()==this && !isFinishing())finish();
    };
    private void switchEpisode(String extra,String script,String text,boolean torrent) {
        hideSiteNext();
        if(overlay==null || !MainActivity.runInPage(script)){
            setResult(RESULT_OK,new Intent().putExtra(extra,true));finish();return;
        }
        record();
        carryHeight=currentHeight();
        if(player!=null)player.pause();
        switching=new java.lang.ref.WeakReference<>(this);
        try{overlayEvent("switching",new JSONObject().put("text",text));}catch(org.json.JSONException ignored){}
        ui.removeCallbacks(switchTimeout);
        ui.postDelayed(switchTimeout,torrent?90_000:30_000);
    }
    /** The player waiting for its next episode, taken once: MainActivity starts that episode through it. */
    static PlayerActivity takeSwitching() {
        PlayerActivity p=switching==null?null:switching.get();
        switching=null;
        return p==null || p.isFinishing() || p.isDestroyed()?null:p;
    }
    void handOff(Intent next) {
        ui.removeCallbacks(switchTimeout);
        next.putExtra("carryHeight",carryHeight).putExtra("carryRate",userRate)
                .addFlags(Intent.FLAG_ACTIVITY_FORWARD_RESULT);
        startActivity(next);
        overridePendingTransition(0,0);
        finish();
        overridePendingTransition(0,0);
    }
    @androidx.annotation.OptIn(markerClass = androidx.media3.common.util.UnstableApi.class)
    private int currentHeight() {
        if(player==null)return -1;
        boolean fixed=player.getTrackSelectionParameters().overrides.values().stream().anyMatch(o->o.getType()==C.TRACK_TYPE_VIDEO);
        Format current=player.getVideoFormat();
        return fixed && current!=null?current.height:0;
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
    // «Сеанс Видео»: ExoPlayer рисует картинку, интерфейс плеера (перенос AnixApp) — прозрачный WebView поверх.
    @SuppressLint({"SetJavaScriptEnabled","AddJavascriptInterface"})
    @androidx.annotation.OptIn(markerClass = androidx.media3.common.util.UnstableApi.class)
    private void playNative() {
        if (player!=null) return;
        screen.removeAllViews();
        if(!tv)setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        playerView=(PlayerView)getLayoutInflater().inflate(R.layout.player_view,screen,false);
        playerView.setUseController(false);
        playerView.setShowBuffering(PlayerView.SHOW_BUFFERING_NEVER);
        playerView.setKeepContentOnPlayerReset(true);
        screen.addView(playerView);
        savable=!local && stream.startsWith("https://") && MimeTypes.VIDEO_MP4.equals(mime);
        if(!savable && detail.optBoolean("saveOffline") && !local)
            android.widget.Toast.makeText(this,"Это видео нельзя сохранить: сайт отдаёт его не одним MP4-файлом.",android.widget.Toast.LENGTH_LONG).show();
        DefaultHttpDataSource.Factory http=new DefaultHttpDataSource.Factory().setUserAgent(headers.getOrDefault("User-Agent",Catalog.UA))
                .setDefaultRequestProperties(headers).setConnectTimeoutMs(12000).setReadTimeoutMs(18000);
        // Torrents often carry AC3, E-AC3 (DDP), DTS or TrueHD audio and HEVC video that devices cannot decode:
        // FFmpeg (NextLib) takes over then. If a hardware decoder fails to start, the next one is tried.
        DefaultRenderersFactory renderers=new io.github.anilbeesetti.nextlib.media3ext.ffdecoder.NextRenderersFactory(this)
                .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON)
                .setEnableDecoderFallback(true);
        player=new ExoPlayer.Builder(this,renderers).setMediaSourceFactory(
                new DefaultMediaSourceFactory(new DefaultDataSource.Factory(this,http))).build();
        player.setAudioAttributes(AudioAttributes.DEFAULT,true);
        float carryRate=getIntent().getFloatExtra("carryRate",1f);
        if(carryRate>0 && carryRate!=1f){userRate=carryRate;player.setPlaybackSpeed(carryRate);}
        player.setHandleAudioBecomingNoisy(true);
        playerView.setPlayer(player);
        MediaItem.Builder media=new MediaItem.Builder().setUri(stream);
        if (!mime.isEmpty()) media.setMimeType(mime);
        java.util.List<MediaItem.SubtitleConfiguration> captions=new ArrayList<>();
        for (int i=0;i<subtitles.length();i++) {
            JSONObject row=subtitles.optJSONObject(i);
            if (row==null) continue;
            captions.add(new MediaItem.SubtitleConfiguration.Builder(Uri.parse(row.optString("url")))
                    .setMimeType(MimeTypes.TEXT_VTT).setLabel(row.optString("name"))
                    .setLanguage(row.optString("language").isEmpty()?null:row.optString("language")).build());
        }
        if (!captions.isEmpty()) media.setSubtitleConfigurations(captions);
        player.setMediaItem(media.build(),seek);
        holdForResume=askResume && seek>0;
        int carry=getIntent().getIntExtra("carryHeight",-1);
        boolean gate=!local && (quality.beforePlayback() || carry>0);
        String trackSeries=trackSeries();
        player.addListener(AudioMenu.restore(this,player,trackSeries));
        player.addListener(new Player.Listener() {
            private boolean qualityRequested, silentReported, videoReported;
            @Override public void onTracksChanged(androidx.media3.common.Tracks tracks) {
                updateTracks();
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
            @Override public void onRenderedFirstFrame() { overlayEvent("firstFrame",null); }
            @Override public void onPlaybackStateChanged(int state) {
                if(state==Player.STATE_READY && gate && !qualityRequested){
                    qualityRequested=true;nativeQuality();
                }
                if (state==Player.STATE_ENDED) {
                    completed=true; seek=0; record();
                    OfflineDownload.markWatched(PlayerActivity.this,getIntent().getData(),detail.optString("page"));
                    overlayEvent("ended",null);
                }
                pushState();
            }
            @Override public void onIsPlayingChanged(boolean playing){
                if(playing && !started){started=true;save.run();}
                pushState();
            }
            @Override public void onPositionDiscontinuity(Player.PositionInfo oldPosition, Player.PositionInfo newPosition, int reason) {
                if (completed && reason==Player.DISCONTINUITY_REASON_SEEK && newPosition.positionMs<oldPosition.positionMs) completed=false;
            }
            @Override public void onPlayerError(PlaybackException e) {
                ErrorJournal.add(PlayerActivity.this,"playback",e.getErrorCodeName());
                if (isFinishing() || isDestroyed()) return;
                // A stream taken from a site that does not play here: back to the site's own player.
                if (!started && fromSite) { siteOnly=true; resolve(); return; }
                if (!started && detail.optBoolean("reusedSource")) { otherSources(); return; }
                JSONObject source = sources.optJSONObject(selected);
                boolean torrent = source != null && "torrentLocal".equals(source.optString("type"));
                boolean picker=detail.optBoolean("torrentPicker");
                boolean decoding=e.errorCode==PlaybackException.ERROR_CODE_DECODING_FAILED
                        || e.errorCode==PlaybackException.ERROR_CODE_DECODER_INIT_FAILED
                        || e.errorCode==PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED
                        || e.errorCode==PlaybackException.ERROR_CODE_DECODING_FORMAT_EXCEEDS_CAPABILITIES;
                try{
                    JSONArray actions=new JSONArray();
                    if(picker || (!local && !torrent))
                        actions.put(new JSONObject().put("id","source").put("label",picker?"Файлы раздачи":"Другой источник").put("primary",picker || decoding));
                    if(fromSite)actions.put(new JSONObject().put("id","site").put("label","Плеер сайта").put("primary",false));
                    actions.put(new JSONObject().put("id","retry").put("label","Повторить").put("primary",!picker && !decoding && (local || torrent)));
                    String text=decoding?"Устройство не смогло декодировать это видео. Выберите раздачу в H.264 (AVC) или другом качестве.":
                            local?"Файл недоступен или его формат не поддерживается.":
                            torrent?"Раздача не отдала файл: участников мало или они пропали. Попробуйте ещё раз или выберите другую раздачу.":"Видеосервер не отдал поток.";
                    overlayEvent("error",new JSONObject().put("title","Не удалось воспроизвести видео").put("text",text).put("actions",actions));
                }catch(org.json.JSONException ignored){}
            }
        });
        ui.post(stateTicker);
        overlay=new WebView(this);
        overlay.setBackgroundColor(Color.TRANSPARENT);
        overlay.getSettings().setJavaScriptEnabled(true);
        overlay.getSettings().setAllowFileAccess(false);
        overlay.setVerticalScrollBarEnabled(false);
        overlay.setHorizontalScrollBarEnabled(false);
        overlay.setFocusable(true);
        overlay.setFocusableInTouchMode(true);
        overlay.addJavascriptInterface(new OverlayBridge(),"Native");
        overlay.setWebViewClient(new androidx.webkit.WebViewClientCompat(){
            private final androidx.webkit.WebViewAssetLoader assets=new androidx.webkit.WebViewAssetLoader.Builder()
                    .addPathHandler("/assets/",new androidx.webkit.WebViewAssetLoader.AssetsPathHandler(PlayerActivity.this)).build();
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest request){
                return assets.shouldInterceptRequest(request.getUrl());
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){return true;}
        });
        screen.addView(overlay,new FrameLayout.LayoutParams(-1,-1));
        overlay.loadUrl("https://appassets.androidplatform.net/assets/player/index.html");
        overlay.requestFocus();
        if(detail.optBoolean("saveOffline") && savable)download();
        player.prepare();
        if(!gate && !holdForResume)player.play();
    }
    private final Runnable stateTicker=new Runnable(){public void run(){
        if(player==null)return;
        pushState();
        ui.postDelayed(this,250);
    }};
    private void pushState(){
        if(player==null || overlay==null || !overlayReady)return;
        try{
            JSONObject s=new JSONObject()
                    .put("pos",player.getCurrentPosition()).put("dur",Math.max(0,player.getDuration()))
                    .put("buf",player.getBufferedPosition())
                    .put("playing",player.getPlayWhenReady() && player.getPlaybackState()!=Player.STATE_ENDED)
                    .put("buffering",player.getPlaybackState()==Player.STATE_BUFFERING)
                    .put("ready",player.getPlaybackState()==Player.STATE_READY || player.getPlaybackState()==Player.STATE_ENDED)
                    .put("rate",(double)userRate);
            overlay.evaluateJavascript("window.SeansPlayer&&SeansPlayer.state("+s+")",null);
        }catch(org.json.JSONException ignored){}
    }
    private void overlayEvent(String type,JSONObject data){
        if(overlay==null)return;
        if(!overlayReady){pendingEvents.add(new String[]{type,data==null?"null":data.toString()});return;}
        overlay.evaluateJavascript("window.SeansPlayer&&SeansPlayer.event("+JSONObject.quote(type)+","+(data==null?"null":data.toString())+")",null);
    }
    @androidx.annotation.OptIn(markerClass = androidx.media3.common.util.UnstableApi.class)
    private void updateTracks(){
        if(player==null)return;
        try{
            JSONObject result=new JSONObject();
            JSONArray options=new JSONArray();
            TreeMap<Integer,TrackSelectionOverride> heights=VideoQuality.tracks(player);
            boolean fixed=player.getTrackSelectionParameters().overrides.values().stream().anyMatch(o->o.getType()==C.TRACK_TYPE_VIDEO);
            Format current=player.getVideoFormat();
            if(heights.size()>1 && !local){
                options.put(new JSONObject().put("id",0).put("label","Авто"));
                for(int h:heights.descendingKeySet())options.put(new JSONObject().put("id",h).put("label",h+"p"));
            }
            result.put("quality",new JSONObject().put("options",options).put("current",fixed && current!=null?current.height:0));
            result.put("audio",AudioMenu.list(player,C.TRACK_TYPE_AUDIO));
            result.put("text",AudioMenu.list(player,C.TRACK_TYPE_TEXT));
            trackSnapshot=result.toString();
        }catch(org.json.JSONException ignored){}
        overlayEvent("tracks",null);
    }
    @androidx.annotation.OptIn(markerClass = androidx.media3.common.util.UnstableApi.class)
    private void applyHeight(int height){
        if(player==null)return;
        TreeMap<Integer,TrackSelectionOverride> tracks=VideoQuality.tracks(player);
        TrackSelectionParameters.Builder selection=player.getTrackSelectionParameters().buildUpon().clearOverridesOfType(C.TRACK_TYPE_VIDEO);
        if(tracks.containsKey(height))selection.setOverrideForType(tracks.get(height));
        player.setTrackSelectionParameters(selection.build());
    }
    // Quality saved for the season (or «always maximum») is asked before the first frame, as before.
    @androidx.annotation.OptIn(markerClass = androidx.media3.common.util.UnstableApi.class)
    private void nativeQuality(){
        if(player==null)return;
        ExoPlayer target=player;
        TreeMap<Integer,TrackSelectionOverride> tracks=VideoQuality.tracks(target);
        // Переход с прошлой серии: то же качество, если оно есть у этой серии, без вопроса.
        int carry=getIntent().getIntExtra("carryHeight",-1);
        if(carry==0 || (carry>0 && tracks.containsKey(carry))){
            applyHeight(carry);
            if(!holdForResume){if(foreground)target.play();else resumePlay=true;}
            return;
        }
        quality.choose(new ArrayList<>(tracks.keySet()),0,false,"Авто",height->{
            if(target!=player || isFinishing())return;
            applyHeight(height);
            if(holdForResume)return;
            if(foreground)target.play();else resumePlay=true;
        },this::finish);
    }
    private void download(){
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
            runOnUiThread(()->android.widget.Toast.makeText(this,text,android.widget.Toast.LENGTH_LONG).show());
        }).start();
    }
    private String overlayConfig(){
        try{
            JSONObject source=sources.optJSONObject(selected);
            String show=item.optString("title"), episode=detail.optString("title");
            boolean picker=detail.optBoolean("torrentPicker");
            String action=local?"":picker?"Раздача":detail.optBoolean("seriesChoice") || sources.length()>1?"Источник":"";
            String subtitle=show.isEmpty() || episode.equals(show)?"":episode;
            if(tv && source!=null && "torrentLocal".equals(source.optString("type"))){
                java.util.regex.Matcher part=java.util.regex.Pattern.compile("Сезон ([0-9]+) · серия ([0-9]+)$").matcher(episode);
                subtitle=part.find()?part.group():"";
            }
            JSONObject c=new JSONObject()
                    .put("mode",tv?"tv":"phone")
                    .put("title",show.isEmpty()?episode:show)
                    .put("subtitle",subtitle)
                    .put("sourceLabel",local?"Загрузка":source==null?"":source.optString("label"))
                    .put("sourceAction",action)
                    .put("hasNext",hasNextEpisode())
                    .put("hasPrev",detail.optBoolean("seriesPrev") || detail.optBoolean("torrentPrev"))
                    .put("savable",savable)
                    .put("poster",item.optString("poster",item.optString("image")))
                    .put("skip",85);
            if(holdForResume)c.put("resume",new JSONObject().put("pos",seek/1000.0).put("dur",History.duration(this,detail.optString("page"))/1000.0));
            return c.toString();
        }catch(org.json.JSONException e){return "{}";}
    }
    /** Commands from the overlay page. Methods run on a WebView thread, so the player is touched on the main thread. */
    private final class OverlayBridge {
        @JavascriptInterface public String config(){return overlayConfig();}
        @JavascriptInterface public String tracks(){return trackSnapshot;}
        @JavascriptInterface public String levels(){
            android.media.AudioManager audio=getSystemService(android.media.AudioManager.class);
            float bright=getWindow().getAttributes().screenBrightness;
            if(bright<0)try{bright=android.provider.Settings.System.getInt(getContentResolver(),android.provider.Settings.System.SCREEN_BRIGHTNESS)/255f;}catch(Exception e){bright=0.5f;}
            try{
                return new JSONObject().put("volume",audio.getStreamVolume(android.media.AudioManager.STREAM_MUSIC))
                        .put("max",audio.getStreamMaxVolume(android.media.AudioManager.STREAM_MUSIC)).put("brightness",(double)bright).toString();
            }catch(org.json.JSONException e){return "null";}
        }
        @JavascriptInterface public void command(String name,String arg){runOnUiThread(()->overlayCommand(name,arg));}
    }
    private void overlayCommand(String name,String arg){
        if(isFinishing() || isDestroyed())return;
        if("ready".equals(name)){
            overlayReady=true;
            for(String[] e:pendingEvents)overlay.evaluateJavascript("window.SeansPlayer&&SeansPlayer.event("+JSONObject.quote(e[0])+","+e[1]+")",null);
            pendingEvents.clear();
            pushState();
            return;
        }
        if("back".equals(name)){finish();return;}
        if("source".equals(name)){chooseSource();return;}
        if("next".equals(name)){
            goNextEpisode();return;
        }
        if("prev".equals(name)){
            goPrevEpisode();return;
        }
        if("retry".equals(name)){resolve();return;}
        if("site".equals(name)){siteOnly=true;resolve();return;}
        if("download".equals(name)){download();return;}
        if("volume".equals(name)){
            try{getSystemService(android.media.AudioManager.class).setStreamVolume(android.media.AudioManager.STREAM_MUSIC,Integer.parseInt(arg),0);}catch(Exception ignored){}
            return;
        }
        if("brightness".equals(name)){
            try{
                WindowManager.LayoutParams attrs=getWindow().getAttributes();
                attrs.screenBrightness=Math.max(0.02f,Math.min(1f,Float.parseFloat(arg)));
                getWindow().setAttributes(attrs);
            }catch(NumberFormatException ignored){}
            return;
        }
        if(player==null)return;
        switch(name){
            case "play": if(player.getPlaybackState()==Player.STATE_ENDED)player.seekTo(0); player.play(); break;
            case "pause": player.pause(); break;
            case "seek": try{player.seekTo(Long.parseLong(arg));}catch(NumberFormatException ignored){} break;
            case "rate":
                try{
                    float r=Float.parseFloat(arg);
                    player.setPlaybackSpeed(r);
                    // Удержание пальцем даёт временное 2×, выбранная скорость остаётся прежней.
                    if(!"2".equals(arg) || userRate==2f)userRate=r;
                }catch(NumberFormatException ignored){}
                break;
            case "quality": try{applyHeight(Integer.parseInt(arg));}catch(NumberFormatException ignored){} break;
            case "audio": try{AudioMenu.pick(this,player,trackSeries(),C.TRACK_TYPE_AUDIO,Integer.parseInt(arg));}catch(NumberFormatException ignored){} break;
            case "text": try{AudioMenu.pick(this,player,trackSeries(),C.TRACK_TYPE_TEXT,Integer.parseInt(arg));}catch(NumberFormatException ignored){} break;
            case "resume":
                holdForResume=false;
                if("restart".equals(arg)){
                    player.seekTo(0);seek=0;
                    History.save(this,item,detail.optString("page"),detail.optString("title"),0,0,false);
                }
                player.play();
                break;
        }
        pushState();
    }
    @Override public void onBackPressed() {
        if(overlay==null || !overlayReady){super.onBackPressed();return;}
        overlay.evaluateJavascript("window.SeansPlayer?SeansPlayer.back():false",value->{
            if(!"true".equals(value) && !isFinishing())finish();
        });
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
        ui.removeCallbacks(save); ui.removeCallbacks(stateTicker); record();
        if (player!=null) { playerView.setPlayer(null); player.release(); player=null; }
        if (overlay!=null) {
            WebView v=overlay; overlay=null; overlayReady=false; pendingEvents.clear();
            if (v.getParent() instanceof ViewGroup) ((ViewGroup)v.getParent()).removeView(v);
            v.destroy();
        }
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
        if(switching!=null && switching.get()==this)switching=null;
        if(quality!=null)quality.close();
        ++generation; ui.removeCallbacksAndMessages(null); releasePlayer(); destroyBrowser(); super.onDestroy();
    }
}
