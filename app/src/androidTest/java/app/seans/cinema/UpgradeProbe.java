package app.seans.cinema;

import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.webkit.WebView;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** Test APK only. Enables CDP in the signed target while the emulator tour is running. */
public final class UpgradeProbe extends Instrumentation {
    private Bundle args;
    @Override public void onCreate(Bundle arguments){super.onCreate(arguments);args=arguments;start();}
    @Override public void onStart(){
        try{
            Context c=getTargetContext();
            String fixture=args.getString("fixture");
            String item="{\"url\":\"https://legacy.example/film\",\"title\":\"Legacy film\"}";
            if(fixture!=null){
                c.getSharedPreferences("settings",0).edit().putString("profile","p123").commit();
                c.getSharedPreferences("library-p123",0).edit().putString("history","[{\"item\":"+item+
                    ",\"page\":\"https://legacy.example/film\",\"title\":\"Legacy film\",\"position\":43210,\"duration\":98765,\"finished\":false}]").commit();
                if(fixture.equals("2.1")){
                    org.json.JSONArray jobs=new org.json.JSONArray();
                    for(int i=1;i<=2;i++){
                        String id=String.format(java.util.Locale.ROOT,"%016x",i);
                        jobs.put(new org.json.JSONObject().put("id",id).put("folder",id).put("pause",true)
                            .put("url","https://legacy.example/"+i+".mp4").put("title",i==1?"First download":"Second download"));
                    }
                    c.getSharedPreferences("offline-video",0).edit().clear().putString("jobs",jobs.toString()).commit();
                }
                if(fixture.equals("single"))c.getSharedPreferences("offline-video",0).edit().clear()
                    .putString("title","Legacy download").putString("url","https://legacy.example/file.mp4").putBoolean("pause",true).commit();
            }
            runOnMainSync(()->WebView.setWebContentsDebuggingEnabled(true));
            android.app.Activity activity=startActivitySync(new Intent().setClassName(c,"app.seans.cinema.MainActivity").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            runOnMainSync(()->WebView.setWebContentsDebuggingEnabled(true));
            if(fixture!=null){
                WebView web=findWeb(activity.getWindow().getDecorView());
                if(web==null)throw new IllegalStateException("Missing WebView");
                String seed="localStorage.setItem('favorites@p123',JSON.stringify(["+item+"]));localStorage.mode='mobile';"+
                    "localStorage.activeProfile='p123';localStorage.profiles=JSON.stringify([{id:'p123',name:'Legacy'}]);"+
                    "localStorage.sites=JSON.stringify(['https://legacy.example']);localStorage.disabledSites=localStorage.sites;";
                boolean ready=false;
                for(int i=0;i<80 && !ready;i++){
                    CountDownLatch latch=new CountDownLatch(1);boolean[] ok={false};
                    runOnMainSync(()->web.evaluateJavascript("typeof showHome==='function'",v->{ok[0]="true".equals(v);latch.countDown();}));
                    latch.await(2,TimeUnit.SECONDS);ready=ok[0];if(!ready)Thread.sleep(150);
                }
                if(!ready)throw new IllegalStateException("App startup failed");
                CountDownLatch saved=new CountDownLatch(1);
                runOnMainSync(()->web.evaluateJavascript(seed,v->{web.reload();saved.countDown();}));
                if(!saved.await(5,TimeUnit.SECONDS))throw new IllegalStateException("Fixture write failed");
            }
            Bundle output=new Bundle();output.putString("fixtureReady","true");sendStatus(1,output);
            // Keep the instrumented target alive until the host finishes this probe.
            Thread.sleep(600000);
            finish(android.app.Activity.RESULT_OK,output);
        }catch(Exception e){Bundle b=new Bundle();b.putString("error",e.toString());finish(android.app.Activity.RESULT_CANCELED,b);}
    }
    private WebView findWeb(android.view.View v){
        if(v instanceof WebView)return (WebView)v;
        if(v instanceof android.view.ViewGroup){android.view.ViewGroup group=(android.view.ViewGroup)v;
            for(int i=0;i<group.getChildCount();i++){WebView found=findWeb(group.getChildAt(i));if(found!=null)return found;}}
        return null;
    }
}
