package com.harsh.voco;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.SystemClock;
import android.util.Log;

public class VocoBootReceiver extends BroadcastReceiver {
    private static final String TAG = "VocoBootReceiver";

    @Override
    public void onReceive(Context context, Intent intent) {
        final PendingResult pendingResult = goAsync();
        new Thread(() -> {
            try {
                handleBoot(context, intent);
            } finally {
                pendingResult.finish();
            }
        }).start();
    }

    private void handleBoot(Context context, Intent intent) {
        String action = intent != null ? intent.getAction() : null;
        Log.d(TAG, "System event received in VocoBootReceiver: " + action);
        VocoAlarmScheduler.logMorningDebug(context, "BOOT_RECEIVER_TRIGGERED: action=" + action + " unlocked=" + VocoAlarmScheduler.isUserUnlocked(context));

        // Direct Boot (LOCKED_BOOT_COMPLETED before device PIN/pattern unlock):
        // CE SharedPreferences & WorkManager are unavailable until unlock, so restore 7-day
        // alarms safely from Device-Encrypted storage without touching CE state.
        if (!VocoAlarmScheduler.isUserUnlocked(context)) {
            VocoAlarmScheduler.restoreScheduleAlarmsDirectBoot(context);
            return;
        }

        SharedPreferences prefs = VocoAlarmScheduler.getPrefs(context);
        boolean scheduleEnabled = prefs.getBoolean(VocoAlarmScheduler.KEY_SCHEDULE_ENABLED, false);
        boolean remindersEnabled = prefs.getBoolean(VocoAlarmScheduler.KEY_ENABLED, false);

        String sourceTag = "boot";
        if (Intent.ACTION_USER_UNLOCKED.equals(action)) {
            sourceTag = "user_unlock";
        } else if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            sourceTag = "app_update";
        } else if (Intent.ACTION_TIME_CHANGED.equals(action)) {
            sourceTag = "time_set";
        } else if (Intent.ACTION_TIMEZONE_CHANGED.equals(action)) {
            sourceTag = "timezone_changed";
        }

        // 1. Restore Daily Schedule (7-day setAlarmClock alarms + WorkManager watchdog + missed recovery)
        if (scheduleEnabled) {
            Log.d(TAG, "Restoring Daily Schedule via ensureMorningState (" + sourceTag + ")");
            VocoAlarmScheduler.ensureMorningState(context, sourceTag);
        }

        // 2. Restore active interval reminder alarms if reminders were running
        if (remindersEnabled) {
            int intervalMins = prefs.getInt(VocoAlarmScheduler.KEY_INTERVAL, 5);
            if (intervalMins < 1) intervalMins = 1;

            // Fresh schedule generation token after system event
            long newGeneration = System.currentTimeMillis();
            long nowElapsed = SystemClock.elapsedRealtime();
            long targetElapsed = nowElapsed + (intervalMins * 60 * 1000L);

            VocoAlarmScheduler.scheduleNextAlarm(context, targetElapsed, intervalMins, newGeneration);
            Log.d(TAG, "Restored active Voco reminders on " + action + " with gen=" + newGeneration + ". Next in " + intervalMins + " mins.");
        } else if (!scheduleEnabled) {
            Log.d(TAG, "Neither reminders nor daily schedule were active. No alarms scheduled.");
        }

        // 3. In Strict Mode, restore any pending strict notifications via reconciliation
        if (VocoAlarmScheduler.isStrictMode(context)) {
            Log.d(TAG, "Reconciling strict reminder notifications on system boot");
            VocoAlarmScheduler.reconcileStrictNotifications(context);
        }

        // 4. Reconcile persistent morning note even if Daily Schedule was later toggled or still unread
        VocoAlarmScheduler.reconcileMorningNoteNotification(context);
    }
}
