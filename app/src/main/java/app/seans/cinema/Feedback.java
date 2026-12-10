package app.seans.cinema;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONObject;

/** Sends a feedback row to the Google Apps Script web app behind R.string.feedback_url. */
final class Feedback {
    private static final java.util.Set<String> KINDS=new java.util.HashSet<>(java.util.Arrays.asList("Ошибка","Идея","Другое"));

    static JSONObject send(Context context,JSONObject a) throws Exception {
        String url=context.getString(R.string.feedback_url);
        if(url.isEmpty())throw new IllegalStateException("Обратная связь не подключена в этой сборке.");
        String text=a.optString("text").trim(), kind=a.optString("kind"), contact=a.optString("contact").trim();
        if(text.length()<3 || text.length()>2000)throw new IllegalArgumentException("Напишите сообщение длиной до 2000 символов.");
        if(!KINDS.contains(kind))kind="Другое";
        if(contact.length()>100)contact=contact.substring(0,100);
        String version="";
        try{
            PackageInfo info=context.getPackageManager().getPackageInfo(context.getPackageName(),0);
            // getLongVersionCode() appeared in Android 9: on Android 8 it would crash the app instead of sending.
            long code=Build.VERSION.SDK_INT>=28?info.getLongVersionCode():info.versionCode;
            version=info.versionName+" ("+code+")";
        }catch(android.content.pm.PackageManager.NameNotFoundException ignored){}
        JSONArray errors=ErrorJournal.entries(context);
        StringBuilder recent=new StringBuilder();
        for(int i=Math.max(0,errors.length()-5);i<errors.length();i++){
            JSONObject row=errors.optJSONObject(i);
            if(row==null)continue;
            if(recent.length()>0)recent.append('\n');
            recent.append(row.optString("at")).append(" · ").append(row.optString("operation")).append(" · ").append(row.optString("type"));
        }
        JSONObject body=new JSONObject()
                .put("token",context.getString(R.string.feedback_token))
                .put("kind",kind).put("text",text).put("contact",contact)
                .put("version",version)
                .put("device",(Build.MANUFACTURER+" "+Build.MODEL).trim())
                .put("android",Build.VERSION.RELEASE+" (API "+Build.VERSION.SDK_INT+")")
                .put("mode","tv".equals(a.optString("mode"))?"Телевизор":"Телефон")
                .put("place",clip(a.optString("place"),200))
                .put("errors",recent.toString());
        // Apps Script answers a POST with a redirect to the result page; the row is already written by then.
        org.jsoup.Connection.Response response=org.jsoup.Jsoup.connect(url).method(org.jsoup.Connection.Method.POST)
                .header("Content-Type","application/json").requestBody(body.toString())
                .ignoreContentType(true).ignoreHttpErrors(true).followRedirects(true)
                .timeout(15000).maxBodySize(100_000).execute();
        String answer=response.body().trim();
        if(response.statusCode()!=200 || !answer.startsWith("{"))throw new java.io.IOException("Сервер обратной связи ответил "+response.statusCode());
        JSONObject result=new JSONObject(answer);
        if(!result.optBoolean("ok"))throw new java.io.IOException(result.optString("error","Сообщение не принято"));
        return new JSONObject().put("ok",true);
    }

    private static String clip(String value,int max){ return value.length()>max?value.substring(0,max):value; }
}
