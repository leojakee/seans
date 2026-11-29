package app.seans.cinema;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.widget.Switch;
import android.widget.LinearLayout;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.Tracks;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Map;
import java.util.TreeMap;
import java.util.function.IntConsumer;

final class VideoQuality {
    static final String MAXIMUM="maximum";
    static final int ASK=-2;
    private static final int BEST=-1;
    private final Activity activity;
    private final PlayerDesign design;
    private final String season;
    private final SharedPreferences prefs;
    private PlayerDesign.Panel dialog;

    static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("video-quality",Context.MODE_PRIVATE);
    }
    static boolean maximum(Context context) { return preferences(context).getBoolean(MAXIMUM,false); }
    static String seasonKey(String key) { return "season:"+key; }

    VideoQuality(Activity activity, JSONObject detail, PlayerDesign design) {
        this.activity=activity;
        this.design=design;
        String key=detail.optString("qualitySeason");
        season=key.isEmpty()?"":seasonKey(key);
        prefs=preferences(activity);
    }
    boolean beforePlayback() { return !season.isEmpty() || maximum(activity); }

    // 0 keeps the player's default. BEST is resolved against each episode's own tracks.
    void choose(ArrayList<Integer> heights,int current,boolean manual,String defaultLabel,IntConsumer apply,Runnable cancel) {
        if(activity.isFinishing() || activity.isDestroyed() || dialog!=null)return;
        heights=new ArrayList<>(heights);
        heights.sort(Collections.reverseOrder());
        int saved=season.isEmpty()?ASK:prefs.getInt(season,ASK);
        int preferred=maximum(activity)?BEST:saved;
        int highest=heights.isEmpty()?0:heights.get(0);
        if(!manual && (heights.isEmpty() || preferred==BEST || preferred==0 || heights.contains(preferred))){
            apply.accept(heights.isEmpty()?0:preferred==BEST?highest:preferred);
            return;
        }

        ArrayList<Integer> values=new ArrayList<>();
        ArrayList<String> labels=new ArrayList<>();
        values.add(0);labels.add(defaultLabel);
        if(highest>0){
            values.add(BEST);labels.add("Максимальное ("+highest+"p)");
            for(int h:heights){values.add(h);labels.add(h+"p");}
        }
        int index=values.indexOf(manual?current:preferred);
        if(index<0)index=Math.max(0,values.indexOf(current));
        int[] selected={index};
        PlayerDesign.Panel panel=design.beginDialog("Качество видео");
        if(saved>0 && !heights.contains(saved) && !manual)
            panel.note("Сохранённое качество "+saved+"p недоступно для этой серии.");
        panel.options(labels,index,choice -> selected[0]=choice);
        Switch remember=new Switch(activity);
        remember.setText("Запомнить для этого сезона");
        remember.setMinHeight(design.dp(44));
        remember.setChecked(saved!=ASK);
        design.styleSwitch(remember);
        if(!season.isEmpty())panel.body.addView(remember,new LinearLayout.LayoutParams(-1,-2));
        panel.addAction(manual ? R.drawable.player_check : R.drawable.player_play,manual?"Применить":"Смотреть",true,()->{
            int choice=values.get(selected[0]);
            if(!season.isEmpty()){
                SharedPreferences.Editor edit=prefs.edit();
                if(remember.isChecked())edit.putInt(season,choice);else edit.remove(season);
                edit.apply();
            }
            panel.dismiss();
            apply.accept(choice==BEST?highest:choice);
        });
        panel.setOnCancelListener(d->cancel.run());
        panel.setOnDismissListener(d->{if(dialog==panel)dialog=null;});
        dialog=panel;
        panel.show();
    }
    void close() {
        if(dialog!=null){dialog.dismiss();dialog=null;}
    }
    @androidx.annotation.OptIn(markerClass = androidx.media3.common.util.UnstableApi.class)
    static TreeMap<Integer,TrackSelectionOverride> tracks(Player player) {
        TreeMap<Integer,TrackSelectionOverride> choices=new TreeMap<>();
        Map<Integer,Integer> rates=new TreeMap<>();
        for(Tracks.Group group:player.getCurrentTracks().getGroups()){
            if(group.getType()!=C.TRACK_TYPE_VIDEO)continue;
            for(int i=0;i<group.length;i++){
                Format f=group.getTrackFormat(i);
                if(f.height<=0 || !group.isTrackSupported(i))continue;
                if(choices.containsKey(f.height) && f.bitrate<=rates.get(f.height))continue;
                choices.put(f.height,new TrackSelectionOverride(group.getMediaTrackGroup(),i));
                rates.put(f.height,f.bitrate);
            }
        }
        return choices;
    }
}
