package app.seans.cinema;

import android.content.Context;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class History {
    /** History of the active profile: "library" for the first one, "library-<id>" for the others. */
    static android.content.SharedPreferences prefs(Context context) {
        String profile = context.getSharedPreferences("settings",0).getString("profile","main");
        return prefs(context,profile);
    }
    static android.content.SharedPreferences prefs(Context context,String profile) {
        return context.getSharedPreferences("main".equals(profile) ? "library" : "library-" + profile,0);
    }
    static JSONArray validateBackup(JSONArray history) throws JSONException {
        if(history.length()>80)throw new JSONException("Too many viewing records");
        JSONArray rows=new JSONArray();
        java.util.Set<String> pages=new java.util.HashSet<>();
        for(int i=0;i<history.length();i++){
            JSONObject row=history.getJSONObject(i), item=row.getJSONObject("item");
            String page=row.getString("page"), url=item.getString("url");
            if(!(page.startsWith("https://") || page.startsWith("content://")) ||
                    !(url.startsWith("https://") || url.startsWith("content://")) || !pages.add(page))
                throw new JSONException("Invalid viewing record");
            item.getString("title");
            rows.put(new JSONObject().put("item",item).put("page",page).put("title",row.getString("title"))
                    .put("position",Math.max(0,row.optLong("position"))).put("duration",Math.max(0,row.optLong("duration")))
                    .put("finished",row.optBoolean("finished")));
        }
        return rows;
    }
    static JSONArray all(Context context) {
        try { return new JSONArray(prefs(context).getString("history","[]")); }
        catch (JSONException e) { return new JSONArray(); }
    }
    static long position(Context context,String page) {
        JSONArray history=all(context);
        for (int i=0; i<history.length(); i++) {
            JSONObject row=history.optJSONObject(i);
            if (row != null && page.equals(row.optString("page"))) return row.optBoolean("finished")?0:row.optLong("position");
        }
        return 0;
    }
    static long duration(Context context,String page) {
        JSONArray history=all(context);
        for (int i=0; i<history.length(); i++) {
            JSONObject row=history.optJSONObject(i);
            if (row != null && page.equals(row.optString("page"))) return row.optLong("duration");
        }
        return 0;
    }
    static void opened(Context context,JSONObject item,String page,String title) {
        JSONArray history=all(context);
        for(int i=0;i<history.length();i++){
            JSONObject row=history.optJSONObject(i);
            if(row!=null && page.equals(row.optString("page")) && !row.optBoolean("finished")){
                save(context,item,page,title,row.optLong("position"),row.optLong("duration"),false);
                return;
            }
        }
        save(context,item,page,title,0,0,false);
    }
    /** Removes one title from "continue watching"; the saved position goes with it. */
    static void forget(Context context,String page) {
        JSONArray old=all(context), rows=new JSONArray();
        for (int i=0; i<old.length(); i++) {
            JSONObject row=old.optJSONObject(i);
            if (row != null && !page.equals(row.optString("page"))) rows.put(row);
        }
        prefs(context).edit().putString("history",rows.toString()).apply();
        WatchNext.remove(context,page);
    }
    static void clear(Context context) {
        JSONArray history=all(context);
        prefs(context).edit().remove("history").apply();
        for(int i=0;i<history.length();i++){
            JSONObject row=history.optJSONObject(i);
            if(row!=null)WatchNext.remove(context,row.optString("page"));
        }
    }
    static void save(Context context,JSONObject item,String page,String title,long position,long duration,boolean finished) {
        try {
            JSONArray old=all(context), rows=new JSONArray();
            rows.put(new JSONObject().put("item",item).put("page",page).put("title",title)
                    .put("position",position).put("duration",Math.max(0,duration)).put("finished",finished));
            for (int i=0; i<old.length() && rows.length()<80; i++) {
                JSONObject row=old.getJSONObject(i);
                if (!page.equals(row.optString("page"))) rows.put(row);
            }
            prefs(context).edit().putString("history",rows.toString()).apply();
            if(!page.startsWith("content://"))WatchNext.update(context,item,page,title,position,duration,finished);
        } catch (JSONException ignored) { }
    }
}
