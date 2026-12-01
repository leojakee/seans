package app.seans.cinema;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.work.Data;
import androidx.work.OneTimeWorkRequest;
import androidx.work.WorkManager;

public final class DownloadAction extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent){
        String action=intent.getAction(),id=intent.getStringExtra("id");
        if(id==null || !("resume".equals(action) || "pause".equals(action) || "delete".equals(action)))return;
        Data data=new Data.Builder().putString("id",id).putString("notificationAction",action).build();
        WorkManager.getInstance(context).enqueue(new OneTimeWorkRequest.Builder(OfflineDownload.class).setInputData(data).build());
    }
}
