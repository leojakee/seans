package app.seans.cinema;

import android.app.Activity;
import android.webkit.WebView;
import android.widget.Toast;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.Tracks;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Locale;

final class AudioMenu {
    private static final String OFF="off";
    private static final String TRACKS="seriesTracks";
    private static final int WEB_AUDIO=-1;

    private static final class Choice {
        final String name;
        final String label;
        final String key;
        final TrackSelectionOverride override;
        final boolean selected;
        Choice(Tracks.Group group,int index,int position) {
            Format format=group.getTrackFormat(index);
            String label=format.label==null?"":format.label;
            this.label=label;
            String tag=format.language==null || "und".equals(format.language)?"":format.language;
            String language=tag.isEmpty()?"":Locale.forLanguageTag(tag).getDisplayLanguage(Locale.forLanguageTag("ru"));
            name=label.isEmpty()?(language.isEmpty()?"Дорожка "+(position+1):language):
                    label+(language.isEmpty() || label.equalsIgnoreCase(language)?"":" · "+language);
            key=new JSONArray().put(tag).put(label).put(format.roleFlags)
                    .put(label.isEmpty() && tag.isEmpty()?position:-1).toString();
            override=new TrackSelectionOverride(group.getMediaTrackGroup(),index);
            selected=group.isTrackSelected(index);
        }
    }

    private static ArrayList<Choice> options(Tracks tracks,int type) {
        ArrayList<Choice> choices=new ArrayList<>();
        for(Tracks.Group group:tracks.getGroups()){
            if(group.getType()!=type)continue;
            for(int i=0;i<group.length;i++)
                if(group.isTrackSupported(i))choices.add(new Choice(group,i,choices.size()));
        }
        return choices;
    }

    private static JSONObject preferences(Activity activity) {
        try{return new JSONObject(History.prefs(activity).getString(TRACKS,"{}"));}
        catch(org.json.JSONException e){return new JSONObject();}
    }

    private static void save(Activity activity,String series,int type,String key) {
        if(series.isEmpty())return;
        try{
            JSONObject data=preferences(activity), row=data.optJSONObject(series);
            if(row==null)row=new JSONObject();
            row.put(String.valueOf(type),key);data.put(series,row);
            History.prefs(activity).edit().putString(TRACKS,data.toString()).apply();
        }catch(org.json.JSONException ignored){}
    }

    private static void select(Player player,int type,Choice choice) {
        var builder=player.getTrackSelectionParameters().buildUpon()
                .clearOverridesOfType(type).setTrackTypeDisabled(type,choice==null);
        if(choice!=null)builder.setOverrideForType(choice.override);
        player.setTrackSelectionParameters(builder.build());
    }

    /** Changes are saved only after a viewer chooses a track. */
    static void nativeTracks(Activity activity,Player player,PlayerDesign design,String series,int type) {
        if(player==null)return;
        ArrayList<Choice> choices=options(player.getCurrentTracks(),type);
        if(choices.isEmpty()){unavailable(activity);return;}
        boolean subtitles=type==C.TRACK_TYPE_TEXT;
        ArrayList<String> names=new ArrayList<>();
        if(subtitles)names.add("Выключены");
        int selected=subtitles?0:-1;
        for(Choice choice:choices){
            if(choice.selected)selected=names.size();
            names.add(choice.name);
        }
        PlayerDesign.Panel dialog=design.beginDialog(subtitles?"Субтитры":"Озвучка");
        dialog.options(names,selected,i->{
            Choice choice=subtitles && i==0?null:choices.get(subtitles?i-1:i);
            select(player,type,choice);
            save(activity,series,type,choice==null?OFF:choice.key);
            dialog.dismiss();
        });
        dialog.show();
    }

    /** Tracks for the player overlay: [{name,on}], in the order {@link #pick} takes. */
    static JSONArray list(Player player,int type) {
        JSONArray rows=new JSONArray();
        if(player==null)return rows;
        boolean disabled=player.getTrackSelectionParameters().disabledTrackTypes.contains(type);
        for(Choice choice:options(player.getCurrentTracks(),type)){
            try{rows.put(new JSONObject().put("name",choice.name).put("on",choice.selected && !disabled));}
            catch(org.json.JSONException ignored){}
        }
        return rows;
    }

    /** index -1 turns subtitles off. The choice is remembered for the series, as in the old menu. */
    static void pick(Activity activity,Player player,String series,int type,int index) {
        if(player==null)return;
        ArrayList<Choice> choices=options(player.getCurrentTracks(),type);
        Choice choice=index>=0 && index<choices.size()?choices.get(index):null;
        if(choice==null && type!=C.TRACK_TYPE_TEXT)return;
        select(player,type,choice);
        save(activity,series,type,choice==null?OFF:choice.key);
    }

    static Player.Listener restore(Activity activity,Player player,String series) {
        JSONObject saved=series.isEmpty()?null:preferences(activity).optJSONObject(series);
        return new Player.Listener(){
            private final java.util.Set<Integer> applied=new java.util.HashSet<>();
            @Override public void onTracksChanged(Tracks tracks){
                if(saved==null)return;
                for(int type:new int[]{C.TRACK_TYPE_AUDIO,C.TRACK_TYPE_TEXT}){
                    String key=saved.optString(String.valueOf(type));
                    // A voice-over chosen earlier in the Collaps site player: Collaps now plays in
                    // «Сеанс Видео» with the same names, so the choice carries over by name.
                    String webVoice=type==C.TRACK_TYPE_AUDIO && key.isEmpty()?saved.optString(String.valueOf(WEB_AUDIO)):"";
                    if((key.isEmpty() && webVoice.isEmpty()) || applied.contains(type))continue;
                    ArrayList<Choice> choices=options(tracks,type);
                    if(choices.isEmpty())continue;
                    applied.add(type);
                    if(!webVoice.isEmpty()){
                        for(Choice choice:choices)
                            if(webVoice.equalsIgnoreCase(choice.label)){if(!choice.selected)select(player,type,choice);break;}
                        continue;
                    }
                    if(type==C.TRACK_TYPE_TEXT && OFF.equals(key)){select(player,type,null);continue;}
                    Choice match=null;
                    for(Choice choice:choices){
                        if(!key.equals(choice.key))continue;
                        if(match!=null){match=null;break;}
                        match=choice;
                    }
                    if(match!=null && !match.selected)select(player,type,match);
                }
            }
        };
    }
    private static String webScript(Activity activity) {
        try(java.io.InputStream in=activity.getAssets().open("web-audio.js"); java.util.Scanner scanner=new java.util.Scanner(in,"UTF-8")){
            return scanner.useDelimiter("\\A").next();
        }catch(Exception e){return "";}
    }

    static void restoreWeb(Activity activity,WebView web,String series) {
        JSONObject saved=series.isEmpty()?null:preferences(activity).optJSONObject(series);
        String choice=saved==null?"":saved.optString(String.valueOf(WEB_AUDIO));
        if(choice.isEmpty())return;
        String script=webScript(activity);
        if(script.isEmpty())return;
        String select=script+"("+JSONObject.quote(choice)+")";
        web.post(new Runnable() {
            int attempts=0;
            @Override public void run() {
                if(activity.isFinishing() || !web.isAttachedToWindow())return;
                web.evaluateJavascript(select,value->{
                    if(!"true".equals(value) && ++attempts<12)web.postDelayed(this,400);
                });
            }
        });
    }

    static void collaps(Activity activity,WebView web,PlayerDesign design,String series) {
        String script=webScript(activity);
        if(script.isEmpty()){unavailable(activity);return;}
        web.evaluateJavascript(script+"(null)",value->{
            if(activity.isFinishing() || !web.isAttachedToWindow())return;
            try{
                JSONArray rows=new JSONArray(value);if(rows.length()==0){unavailable(activity);return;}
                String[] labels=new String[rows.length()];int selected=-1;
                for(int i=0;i<labels.length;i++){
                    JSONObject row=rows.getJSONObject(i);labels[i]=row.getString("name");
                    if(row.optBoolean("active"))selected=i;
                }
                PlayerDesign.Panel dialog=design.beginDialog("Озвучка");
                dialog.options(Arrays.asList(labels),selected,i->{
                    web.evaluateJavascript(script+"("+JSONObject.quote(labels[i])+")",result->{
                        if("true".equals(result))save(activity,series,WEB_AUDIO,labels[i]);
                    });
                    dialog.dismiss();
                });
                dialog.show();
            }catch(Exception e){unavailable(activity);}
        });
    }
    private static void unavailable(Activity a){Toast.makeText(a,"Плеер пока не сообщил о доступных дорожках",Toast.LENGTH_SHORT).show();}
}
