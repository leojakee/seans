package app.seans.cinema;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.os.Build;
import org.json.JSONArray;
import org.json.JSONObject;
import java.time.Instant;

final class ErrorJournal {
    private static final int LIMIT=30;
    private static final String STORE="error-journal";

    private static JSONArray entries(Context context){
        String text=context.getSharedPreferences(STORE,0).getString("entries","[]");
        try{return new JSONArray(text);}
        catch(org.json.JSONException ignored){return new JSONArray();}
    }

    /** Store categories and exception types only: exception messages can contain signed URLs or API keys. */
    static synchronized void add(Context context,String operation,String type){
        if(operation==null || type==null || !operation.matches("[A-Za-z][A-Za-z0-9_-]{0,44}") ||
                !type.matches("[A-Za-z][A-Za-z0-9_-]{0,64}"))return;
        JSONArray old=entries(context), next=new JSONArray();
        int start=Math.max(0,old.length()-LIMIT+1);
        for(int i=start;i<old.length();i++)next.put(old.optJSONObject(i));
        try {
            next.put(new JSONObject().put("at",Instant.now().toString()).put("operation",operation).put("type",type));
            context.getSharedPreferences(STORE,0).edit().putString("entries",next.toString()).apply();
        } catch(org.json.JSONException ignored){}
    }

    static String report(Context context){
        String version="";
        try{
            PackageInfo info=context.getPackageManager().getPackageInfo(context.getPackageName(),0);
            version=info.versionName;
        }catch(android.content.pm.PackageManager.NameNotFoundException ignored){}
        StringBuilder text=new StringBuilder("Сеанс ").append(version).append("\nAndroid API ").append(Build.VERSION.SDK_INT);
        JSONArray rows=entries(context);
        if(rows.length()==0)text.append("\nОшибок в журнале пока нет.");
        for(int i=0;i<rows.length();i++){
            JSONObject row=rows.optJSONObject(i);
            if(row!=null)text.append('\n').append(row.optString("at")).append(" · ")
                    .append(row.optString("operation")).append(" · ").append(row.optString("type"));
        }
        return text.toString();
    }
}
