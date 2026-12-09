package com.harsh.voco;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.SystemClock;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.util.Log;

import org.json.JSONObject;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;

import java.io.File;
import java.io.FileWriter;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;

@CapacitorPlugin(name = "VocoNotificationScheduler", permissions = {
        @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications")
})
public class VocoNotificationPlugin extends Plugin {
    private static final String TAG = "VocoNotificationPlugin";

    // ── Text-to-Speech engine ──
    private TextToSpeech tts;
    private boolean ttsReady = false;

    // ── Single-thread background executor for async word pool syncs ──
    private ExecutorService wordSyncExecutor;
    private final AtomicLong latestWordSyncSeq = new AtomicLong(0);

    private synchronized ExecutorService getWordSyncExecutor() {
        if (wordSyncExecutor == null || wordSyncExecutor.isShutdown()) {
            wordSyncExecutor = Executors.newSingleThreadExecutor(r -> {
                Thread t = new Thread(r, "VocoWordSyncWorker");
                t.setDaemon(true);
                return t;
            });
        }
        return wordSyncExecutor;
    }

    @Override
    public void load() {
        super.load();
        Context ctx = getContext();
        VocoAlarmScheduler.createNotificationChannel(ctx);
        VocoAlarmScheduler.createStrictNotificationChannels(ctx);
        VocoAlarmScheduler.createScheduleNotificationChannel(ctx);
        VocoAlarmScheduler.reconcileStrictNotifications(ctx);
        VocoAlarmScheduler.ensureMorningState(ctx, "app_start");

        // Initialize TTS engine
        tts = new TextToSpeech(getContext(), status -> {
            if (status == TextToSpeech.SUCCESS) {
                int langResult = tts.setLanguage(new Locale("en", "IN"));
                if (langResult == TextToSpeech.LANG_MISSING_DATA || langResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                    tts.setLanguage(Locale.US);
                }
                ttsReady = true;
                Log.d(TAG, "TTS engine initialized successfully");
            } else {
                Log.w(TAG, "TTS engine initialization failed: " + status);
            }
        });
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent != null && intent.hasExtra("quizWordId")) {
            String wordId = intent.getStringExtra("quizWordId");
            JSObject data = new JSObject();
            data.put("wordId", wordId);
            notifyListeners("notificationOpened", data, true);
        }
        if (intent != null && intent.getBooleanExtra(VocoAlarmScheduler.EXTRA_OPEN_MORNING_NOTE, false)) {
            intent.removeExtra(VocoAlarmScheduler.EXTRA_OPEN_MORNING_NOTE);
            JSObject data = new JSObject();
            data.put("openMorningNote", true);
            notifyListeners("morningNoteOpened", data, true);
        }
    }

    @PluginMethod
    public void getLaunchIntent(PluginCall call) {
        android.app.Activity act = getActivity();
        JSObject ret = new JSObject();
        if (act != null && act.getIntent() != null) {
            Intent intent = act.getIntent();
            if (intent.getBooleanExtra(VocoAlarmScheduler.EXTRA_OPEN_MORNING_NOTE, false)) {
                ret.put("openMorningNote", true);
                intent.removeExtra(VocoAlarmScheduler.EXTRA_OPEN_MORNING_NOTE);
            }
            if (intent.hasExtra("quizWordId")) {
                ret.put("quizWordId", intent.getStringExtra("quizWordId"));
                intent.removeExtra("quizWordId");
            }
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void startReminders(PluginCall call) {
        Integer intervalObj = call.getInt("intervalMinutes");
        int intervalMins = (intervalObj != null) ? intervalObj : 5;
        if (intervalMins < 1) {
            intervalMins = 1;
        }

        String wordsJson = call.getString("words", "[]");

        Context ctx = getContext();

        // Clear manual pause state if user explicitly taps Start
        VocoAlarmScheduler.getPrefs(ctx).edit().remove(VocoAlarmScheduler.KEY_SCHEDULE_PAUSED_DATE).apply();

        long generation = VocoAlarmScheduler.startReminderChain(ctx, intervalMins, wordsJson);
        if (generation < 0) {
            JSObject ret = new JSObject();
            ret.put("success", false);
            ret.put("error", "Empty word pool");
            call.resolve(ret);
            return;
        }
        VocoAlarmScheduler.syncDirectBootScheduleMirror(ctx);
        long wallClockTarget = System.currentTimeMillis() + (intervalMins * 60 * 1000L);

        JSObject ret = new JSObject();
        ret.put("success", true);
        ret.put("nextTrigger", wallClockTarget);
        ret.put("generation", generation);
        ret.put("exactAlarmGranted", VocoAlarmScheduler.canScheduleExactAlarms(ctx));
        call.resolve(ret);
    }

    @PluginMethod
    public void stopReminders(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = VocoAlarmScheduler.getPrefs(ctx);

        boolean scheduleEnabled = prefs.getBoolean(VocoAlarmScheduler.KEY_SCHEDULE_ENABLED, false);
        if (scheduleEnabled) {
            String startTimeStr = prefs.getString(VocoAlarmScheduler.KEY_SCHEDULE_START_TIME, "08:00");
            String endTimeStr = prefs.getString(VocoAlarmScheduler.KEY_SCHEDULE_END_TIME, "21:00");
            String daysJson = prefs.getString(VocoAlarmScheduler.KEY_SCHEDULE_DAYS, "[1,2,3,4,5,6,7]");

            int[] startParts = VocoAlarmScheduler.parseHourMinute(startTimeStr, 8, 0);
            int[] endParts = VocoAlarmScheduler.parseHourMinute(endTimeStr, 21, 0);
            java.util.Set<Integer> allowedDays = VocoAlarmScheduler.parseDaysSet(daysJson);

            java.util.Calendar cal = java.util.Calendar.getInstance();
            boolean isInside = VocoAlarmScheduler.isInsideScheduleWindow(cal, startParts[0], startParts[1], endParts[0],
                    endParts[1], allowedDays);

            if (isInside) {
                // Stopped during active window: pause reminders for the rest of today only
                String todayDateStr = VocoAlarmScheduler.getTodayDateString(ctx);
                prefs.edit().putString(VocoAlarmScheduler.KEY_SCHEDULE_PAUSED_DATE, todayDateStr).apply();
                VocoAlarmScheduler.syncDirectBootScheduleMirror(ctx);
                Log.d(TAG, "Manual stop during schedule window: Paused for today (" + todayDateStr + ")");
            }
        }

        VocoAlarmScheduler.cancelAlarms(ctx);
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void markMorningNoteRead(PluginCall call) {
        Context ctx = getContext();
        VocoAlarmScheduler.markMorningNoteRead(ctx);
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    // ─────────────────────────────────────────────
    // Daily Schedule Methods
    // ─────────────────────────────────────────────

    @PluginMethod
    public void saveDailySchedule(PluginCall call) {
        Boolean enabledObj = call.getBoolean("enabled");
        boolean enabled = enabledObj != null ? enabledObj : false;
        String startTime = call.getString("startTime", "08:00");
        String endTime = call.getString("endTime", "21:00");
        String daysJson = call.getString("days", "[1,2,3,4,5,6,7]");
        Boolean notifyObj = call.getBoolean("notifyOnStartEnd");
        boolean notify = notifyObj != null ? notifyObj : true;
        String morningNoteTitle = call.getString("morningNoteTitle", "");
        String morningNoteText = call.getString("morningNoteText", "");
        Boolean persistentObj = call.getBoolean("morningNotePersistent");
        boolean persistent = persistentObj != null ? persistentObj : true;

        Context ctx = getContext();
        SharedPreferences prefs = VocoAlarmScheduler.getPrefs(ctx);
        boolean prevPersistent = VocoAlarmScheduler.isMorningNotePersistent(ctx);
        boolean prevEnabled = prefs.getBoolean(VocoAlarmScheduler.KEY_SCHEDULE_ENABLED, false);
        String prevStartTime = prefs.getString(VocoAlarmScheduler.KEY_SCHEDULE_START_TIME, "08:00");
        int[] newStartParts = VocoAlarmScheduler.parseHourMinute(startTime, 8, 0);
        int[] newEndParts = VocoAlarmScheduler.parseHourMinute(endTime, 21, 0);
        java.util.Set<Integer> allowedDays = VocoAlarmScheduler.parseDaysSet(daysJson);

        SharedPreferences.Editor editor = prefs.edit();
        editor.putBoolean(VocoAlarmScheduler.KEY_SCHEDULE_ENABLED, enabled);
        editor.putString(VocoAlarmScheduler.KEY_SCHEDULE_START_TIME, startTime);
        editor.putString(VocoAlarmScheduler.KEY_SCHEDULE_END_TIME, endTime);
        editor.putString(VocoAlarmScheduler.KEY_SCHEDULE_DAYS, daysJson);
        editor.putBoolean(VocoAlarmScheduler.KEY_SCHEDULE_NOTIFY, notify);
        editor.putString(VocoAlarmScheduler.KEY_SCHEDULE_MORNING_NOTE_TITLE, morningNoteTitle);
        editor.putString(VocoAlarmScheduler.KEY_SCHEDULE_MORNING_NOTE_TEXT, morningNoteText);
        editor.putBoolean(VocoAlarmScheduler.KEY_SCHEDULE_MORNING_NOTE_PERSISTENT, persistent);

        java.util.Calendar nowCal = VocoAlarmScheduler.getEffectiveNowCalendar(ctx);
        if (enabled && (!prevEnabled || !startTime.equals(prevStartTime))) {
            java.util.Calendar todayStart = (java.util.Calendar) nowCal.clone();
            todayStart.set(java.util.Calendar.HOUR_OF_DAY, newStartParts[0]);
            todayStart.set(java.util.Calendar.MINUTE, newStartParts[1]);
            todayStart.set(java.util.Calendar.SECOND, 0);
            todayStart.set(java.util.Calendar.MILLISECOND, 0);
            if (todayStart.getTimeInMillis() > nowCal.getTimeInMillis()) {
                editor.remove(VocoAlarmScheduler.KEY_MORNING_LAST_POSTED_DATE);
                editor.remove(VocoAlarmScheduler.KEY_MORNING_TODAY_STATE);
            }
        }
        editor.apply();
        VocoAlarmScheduler.syncDirectBootScheduleMirror(ctx);

        if (prevPersistent != persistent) {
            VocoAlarmScheduler.onMorningNotePersistentChanged(ctx, persistent);
        }

        if (enabled) {
            VocoAlarmScheduler.setupDailySchedule(ctx);
        } else {
            VocoAlarmScheduler.cancelDailySchedule(ctx);
        }

        boolean isInside = VocoAlarmScheduler.isInsideScheduleWindow(nowCal, newStartParts[0], newStartParts[1],
                newEndParts[0], newEndParts[1], allowedDays);
        String todayDateStr = VocoAlarmScheduler.getTodayDateString(ctx);
        String pausedDate = prefs.getString(VocoAlarmScheduler.KEY_SCHEDULE_PAUSED_DATE, null);

        JSObject ret = new JSObject();
        ret.put("success", true);
        ret.put("enabled", enabled);
        ret.put("isInsideWindow", isInside);
        ret.put("isPausedToday", todayDateStr.equals(pausedDate));
        call.resolve(ret);
    }

    @PluginMethod
    public void getDailySchedule(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = VocoAlarmScheduler.getPrefs(ctx);

        boolean enabled = prefs.getBoolean(VocoAlarmScheduler.KEY_SCHEDULE_ENABLED, false);
        String startTime = prefs.getString(VocoAlarmScheduler.KEY_SCHEDULE_START_TIME, "08:00");
        String endTime = prefs.getString(VocoAlarmScheduler.KEY_SCHEDULE_END_TIME, "21:00");
        String daysJson = prefs.getString(VocoAlarmScheduler.KEY_SCHEDULE_DAYS, "[1,2,3,4,5,6,7]");
        boolean notify = prefs.getBoolean(VocoAlarmScheduler.KEY_SCHEDULE_NOTIFY, true);
        String morningNoteTitle = prefs.getString(VocoAlarmScheduler.KEY_SCHEDULE_MORNING_NOTE_TITLE, "");
        String morningNoteText = prefs.getString(VocoAlarmScheduler.KEY_SCHEDULE_MORNING_NOTE_TEXT, "");
        String pausedDate = prefs.getString(VocoAlarmScheduler.KEY_SCHEDULE_PAUSED_DATE, null);
        String todayDateStr = VocoAlarmScheduler.getTodayDateString(ctx);

        int[] startParts = VocoAlarmScheduler.parseHourMinute(startTime, 8, 0);
        int[] endParts = VocoAlarmScheduler.parseHourMinute(endTime, 21, 0);
        java.util.Set<Integer> allowedDays = VocoAlarmScheduler.parseDaysSet(daysJson);
        java.util.Calendar cal = VocoAlarmScheduler.getEffectiveNowCalendar(ctx);
        boolean isInside = VocoAlarmScheduler.isInsideScheduleWindow(cal, startParts[0], startParts[1], endParts[0],
                endParts[1], allowedDays);
        boolean isPausedToday = todayDateStr.equals(pausedDate);
        boolean remindersRunning = prefs.getBoolean(VocoAlarmScheduler.KEY_ENABLED, false);

        JSObject ret = new JSObject();
        ret.put("enabled", enabled);
        ret.put("startTime", startTime);
        ret.put("endTime", endTime);
        ret.put("days", daysJson);
        ret.put("notifyOnStartEnd", notify);
        ret.put("morningNoteTitle", morningNoteTitle);
        ret.put("morningNoteText", morningNoteText);
        ret.put("morningNotePersistent",
                prefs.getBoolean(VocoAlarmScheduler.KEY_SCHEDULE_MORNING_NOTE_PERSISTENT, true));
        ret.put("isInsideWindow", isInside);
        ret.put("isPausedToday", isPausedToday);
        ret.put("remindersRunning", remindersRunning);
        call.resolve(ret);
    }

    @PluginMethod
    public void cancelDailySchedule(PluginCall call) {
        Context ctx = getContext();
        VocoAlarmScheduler.getPrefs(ctx).edit()
                .putBoolean(VocoAlarmScheduler.KEY_SCHEDULE_ENABLED, false)
                .remove(VocoAlarmScheduler.KEY_SCHEDULE_PAUSED_DATE)
                .apply();
        VocoAlarmScheduler.cancelDailySchedule(ctx);

        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void updateWords(PluginCall call) {
        final String wordsJson = call.getString("words", "[]");
        final Context ctx = getContext().getApplicationContext();
        final long seq = latestWordSyncSeq.incrementAndGet();
        getWordSyncExecutor().execute(() -> {
            try {
                if (seq == latestWordSyncSeq.get()) {
                    VocoAlarmScheduler.updateWordsAndPruneQueue(ctx, wordsJson);
                }
                JSObject ret = new JSObject();
                ret.put("success", true);
                call.resolve(ret);
            } catch (Exception e) {
                Log.e(TAG, "Background updateWords failed", e);
                JSObject ret = new JSObject();
                ret.put("success", false);
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void setStrictMode(PluginCall call) {
        Boolean enabledObj = call.getBoolean("enabled");
        boolean enabled = enabledObj != null ? enabledObj : false;
        Context ctx = getContext();
        VocoAlarmScheduler.setStrictMode(ctx, enabled);
        JSObject ret = new JSObject();
        ret.put("success", true);
        ret.put("enabled", enabled);
        call.resolve(ret);
    }

    @PluginMethod
    public void getStrictMode(PluginCall call) {
        Context ctx = getContext();
        boolean enabled = VocoAlarmScheduler.isStrictMode(ctx);
        JSObject ret = new JSObject();
        ret.put("enabled", enabled);
        call.resolve(ret);
    }

    @PluginMethod
    public void saveTheme(PluginCall call) {
        String themeId = call.getString("themeId", "clean-light");
        Context ctx = getContext();
        VocoAlarmScheduler.setSelectedTheme(ctx, themeId);
        JSObject ret = new JSObject();
        ret.put("success", true);
        ret.put("themeId", themeId);
        call.resolve(ret);
    }

    @PluginMethod
    public void getSavedTheme(PluginCall call) {
        Context ctx = getContext();
        String themeId = VocoAlarmScheduler.getSelectedTheme(ctx);
        JSObject ret = new JSObject();
        ret.put("themeId", themeId);
        call.resolve(ret);
    }

    @PluginMethod
    public void sendTestNotification(PluginCall call) {
        String wordId = call.getString("wordId", "");
        String wordText = call.getString("word", "Vocabulary");
        String meaning = call.getString("meaning", "A set of familiar words within a person's language.");
        String example = call.getString("example", "Reading regularly expands your active vocabulary.");
        String optionsJson = call.getString("options", "[]");
        Integer correctIndexObj = call.getInt("correctIndex");
        int correctIndex = (correctIndexObj != null) ? correctIndexObj : 0;

        java.util.List<String> optionsList = new java.util.ArrayList<>();
        try {
            org.json.JSONArray arr = new org.json.JSONArray(optionsJson);
            for (int i = 0; i < arr.length(); i++) {
                optionsList.add(arr.getString(i));
            }
        } catch (Exception ignored) {
        }

        if (optionsList.size() < 4) {
            optionsList.clear();
            optionsList.add(meaning);
            optionsList.add("Relating to physical strength and bodily endurance.");
            optionsList.add("Relating to cultural traditions and collective social behaviour.");
            optionsList.add("Relating to personal beliefs and individual identity.");
            correctIndex = 0;
        }

        String hindiMeaning = call.getString("hindiMeaning", "");
        String hindiExample = call.getString("hindiExample", "");

        Context ctx = getContext();
        if (VocoAlarmScheduler.isStrictMode(ctx)) {
            VocoAlarmScheduler.StrictCounts strictCounts = VocoAlarmScheduler.getStrictCounts(ctx);
            if (strictCounts.isBacklogPaused) {
                Log.d(TAG, "[VOCO_STRICT] sendTestNotification paused by backlog limit (unsolved="
                        + strictCounts.totalUnsolved + ", limit=" + strictCounts.backlogPauseLimit + ")");
                VocoAlarmScheduler.reconcileStrictNotifications(ctx);
                VocoAlarmScheduler.updateStrictGroupSummary(ctx, strictCounts.totalUnsolved);
                JSObject pausedRet = new JSObject();
                pausedRet.put("success", false);
                pausedRet.put("paused", true);
                pausedRet.put("wordsToSolveToResume", strictCounts.wordsToSolveToResume);
                pausedRet.put("message", strictCounts.formatPausedLine());
                call.resolve(pausedRet);
                return;
            } else {
                try {
                    org.json.JSONObject testItem = new org.json.JSONObject();
                    testItem.put("wordId",
                            wordId != null && !wordId.isEmpty() ? wordId : "test_" + System.currentTimeMillis());
                    testItem.put("wordText", wordText);
                    testItem.put("meaning", meaning);
                    testItem.put("example", example);
                    testItem.put("hindiMeaning", hindiMeaning);
                    testItem.put("hindiExample", hindiExample);
                    testItem.put("correctIndex", correctIndex);
                    testItem.put("isTest", false);
                    org.json.JSONArray optArr = new org.json.JSONArray();
                    for (String op : optionsList)
                        optArr.put(op);
                    testItem.put("options", optArr);
                    VocoAlarmScheduler.postStrictWord(ctx, testItem, true);
                } catch (Exception e) {
                    Log.e(TAG, "Error posting test strict word", e);
                }
            }
        } else {
            // Standard notification delivery: uses exactly the same queue and navigation
            // logic
            VocoAlarmScheduler.showNotification(ctx, wordId, wordText, meaning, example, hindiMeaning, hindiExample,
                    optionsList, correctIndex, false);
        }

        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getQuizStats(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(VocoQuizDialogActivity.PREFS_QUIZ_STATS,
                Context.MODE_PRIVATE);

        int total = prefs.getInt(VocoQuizDialogActivity.KEY_TOTAL_ANSWERED, 0);
        int correct = prefs.getInt(VocoQuizDialogActivity.KEY_CORRECT_ANSWERED, 0);
        String lastWord = prefs.getString(VocoQuizDialogActivity.KEY_LAST_RESULT_WORD, "");
        boolean lastCorrect = prefs.getBoolean(VocoQuizDialogActivity.KEY_LAST_RESULT_CORRECT, false);
        long lastTime = prefs.getLong(VocoQuizDialogActivity.KEY_LAST_RESULT_TIME, 0);

        JSObject ret = new JSObject();
        ret.put("totalAnswered", total);
        ret.put("correctAnswered", correct);
        ret.put("lastWord", lastWord);
        ret.put("lastCorrect", lastCorrect);
        ret.put("lastTime", lastTime);
        call.resolve(ret);
    }

    @PluginMethod
    public void getReminderStatus(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = VocoAlarmScheduler.getPrefs(ctx);
        boolean enabled = prefs.getBoolean(VocoAlarmScheduler.KEY_ENABLED, false);
        int intervalMins = prefs.getInt(VocoAlarmScheduler.KEY_INTERVAL, 5);
        long nextTrigger = prefs.getLong(VocoAlarmScheduler.KEY_NEXT_TRIGGER, 0);
        long generation = prefs.getLong(VocoAlarmScheduler.KEY_SCHEDULE_GENERATION, -1L);

        JSObject ret = new JSObject();
        ret.put("active", enabled);
        ret.put("intervalMinutes", intervalMins);
        ret.put("nextTrigger", nextTrigger);
        ret.put("generation", generation);
        ret.put("exactAlarmGranted", VocoAlarmScheduler.canScheduleExactAlarms(ctx));
        call.resolve(ret);
    }

    @PluginMethod
    public void solveStrictWord(PluginCall call) {
        String wordId = call.getString("wordId", "");
        Context ctx = getContext();
        org.json.JSONObject solved = VocoAlarmScheduler.markStrictWordSolved(ctx, wordId);
        JSObject ret = new JSObject();
        ret.put("success", solved != null);
        ret.put("wordId", wordId);
        ret.put("visibleCount", VocoAlarmScheduler.getStrictVisibleCount(ctx));
        ret.put("overflowCount", VocoAlarmScheduler.getStrictOverflowCount(ctx));
        call.resolve(ret);
    }

    @PluginMethod
    public void addTestStrictWords(PluginCall call) {
        int count = call.getInt("count", 45);
        String prefix = call.getString("prefix", "word_test_");
        Context ctx = getContext();
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        for (int i = 1; i <= count; i++) {
            String wordId = prefix + i;
            String wordText = "StrictWord" + i;
            try {
                org.json.JSONObject testItem = new org.json.JSONObject();
                testItem.put("wordId", wordId);
                testItem.put("wordText", wordText);
                testItem.put("meaning", "Meaning of word " + i);
                testItem.put("example", "Example of word " + i);
                testItem.put("hindiMeaning", "अर्थ " + i);
                testItem.put("hindiExample", "उदाहरण " + i);
                testItem.put("correctIndex", 0);
                testItem.put("isTest", false);
                org.json.JSONArray optArr = new org.json.JSONArray();
                optArr.put("Meaning of word " + i);
                optArr.put("Opt B");
                optArr.put("Opt C");
                optArr.put("Opt D");
                testItem.put("options", optArr);

                VocoAlarmScheduler.addStrictPendingWord(ctx, testItem);
                if (testItem.optBoolean("visible", false)) {
                    int notifId = testItem.optInt("notifId", -1);
                    Notification n = VocoAlarmScheduler.buildStrictWordNotification(ctx, testItem, false /* quiet */);
                    if (nm != null && n != null && notifId != -1) {
                        nm.notify(notifId, n);
                    }
                }
                try {
                    Thread.sleep(220);
                } catch (InterruptedException ignored) {
                }
            } catch (Exception ignored) {
            }
        }
        int total = VocoAlarmScheduler.getStrictPendingCount(ctx);
        VocoAlarmScheduler.updateStrictGroupSummary(ctx, total);
        VocoAlarmScheduler.startStrictForegroundService(ctx);
        VocoAlarmScheduler.scheduleStrictReconcileAlarm(ctx);

        JSObject ret = new JSObject();
        ret.put("success", true);
        ret.put("count", count);
        call.resolve(ret);
    }

    @PluginMethod
    public void getStrictState(PluginCall call) {
        Context ctx = getContext();
        JSObject ret = buildStrictStateObject(ctx);
        java.util.List<org.json.JSONObject> pending = VocoAlarmScheduler.getStrictPendingList(ctx);
        com.getcapacitor.JSArray arr = new com.getcapacitor.JSArray();
        for (org.json.JSONObject item : pending) {
            JSObject o = new JSObject();
            o.put("wordId", item.optString("wordId", ""));
            o.put("wordText", item.optString("wordText", ""));
            o.put("visible", item.optBoolean("visible", false));
            o.put("notifId", item.optInt("notifId", -1));
            arr.put(o);
        }
        ret.put("pending", arr);
        call.resolve(ret);
    }

    @PluginMethod
    public void setBacklogPauseLimit(PluginCall call) {
        Integer limitObj = call.getInt("limit");
        int limit = (limitObj != null) ? Math.max(0, limitObj) : VocoAlarmScheduler.DEFAULT_BACKLOG_PAUSE_LIMIT;
        Context ctx = getContext();
        VocoAlarmScheduler.setBacklogPauseLimit(ctx, limit);
        JSObject ret = buildStrictStateObject(ctx);
        ret.put("success", true);
        call.resolve(ret);
    }

    private JSObject buildStrictStateObject(Context ctx) {
        VocoAlarmScheduler.StrictCounts counts = VocoAlarmScheduler.getStrictCounts(ctx);
        JSObject ret = new JSObject();
        ret.put("isStrict", VocoAlarmScheduler.isStrictMode(ctx));
        ret.put("totalUnsolved", counts.totalUnsolved);
        ret.put("visibleCount", counts.visibleCount);
        ret.put("waitingCount", counts.waitingCount);
        ret.put("overflowCount", counts.waitingCount);
        ret.put("totalPending", counts.totalUnsolved);
        ret.put("backlogPauseLimit", counts.backlogPauseLimit);
        ret.put("isBacklogPaused", counts.isBacklogPaused);
        ret.put("wordsToSolveToResume", counts.wordsToSolveToResume);
        ret.put("summaryLine", counts.formatSummaryLine());
        ret.put("pausedLine", counts.formatPausedLine());
        return ret;
    }

    @PluginMethod
    public void reconcileStrict(PluginCall call) {
        Context ctx = getContext();
        VocoAlarmScheduler.reconcileStrictNotifications(ctx);
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void checkExactAlarmPermission(PluginCall call) {
        Context ctx = getContext();
        boolean canExact = VocoAlarmScheduler.canScheduleExactAlarms(ctx);
        JSObject ret = new JSObject();
        ret.put("exact_alarm_granted", canExact);
        call.resolve(ret);
    }

    @PluginMethod
    public void openExactAlarmSettings(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
            intent.setData(Uri.parse("package:" + ctx.getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
        } else {
            openAppSettings(call);
            return;
        }
        JSObject ret = new JSObject();
        ret.put("opened", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        Context ctx = getContext();
        try {
            Intent intent = new Intent();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                intent.setAction(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            } else {
                intent.setAction(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.parse("package:" + ctx.getPackageName()));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            openAppSettings(call);
        }
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        Context ctx = getContext();
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        intent.setData(Uri.parse("package:" + ctx.getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(intent);
        JSObject ret = new JSObject();
        ret.put("opened", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void openAutostartSettings(PluginCall call) {
        Context ctx = getContext();
        Intent[] oemCandidates = new Intent[] {
                // Oppo / Realme / OnePlus (ColorOS / Realme UI newer & older)
                new Intent().setComponent(new ComponentName("com.coloros.safecenter",
                        "com.coloros.safecenter.permission.startup.StartupAppListActivity")),
                new Intent().setComponent(new ComponentName("com.coloros.safecenter",
                        "com.coloros.safecenter.startupapp.StartupAppListActivity")),
                new Intent().setComponent(new ComponentName("com.oplus.safecenter",
                        "com.oplus.safecenter.permission.startup.StartupAppListActivity")),
                new Intent().setComponent(new ComponentName("com.oplus.safecenter",
                        "com.oplus.safecenter.startupapp.StartupAppListActivity")),
                new Intent().setComponent(new ComponentName("com.coloros.oppoguardelf",
                        "com.coloros.powermanager.fuelgaue.PowerUsageModelActivity")),
                // Vivo / iQOO
                new Intent().setComponent(new ComponentName("com.iqoo.secure",
                        "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity")),
                new Intent().setComponent(new ComponentName("com.vivo.permissionmanager",
                        "com.vivo.permissionmanager.activity.BgStartUpManagerActivity")),
                // Xiaomi / Redmi / Poco (MIUI / HyperOS)
                new Intent().setComponent(new ComponentName("com.miui.securitycenter",
                        "com.miui.permcenter.autostart.AutoStartManagementActivity")),
                // Huawei / Honor
                new Intent().setComponent(new ComponentName("com.huawei.systemmanager",
                        "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"))
        };

        PackageManager pm = ctx.getPackageManager();
        for (Intent candidate : oemCandidates) {
            try {
                List<ResolveInfo> resolved = pm.queryIntentActivities(candidate, PackageManager.MATCH_DEFAULT_ONLY);
                if (resolved != null && !resolved.isEmpty()) {
                    candidate.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(candidate);
                    JSObject ret = new JSObject();
                    ret.put("opened", true);
                    ret.put("usedFallback", false);
                    ComponentName cn = candidate.getComponent();
                    ret.put("component", cn != null ? cn.flattenToShortString() : "");
                    call.resolve(ret);
                    return;
                }
            } catch (Exception e) {
                Log.w(TAG, "OEM autostart intent skipped (" + candidate.getComponent() + "): " + e.getMessage());
            }
        }

        // Safe fallback to App Info screen
        Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        fallback.setData(Uri.parse("package:" + ctx.getPackageName()));
        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(fallback);
        JSObject ret = new JSObject();
        ret.put("opened", true);
        ret.put("usedFallback", true);
        ret.put("component", "app_details");
        call.resolve(ret);
    }

    @PluginMethod
    public void getMorningReliabilityStatus(PluginCall call) {
        Context ctx = getContext();
        JSONObject status = VocoAlarmScheduler.getMorningReliabilityStatus(ctx);
        JSObject ret = new JSObject();
        ret.put("scheduleEnabled", status.optBoolean("scheduleEnabled", false));
        ret.put("lastFiredAt", status.optLong("lastFiredAt", 0L));
        ret.put("lastFiredSource", status.optString("lastFiredSource", ""));
        ret.put("nextScheduledAt", status.optLong("nextScheduledAt", 0L));
        ret.put("scheduledCount", status.optInt("scheduledCount", 0));
        ret.put("todayNoteStatus", status.optString("todayNoteStatus", "off"));
        ret.put("todayDate", status.optString("todayDate", ""));
        ret.put("lastPostedDate", status.optString("lastPostedDate", ""));
        ret.put("lastReadDate", status.optString("lastReadDate", ""));
        ret.put("unread", status.optBoolean("unread", false));
        ret.put("unreadDate", status.optString("unreadDate", ""));
        ret.put("exactAlarmGranted", status.optBoolean("exactAlarmGranted", true));
        ret.put("notificationsEnabled", status.optBoolean("notificationsEnabled", true));
        ret.put("channelBlockedOrLowered", status.optBoolean("channelBlockedOrLowered", false));
        ret.put("channelImportance", status.optInt("channelImportance", 4));
        ret.put("batteryUnrestricted", status.optBoolean("batteryUnrestricted", false));
        ret.put("manufacturer", status.optString("manufacturer", ""));
        call.resolve(ret);
    }

    @PluginMethod
    public void debugSetMorningClockOverride(PluginCall call) {
        Context ctx = getContext();
        if (!VocoAlarmScheduler.isDebuggableBuild(ctx)) {
            JSObject ret = new JSObject();
            ret.put("success", false);
            ret.put("disabled", true);
            call.resolve(ret);
            return;
        }
        int dayOffset = call.getInt("dayOffset", 0);
        String timeHm = call.getString("timeHm", null);
        boolean clearPosted = Boolean.TRUE.equals(call.getBoolean("clearPosted", false));
        boolean runEnsure = Boolean.TRUE.equals(call.getBoolean("runEnsure", true));

        SharedPreferences.Editor ed = VocoAlarmScheduler.getPrefs(ctx).edit();
        ed.putInt(VocoAlarmScheduler.KEY_DEBUG_DAY_OFFSET, dayOffset);
        if (timeHm != null && !timeHm.isEmpty()) {
            ed.putString(VocoAlarmScheduler.KEY_DEBUG_TIME_OVERRIDE_HM, timeHm);
        } else {
            ed.remove(VocoAlarmScheduler.KEY_DEBUG_TIME_OVERRIDE_HM);
        }
        if (clearPosted) {
            ed.remove(VocoAlarmScheduler.KEY_MORNING_LAST_POSTED_DATE);
            ed.remove(VocoAlarmScheduler.KEY_MORNING_LAST_READ_DATE);
            ed.remove(VocoAlarmScheduler.KEY_MORNING_TODAY_STATE);
        }
        ed.apply();

        if (runEnsure) {
            VocoAlarmScheduler.ensureMorningState(ctx, "debug_clock_override");
        }
        JSONObject status = VocoAlarmScheduler.getMorningReliabilityStatus(ctx);
        JSObject ret = new JSObject();
        ret.put("success", true);
        ret.put("todayDate", status.optString("todayDate", ""));
        ret.put("todayNoteStatus", status.optString("todayNoteStatus", ""));
        ret.put("unread", status.optBoolean("unread", false));
        ret.put("unreadDate", status.optString("unreadDate", ""));
        ret.put("lastPostedDate", status.optString("lastPostedDate", ""));
        ret.put("scheduledCount", status.optInt("scheduledCount", 0));
        call.resolve(ret);
    }

    // ─────────────────────────────────────────────
    // Text-to-Speech
    // ─────────────────────────────────────────────

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        String lang = call.getString("lang", "en-IN");

        if (text == null || text.trim().isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("success", false);
            call.resolve(ret);
            return;
        }

        if (!ttsReady || tts == null) {
            Log.w(TAG, "TTS not ready, cannot speak");
            JSObject ret = new JSObject();
            ret.put("success", false);
            call.resolve(ret);
            return;
        }

        // Stop any ongoing speech first
        tts.stop();

        // Try to set the requested locale
        try {
            String[] parts = lang.split("-");
            Locale locale = parts.length >= 2 ? new Locale(parts[0], parts[1]) : new Locale(parts[0]);
            int result = tts.setLanguage(locale);
            if (result == TextToSpeech.LANG_MISSING_DATA || result == TextToSpeech.LANG_NOT_SUPPORTED) {
                tts.setLanguage(Locale.US);
            }
        } catch (Exception e) {
            tts.setLanguage(Locale.US);
        }

        tts.speak(text.trim(), TextToSpeech.QUEUE_FLUSH, null, "voco_speak");
        Log.d(TAG, "TTS speaking: " + text.trim());

        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopSpeech(PluginCall call) {
        if (tts != null) {
            tts.stop();
        }
        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    // ─────────────────────────────────────────────
    // Native File Export — saves JSON to Downloads
    // ─────────────────────────────────────────────

    @PluginMethod
    public void exportBackup(PluginCall call) {
        String fileName = call.getString("fileName", "Voco_Backup.json");
        String content = call.getString("content", "");

        if (content == null || content.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("success", false);
            ret.put("error", "No content to export.");
            call.resolve(ret);
            return;
        }

        Context ctx = getContext();

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                // Android 10+ (API 29+): write to Downloads via MediaStore /
                // DownloadManager-friendly path
                // Android 10+ (API 29+): write to Downloads via MediaStore /
                // DownloadManager-friendly path
                // Use the app's own external files dir which is publicly visible in Files app
                File docsDir = ctx.getExternalFilesDir(Environment.DIRECTORY_DOCUMENTS);
                if (docsDir == null) {
                    docsDir = ctx.getFilesDir();
                }
                if (!docsDir.exists()) {
                    docsDir.mkdirs();
                }
                File outFile = new File(docsDir, fileName);
                FileWriter writer = new FileWriter(outFile);
                writer.write(content);
                writer.flush();
                writer.close();

                String filePath = outFile.getAbsolutePath();
                Log.d(TAG, "Backup saved (Android 10+): " + filePath);

                // Trigger a share/open intent so user can move to Downloads if they want
                android.content.ContentValues values = new android.content.ContentValues();
                values.put(android.provider.MediaStore.Downloads.DISPLAY_NAME, fileName);
                values.put(android.provider.MediaStore.Downloads.MIME_TYPE, "application/json");
                values.put(android.provider.MediaStore.Downloads.IS_PENDING, 1);
                android.net.Uri collection = null;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    collection = android.provider.MediaStore.Downloads
                            .getContentUri(android.provider.MediaStore.VOLUME_EXTERNAL_PRIMARY);
                    collection = android.provider.MediaStore.Downloads
                            .getContentUri(android.provider.MediaStore.VOLUME_EXTERNAL_PRIMARY);
                }
                if (collection != null) {
                    try {
                        android.net.Uri fileUri = ctx.getContentResolver().insert(collection, values);
                        if (fileUri != null) {
                            try (java.io.OutputStream os = ctx.getContentResolver().openOutputStream(fileUri)) {
                                if (os != null) {
                                    os.write(content.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                                }
                            }
                            values.clear();
                            values.put(android.provider.MediaStore.Downloads.IS_PENDING, 0);
                            ctx.getContentResolver().update(fileUri, values, null, null);

                            JSObject ret = new JSObject();
                            ret.put("success", true);
                            ret.put("filePath", fileUri.toString());
                            ret.put("message", "Voco backup saved to Downloads: " + fileName);
                            call.resolve(ret);
                            return;
                        }
                    } catch (Exception mediaEx) {
                        Log.w(TAG, "MediaStore insert failed, falling back to external files: " + mediaEx.getMessage());
                    }
                }

                // Fallback: return the external files path
                JSObject ret = new JSObject();
                ret.put("success", true);
                ret.put("filePath", filePath);
                ret.put("message", "Backup saved to device storage: " + fileName
                        + ". Open Files app → Voco → Documents to find it.");
                ret.put("message", "Backup saved to device storage: " + fileName
                        + ". Open Files app → Voco → Documents to find it.");
                call.resolve(ret);

            } else {
                // Android 9 and below: write directly to Downloads
                File downloadsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                if (!downloadsDir.exists()) {
                    downloadsDir.mkdirs();
                }
                File outFile = new File(downloadsDir, fileName);
                FileWriter writer = new FileWriter(outFile);
                writer.write(content);
                writer.flush();
                writer.close();

                // Notify media scanner so it appears in Downloads immediately
                Intent scanIntent = new Intent(Intent.ACTION_MEDIA_SCANNER_SCAN_FILE);
                scanIntent.setData(Uri.fromFile(outFile));
                ctx.sendBroadcast(scanIntent);

                String filePath = outFile.getAbsolutePath();
                Log.d(TAG, "Backup saved to Downloads: " + filePath);

                JSObject ret = new JSObject();
                ret.put("success", true);
                ret.put("filePath", filePath);
                ret.put("message", "Voco backup downloaded successfully. Check your Downloads folder.");
                call.resolve(ret);
            }

        } catch (Exception e) {
            Log.e(TAG, "exportBackup failed: " + e.getMessage(), e);
            JSObject ret = new JSObject();
            ret.put("success", false);
            ret.put("error", "Failed to save backup: " + e.getMessage());
            call.resolve(ret);
        }
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        if (wordSyncExecutor != null) {
            wordSyncExecutor.shutdown();
            wordSyncExecutor = null;
        }
        if (tts != null) {
            tts.stop();
            tts.shutdown();
            tts = null;
        }
    }
}
