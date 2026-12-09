package com.harsh.voco;

import android.content.Context;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

/**
 * Periodic WorkManager watchdog (~6 hours with flex window) that survives app restarts
 * and device reboots, ensuring upcoming 7-day Morning Note alarms exist and recovering any
 * missed Morning Note within the day's active window.
 */
public class VocoMorningWatchdogWorker extends Worker {
    private static final String TAG = "VocoMorningWatchdog";

    public VocoMorningWatchdogWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        try {
            Context appContext = getApplicationContext();
            Log.d(TAG, "Watchdog running ensureMorningState");
            VocoAlarmScheduler.ensureMorningState(appContext, "watchdog");
            return Result.success();
        } catch (Exception e) {
            Log.e(TAG, "Watchdog error: " + e.getMessage(), e);
            return Result.retry();
        }
    }
}
