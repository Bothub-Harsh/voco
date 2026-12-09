package com.harsh.voco;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.os.SystemClock;
import android.os.UserManager;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import android.service.notification.StatusBarNotification;

public class VocoAlarmScheduler {
    public static final String TAG = "VocoAlarmScheduler";
    public static final String PREFS_NAME = "voco_native_reminders";

    // SharedPreferences keys
    public static final String KEY_ENABLED = "reminders_enabled";
    public static final String KEY_INTERVAL = "reminder_interval_mins";
    public static final String KEY_WORDS = "words_json";
    public static final String KEY_NEXT_TRIGGER = "next_reminder_timestamp"; // wall-clock ms for UI countdown
    public static final String KEY_TARGET_ELAPSED = "target_elapsed_realtime"; // monotonic ms for native scheduling
    public static final String KEY_SCHEDULE_GENERATION = "schedule_generation"; // token to invalidate stale alarms
    public static final String KEY_LAST_WORD_ID = "last_word_id";
    public static final String KEY_ROTATION_QUEUE = "rotation_queue"; // JSON array of word IDs for cycle
    public static final String KEY_SHOWN_IN_CYCLE = "shown_in_cycle"; // JSON array of word IDs already shown
    public static final String KEY_PENDING_QUEUE = "pending_notification_queue"; // JSON array of pending reminder
                                                                                 // quizzes
    public static final String KEY_SELECTED_THEME = "selected_theme";

    // Strict Reminder Mode keys & actions
    public static final String KEY_STRICT_MODE = "strict_reminder_mode";
    public static final String KEY_STRICT_PENDING_LIST = "strict_pending_list";
    public static final String KEY_STRICT_RECENTLY_SOLVED = "strict_recently_solved";
    public static final String KEY_STRICT_WORD_ID_MAP = "strict_word_id_map";
    public static final String KEY_OPEN_QUIZ_WORD_ID = "open_quiz_word_id";
    private static final String KEY_POPUP_OPENED_NOTIF_IDS = "popup_opened_notif_ids";
    public static final String KEY_BACKLOG_PAUSE_LIMIT = "strict_backlog_pause_limit";
    public static final int DEFAULT_BACKLOG_PAUSE_LIMIT = 20;
    public static final String KEY_LAST_STRICT_REPOST_TIME_PREFIX = "last_strict_repost_time_";
    public static final String KEY_STRICT_REPOST_COUNT_PREFIX = "strict_repost_count_";

    public static final String CHANNEL_STRICT_ID = "voco_strict_reminders";
    public static final String CHANNEL_STRICT_NAME = "Voco Strict Practice Reminders";
    public static final String CHANNEL_STRICT_SILENT_ID = "voco_strict_silent";
    public static final String CHANNEL_STRICT_SILENT_NAME = "Voco Strict Practice (Silent)";
    public static final String CHANNEL_STRICT_SUMMARY_ID = "voco_strict_summary";
    public static final String CHANNEL_STRICT_SUMMARY_NAME = "Voco Practice Summary";

    public static final class StrictCounts {
        public final int totalUnsolved;
        public final int visibleCount;
        public final int waitingCount;
        public final int backlogPauseLimit;
        public final boolean isBacklogPaused;
        public final int wordsToSolveToResume;

        public StrictCounts(int totalUnsolved, int visibleCount, int backlogPauseLimit) {
            this.totalUnsolved = Math.max(0, totalUnsolved);
            this.visibleCount = Math.max(0, Math.min(visibleCount, this.totalUnsolved));
            this.waitingCount = Math.max(0, this.totalUnsolved - this.visibleCount);
            this.backlogPauseLimit = Math.max(0, backlogPauseLimit);
            this.isBacklogPaused = this.backlogPauseLimit > 0 && this.totalUnsolved >= this.backlogPauseLimit;
            this.wordsToSolveToResume = this.isBacklogPaused
                    ? (this.totalUnsolved - this.backlogPauseLimit + 1)
                    : 0;
        }

        public String formatSummaryLine() {
            String base = totalUnsolved + " unsolved - " + visibleCount + " shown";
            if (waitingCount > 0) {
                base += ", " + waitingCount + " waiting";
            }
            return base;
        }

        public String formatPausedLine() {
            if (!isBacklogPaused) {
                return "";
            }
            return "Paused - finish " + wordsToSolveToResume
                    + (wordsToSolveToResume == 1 ? " word" : " words") + " to resume";
        }
    }

    public static final String GROUP_KEY_STRICT = "com.harsh.voco.STRICT_REMINDERS";
    public static final int NOTIFICATION_STRICT_SUMMARY_ID = 44400;
    public static final int NOTIFICATION_STRICT_ID = 44405; // Legacy single-word ID
    public static final int NOTIFICATION_STRICT_BASE_ID = 70000;
    public static final int NOTIFICATION_STRICT_MAX_ID = 79999;

    public static final int MAX_VISIBLE = 40;
    public static final int DEFAULT_STRICT_CAP = MAX_VISIBLE;
    public static final int STRICT_CAP = MAX_VISIBLE;

    public static final String ACTION_STRICT_NOTIFICATION_DISMISSED = "com.harsh.voco.STRICT_NOTIFICATION_DISMISSED";
    public static final String ACTION_STRICT_SUMMARY_DISMISSED = "com.harsh.voco.STRICT_SUMMARY_DISMISSED";
    public static final String ACTION_STRICT_REPOST = "com.harsh.voco.STRICT_REPOST";
    public static final String ACTION_STRICT_RECONCILE = "com.harsh.voco.STRICT_RECONCILE";
    public static final int ALARM_STRICT_REPOST_CODE = 44406;
    public static final int ALARM_STRICT_RECONCILE_CODE = 44407;

    public static final Object STRICT_LOCK = new Object();

    // Daily schedule keys & actions
    public static final String KEY_SCHEDULE_ENABLED = "daily_schedule_enabled";
    public static final String KEY_SCHEDULE_START_TIME = "daily_schedule_start_time"; // e.g. "08:00"
    public static final String KEY_SCHEDULE_END_TIME = "daily_schedule_end_time"; // e.g. "21:00"
    public static final String KEY_SCHEDULE_DAYS = "daily_schedule_days"; // e.g. "[1,2,3,4,5,6,7]" (1=Mon..7=Sun)
    public static final String KEY_SCHEDULE_NOTIFY = "daily_schedule_notify"; // boolean
    public static final String KEY_SCHEDULE_PAUSED_DATE = "daily_schedule_paused_date"; // "yyyy-MM-dd"
    public static final String KEY_SCHEDULE_MORNING_NOTE_TITLE = "daily_schedule_morning_note_title";
    public static final String KEY_SCHEDULE_MORNING_NOTE_TEXT = "daily_schedule_morning_note_text";
    public static final String KEY_SCHEDULE_MORNING_NOTE_PERSISTENT = "daily_schedule_morning_note_persistent";
    public static final String KEY_MORNING_NOTE_UNREAD = "morning_note_unread";
    public static final String KEY_MORNING_NOTE_UNREAD_DATE = "morning_note_unread_date";
    public static final String KEY_MORNING_NOTE_LAST_REPOST_MS = "morning_note_last_repost_ms";
    public static final String KEY_MORNING_NOTE_REPOST_COUNT = "morning_note_repost_count";
    public static final String KEY_MORNING_NOTE_REPOST_WINDOW_START = "morning_note_repost_window_start";

    public static final String ACTION_MORNING_NOTE_DISMISSED = "com.harsh.voco.MORNING_NOTE_DISMISSED";
    public static final String ACTION_MORNING_NOTE_RECONCILE = "com.harsh.voco.MORNING_NOTE_RECONCILE";

    public static final int ALARM_MORNING_NOTE_RECONCILE_CODE = 44414;
    public static final int PENDING_INTENT_MORNING_NOTE_DELETE_CODE = 45412;
    public static final String EXTRA_OPEN_MORNING_NOTE = "openMorningNote";

    public static final String ACTION_SCHEDULE_START = "com.harsh.voco.SCHEDULE_START";
    public static final String ACTION_SCHEDULE_END = "com.harsh.voco.SCHEDULE_END";
    public static final String PREFS_DIRECT_BOOT_SCHEDULE = "voco_direct_boot_schedule";
    public static final String EXTRA_TARGET_DATE = "voco_target_date";
    public static final String EXTRA_EXPECTED_START_MS = "voco_expected_start_ms";

    public static final String KEY_MORNING_LAST_POSTED_DATE = "morning_note_last_posted_date";
    public static final String KEY_MORNING_LAST_READ_DATE = "morning_note_last_read_date";
    public static final String KEY_MORNING_LAST_FIRED_MS = "morning_note_last_fired_ms";
    public static final String KEY_MORNING_LAST_FIRED_SOURCE = "morning_note_last_fired_source";
    public static final String KEY_MORNING_NEXT_SCHEDULED_MS = "morning_note_next_scheduled_ms";
    public static final String KEY_MORNING_TODAY_STATE = "morning_note_today_state";
    public static final String KEY_SCHEDULE_START_SLOTS = "morning_schedule_start_slots";
    public static final String KEY_SCHEDULE_LAST_EXACT_MODE = "morning_schedule_last_exact_mode";

    // Debug-only overrides & logs (strictly disabled when FLAG_DEBUGGABLE == 0 in release builds)
    private static final String KEY_EXPECTED_START_MS = "debug_expected_schedule_start_ms";
    public static final String KEY_DEBUG_DAY_OFFSET = "debug_morning_day_offset";
    public static final String KEY_DEBUG_TIME_OVERRIDE_HM = "debug_morning_time_override_hm";

    public static final int MAX_MORNING_SCHEDULE_DAYS = 7;
    public static final int ALARM_SCHEDULE_START_CODE_BASE = 44600;
    public static final int ALARM_SCHEDULE_START_CODE_SPAN = 400;
    public static final int ALARM_CLOCK_SHOW_INTENT_CODE = 44415;
    public static final String WORK_NAME_MORNING_WATCHDOG = "voco_morning_watchdog";
    public static final Object MORNING_LOCK = new Object();

    public static boolean isDebuggableBuild(Context context) {
        try {
            return context != null && (context.getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        } catch (Exception e) {
            return false;
        }
    }

    public static boolean isUserUnlocked(Context context) {
        if (context == null) return true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            try {
                UserManager um = context.getSystemService(UserManager.class);
                return um == null || um.isUserUnlocked();
            } catch (Exception e) {
                return true;
            }
        }
        return true;
    }

    public static SharedPreferences getDirectBootPrefs(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            Context deCtx = context.createDeviceProtectedStorageContext();
            return deCtx.getSharedPreferences(PREFS_DIRECT_BOOT_SCHEDULE, Context.MODE_PRIVATE);
        }
        return getPrefs(context);
    }

    public static SharedPreferences getSchedulePrefsSafe(Context context) {
        return isUserUnlocked(context) ? getPrefs(context) : getDirectBootPrefs(context);
    }

    public static void syncDirectBootScheduleMirror(Context context) {
        if (!isUserUnlocked(context) || Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return;
        try {
            SharedPreferences ce = getPrefs(context);
            SharedPreferences de = getDirectBootPrefs(context);
            SharedPreferences.Editor ed = de.edit();
            ed.putBoolean(KEY_SCHEDULE_ENABLED, ce.getBoolean(KEY_SCHEDULE_ENABLED, false));
            ed.putString(KEY_SCHEDULE_START_TIME, ce.getString(KEY_SCHEDULE_START_TIME, "08:00"));
            ed.putString(KEY_SCHEDULE_END_TIME, ce.getString(KEY_SCHEDULE_END_TIME, "21:00"));
            ed.putString(KEY_SCHEDULE_DAYS, ce.getString(KEY_SCHEDULE_DAYS, "[1,2,3,4,5,6,7]"));
            ed.putBoolean(KEY_SCHEDULE_NOTIFY, ce.getBoolean(KEY_SCHEDULE_NOTIFY, true));
            ed.putString(KEY_SCHEDULE_PAUSED_DATE, ce.getString(KEY_SCHEDULE_PAUSED_DATE, null));
            ed.putString(KEY_SCHEDULE_MORNING_NOTE_TITLE, ce.getString(KEY_SCHEDULE_MORNING_NOTE_TITLE, ""));
            ed.putString(KEY_SCHEDULE_MORNING_NOTE_TEXT, ce.getString(KEY_SCHEDULE_MORNING_NOTE_TEXT, ""));
            ed.putBoolean(KEY_SCHEDULE_MORNING_NOTE_PERSISTENT, ce.getBoolean(KEY_SCHEDULE_MORNING_NOTE_PERSISTENT, true));
            ed.putBoolean(KEY_MORNING_NOTE_UNREAD, ce.getBoolean(KEY_MORNING_NOTE_UNREAD, false));
            ed.putString(KEY_MORNING_NOTE_UNREAD_DATE, ce.getString(KEY_MORNING_NOTE_UNREAD_DATE, null));
            ed.putString(KEY_MORNING_LAST_POSTED_DATE, ce.getString(KEY_MORNING_LAST_POSTED_DATE, null));
            ed.putString(KEY_MORNING_LAST_READ_DATE, ce.getString(KEY_MORNING_LAST_READ_DATE, null));
            ed.putLong(KEY_MORNING_LAST_FIRED_MS, ce.getLong(KEY_MORNING_LAST_FIRED_MS, 0L));
            ed.putString(KEY_MORNING_LAST_FIRED_SOURCE, ce.getString(KEY_MORNING_LAST_FIRED_SOURCE, ""));
            ed.putLong(KEY_MORNING_NEXT_SCHEDULED_MS, ce.getLong(KEY_MORNING_NEXT_SCHEDULED_MS, 0L));
            ed.putString(KEY_MORNING_TODAY_STATE, ce.getString(KEY_MORNING_TODAY_STATE, ""));
            ed.putString(KEY_SCHEDULE_START_SLOTS, ce.getString(KEY_SCHEDULE_START_SLOTS, "[]"));
            ed.putInt(KEY_INTERVAL, ce.getInt(KEY_INTERVAL, 5));
            ed.apply();
        } catch (Exception e) {
            Log.w(TAG, "syncDirectBootScheduleMirror note: " + e.getMessage());
        }
    }

    public static synchronized void logMorningDebug(Context context, String msg) {
        if (!isDebuggableBuild(context)) return;
        Log.d("VOCO_MORNING", msg);
        try {
            if (!isUserUnlocked(context)) return;
            String ts = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss.SSS", Locale.US).format(new Date());
            java.io.File logFile = new java.io.File(context.getFilesDir(), "voco_morning_debug.log");
            List<String> lines = new ArrayList<>();
            if (logFile.exists()) {
                try (java.io.BufferedReader br = new java.io.BufferedReader(new java.io.FileReader(logFile))) {
                    String l;
                    while ((l = br.readLine()) != null) lines.add(l);
                }
            }
            lines.add(ts + " | " + msg);
            if (lines.size() > 150) {
                lines = lines.subList(lines.size() - 150, lines.size());
            }
            try (java.io.FileWriter fw = new java.io.FileWriter(logFile, false)) {
                for (String l : lines) {
                    fw.write(l);
                    fw.write('\n');
                }
            }
        } catch (Exception e) {
            Log.w("VOCO_MORNING", "Debug log write error: " + e.getMessage());
        }
    }

    public static final String CHANNEL_SCHEDULE_ID = "voco_schedule";
    public static final String CHANNEL_SCHEDULE_NAME = "Voco Daily Schedule";
    public static final String CHANNEL_MORNING_ID = "voco_morning_note_v2";
    public static final String CHANNEL_MORNING_NAME = "Voco Morning Note";

    public static final int ALARM_SCHEDULE_START_CODE = 44410;
    public static final int ALARM_SCHEDULE_END_CODE = 44411;
    public static final int NOTIFICATION_SCHEDULE_START_ID = 44412;
    public static final int NOTIFICATION_SCHEDULE_END_ID = 44413;

    // Intent actions and extras
    public static final String ACTION_PRACTICE_REMINDER = "com.harsh.voco.PRACTICE_REMINDER";
    public static final String EXTRA_GENERATION = "com.harsh.voco.EXTRA_GENERATION";

    // Notification and Alarm IDs
    public static final String CHANNEL_ID = "voco_reminders";
    public static final String CHANNEL_NAME = "Voco Practice Reminders";
    public static final int ALARM_REQUEST_CODE = 44401;
    /**
     * @deprecated Use getNextNotificationId() to generate unique per-reminder IDs
     */
    @Deprecated
    public static final int NOTIFICATION_ID = 44402;
    private static final String KEY_NEXT_NOTIF_ID = "next_notification_id";
    private static final int NOTIF_ID_BASE = 50000;
    private static final int NOTIF_ID_MAX = 99999;

    /**
     * Returns a unique notification ID each call, persisted across restarts.
     * Cycles through [50000, 99999] so it stays safely within positive int range.
     */
    public static int getNextNotificationId(Context context) {
        SharedPreferences prefs = getPrefs(context);
        int current = prefs.getInt(KEY_NEXT_NOTIF_ID, NOTIF_ID_BASE);
        int next = (current >= NOTIF_ID_MAX) ? NOTIF_ID_BASE : current + 1;
        prefs.edit().putInt(KEY_NEXT_NOTIF_ID, next).apply();
        return current;
    }

    public static SharedPreferences getPrefs(Context context) {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static String getSelectedTheme(Context context) {
        return getPrefs(context).getString(KEY_SELECTED_THEME, "clean-light");
    }

    public static void setSelectedTheme(Context context, String themeId) {
        getPrefs(context).edit().putString(KEY_SELECTED_THEME, themeId != null ? themeId : "clean-light").apply();
    }

    public static boolean isStrictMode(Context context) {
        return getPrefs(context).getBoolean(KEY_STRICT_MODE, false);
    }

    public static void setStrictMode(Context context, boolean enabled) {
        getPrefs(context).edit().putBoolean(KEY_STRICT_MODE, enabled).apply();
        Log.d(TAG, "Strict mode set to: " + enabled);

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null)
            return;

        if (!enabled) {
            // Turning strict mode OFF:
            // Clear visible and overflow words and the summary, and stop the service.
            clearStrictPendingList(context);
        } else {
            // Turning strict mode ON:
            // Reconcile and ensure existing pending notifications are active
            reconcileStrictNotifications(context);
        }
    }

    /**
     * Converts pending strict words into normal dismissible notifications.
     */
    public static void convertStrictPendingToNormal(Context context) {
        synchronized (STRICT_LOCK) {
            List<JSONObject> pending = getStrictPendingList(context);
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                for (JSONObject item : pending) {
                    int nid = item.optInt("notifId", -1);
                    if (nid != -1)
                        nm.cancel(nid);
                }
                nm.cancel(NOTIFICATION_STRICT_SUMMARY_ID);
                nm.cancel(NOTIFICATION_STRICT_ID);
            }

            for (JSONObject item : pending) {
                String wordId = item.optString("wordId", "");
                String wordText = item.optString("wordText", "Vocabulary");
                String meaning = item.optString("meaning", "");
                String example = item.optString("example", "");
                String hindiMeaning = item.optString("hindiMeaning", "");
                String hindiExample = item.optString("hindiExample", "");
                int correctIndex = item.optInt("correctIndex", 0);
                boolean isTest = item.optBoolean("isTest", false);
                List<String> options = new ArrayList<>();
                JSONArray opts = item.optJSONArray("options");
                if (opts != null) {
                    for (int o = 0; o < opts.length(); o++) {
                        try {
                            options.add(opts.getString(o));
                        } catch (Exception ignored) {
                        }
                    }
                }
                showNotification(context, wordId, wordText, meaning, example, hindiMeaning, hindiExample, options,
                        correctIndex, isTest);
            }
        }
    }

    /**
     * Collapses stacked reminder notifications into strict ongoing notifications.
     */
    public static void collapseToSingleStrictNotification(Context context) {
        reconcileStrictNotifications(context);
    }

    /**
     * Converts pending queue into a normal dismissible notification if any exist.
     */
    public static void showNextPendingAsNormalIfAny(Context context) {
        try {
            org.json.JSONArray queue = sanitizePendingQueue(context);
            if (queue.length() > 0) {
                org.json.JSONObject head = queue.getJSONObject(0);
                String wordId = head.optString("wordId", "");
                String wordText = head.optString("wordText", "Vocabulary");
                String meaning = head.optString("meaning", "");
                String example = head.optString("example", "");
                String hindiMeaning = head.optString("hindiMeaning", "");
                String hindiExample = head.optString("hindiExample", "");
                List<String> options = new ArrayList<>();
                org.json.JSONArray opts = head.optJSONArray("options");
                if (opts != null) {
                    for (int o = 0; o < opts.length(); o++)
                        options.add(opts.getString(o));
                }
                int correctIndex = head.optInt("correctIndex", 0);
                boolean isTest = head.optBoolean("isTest", false);

                showNotification(context, wordId, wordText, meaning, example, hindiMeaning, hindiExample, options,
                        correctIndex, isTest);
            }
        } catch (Exception e) {
            Log.e(TAG, "Error displaying pending as normal", e);
        }
    }

    // ─── Strict Mode Data Model & Operations (Thread-safe) ───

    public static int getOrAssignStrictNotifId(Context context, String wordId) {
        if (wordId == null || wordId.isEmpty())
            return NOTIFICATION_STRICT_BASE_ID;
        synchronized (STRICT_LOCK) {
            SharedPreferences prefs = getPrefs(context);
            try {
                String json = prefs.getString(KEY_STRICT_WORD_ID_MAP, "{}");
                JSONObject map = new JSONObject(json);
                if (map.has(wordId)) {
                    return map.getInt(wordId);
                }
                int hashId = NOTIFICATION_STRICT_BASE_ID + (Math.abs(wordId.hashCode()) % 9000);
                Set<Integer> used = new HashSet<>();
                Iterator<String> keys = map.keys();
                while (keys.hasNext()) {
                    used.add(map.getInt(keys.next()));
                }
                while (used.contains(hashId)) {
                    hashId++;
                    if (hashId > NOTIFICATION_STRICT_MAX_ID) {
                        hashId = NOTIFICATION_STRICT_BASE_ID;
                    }
                }
                map.put(wordId, hashId);
                prefs.edit().putString(KEY_STRICT_WORD_ID_MAP, map.toString()).apply();
                return hashId;
            } catch (Exception e) {
                return NOTIFICATION_STRICT_BASE_ID + (Math.abs(wordId.hashCode()) % 5000);
            }
        }
    }

    public static List<JSONObject> getStrictPendingList(Context context) {
        synchronized (STRICT_LOCK) {
            List<JSONObject> list = new ArrayList<>();
            try {
                String raw = getPrefs(context).getString(KEY_STRICT_PENDING_LIST, "[]");
                JSONArray arr = new JSONArray(raw);
                int visibleCount = 0;
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject obj = arr.getJSONObject(i);
                    // Legacy migration: ensure visible flag is present
                    if (!obj.has("visible")) {
                        boolean isVis = (visibleCount < MAX_VISIBLE);
                        obj.put("visible", isVis);
                    }
                    if (obj.optBoolean("visible", false)) {
                        visibleCount++;
                    }
                    list.add(obj);
                }
            } catch (Exception e) {
                Log.e(TAG, "Error parsing strict pending list", e);
            }
            return list;
        }
    }

    private static void saveStrictPendingList(Context context, List<JSONObject> list) {
        synchronized (STRICT_LOCK) {
            JSONArray arr = new JSONArray();
            if (list != null) {
                for (JSONObject item : list) {
                    arr.put(item);
                }
            }
            getPrefs(context).edit().putString(KEY_STRICT_PENDING_LIST, arr.toString()).commit();
        }
    }

    public static int getBacklogPauseLimit(Context context) {
        if (context == null)
            return DEFAULT_BACKLOG_PAUSE_LIMIT;
        SharedPreferences prefs = getPrefs(context);
        if (!prefs.contains(KEY_BACKLOG_PAUSE_LIMIT)) {
            return DEFAULT_BACKLOG_PAUSE_LIMIT;
        }
        return Math.max(0, prefs.getInt(KEY_BACKLOG_PAUSE_LIMIT, DEFAULT_BACKLOG_PAUSE_LIMIT));
    }

    public static void setBacklogPauseLimit(Context context, int limit) {
        if (context == null)
            return;
        int sanitized = Math.max(0, limit);
        getPrefs(context).edit().putInt(KEY_BACKLOG_PAUSE_LIMIT, sanitized).commit();
        if (isStrictMode(context)) {
            StrictCounts counts = getStrictCounts(context);
            if (counts.totalUnsolved > 0) {
                updateStrictGroupSummary(context, counts.totalUnsolved);
            }
        }
    }

    public static boolean isBacklogPaused(Context context) {
        if (context == null || !isStrictMode(context))
            return false;
        return getStrictCounts(context).isBacklogPaused;
    }

    public static StrictCounts getStrictCounts(Context context) {
        if (context == null) {
            return new StrictCounts(0, 0, DEFAULT_BACKLOG_PAUSE_LIMIT);
        }
        synchronized (STRICT_LOCK) {
            List<JSONObject> list = getStrictPendingList(context);
            int vis = 0;
            for (JSONObject item : list) {
                if (item.optBoolean("visible", false)) {
                    vis++;
                }
            }
            return new StrictCounts(list.size(), vis, getBacklogPauseLimit(context));
        }
    }

    public static int getStrictPendingCount(Context context) {
        return getStrictCounts(context).totalUnsolved;
    }

    public static int getStrictVisibleCount(Context context) {
        return getStrictCounts(context).visibleCount;
    }

    public static int getStrictOverflowCount(Context context) {
        return getStrictCounts(context).waitingCount;
    }

    public static boolean isStrictWordPending(Context context, String wordId) {
        if (wordId == null || wordId.isEmpty())
            return false;
        synchronized (STRICT_LOCK) {
            for (JSONObject item : getStrictPendingList(context)) {
                if (wordId.equals(item.optString("wordId", ""))) {
                    return true;
                }
            }
            return false;
        }
    }

    public static boolean addStrictPendingWord(Context context, JSONObject wordObj) {
        if (wordObj == null)
            return false;
        String wordId = wordObj.optString("wordId", wordObj.optString("id", ""));
        if (wordId.isEmpty())
            return false;

        synchronized (STRICT_LOCK) {
            List<JSONObject> list = getStrictPendingList(context);
            for (JSONObject item : list) {
                if (wordId.equals(item.optString("wordId", ""))) {
                    return false;
                }
            }

            int visibleCount = 0;
            for (JSONObject item : list) {
                if (item.optBoolean("visible", false)) {
                    visibleCount++;
                }
            }
            boolean isVisible = (visibleCount < MAX_VISIBLE);
            int notifId = getOrAssignStrictNotifId(context, wordId);
            try {
                wordObj.put("notifId", notifId);
                wordObj.put("wordId", wordId);
                wordObj.put("visible", isVisible);
                if (!wordObj.has("timestamp")) {
                    wordObj.put("timestamp", System.currentTimeMillis());
                }
            } catch (Exception ignored) {
            }

            list.add(wordObj);
            saveStrictPendingList(context, list);
            Log.d(TAG, "[VOCO_STRICT] Added strict pending word: " + wordObj.optString("wordText", wordId) +
                    " (notifId=" + notifId + ", visible=" + isVisible + ", total=" + list.size() +
                    ", visibleCount=" + (visibleCount + (isVisible ? 1 : 0)) + ")");
            return true;
        }
    }

    public static void addStrictPendingWords(Context context, List<JSONObject> words) {
        if (words == null || words.isEmpty())
            return;
        synchronized (STRICT_LOCK) {
            List<JSONObject> list = getStrictPendingList(context);
            Set<String> existingWordIds = new HashSet<>();
            for (JSONObject item : list) {
                existingWordIds.add(item.optString("wordId", ""));
            }
            int visibleCount = 0;
            for (JSONObject item : list) {
                if (item.optBoolean("visible", false)) {
                    visibleCount++;
                }
            }

            for (JSONObject wordObj : words) {
                String wordId = wordObj.optString("wordId", wordObj.optString("id", ""));
                if (wordId.isEmpty() || existingWordIds.contains(wordId))
                    continue;
                existingWordIds.add(wordId);

                boolean isVisible = (visibleCount < MAX_VISIBLE);
                if (isVisible)
                    visibleCount++;
                int notifId = getOrAssignStrictNotifId(context, wordId);
                try {
                    wordObj.put("notifId", notifId);
                    wordObj.put("wordId", wordId);
                    wordObj.put("visible", isVisible);
                    if (!wordObj.has("timestamp")) {
                        wordObj.put("timestamp", System.currentTimeMillis());
                    }
                } catch (Exception ignored) {
                }
                list.add(wordObj);
            }
            saveStrictPendingList(context, list);
            Log.d(TAG, "[VOCO_STRICT] Batch added " + words.size() + " words. Total=" + list.size() + ", Visible="
                    + visibleCount);
        }
    }

    public static JSONObject markStrictWordSolved(Context context, String wordId) {
        if (wordId == null || wordId.isEmpty())
            return null;
        synchronized (STRICT_LOCK) {
            List<JSONObject> list = getStrictPendingList(context);
            JSONObject solvedItem = null;
            List<JSONObject> remaining = new ArrayList<>();
            for (JSONObject item : list) {
                if (wordId.equals(item.optString("wordId", ""))) {
                    solvedItem = item;
                } else {
                    remaining.add(item);
                }
            }
            if (solvedItem != null) {
                recordRecentlySolvedWord(context, wordId);
                cancelStrictWordRepostAlarm(context, wordId);

                int notifId = solvedItem.optInt("notifId", -1);
                NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null && notifId != -1) {
                    nm.cancel(notifId);
                }
                Log.d(TAG, "[VOCO_STRICT] Solved strict word " + wordId + ". Remaining pending: " + remaining.size());

                // Count currently visible items among remaining
                int visibleCount = 0;
                for (JSONObject item : remaining) {
                    if (item.optBoolean("visible", false)) {
                        visibleCount++;
                    }
                }

                // Promote oldest overflow words until visibleCount reaches MAX_VISIBLE
                while (visibleCount < MAX_VISIBLE) {
                    JSONObject toPromote = null;
                    for (JSONObject item : remaining) {
                        if (!item.optBoolean("visible", false)) {
                            toPromote = item;
                            break; // Oldest first (FIFO)
                        }
                    }
                    if (toPromote == null)
                        break;
                    try {
                        toPromote.put("visible", true);
                        visibleCount++;
                        int promoteNotifId = toPromote.optInt("notifId",
                                getOrAssignStrictNotifId(context, toPromote.optString("wordId", "")));
                        toPromote.put("notifId", promoteNotifId);
                        Notification n = buildStrictWordNotification(context, toPromote, false /* quiet */);
                        if (nm != null && n != null) {
                            nm.notify(promoteNotifId, n);
                            Log.d(TAG, "[VOCO_STRICT] Promoted overflow word to visible: "
                                    + toPromote.optString("wordText") + " (notifId=" + promoteNotifId + ")");
                        }
                    } catch (Exception e) {
                        Log.e(TAG, "Error promoting overflow item", e);
                    }
                }

                saveStrictPendingList(context, remaining);

                if (remaining.isEmpty()) {
                    if (nm != null) {
                        nm.cancel(NOTIFICATION_STRICT_SUMMARY_ID);
                        nm.cancel(NOTIFICATION_STRICT_ID);
                    }
                    stopStrictForegroundService(context);
                    cancelStrictReconcileAlarm(context);
                } else {
                    updateStrictGroupSummary(context, remaining.size());
                }
            }
            return solvedItem;
        }
    }

    public static JSONObject getNextStrictPendingWord(Context context) {
        List<JSONObject> list = getStrictPendingList(context);
        return list.isEmpty() ? null : list.get(0);
    }

    public static int getOtherStrictPendingCount(Context context, String currentWordId) {
        int count = 0;
        for (JSONObject item : getStrictPendingList(context)) {
            String wId = item.optString("wordId", "");
            if (currentWordId == null || !currentWordId.equals(wId)) {
                count++;
            }
        }
        return count;
    }

    public static void clearStrictPendingList(Context context) {
        synchronized (STRICT_LOCK) {
            List<JSONObject> list = getStrictPendingList(context);
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                for (JSONObject item : list) {
                    int nid = item.optInt("notifId", -1);
                    if (nid != -1)
                        nm.cancel(nid);
                }
                nm.cancel(NOTIFICATION_STRICT_SUMMARY_ID);
                nm.cancel(NOTIFICATION_STRICT_ID);

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    try {
                        StatusBarNotification[] active = nm.getActiveNotifications();
                        if (active != null) {
                            for (StatusBarNotification sbn : active) {
                                int id = sbn.getId();
                                if (id >= NOTIFICATION_STRICT_BASE_ID && id <= NOTIFICATION_STRICT_MAX_ID) {
                                    nm.cancel(id);
                                }
                            }
                        }
                    } catch (Exception ignored) {
                    }
                }
            }
            getPrefs(context).edit().remove(KEY_STRICT_PENDING_LIST).commit();
            stopStrictForegroundService(context);
            cancelStrictReconcileAlarm(context);
            Log.d(TAG, "[VOCO_STRICT] Cleared all strict pending words and stopped service.");
        }
    }

    public static void recordRecentlySolvedWord(Context context, String wordId) {
        if (wordId == null || wordId.isEmpty())
            return;
        synchronized (STRICT_LOCK) {
            SharedPreferences prefs = getPrefs(context);
            try {
                String raw = prefs.getString(KEY_STRICT_RECENTLY_SOLVED, "[]");
                JSONArray arr = new JSONArray(raw);
                JSONArray updated = new JSONArray();
                updated.put(wordId);
                for (int i = 0; i < arr.length() && updated.length() < 20; i++) {
                    String existing = arr.getString(i);
                    if (!existing.equals(wordId)) {
                        updated.put(existing);
                    }
                }
                prefs.edit().putString(KEY_STRICT_RECENTLY_SOLVED, updated.toString()).apply();
            } catch (Exception ignored) {
            }
        }
    }

    public static Set<String> getRecentlySolvedWordIds(Context context) {
        synchronized (STRICT_LOCK) {
            Set<String> set = new HashSet<>();
            try {
                String raw = getPrefs(context).getString(KEY_STRICT_RECENTLY_SOLVED, "[]");
                JSONArray arr = new JSONArray(raw);
                for (int i = 0; i < arr.length(); i++) {
                    set.add(arr.getString(i));
                }
            } catch (Exception ignored) {
            }
            return set;
        }
    }

    // ─── Strict Notification Channels & Notification Builders ───

    public static void createStrictNotificationChannels(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null)
                return;

            NotificationChannel strictChannel = nm.getNotificationChannel(CHANNEL_STRICT_ID);
            if (strictChannel == null) {
                strictChannel = new NotificationChannel(
                        CHANNEL_STRICT_ID,
                        CHANNEL_STRICT_NAME,
                        NotificationManager.IMPORTANCE_HIGH);
                strictChannel.setDescription("Strict flashcard practice prompts");
                strictChannel.enableLights(true);
                strictChannel.setLightColor(Color.parseColor("#4F46E5"));
                strictChannel.enableVibration(true);
                strictChannel.setVibrationPattern(new long[] { 0, 300, 150, 300 });
                strictChannel.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);

                Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                AudioAttributes audioAttributes = new AudioAttributes.Builder()
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
                        .build();
                strictChannel.setSound(soundUri, audioAttributes);
                nm.createNotificationChannel(strictChannel);
            }

            NotificationChannel silentChannel = nm.getNotificationChannel(CHANNEL_STRICT_SILENT_ID);
            if (silentChannel == null) {
                silentChannel = new NotificationChannel(
                        CHANNEL_STRICT_SILENT_ID,
                        CHANNEL_STRICT_SILENT_NAME,
                        NotificationManager.IMPORTANCE_LOW);
                silentChannel.setDescription("Quietly restored or promoted strict practice cards");
                silentChannel.enableLights(false);
                silentChannel.enableVibration(false);
                silentChannel.setSound(null, null);
                silentChannel.setShowBadge(true);
                silentChannel.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);
                nm.createNotificationChannel(silentChannel);
            }

            NotificationChannel summaryChannel = nm.getNotificationChannel(CHANNEL_STRICT_SUMMARY_ID);
            if (summaryChannel == null) {
                summaryChannel = new NotificationChannel(
                        CHANNEL_STRICT_SUMMARY_ID,
                        CHANNEL_STRICT_SUMMARY_NAME,
                        NotificationManager.IMPORTANCE_LOW);
                summaryChannel.setDescription("Summary of active vocabulary practice cards");
                summaryChannel.enableLights(false);
                summaryChannel.enableVibration(false);
                summaryChannel.setSound(null, null);
                nm.createNotificationChannel(summaryChannel);
            }
        }
    }

    public static Notification buildStrictWordNotification(Context context, JSONObject wordObj, boolean alert) {
        if (wordObj == null)
            return null;
        createStrictNotificationChannels(context);

        String wordId = wordObj.optString("wordId", wordObj.optString("id", ""));
        String wordText = wordObj.optString("wordText", wordObj.optString("word", "Vocabulary"));
        String meaning = wordObj.optString("meaning", "");
        String example = wordObj.optString("example", "");
        String hindiMeaning = wordObj.optString("hindiMeaning", "");
        String hindiExample = wordObj.optString("hindiExample", "");
        int correctIndex = wordObj.optInt("correctIndex", 0);
        boolean isTest = wordObj.optBoolean("isTest", false);
        int notifId = wordObj.optInt("notifId", getOrAssignStrictNotifId(context, wordId));

        List<String> options = new ArrayList<>();
        JSONArray opts = wordObj.optJSONArray("options");
        if (opts != null) {
            for (int o = 0; o < opts.length(); o++) {
                try {
                    options.add(opts.getString(o));
                } catch (Exception ignored) {
                }
            }
        }

        Intent quizIntent = new Intent(context, VocoQuizDialogActivity.class);
        quizIntent.setFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (!wordId.isEmpty()) {
            quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_WORD_ID, wordId);
        }
        quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_WORD, wordText);
        quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_MEANING, meaning);
        quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_EXAMPLE, example);
        if (!hindiMeaning.isEmpty()) {
            quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_HINDI_MEANING, hindiMeaning);
        }
        if (!hindiExample.isEmpty()) {
            quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_HINDI_EXAMPLE, hindiExample);
        }
        if (!options.isEmpty()) {
            quizIntent.putStringArrayListExtra(VocoQuizDialogActivity.EXTRA_OPTIONS, new ArrayList<>(options));
        }
        quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_CORRECT_INDEX, correctIndex);
        quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_NOTIFICATION_ID, notifId);
        quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_IS_TEST, isTest);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getActivity(context, notifId, quizIntent, flags);

        Intent deleteIntent = new Intent(context, VocoAlarmReceiver.class);
        deleteIntent.setAction(ACTION_STRICT_NOTIFICATION_DISMISSED);
        deleteIntent.putExtra(VocoQuizDialogActivity.EXTRA_NOTIFICATION_ID, notifId);
        deleteIntent.putExtra(VocoQuizDialogActivity.EXTRA_WORD_ID, wordId);
        PendingIntent deletePi = PendingIntent.getBroadcast(context, notifId, deleteIntent, flags);

        String upperWord = (!wordText.isEmpty()) ? wordText.toUpperCase() : "VOCABULARY";
        String channelId = alert ? CHANNEL_STRICT_ID : CHANNEL_STRICT_SILENT_ID;
        int priority = alert ? NotificationCompat.PRIORITY_MAX : NotificationCompat.PRIORITY_LOW;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, channelId)
                .setSmallIcon(R.drawable.ic_stat_voco)
                .setContentTitle("Voco — Word Practice (Strict) 📚")
                .setContentText("What does " + upperWord + " mean?")
                .setStyle(new NotificationCompat.BigTextStyle()
                        .bigText("What does " + upperWord + " mean?\nTap to solve flashcard and clear reminder!"))
                .setPriority(priority)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setAutoCancel(false)
                .setOngoing(true)
                .setOnlyAlertOnce(!alert)
                .setGroup(GROUP_KEY_STRICT)
                .setColor(Color.parseColor("#4F46E5"))
                .setContentIntent(pi)
                .setDeleteIntent(deletePi);

        if (!alert) {
            builder.setSilent(true);
            builder.setSound(null);
            builder.setVibrate(null);
        }

        return builder.build();
    }

    public static Notification buildStrictGroupSummaryNotification(Context context, int pendingCount) {
        createStrictNotificationChannels(context);

        Intent quizIntent = new Intent(context, VocoQuizDialogActivity.class);
        quizIntent.setFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        List<JSONObject> pending = getStrictPendingList(context);
        if (!pending.isEmpty()) {
            JSONObject head = pending.get(0);
            String headWordId = head.optString("wordId", "");
            quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_WORD_ID, headWordId);
            quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_WORD, head.optString("wordText", "Vocabulary"));
            quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_MEANING, head.optString("meaning", ""));
            quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_EXAMPLE, head.optString("example", ""));
            quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_NOTIFICATION_ID,
                    head.optInt("notifId", NOTIFICATION_STRICT_BASE_ID));
        }

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getActivity(context, NOTIFICATION_STRICT_SUMMARY_ID, quizIntent, flags);

        Intent deleteIntent = new Intent(context, VocoAlarmReceiver.class);
        deleteIntent.setAction(ACTION_STRICT_SUMMARY_DISMISSED);
        PendingIntent deletePi = PendingIntent.getBroadcast(context, NOTIFICATION_STRICT_SUMMARY_ID, deleteIntent,
                flags);

        StrictCounts counts = getStrictCounts(context);
        String title = "Voco — Practice Reminders (Strict)";
        String content = counts.formatSummaryLine();
        String pausedLine = counts.formatPausedLine();
        String summaryText = counts.isBacklogPaused ? pausedLine : content;

        NotificationCompat.InboxStyle inboxStyle = new NotificationCompat.InboxStyle();
        inboxStyle.setBigContentTitle(title);
        inboxStyle.setSummaryText(summaryText);

        if (counts.isBacklogPaused) {
            inboxStyle.addLine(pausedLine);
        }

        int shownLines = 0;
        for (JSONObject item : pending) {
            if (item.optBoolean("visible", false) && shownLines < 5) {
                String w = item.optString("wordText", item.optString("wordId", ""));
                inboxStyle.addLine("• " + w);
                shownLines++;
            }
        }
        if (counts.waitingCount > 0) {
            inboxStyle.addLine("+ " + counts.waitingCount + " waiting in line");
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_STRICT_SUMMARY_ID)
                .setSmallIcon(R.drawable.ic_stat_voco)
                .setContentTitle(title)
                .setContentText(content)
                .setStyle(inboxStyle)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setGroup(GROUP_KEY_STRICT)
                .setGroupSummary(true)
                .setOngoing(true)
                .setSilent(true)
                .setOnlyAlertOnce(true)
                .setColor(Color.parseColor("#4F46E5"))
                .setContentIntent(pi)
                .setDeleteIntent(deletePi);

        if (counts.isBacklogPaused) {
            builder.setSubText(pausedLine);
        }

        return builder.build();
    }

    public static void updateStrictGroupSummary(Context context, int pendingCount) {
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null)
            return;
        if (pendingCount <= 0) {
            nm.cancel(NOTIFICATION_STRICT_SUMMARY_ID);
            return;
        }
        Notification summary = buildStrictGroupSummaryNotification(context, pendingCount);
        if (summary != null) {
            nm.notify(NOTIFICATION_STRICT_SUMMARY_ID, summary);
        }
    }

    public static void postStrictWord(Context context, JSONObject wordObj, boolean alert) {
        if (wordObj == null)
            return;
        addStrictPendingWord(context, wordObj);

        boolean isVisible = wordObj.optBoolean("visible", false);
        int notifId = wordObj.optInt("notifId", NOTIFICATION_STRICT_BASE_ID);
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);

        if (isVisible) {
            Notification notif = buildStrictWordNotification(context, wordObj, alert);
            if (nm != null && notif != null) {
                nm.notify(notifId, notif);
                Log.d(TAG, "[VOCO_STRICT] Posted visible strict notification: " + wordObj.optString("wordText") +
                        " (notifId=" + notifId + ", alert=" + alert + ")");
            }
        } else {
            Log.d(TAG, "[VOCO_STRICT] Strict word stored in OVERFLOW (not posted): " + wordObj.optString("wordText") +
                    " (wordId=" + wordObj.optString("wordId") + ")");
        }

        int count = getStrictPendingCount(context);
        updateStrictGroupSummary(context, count);

        startStrictForegroundService(context);
        scheduleStrictReconcileAlarm(context);
    }

    // ─── Reconciliation & Dismissal Protection ───

    public static void reconcileStrictNotifications(Context context) {
        if (!isStrictMode(context)) {
            return;
        }

        synchronized (STRICT_LOCK) {
            List<JSONObject> pending = getStrictPendingList(context);
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null)
                return;

            if (pending.isEmpty()) {
                nm.cancel(NOTIFICATION_STRICT_SUMMARY_ID);
                nm.cancel(NOTIFICATION_STRICT_ID);
                stopStrictForegroundService(context);
                cancelStrictReconcileAlarm(context);
                return;
            }

            Set<Integer> activeNotifIds = new HashSet<>();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                try {
                    StatusBarNotification[] active = nm.getActiveNotifications();
                    if (active != null) {
                        for (StatusBarNotification sbn : active) {
                            activeNotifIds.add(sbn.getId());
                        }
                    }
                } catch (Exception ignored) {
                }
            }

            // 1. Re-post missing VISIBLE notifications (quietly)
            // MUST ONLY re-post items where visible == true! Never overflow items!
            boolean missingAny = false;
            for (JSONObject item : pending) {
                if (!item.optBoolean("visible", false)) {
                    continue; // OVERFLOW item: never posted or treated as missing
                }
                int notifId = item.optInt("notifId", -1);
                if (notifId == -1 || !activeNotifIds.contains(notifId)) {
                    missingAny = true;
                    Notification n = buildStrictWordNotification(context, item, false /* quiet */);
                    if (n != null && notifId != -1) {
                        nm.notify(notifId, n);
                        Log.d(TAG, "[VOCO_STRICT] Reconciled missing visible notification: "
                                + item.optString("wordText") + " (id=" + notifId + ")");
                    }
                }
            }

            // 2. Ensure summary notification is present
            if (!activeNotifIds.contains(NOTIFICATION_STRICT_SUMMARY_ID) || missingAny) {
                updateStrictGroupSummary(context, pending.size());
            }

            // 3. Drop active notifications of solved words OR overflow items (range
            // 70000-79999)
            Set<Integer> visibleNotifIds = new HashSet<>();
            for (JSONObject item : pending) {
                if (item.optBoolean("visible", false)) {
                    visibleNotifIds.add(item.optInt("notifId", -1));
                }
            }
            for (int activeId : activeNotifIds) {
                if (activeId >= NOTIFICATION_STRICT_BASE_ID && activeId <= NOTIFICATION_STRICT_MAX_ID) {
                    if (!visibleNotifIds.contains(activeId)) {
                        Log.d(TAG, "[VOCO_STRICT] Cancelling orphan or overflow strict notification: " + activeId);
                        nm.cancel(activeId);
                    }
                }
            }

            // 4. Ensure foreground service is running
            startStrictForegroundService(context);

            // 5. Schedule periodic reconcile alarm (every 90s)
            scheduleStrictReconcileAlarm(context);
        }
    }

    public static void handleStrictNotificationDismissed(Context context, Intent intent) {
        if (!isStrictMode(context)) {
            Log.d(TAG, "[VOCO_STRICT] Strict notification dismissed while inactive. Not reposting.");
            return;
        }

        String wordId = intent != null ? intent.getStringExtra(VocoQuizDialogActivity.EXTRA_WORD_ID) : null;
        if (wordId == null || wordId.isEmpty()) {
            reconcileStrictNotifications(context);
            return;
        }

        if (!isStrictWordPending(context, wordId)) {
            Log.d(TAG, "[VOCO_STRICT] Dismissed word " + wordId + " is already solved. Ignoring.");
            return;
        }

        SharedPreferences prefs = getPrefs(context);
        long now = SystemClock.elapsedRealtime();
        String timeKey = KEY_LAST_STRICT_REPOST_TIME_PREFIX + wordId;
        String countKey = KEY_STRICT_REPOST_COUNT_PREFIX + wordId;

        long lastTime = prefs.getLong(timeKey, 0L);
        int count = prefs.getInt(countKey, 0);

        if (now - lastTime < 10000L) {
            count++;
        } else {
            count = 1;
        }

        prefs.edit()
                .putLong(timeKey, now)
                .putInt(countKey, count)
                .apply();

        long delayMs = (count > 5) ? 2000L : 1000L;
        Log.d(TAG, "[VOCO_STRICT] Word " + wordId + " dismissed. Scheduling quiet re-post in " + delayMs + "ms (count="
                + count + ")");
        scheduleStrictWordRepostAlarm(context, wordId, delayMs);

        // Also run a reconciliation to handle any mass "Clear all"
        reconcileStrictNotifications(context);
    }

    public static void repostStrictWordIfPending(Context context, String wordId) {
        if (!isStrictMode(context))
            return;
        synchronized (STRICT_LOCK) {
            for (JSONObject item : getStrictPendingList(context)) {
                if (wordId.equals(item.optString("wordId", ""))) {
                    if (!item.optBoolean("visible", false)) {
                        Log.d(TAG, "[VOCO_STRICT] Dismissed word " + wordId
                                + " is an overflow item. Not reposting as notification.");
                        return;
                    }
                    Notification n = buildStrictWordNotification(context, item, false /* quiet */);
                    int notifId = item.optInt("notifId", NOTIFICATION_STRICT_BASE_ID);
                    NotificationManager nm = (NotificationManager) context
                            .getSystemService(Context.NOTIFICATION_SERVICE);
                    if (nm != null && n != null) {
                        nm.notify(notifId, n);
                        Log.d(TAG, "[VOCO_STRICT] Re-posted strict word: " + item.optString("wordText") + " (id="
                                + notifId + ")");
                    }
                    updateStrictGroupSummary(context, getStrictPendingCount(context));
                    return;
                }
            }
        }
    }

    public static void scheduleStrictWordRepostAlarm(Context context, String wordId, long delayMs) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null)
            return;

        Intent intent = new Intent(context, VocoAlarmReceiver.class);
        intent.setAction(ACTION_STRICT_REPOST);
        intent.putExtra(VocoQuizDialogActivity.EXTRA_WORD_ID, wordId);

        int notifId = getOrAssignStrictNotifId(context, wordId);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }

        PendingIntent pi = PendingIntent.getBroadcast(context, notifId, intent, flags);
        long triggerAt = SystemClock.elapsedRealtime() + delayMs;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
        } else {
            am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
        }
    }

    public static void cancelStrictWordRepostAlarm(Context context, String wordId) {
        if (context == null || wordId == null || wordId.isEmpty())
            return;
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null)
            return;

        Intent intent = new Intent(context, VocoAlarmReceiver.class);
        intent.setAction(ACTION_STRICT_REPOST);
        intent.putExtra(VocoQuizDialogActivity.EXTRA_WORD_ID, wordId);

        int notifId = getOrAssignStrictNotifId(context, wordId);
        int flags = PendingIntent.FLAG_NO_CREATE;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getBroadcast(context, notifId, intent, flags);
        if (pi != null) {
            am.cancel(pi);
            pi.cancel();
        }
    }

    public static void scheduleStrictRepostAlarm(Context context, long delayMs) {
        scheduleStrictReconcileAlarm(context);
    }

    public static void scheduleStrictReconcileAlarm(Context context) {
        if (!isStrictMode(context) || !isRemindersEnabled(context))
            return;
        if (getStrictPendingCount(context) == 0)
            return;

        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null)
            return;

        Intent intent = new Intent(context, VocoAlarmReceiver.class);
        intent.setAction(ACTION_STRICT_RECONCILE);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }

        PendingIntent pi = PendingIntent.getBroadcast(context, ALARM_STRICT_RECONCILE_CODE, intent, flags);
        long triggerAt = SystemClock.elapsedRealtime() + (90 * 1000L); // 90 seconds

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
        } else {
            am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
        }
    }

    public static void cancelStrictReconcileAlarm(Context context) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null)
            return;

        Intent intent = new Intent(context, VocoAlarmReceiver.class);
        intent.setAction(ACTION_STRICT_RECONCILE);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }

        PendingIntent pi = PendingIntent.getBroadcast(context, ALARM_STRICT_RECONCILE_CODE, intent, flags);
        if (pi != null) {
            am.cancel(pi);
            pi.cancel();
        }
    }

    public static void startStrictForegroundService(Context context) {
        try {
            Intent intent = new Intent(context, VocoStrictReminderService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent);
            } else {
                context.startService(intent);
            }
        } catch (Exception e) {
            Log.w(TAG, "Could not start VocoStrictReminderService: " + e.getMessage());
        }
    }

    public static void stopStrictForegroundService(Context context) {
        try {
            Intent intent = new Intent(context, VocoStrictReminderService.class);
            context.stopService(intent);
        } catch (Exception ignored) {
        }
    }

    // ─── Backward Compatibility Wrappers ───

    public static boolean isRemindersEnabled(Context context) {
        return getPrefs(context).getBoolean(KEY_ENABLED, false);
    }

    public static boolean hasActiveStrictWord(Context context) {
        return getStrictPendingCount(context) > 0;
    }

    public static JSONObject getCurrentStrictWord(Context context) {
        List<JSONObject> list = getStrictPendingList(context);
        return list.isEmpty() ? null : list.get(0);
    }

    public static void setCurrentStrictWord(Context context, JSONObject wordObj) {
        if (wordObj != null) {
            addStrictPendingWord(context, wordObj);
        }
    }

    public static void clearCurrentStrictWord(Context context) {
        // Handled per word via markStrictWordSolved
    }

    public static JSONObject initializeStrictWordIfPossible(Context context) {
        List<JSONObject> list = getStrictPendingList(context);
        if (!list.isEmpty())
            return list.get(0);
        return null;
    }

    public static void advanceStrictWordAfterSolve(Context context, String solvedWordId) {
        markStrictWordSolved(context, solvedWordId);
    }

    public static void repostCurrentStrictNotification(Context context) {
        reconcileStrictNotifications(context);
    }

    public static Notification buildStrictNotification(Context context, JSONObject currentWord) {
        return buildStrictWordNotification(context, currentWord, false);
    }

    public static void postStrictNotificationDirect(Context context, Notification notification) {
        if (notification == null)
            return;
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(NOTIFICATION_STRICT_SUMMARY_ID, notification);
        }
    }

    public static void setOpenQuizWordId(Context context, String wordId) {
        if (context == null)
            return;
        String clean = (wordId != null) ? wordId.trim() : "";
        getPrefs(context).edit().putString(KEY_OPEN_QUIZ_WORD_ID, clean).commit();
    }

    public static String getOpenQuizWordId(Context context) {
        if (context == null)
            return "";
        String val = getPrefs(context).getString(KEY_OPEN_QUIZ_WORD_ID, "");
        return val != null ? val.trim() : "";
    }

    public static void clearOpenQuizWordIdIfMatches(Context context, String wordId) {
        if (context == null)
            return;
        String current = getOpenQuizWordId(context);
        if (wordId == null || wordId.isEmpty() || wordId.equals(current)) {
            getPrefs(context).edit().remove(KEY_OPEN_QUIZ_WORD_ID).commit();
        }
    }

    public static void registerPopupTappedNotifId(Context context, int notifId) {
        if (context == null || notifId == -1)
            return;
        try {
            SharedPreferences prefs = getPrefs(context);
            JSONArray arr = new JSONArray(prefs.getString(KEY_POPUP_OPENED_NOTIF_IDS, "[]"));
            for (int i = 0; i < arr.length(); i++) {
                if (arr.optInt(i, -1) == notifId) {
                    return;
                }
            }
            arr.put(notifId);
            prefs.edit().putString(KEY_POPUP_OPENED_NOTIF_IDS, arr.toString()).commit();
        } catch (Exception ignored) {
        }
    }

    public static void unregisterPopupTappedNotifId(Context context, int notifId) {
        if (context == null || notifId == -1)
            return;
        try {
            SharedPreferences prefs = getPrefs(context);
            JSONArray arr = new JSONArray(prefs.getString(KEY_POPUP_OPENED_NOTIF_IDS, "[]"));
            JSONArray updated = new JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                int id = arr.optInt(i, -1);
                if (id != -1 && id != notifId) {
                    updated.put(id);
                }
            }
            prefs.edit().putString(KEY_POPUP_OPENED_NOTIF_IDS, updated.toString()).commit();
        } catch (Exception ignored) {
        }
    }

    public static void clearPopupOpenedNotifIds(Context context) {
        if (context == null)
            return;
        getPrefs(context).edit().remove(KEY_POPUP_OPENED_NOTIF_IDS).commit();
    }

    /**
     * Removes any pending-queue entries whose notifications were cancelled when tapped open in
     * the popup without ever being solved, leaving untouched notifications in the drawer intact.
     */
    public static void cleanupPopupOpenedEntriesOnDismiss(Context context, int tappedNotifId, String tappedWordId) {
        if (context == null)
            return;
        Set<Integer> openedIds = getPopupOpenedNotifIds(context);
        if (tappedNotifId != -1) {
            openedIds.add(tappedNotifId);
        }
        clearPopupOpenedNotifIds(context);
        for (int nid : openedIds) {
            if (nid != -1) {
                removePendingNotification(context, nid, (nid == tappedNotifId) ? tappedWordId : null);
            }
        }
        sanitizePendingQueue(context);
    }

    private static Set<Integer> getPopupOpenedNotifIds(Context context) {
        Set<Integer> set = new HashSet<>();
        if (context == null)
            return set;
        try {
            JSONArray arr = new JSONArray(getPrefs(context).getString(KEY_POPUP_OPENED_NOTIF_IDS, "[]"));
            for (int i = 0; i < arr.length(); i++) {
                int id = arr.optInt(i, -1);
                if (id != -1) {
                    set.add(id);
                }
            }
        } catch (Exception ignored) {
        }
        return set;
    }

    /**
     * Returns unsolved pending notification words ordered oldest-first by posted timestamp.
     * In strict mode reads KEY_STRICT_PENDING_LIST (visible + overflow); otherwise KEY_PENDING_QUEUE.
     */
    public static List<JSONObject> getOrderedPendingBrowseList(Context context) {
        List<JSONObject> rawItems = new ArrayList<>();
        if (context == null) {
            return rawItems;
        }
        if (isStrictMode(context)) {
            rawItems.addAll(getStrictPendingList(context));
        } else {
            JSONArray arr = sanitizePendingQueue(context);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj != null) {
                    rawItems.add(obj);
                }
            }
        }

        if (rawItems.size() <= 1) {
            return rawItems;
        }

        final class IndexedItem {
            final JSONObject obj;
            final int index;

            IndexedItem(JSONObject obj, int index) {
                this.obj = obj;
                this.index = index;
            }
        }

        List<IndexedItem> indexed = new ArrayList<>(rawItems.size());
        for (int i = 0; i < rawItems.size(); i++) {
            JSONObject obj = rawItems.get(i);
            if (obj != null) {
                indexed.add(new IndexedItem(obj, i));
            }
        }

        java.util.Collections.sort(indexed, (a, b) -> {
            long tsA = a.obj.optLong("timestamp", 0L);
            long tsB = b.obj.optLong("timestamp", 0L);
            if (tsA > 0L && tsB > 0L && tsA != tsB) {
                return Long.compare(tsA, tsB);
            }
            return Integer.compare(a.index, b.index);
        });

        List<JSONObject> sorted = new ArrayList<>(indexed.size());
        for (IndexedItem entry : indexed) {
            sorted.add(entry.obj);
        }
        return sorted;
    }

    public static void updateWordsAndPruneQueue(Context context, String wordsJson) {
        SharedPreferences prefs = getPrefs(context);
        Set<String> validIds = new HashSet<>();
        JSONArray dedupWords = new JSONArray();

        try {
            JSONArray arr = new JSONArray(wordsJson != null ? wordsJson : "[]");
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null)
                    continue;
                String id = obj.optString("id", "").trim();
                if (!id.isEmpty() && !validIds.contains(id)) {
                    validIds.add(id);
                    dedupWords.put(obj);
                }
            }
        } catch (Exception ignored) {
        }

        SharedPreferences.Editor poolEditor = prefs.edit();
        poolEditor.putString(KEY_WORDS, dedupWords.toString());
        String lastId = prefs.getString(KEY_LAST_WORD_ID, "");
        if (!lastId.isEmpty() && !validIds.contains(lastId)) {
            poolEditor.remove(KEY_LAST_WORD_ID);
        }
        // Called from VocoWordSyncWorker background thread: commit() avoids QueuedWork blocking Android UI thread
        poolEditor.commit();

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);

        // 1. Rebuild/prune normal pending queue: keep only unique items currently in
        // pool
        try {
            String raw = prefs.getString(KEY_PENDING_QUEUE, "[]");
            JSONArray queue = new JSONArray(raw);
            JSONArray pruned = new JSONArray();
            Set<String> seenNormalWordIds = new HashSet<>();
            boolean changedNormal = false;

            for (int i = 0; i < queue.length(); i++) {
                JSONObject item = queue.optJSONObject(i);
                if (item == null) {
                    changedNormal = true;
                    continue;
                }
                String wId = item.optString("wordId", "").trim();
                if (!wId.isEmpty() && validIds.contains(wId) && !seenNormalWordIds.contains(wId)) {
                    seenNormalWordIds.add(wId);
                    pruned.put(item);
                } else {
                    changedNormal = true;
                    int nid = item.optInt("notifId", -1);
                    if (nm != null && nid != -1 && nid != NOTIFICATION_STRICT_ID) {
                        nm.cancel(nid);
                    }
                }
            }

            if (changedNormal) {
                prefs.edit().putString(KEY_PENDING_QUEUE, pruned.toString()).apply();
                Log.d(TAG, "Pruned normal pending queue to " + pruned.length() + " items");
            }
        } catch (Exception e) {
            Log.e(TAG, "Error pruning normal pending queue", e);
        }

        // 2. Rebuild/prune strict pending list: keep pool words + deduplicate,
        // preserving ONLY a word currently open on screen until it is solved.
        synchronized (STRICT_LOCK) {
            String openWordId = getOpenQuizWordId(context);
            List<JSONObject> strictList = getStrictPendingList(context);
            if (strictList.isEmpty()) {
                return;
            }

            List<JSONObject> remainingStrict = new ArrayList<>();
            Set<String> seenStrictWordIds = new HashSet<>();
            boolean removedAnyStrict = false;

            for (JSONObject item : strictList) {
                String wId = item.optString("wordId", "").trim();
                boolean isOpenOnScreen = !openWordId.isEmpty() && openWordId.equals(wId);
                boolean inPool = !wId.isEmpty() && validIds.contains(wId);

                if ((inPool || isOpenOnScreen) && !seenStrictWordIds.contains(wId)) {
                    seenStrictWordIds.add(wId);
                    remainingStrict.add(item);
                } else {
                    removedAnyStrict = true;
                    int nid = item.optInt("notifId", -1);
                    if (nm != null && nid != -1) {
                        nm.cancel(nid);
                    }
                    Log.d(TAG, "[VOCO_STRICT] Removed strict pending word (inPool=" + inPool + ", open="
                            + isOpenOnScreen + "): " + wId);
                }
            }

            if (removedAnyStrict) {
                if (isStrictMode(context)) {
                    int visibleCount = 0;
                    for (JSONObject item : remainingStrict) {
                        if (item.optBoolean("visible", false)) {
                            visibleCount++;
                        }
                    }

                    while (visibleCount < MAX_VISIBLE) {
                        JSONObject toPromote = null;
                        for (JSONObject item : remainingStrict) {
                            if (!item.optBoolean("visible", false)) {
                                toPromote = item;
                                break;
                            }
                        }
                        if (toPromote == null)
                            break;
                        try {
                            toPromote.put("visible", true);
                            visibleCount++;
                            int promoteNotifId = toPromote.optInt("notifId",
                                    getOrAssignStrictNotifId(context, toPromote.optString("wordId", "")));
                            toPromote.put("notifId", promoteNotifId);
                            Notification n = buildStrictWordNotification(context, toPromote, false /* quiet */);
                            if (nm != null && n != null) {
                                nm.notify(promoteNotifId, n);
                                Log.d(TAG, "[VOCO_STRICT] Promoted overflow word after section prune: "
                                        + toPromote.optString("wordText"));
                            }
                        } catch (Exception e) {
                            Log.e(TAG, "Error promoting overflow item after section prune", e);
                        }
                    }

                    saveStrictPendingList(context, remainingStrict);
                    if (remainingStrict.isEmpty()) {
                        if (nm != null) {
                            nm.cancel(NOTIFICATION_STRICT_SUMMARY_ID);
                            nm.cancel(NOTIFICATION_STRICT_ID);
                        }
                        stopStrictForegroundService(context);
                        cancelStrictReconcileAlarm(context);
                    } else {
                        updateStrictGroupSummary(context, remainingStrict.size());
                    }
                } else {
                    saveStrictPendingList(context, remainingStrict);
                }
            }
        }
    }

    public static void createNotificationChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null)
                return;

            NotificationChannel existing = nm.getNotificationChannel(CHANNEL_ID);
            if (existing == null) {
                NotificationChannel channel = new NotificationChannel(
                        CHANNEL_ID,
                        CHANNEL_NAME,
                        NotificationManager.IMPORTANCE_HIGH);
                channel.setDescription("Scheduled practice prompts for saved vocabulary words");
                channel.enableLights(true);
                channel.setLightColor(Color.parseColor("#4F46E5"));
                channel.enableVibration(true);
                channel.setVibrationPattern(new long[] { 0, 300, 150, 300 });
                channel.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);

                Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                AudioAttributes audioAttributes = new AudioAttributes.Builder()
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
                        .build();
                channel.setSound(soundUri, audioAttributes);

                nm.createNotificationChannel(channel);
                Log.d(TAG, "Notification channel created: " + CHANNEL_ID);
            }
        }
    }

    public static boolean canScheduleExactAlarms(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            return am != null && am.canScheduleExactAlarms();
        }
        return true;
    }

    /**
     * Schedules the next reminder alarm using monotonic ELAPSED_REALTIME_WAKEUP
     * clock
     * and tags it with the active schedule generation token.
     */
    public static void scheduleNextAlarm(Context context, long targetElapsedRealtime, int intervalMins,
            long generation) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) {
            Log.e(TAG, "AlarmManager not available");
            return;
        }

        long nowElapsed = SystemClock.elapsedRealtime();
        long intervalMs = intervalMins * 60 * 1000L;

        // Ensure target is strictly in the future
        if (targetElapsedRealtime <= nowElapsed) {
            targetElapsedRealtime = nowElapsed + intervalMs;
        }

        long remainingMs = targetElapsedRealtime - nowElapsed;
        long wallClockTarget = System.currentTimeMillis() + remainingMs;

        // Persist both monotonic deadline and estimated wall-clock timestamp for UI
        // countdown
        getPrefs(context).edit()
                .putLong(KEY_TARGET_ELAPSED, targetElapsedRealtime)
                .putLong(KEY_NEXT_TRIGGER, wallClockTarget)
                .putLong(KEY_SCHEDULE_GENERATION, generation)
                .apply();

        Intent intent = new Intent(context, VocoAlarmReceiver.class);
        intent.setAction(ACTION_PRACTICE_REMINDER);
        intent.putExtra(EXTRA_GENERATION, generation);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }

        PendingIntent pi = PendingIntent.getBroadcast(context, ALARM_REQUEST_CODE, intent, flags);

        boolean canExact = canScheduleExactAlarms(context);
        if (canExact) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, targetElapsedRealtime, pi);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
                am.setExact(AlarmManager.ELAPSED_REALTIME_WAKEUP, targetElapsedRealtime, pi);
            } else {
                am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, targetElapsedRealtime, pi);
            }
            Log.d(TAG, "Scheduled EXACT ELAPSED_REALTIME_WAKEUP alarm: gen=" + generation + ", targetElapsed="
                    + targetElapsedRealtime + " (in " + (remainingMs / 1000) + "s)");
        } else {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, targetElapsedRealtime, pi);
            } else {
                am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, targetElapsedRealtime, pi);
            }
            Log.w(TAG, "Exact alarms not permitted. Scheduled allow-while-idle ELAPSED_REALTIME_WAKEUP alarm: gen="
                    + generation + " in " + (remainingMs / 1000) + "s");
        }
    }

    /**
     * Completely cancels all scheduled alarms, invalidates the generation token,
     * clears active notifications, and updates persisted state to disabled.
     */
    public static void cancelAlarms(Context context) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am != null) {
            Intent intent = new Intent(context, VocoAlarmReceiver.class);
            intent.setAction(ACTION_PRACTICE_REMINDER);

            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                flags |= PendingIntent.FLAG_IMMUTABLE;
            }

            PendingIntent pi = PendingIntent.getBroadcast(context, ALARM_REQUEST_CODE, intent, flags);
            if (pi != null) {
                am.cancel(pi);
                pi.cancel();
            }
        }

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            // Cancel only active Voco reminder notifications in range 50000–99999 without
            // blocking on 10k Binder IPCs
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                try {
                    StatusBarNotification[] active = nm.getActiveNotifications();
                    if (active != null) {
                        for (StatusBarNotification sbn : active) {
                            int id = sbn.getId();
                            if ((id >= NOTIF_ID_BASE && id <= NOTIF_ID_MAX)
                                    || (id >= NOTIFICATION_STRICT_BASE_ID && id <= NOTIFICATION_STRICT_MAX_ID)) {
                                nm.cancel(id);
                            }
                        }
                    }
                } catch (Exception ignored) {
                }
            } else {
                for (JSONObject item : getStrictPendingList(context)) {
                    int nid = item.optInt("notifId", -1);
                    if (nid != -1)
                        nm.cancel(nid);
                }
            }
            nm.cancel(NOTIFICATION_ID);
            nm.cancel(NOTIFICATION_STRICT_ID);
            nm.cancel(NOTIFICATION_STRICT_SUMMARY_ID);
        }

        stopStrictForegroundService(context);
        clearStrictPendingList(context);
        cancelStrictReconcileAlarm(context);

        // Invalidate generation to -1L so any in-flight intent is immediately dropped,
        // and clear pending queue
        getPrefs(context).edit()
                .putBoolean(KEY_ENABLED, false)
                .putLong(KEY_SCHEDULE_GENERATION, -1L)
                .putString(KEY_PENDING_QUEUE, "[]")
                .remove(KEY_TARGET_ELAPSED)
                .remove(KEY_NEXT_TRIGGER)
                .apply();

        Log.d(TAG, "All Voco alarms cancelled, generation invalidated (-1), queue emptied, and state set to disabled");
    }

    /**
     * Shows the practice reminder notification configured to launch the native
     * VocoQuizDialogActivity popup directly when tapped, without waiting for the
     * web app to load.
     */
    public static void showNotification(
            Context context,
            String wordId,
            String wordText,
            String meaning,
            String example,
            String hindiMeaning,
            String hindiExample,
            List<String> options,
            int correctIndex,
            boolean isTest) {
        createNotificationChannel(context);
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null)
            return;

        boolean strict = isStrictMode(context);
        // In Strict mode, use a single fixed ID so reminders do not stack up
        int notifId = strict ? NOTIFICATION_STRICT_ID : getNextNotificationId(context);

        // If strict mode is active, clear any lingering stacked non-strict
        // notifications quickly
        if (strict) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                try {
                    StatusBarNotification[] active = nm.getActiveNotifications();
                    if (active != null) {
                        for (StatusBarNotification sbn : active) {
                            int id = sbn.getId();
                            if (id >= NOTIF_ID_BASE && id < NOTIFICATION_STRICT_BASE_ID) {
                                nm.cancel(id);
                            } else if (id > NOTIFICATION_STRICT_MAX_ID && id <= NOTIF_ID_MAX) {
                                nm.cancel(id);
                            }
                        }
                    }
                } catch (Exception ignored) {
                }
            }
            nm.cancel(NOTIFICATION_ID);
        }

        // PendingIntent targeting the fast native VocoQuizDialogActivity popup!
        Intent quizIntent = new Intent(context, VocoQuizDialogActivity.class);
        quizIntent.setFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (wordId != null && !wordId.isEmpty()) {
            quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_WORD_ID, wordId);
        }
        quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_WORD, wordText);
        quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_MEANING, meaning);
        quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_EXAMPLE, example);
        if (hindiMeaning != null && !hindiMeaning.isEmpty()) {
            quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_HINDI_MEANING, hindiMeaning);
        }
        if (hindiExample != null && !hindiExample.isEmpty()) {
            quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_HINDI_EXAMPLE, hindiExample);
        }
        if (options != null) {
            quizIntent.putStringArrayListExtra(VocoQuizDialogActivity.EXTRA_OPTIONS, new ArrayList<>(options));
        }
        quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_CORRECT_INDEX, correctIndex);
        quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_NOTIFICATION_ID, notifId);
        quizIntent.putExtra(VocoQuizDialogActivity.EXTRA_IS_TEST, isTest);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        // Use notifId as PendingIntent request code to guarantee each notification has
        // a distinct PendingIntent
        PendingIntent pi = PendingIntent.getActivity(context, notifId, quizIntent, flags);

        // Attach Delete PendingIntent: in strict mode, triggers
        // ACTION_STRICT_NOTIFICATION_DISMISSED to re-post if unsolved
        Intent deleteIntent = new Intent(context, VocoAlarmReceiver.class);
        deleteIntent.setAction(
                strict ? ACTION_STRICT_NOTIFICATION_DISMISSED : VocoAlarmReceiver.ACTION_NOTIFICATION_DISMISSED);
        deleteIntent.putExtra(VocoQuizDialogActivity.EXTRA_NOTIFICATION_ID, notifId);
        deleteIntent.putExtra(VocoQuizDialogActivity.EXTRA_WORD_ID, wordId != null ? wordId : "");
        PendingIntent deletePi = PendingIntent.getBroadcast(context, notifId, deleteIntent, flags);

        String upperWord = (wordText != null && !wordText.isEmpty()) ? wordText.toUpperCase() : "VOCABULARY";
        String notifTitle = strict ? "Voco — Word Practice (Strict) 📚" : "Voco — Practice Time! 📚";

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_voco)
                .setContentTitle(notifTitle)
                .setContentText("What does " + upperWord + " mean?")
                .setStyle(new NotificationCompat.BigTextStyle()
                        .bigText("What does " + upperWord + " mean?\nTap to practice with a quick interactive quiz!"))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setAutoCancel(!strict)
                .setOngoing(strict)
                .setOnlyAlertOnce(strict)
                .setColor(Color.parseColor("#4F46E5"))
                .setContentIntent(pi)
                .setDeleteIntent(deletePi);

        nm.notify(notifId, builder.build());
        Log.d(TAG, "Native practice notification delivered (strict=" + strict + ") for word: " + upperWord
                + " (notifId=" + notifId + ", isTest=" + isTest + ")");

        // Enqueue into persistent pending notifications queue
        enqueuePendingNotification(context, notifId, wordId, wordText, meaning, example, hindiMeaning, hindiExample,
                options, correctIndex, isTest);
    }

    public static void showNotification(
            Context context,
            String wordId,
            String wordText,
            String meaning,
            String example,
            String hindiMeaning,
            String hindiExample,
            List<String> options,
            int correctIndex) {
        showNotification(context, wordId, wordText, meaning, example, hindiMeaning, hindiExample, options, correctIndex,
                false);
    }

    public static void enqueuePendingNotification(
            Context context,
            int notifId,
            String wordId,
            String wordText,
            String meaning,
            String example,
            String hindiMeaning,
            String hindiExample,
            List<String> options,
            int correctIndex,
            boolean isTest) {
        try {
            SharedPreferences prefs = getPrefs(context);
            String raw = prefs.getString(KEY_PENDING_QUEUE, "[]");
            org.json.JSONArray arr = new org.json.JSONArray(raw);
            org.json.JSONArray updated = new org.json.JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                org.json.JSONObject obj = arr.getJSONObject(i);
                if (!obj.optString("wordId").equals(wordId) && obj.optInt("notifId", -1) != notifId) {
                    updated.put(obj);
                }
            }
            org.json.JSONObject item = new org.json.JSONObject();
            item.put("notifId", notifId);
            item.put("wordId", wordId != null ? wordId : "");
            item.put("wordText", wordText != null ? wordText : "");
            item.put("meaning", meaning != null ? meaning : "");
            item.put("example", example != null ? example : "");
            item.put("hindiMeaning", hindiMeaning != null ? hindiMeaning : "");
            item.put("hindiExample", hindiExample != null ? hindiExample : "");
            org.json.JSONArray opts = new org.json.JSONArray();
            if (options != null) {
                for (String opt : options)
                    opts.put(opt);
            }
            item.put("options", opts);
            item.put("correctIndex", correctIndex);
            item.put("isTest", isTest);
            item.put("timestamp", System.currentTimeMillis());
            updated.put(item);
            prefs.edit().putString(KEY_PENDING_QUEUE, updated.toString()).apply();
            Log.d(TAG, "Enqueued pending notification: " + wordText + " (Total pending: " + updated.length()
                    + ", isTest=" + isTest + ")");
        } catch (Exception e) {
            Log.e(TAG, "Error enqueuing pending notification", e);
        }
    }

    public static void enqueuePendingNotification(
            Context context,
            int notifId,
            String wordId,
            String wordText,
            String meaning,
            String example,
            String hindiMeaning,
            String hindiExample,
            List<String> options,
            int correctIndex) {
        enqueuePendingNotification(context, notifId, wordId, wordText, meaning, example, hindiMeaning, hindiExample,
                options, correctIndex, false);
    }

    public static void removePendingNotification(Context context, int notifId, String wordId) {
        try {
            SharedPreferences prefs = getPrefs(context);
            String raw = prefs.getString(KEY_PENDING_QUEUE, "[]");
            org.json.JSONArray arr = new org.json.JSONArray(raw);
            org.json.JSONArray updated = new org.json.JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                org.json.JSONObject obj = arr.getJSONObject(i);
                boolean match = false;
                if (notifId != -1 && obj.optInt("notifId", -1) == notifId) {
                    match = true;
                } else if (wordId != null && !wordId.isEmpty() && wordId.equals(obj.optString("wordId"))) {
                    match = true;
                }
                if (!match) {
                    updated.put(obj);
                }
            }
            prefs.edit().putString(KEY_PENDING_QUEUE, updated.toString()).commit();
            unregisterPopupTappedNotifId(context, notifId);
            Log.d(TAG, "Removed from pending queue (Remaining: " + updated.length() + ")");
        } catch (Exception e) {
            Log.e(TAG, "Error removing pending notification", e);
        }
    }

    /**
     * Sanitizes and returns the true active pending notification count.
     * Prunes notifications older than 24h.
     */
    public static int getPendingNotificationCount(Context context) {
        return sanitizePendingQueue(context).length();
    }

    /**
     * Returns count of pending notification words other than currentWordId.
     */
    public static int getOtherPendingNotificationCount(Context context, String currentWordId) {
        try {
            org.json.JSONArray arr = sanitizePendingQueue(context);
            int count = 0;
            for (int i = 0; i < arr.length(); i++) {
                org.json.JSONObject obj = arr.optJSONObject(i);
                if (obj != null) {
                    String wId = obj.optString("wordId", "");
                    if (currentWordId == null || currentWordId.isEmpty() || !currentWordId.equals(wId)) {
                        count++;
                    }
                }
            }
            return count;
        } catch (Exception e) {
            return 0;
        }
    }

    public static org.json.JSONArray sanitizePendingQueue(Context context) {
        try {
            SharedPreferences prefs = getPrefs(context);
            String raw = prefs.getString(KEY_PENDING_QUEUE, "[]");
            org.json.JSONArray arr = new org.json.JSONArray(raw);
            if (arr.length() == 0)
                return arr;

            long now = System.currentTimeMillis();
            long maxAgeMs = 24 * 60 * 60 * 1000L; // 24 hours

            // Get active notification IDs from status bar on Android 6+
            java.util.Set<Integer> activeNotifIds = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    try {
                        android.service.notification.StatusBarNotification[] active = nm.getActiveNotifications();
                        if (active != null) {
                            activeNotifIds = new java.util.HashSet<>();
                            for (android.service.notification.StatusBarNotification sbn : active) {
                                activeNotifIds.add(sbn.getId());
                            }
                        }
                    } catch (Exception ignored) {
                    }
                }
            }

            org.json.JSONArray sanitized = new org.json.JSONArray();
            Set<Integer> openedPopupNotifIds = getPopupOpenedNotifIds(context);
            String openWordId = getOpenQuizWordId(context);
            for (int i = 0; i < arr.length(); i++) {
                org.json.JSONObject item = arr.getJSONObject(i);
                long timestamp = item.optLong("timestamp", 0);
                if (timestamp > 0 && now - timestamp > maxAgeMs) {
                    continue; // drop expired
                }

                // If active status bar notifications are present and the item is not brand-new
                // (>5s),
                // check if the notification was dismissed from the drawer without triggering
                // receiver
                int notifId = item.optInt("notifId", -1);
                String wId = item.optString("wordId", "");
                boolean preserveForOpenPopup =
                        (notifId != -1 && openedPopupNotifIds.contains(notifId))
                        || (!openWordId.isEmpty() && openWordId.equals(wId));
                if (!preserveForOpenPopup && activeNotifIds != null && !activeNotifIds.isEmpty() && notifId != -1
                        && (now - timestamp > 5000)) {
                    if (!activeNotifIds.contains(notifId)) {
                        continue; // notification is no longer in notification drawer
                    }
                }

                sanitized.put(item);
            }

            if (sanitized.length() != arr.length()) {
                prefs.edit().putString(KEY_PENDING_QUEUE, sanitized.toString()).commit();
            }
            return sanitized;
        } catch (Exception e) {
            return new org.json.JSONArray();
        }
    }

    public static org.json.JSONObject popNextPendingNotification(Context context, String currentWordId) {
        try {
            SharedPreferences prefs = getPrefs(context);
            org.json.JSONArray arr = sanitizePendingQueue(context);
            if (arr.length() == 0)
                return null;

            org.json.JSONObject target = null;
            org.json.JSONArray remaining = new org.json.JSONArray();

            for (int i = 0; i < arr.length(); i++) {
                org.json.JSONObject item = arr.getJSONObject(i);
                String wId = item.optString("wordId", "");
                if (target == null
                        && (currentWordId == null || currentWordId.isEmpty() || !currentWordId.equals(wId))) {
                    target = item;
                } else {
                    remaining.put(item);
                }
            }

            if (target != null) {
                prefs.edit().putString(KEY_PENDING_QUEUE, remaining.toString()).apply();
            }
            return target;
        } catch (Exception e) {
            Log.e(TAG, "Error popping next pending notification", e);
            return null;
        }
    }

    public static org.json.JSONObject popNextPendingNotification(Context context) {
        return popNextPendingNotification(context, null);
    }

    public static void showNotification(
            Context context,
            String wordId,
            String wordText,
            String meaning,
            String example,
            List<String> options,
            int correctIndex) {
        showNotification(context, wordId, wordText, meaning, example, null, null, options, correctIndex);
    }

    public static void showNotification(Context context, String wordId, String wordText) {
        showNotification(context, wordId, wordText, "Practice vocabulary meaning.", "", null, 0);
    }

    // ─────────────────────────────────────────────────────────────
    // ── Automatic Daily Schedule System ─────────────────────────
    // ─────────────────────────────────────────────────────────────

    public static void createScheduleNotificationChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null)
                return;

            NotificationChannel existing = nm.getNotificationChannel(CHANNEL_SCHEDULE_ID);
            if (existing == null) {
                NotificationChannel channel = new NotificationChannel(
                        CHANNEL_SCHEDULE_ID,
                        CHANNEL_SCHEDULE_NAME,
                        NotificationManager.IMPORTANCE_DEFAULT);
                channel.setDescription("Voco daily schedule end alerts");
                channel.enableLights(true);
                channel.setLightColor(Color.parseColor("#4F46E5"));
                channel.enableVibration(true);
                nm.createNotificationChannel(channel);
                Log.d(TAG, "Notification channel created: " + CHANNEL_SCHEDULE_ID);
            }

            NotificationChannel morningExisting = nm.getNotificationChannel(CHANNEL_MORNING_ID);
            if (morningExisting == null) {
                NotificationChannel morningChannel = new NotificationChannel(
                        CHANNEL_MORNING_ID,
                        CHANNEL_MORNING_NAME,
                        NotificationManager.IMPORTANCE_HIGH);
                morningChannel.setDescription("Daily Morning Note and schedule start notifications");
                morningChannel.enableLights(true);
                morningChannel.setLightColor(Color.parseColor("#4F46E5"));
                morningChannel.enableVibration(true);
                morningChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                if (soundUri != null) {
                    AudioAttributes attrs = new AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                            .build();
                    morningChannel.setSound(soundUri, attrs);
                }
                nm.createNotificationChannel(morningChannel);
                Log.d(TAG, "Notification channel created (HIGH): " + CHANNEL_MORNING_ID);
            }
        }
    }

    public static boolean areNotificationsEnabledCompat(Context context) {
        try {
            return NotificationManagerCompat.from(context).areNotificationsEnabled();
        } catch (Exception e) {
            return true;
        }
    }

    public static int getMorningChannelImportance(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            createScheduleNotificationChannel(context);
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                NotificationChannel ch = nm.getNotificationChannel(CHANNEL_MORNING_ID);
                if (ch != null) {
                    return ch.getImportance();
                }
            }
        }
        return NotificationManagerCompat.IMPORTANCE_HIGH;
    }

    public static boolean isMorningChannelBlockedOrLowered(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            int imp = getMorningChannelImportance(context);
            return imp == NotificationManager.IMPORTANCE_NONE || imp < NotificationManager.IMPORTANCE_DEFAULT;
        }
        return false;
    }

    public static boolean isBatteryOptimizationIgnored(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
                return pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName());
            } catch (Exception e) {
                return false;
            }
        }
        return true;
    }

    /**
     * Resolves {words} and {end} placeholders in note text.
     * Unknown placeholders remain untouched as plain text.
     */
    public static String resolvePlaceholders(String text, int wordsCount, String formattedEnd) {
        if (text == null)
            return "";
        return text
                .replaceAll("(?i)\\{words\\}", String.valueOf(wordsCount))
                .replaceAll("(?i)\\{end\\}", formattedEnd != null ? formattedEnd : "");
    }

    /**
     * Shows a non-intrusive start or stop notification for the daily schedule.
     * Tapping opens the main Voco application (MainActivity) directly.
     * Does NOT open a flashcard popup and is NOT added to the quiz queue.
     */
    public static void showScheduleNotification(Context context, int notifId, String title, String message) {
        showScheduleNotification(context, notifId, title, message, false);
    }

    public static void showScheduleNotification(Context context, int notifId, String title, String message,
            boolean isMorningNote) {
        showScheduleNotification(context, notifId, title, message, isMorningNote, false, null);
    }

    public static void showScheduleNotification(Context context, int notifId, String title, String message,
            boolean isMorningNote, boolean quietRepost, String noteDateOverride) {
        createScheduleNotificationChannel(context);
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null)
            return;

        if (isMorningNote) {
            if (!areNotificationsEnabledCompat(context)) {
                logMorningDebug(context, "NOTIFICATION_WARNING: system notifications disabled for Voco");
            } else if (isMorningChannelBlockedOrLowered(context)) {
                logMorningDebug(context, "NOTIFICATION_WARNING: morning channel importance=" + getMorningChannelImportance(context));
            }
        }

        Intent intent = new Intent(context, MainActivity.class);
        intent.setFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (isMorningNote) {
            intent.putExtra(EXTRA_OPEN_MORNING_NOTE, true);
        }

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getActivity(context, notifId, intent, flags);

        // First line for collapsed view
        String firstLine = message;
        if (message != null && message.contains("\n")) {
            firstLine = message.split("\n", 2)[0];
        }

        String channelId = isMorningNote ? CHANNEL_MORNING_ID : CHANNEL_SCHEDULE_ID;
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, channelId)
                .setSmallIcon(R.drawable.ic_stat_voco)
                .setContentTitle(title)
                .setContentText(firstLine)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(message))
                .setPriority(isMorningNote ? NotificationCompat.PRIORITY_HIGH : NotificationCompat.PRIORITY_DEFAULT)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setColor(Color.parseColor("#4F46E5"))
                .setContentIntent(pi);

        boolean isPersistent = isMorningNote && isMorningNotePersistent(context);
        if (isPersistent) {
            Intent deleteIntent = new Intent(context, VocoAlarmReceiver.class);
            deleteIntent.setAction(ACTION_MORNING_NOTE_DISMISSED);
            PendingIntent deletePi = PendingIntent.getBroadcast(context, PENDING_INTENT_MORNING_NOTE_DELETE_CODE,
                    deleteIntent, flags);

            builder.setOngoing(true)
                    .setAutoCancel(false)
                    .setDeleteIntent(deletePi)
                    .setOnlyAlertOnce(quietRepost)
                    .setSilent(quietRepost);

            Notification notif = builder.build();
            notif.flags |= Notification.FLAG_NO_CLEAR | Notification.FLAG_ONGOING_EVENT;
            nm.notify(notifId, notif);

            String effectiveDate = noteDateOverride;
            if (effectiveDate == null || effectiveDate.isEmpty()) {
                effectiveDate = getSchedulePrefsSafe(context).getString(KEY_MORNING_NOTE_UNREAD_DATE, null);
            }
            if (effectiveDate == null || effectiveDate.isEmpty()) {
                effectiveDate = getTodayDateString(context);
            }
            setMorningNoteUnread(context, true, effectiveDate);
            if (isUserUnlocked(context)) {
                scheduleMorningNoteReconcileAlarm(context);
            }
            Log.d(TAG, "[VOCO_MORNING] Delivered persistent morning note notification (id=" + notifId + ", date="
                    + effectiveDate + ", quiet=" + quietRepost + ") flags=" + notif.flags);
        } else {
            builder.setAutoCancel(true)
                    .setOngoing(false)
                    .setOnlyAlertOnce(quietRepost)
                    .setSilent(quietRepost);
            nm.notify(notifId, builder.build());
            if (isMorningNote) {
                setMorningNoteUnread(context, false, null);
                cancelMorningNoteReconcileAlarm(context);
                Log.d(TAG, "[VOCO_MORNING] Delivered non-persistent morning note notification (id=" + notifId + ")");
            } else {
                Log.d(TAG, "Delivered schedule notification: " + title);
            }
        }
        if (isMorningNote) {
            logMorningDebug(context, "NOTIFICATION_POSTED: id=" + notifId + " persistent=" + isPersistent + " quiet=" + quietRepost + " title=" + title);
        }
    }

    /**
     * Starts the recurring reminder alarm chain with a fresh session generation
     * token.
     */
    public static long startReminderChain(Context context, int intervalMins, String wordsJson) {
        if (intervalMins < 1)
            intervalMins = 1;
        createNotificationChannel(context);

        String effectiveWordsJson = (wordsJson != null && !wordsJson.isEmpty())
                ? wordsJson
                : getPrefs(context).getString(KEY_WORDS, "[]");
        int poolCount = 0;
        try {
            poolCount = new org.json.JSONArray(effectiveWordsJson).length();
        } catch (Exception ignored) {
        }
        if (poolCount == 0) {
            Log.w(TAG, "Refusing to start reminder chain with empty word pool (0 words).");
            return -1L;
        }

        // Cancel previous alarms to avoid duplicates
        cancelAlarms(context);

        long generation = System.currentTimeMillis();
        SharedPreferences.Editor editor = getPrefs(context).edit();
        editor.putBoolean(KEY_ENABLED, true);
        editor.putInt(KEY_INTERVAL, intervalMins);
        if (wordsJson != null && !wordsJson.isEmpty()) {
            editor.putString(KEY_WORDS, wordsJson);
        }
        editor.putLong(KEY_SCHEDULE_GENERATION, generation);
        editor.apply();

        long nowElapsed = SystemClock.elapsedRealtime();
        long intervalMs = intervalMins * 60 * 1000L;
        long targetElapsed = nowElapsed + intervalMs;

        scheduleNextAlarm(context, targetElapsed, intervalMins, generation);
        Log.d(TAG, "Started reminder chain with interval=" + intervalMins + "m, gen=" + generation);
        return generation;
    }

    public static final class StartSlot {
        public final int requestCode;
        public final String dateStr;
        public final long triggerMs;

        public StartSlot(int requestCode, String dateStr, long triggerMs) {
            this.requestCode = requestCode;
            this.dateStr = dateStr;
            this.triggerMs = triggerMs;
        }
    }

    public static final class ActiveWindow {
        public final boolean isInside;
        public final String windowDateStr;
        public final long startMs;
        public final long endMs;

        public ActiveWindow(boolean isInside, String windowDateStr, long startMs, long endMs) {
            this.isInside = isInside;
            this.windowDateStr = windowDateStr;
            this.startMs = startMs;
            this.endMs = endMs;
        }
    }

    public static Calendar getEffectiveNowCalendar(Context context) {
        Calendar cal = Calendar.getInstance();
        if (isDebuggableBuild(context) && isUserUnlocked(context)) {
            SharedPreferences prefs = getPrefs(context);
            int dayOffset = prefs.getInt(KEY_DEBUG_DAY_OFFSET, 0);
            if (dayOffset != 0) {
                cal.add(Calendar.DAY_OF_YEAR, dayOffset);
            }
            String timeOverride = prefs.getString(KEY_DEBUG_TIME_OVERRIDE_HM, null);
            if (timeOverride != null && timeOverride.contains(":")) {
                int[] hm = parseHourMinute(timeOverride, cal.get(Calendar.HOUR_OF_DAY), cal.get(Calendar.MINUTE));
                cal.set(Calendar.HOUR_OF_DAY, hm[0]);
                cal.set(Calendar.MINUTE, hm[1]);
                cal.set(Calendar.SECOND, 0);
                cal.set(Calendar.MILLISECOND, 0);
            }
        }
        return cal;
    }

    public static String getTodayDateString(Context context) {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(getEffectiveNowCalendar(context).getTime());
    }

    private static String formatDateYmd(Calendar cal) {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(cal.getTime());
    }

    public static int computeStartRequestCode(Calendar targetCal) {
        int year = targetCal.get(Calendar.YEAR);
        int doy = targetCal.get(Calendar.DAY_OF_YEAR);
        int slotOffset = Math.floorMod(((year - 2020) * 366) + doy, ALARM_SCHEDULE_START_CODE_SPAN);
        return ALARM_SCHEDULE_START_CODE_BASE + slotOffset;
    }

    public static List<StartSlot> computeUpcomingStartSlots(
            Calendar nowCal,
            int targetHour,
            int targetMin,
            Set<Integer> allowedDays,
            int maxCount) {
        List<StartSlot> slots = new ArrayList<>();
        long nowMs = nowCal.getTimeInMillis();
        for (int offset = 0; offset <= 60 && slots.size() < maxCount; offset++) {
            Calendar candidate = (Calendar) nowCal.clone();
            candidate.add(Calendar.DAY_OF_YEAR, offset);
            int isoDay = getCalendarIsoDay(candidate);
            if (!allowedDays.contains(isoDay)) {
                continue;
            }
            candidate.set(Calendar.HOUR_OF_DAY, targetHour);
            candidate.set(Calendar.MINUTE, targetMin);
            candidate.set(Calendar.SECOND, 0);
            candidate.set(Calendar.MILLISECOND, 0);
            long trigMs = candidate.getTimeInMillis();
            if (trigMs <= nowMs) {
                continue;
            }
            slots.add(new StartSlot(computeStartRequestCode(candidate), formatDateYmd(candidate), trigMs));
        }
        return slots;
    }

    public static ActiveWindow computeActiveWindowForMoment(
            Calendar nowCal,
            int startHour,
            int startMin,
            int endHour,
            int endMin,
            Set<Integer> allowedDays) {
        int currentMinutes = nowCal.get(Calendar.HOUR_OF_DAY) * 60 + nowCal.get(Calendar.MINUTE);
        int startMinutes = startHour * 60 + startMin;
        int endMinutes = endHour * 60 + endMin;
        int currentIsoDay = getCalendarIsoDay(nowCal);

        if (startMinutes < endMinutes) {
            boolean active = allowedDays.contains(currentIsoDay) && currentMinutes >= startMinutes && currentMinutes < endMinutes;
            Calendar startCal = (Calendar) nowCal.clone();
            startCal.set(Calendar.HOUR_OF_DAY, startHour);
            startCal.set(Calendar.MINUTE, startMin);
            startCal.set(Calendar.SECOND, 0);
            startCal.set(Calendar.MILLISECOND, 0);

            Calendar endCal = (Calendar) nowCal.clone();
            endCal.set(Calendar.HOUR_OF_DAY, endHour);
            endCal.set(Calendar.MINUTE, endMin);
            endCal.set(Calendar.SECOND, 0);
            endCal.set(Calendar.MILLISECOND, 0);
            return new ActiveWindow(active, formatDateYmd(nowCal), startCal.getTimeInMillis(), endCal.getTimeInMillis());
        } else if (startMinutes > endMinutes) {
            if (currentMinutes >= startMinutes) {
                boolean active = allowedDays.contains(currentIsoDay);
                Calendar startCal = (Calendar) nowCal.clone();
                startCal.set(Calendar.HOUR_OF_DAY, startHour);
                startCal.set(Calendar.MINUTE, startMin);
                startCal.set(Calendar.SECOND, 0);
                startCal.set(Calendar.MILLISECOND, 0);

                Calendar endCal = (Calendar) nowCal.clone();
                endCal.add(Calendar.DAY_OF_YEAR, 1);
                endCal.set(Calendar.HOUR_OF_DAY, endHour);
                endCal.set(Calendar.MINUTE, endMin);
                endCal.set(Calendar.SECOND, 0);
                endCal.set(Calendar.MILLISECOND, 0);
                return new ActiveWindow(active, formatDateYmd(nowCal), startCal.getTimeInMillis(), endCal.getTimeInMillis());
            } else if (currentMinutes < endMinutes) {
                int prevIsoDay = (currentIsoDay == 1) ? 7 : (currentIsoDay - 1);
                boolean active = allowedDays.contains(prevIsoDay);
                Calendar prevCal = (Calendar) nowCal.clone();
                prevCal.add(Calendar.DAY_OF_YEAR, -1);
                Calendar startCal = (Calendar) prevCal.clone();
                startCal.set(Calendar.HOUR_OF_DAY, startHour);
                startCal.set(Calendar.MINUTE, startMin);
                startCal.set(Calendar.SECOND, 0);
                startCal.set(Calendar.MILLISECOND, 0);

                Calendar endCal = (Calendar) nowCal.clone();
                endCal.set(Calendar.HOUR_OF_DAY, endHour);
                endCal.set(Calendar.MINUTE, endMin);
                endCal.set(Calendar.SECOND, 0);
                endCal.set(Calendar.MILLISECOND, 0);
                return new ActiveWindow(active, formatDateYmd(prevCal), startCal.getTimeInMillis(), endCal.getTimeInMillis());
            }
        }
        return new ActiveWindow(false, formatDateYmd(nowCal), 0L, 0L);
    }

    public static void ensureMorningWatchdogScheduled(Context context) {
        if (!isUserUnlocked(context)) return;
        SharedPreferences prefs = getPrefs(context);
        if (!prefs.getBoolean(KEY_SCHEDULE_ENABLED, false)) return;
        try {
            PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(
                    VocoMorningWatchdogWorker.class,
                    6, TimeUnit.HOURS,
                    30, TimeUnit.MINUTES)
                    .build();
            WorkManager.getInstance(context.getApplicationContext())
                    .enqueueUniquePeriodicWork(WORK_NAME_MORNING_WATCHDOG, ExistingPeriodicWorkPolicy.UPDATE, request);
            logMorningDebug(context, "WATCHDOG_ENQUEUED: every 6h (flex 30m)");
        } catch (Exception e) {
            Log.w(TAG, "ensureMorningWatchdogScheduled note: " + e.getMessage());
        }
    }

    public static void cancelMorningWatchdog(Context context) {
        if (!isUserUnlocked(context)) return;
        try {
            WorkManager.getInstance(context.getApplicationContext())
                    .cancelUniqueWork(WORK_NAME_MORNING_WATCHDOG);
            logMorningDebug(context, "WATCHDOG_CANCELLED");
        } catch (Exception e) {
            Log.w(TAG, "cancelMorningWatchdog note: " + e.getMessage());
        }
    }

    private static PendingIntent buildScheduleStartPendingIntent(
            Context context,
            int requestCode,
            String dateStr,
            long triggerMs,
            boolean checkOnly) {
        Intent intent = new Intent(context, VocoAlarmReceiver.class);
        intent.setAction(ACTION_SCHEDULE_START);
        if (dateStr != null) {
            intent.putExtra(EXTRA_TARGET_DATE, dateStr);
        }
        if (triggerMs > 0) {
            intent.putExtra(EXTRA_EXPECTED_START_MS, triggerMs);
        }
        int flags = checkOnly ? PendingIntent.FLAG_NO_CREATE : PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getBroadcast(context, requestCode, intent, flags);
    }

    private static void scheduleMorningStartAlarm(Context context, StartSlot slot) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        PendingIntent pi = buildScheduleStartPendingIntent(context, slot.requestCode, slot.dateStr, slot.triggerMs, false);
        am.cancel(pi);

        boolean exactGranted = canScheduleExactAlarms(context);
        if (exactGranted && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            try {
                Intent showIntent = new Intent(context, MainActivity.class);
                showIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                showIntent.putExtra(EXTRA_OPEN_MORNING_NOTE, true);
                int showFlags = PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    showFlags |= PendingIntent.FLAG_IMMUTABLE;
                }
                PendingIntent showPi = PendingIntent.getActivity(context, ALARM_CLOCK_SHOW_INTENT_CODE, showIntent, showFlags);
                AlarmManager.AlarmClockInfo clockInfo = new AlarmManager.AlarmClockInfo(slot.triggerMs, showPi);
                am.setAlarmClock(clockInfo, pi);
                logMorningDebug(context, "ALARM_SCHEDULED: method=setAlarmClock code=" + slot.requestCode + " date=" + slot.dateStr + " at=" + new Date(slot.triggerMs));
                return;
            } catch (SecurityException secEx) {
                Log.w(TAG, "setAlarmClock SecurityException, falling back to allowWhileIdle: " + secEx.getMessage());
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, slot.triggerMs, pi);
        } else {
            am.set(AlarmManager.RTC_WAKEUP, slot.triggerMs, pi);
        }
        logMorningDebug(context, "ALARM_SCHEDULED: method=setAndAllowWhileIdle_INEXACT code=" + slot.requestCode + " date=" + slot.dateStr + " at=" + new Date(slot.triggerMs));
    }

    private static void cancelAllStoredStartAlarms(Context context, SharedPreferences prefs) {
        cancelScheduleAlarm(context, ALARM_SCHEDULE_START_CODE, ACTION_SCHEDULE_START);
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        String slotsRaw = prefs.getString(KEY_SCHEDULE_START_SLOTS, "[]");
        try {
            JSONArray arr = new JSONArray(slotsRaw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                int code = o.optInt("code", -1);
                if (code > 0) {
                    PendingIntent existing = buildScheduleStartPendingIntent(context, code, null, -1L, true);
                    if (existing != null) {
                        if (am != null) am.cancel(existing);
                        existing.cancel();
                    }
                }
            }
        } catch (Exception ignored) {
        }
    }

    private static void syncUpcomingStartAlarms(Context context, SharedPreferences prefs, List<StartSlot> desiredSlots, String source) {
        boolean exactNow = canScheduleExactAlarms(context);
        boolean lastExactMode = prefs.getBoolean(KEY_SCHEDULE_LAST_EXACT_MODE, exactNow);

        JSONArray desiredJson = new JSONArray();
        Set<Integer> desiredCodes = new HashSet<>();
        for (StartSlot s : desiredSlots) {
            desiredCodes.add(s.requestCode);
            try {
                JSONObject o = new JSONObject();
                o.put("code", s.requestCode);
                o.put("date", s.dateStr);
                o.put("triggerMs", s.triggerMs);
                desiredJson.put(o);
            } catch (Exception ignored) {
            }
        }
        String desiredRaw = desiredJson.toString();
        String existingRaw = prefs.getString(KEY_SCHEDULE_START_SLOTS, "[]");

        boolean needsReschedule = !desiredRaw.equals(existingRaw) || (exactNow != lastExactMode);
        if (!needsReschedule) {
            for (StartSlot s : desiredSlots) {
                if (buildScheduleStartPendingIntent(context, s.requestCode, s.dateStr, s.triggerMs, true) == null) {
                    needsReschedule = true;
                    break;
                }
            }
        }

        if (!needsReschedule) {
            long firstMs = desiredSlots.isEmpty() ? 0L : desiredSlots.get(0).triggerMs;
            if (prefs.getLong(KEY_MORNING_NEXT_SCHEDULED_MS, 0L) != firstMs) {
                prefs.edit().putLong(KEY_MORNING_NEXT_SCHEDULED_MS, firstMs).apply();
            }
            return;
        }

        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        // Cancel legacy single code and any previously scheduled codes before reprogramming
        cancelScheduleAlarm(context, ALARM_SCHEDULE_START_CODE, ACTION_SCHEDULE_START);
        try {
            JSONArray prevArr = new JSONArray(existingRaw);
            for (int i = 0; i < prevArr.length(); i++) {
                JSONObject o = prevArr.optJSONObject(i);
                if (o == null) continue;
                int prevCode = o.optInt("code", -1);
                if (prevCode > 0 && !desiredCodes.contains(prevCode)) {
                    PendingIntent pi = buildScheduleStartPendingIntent(context, prevCode, null, -1L, true);
                    if (pi != null) {
                        if (am != null) am.cancel(pi);
                        pi.cancel();
                    }
                }
            }
        } catch (Exception ignored) {
        }

        for (StartSlot s : desiredSlots) {
            scheduleMorningStartAlarm(context, s);
        }

        long nextMs = desiredSlots.isEmpty() ? 0L : desiredSlots.get(0).triggerMs;
        prefs.edit()
                .putString(KEY_SCHEDULE_START_SLOTS, desiredRaw)
                .putBoolean(KEY_SCHEDULE_LAST_EXACT_MODE, exactNow)
                .putLong(KEY_MORNING_NEXT_SCHEDULED_MS, nextMs)
                .putLong(KEY_EXPECTED_START_MS, nextMs)
                .apply();
        logMorningDebug(context, "TOPPED_UP_7_ALARMS count=" + desiredSlots.size() + " source=" + source + " next=" + (nextMs > 0 ? new Date(nextMs).toString() : "none"));
    }

    /**
     * Direct-boot safe restoration: restores upcoming 7-day DAY_START and DAY_END alarms
     * using Device-Encrypted storage without touching Credential-Encrypted state.
     */
    public static void restoreScheduleAlarmsDirectBoot(Context context) {
        synchronized (MORNING_LOCK) {
            SharedPreferences prefs = getSchedulePrefsSafe(context);
            if (!prefs.getBoolean(KEY_SCHEDULE_ENABLED, false)) {
                return;
            }
            String startTimeStr = prefs.getString(KEY_SCHEDULE_START_TIME, "08:00");
            String endTimeStr = prefs.getString(KEY_SCHEDULE_END_TIME, "21:00");
            String daysJson = prefs.getString(KEY_SCHEDULE_DAYS, "[1,2,3,4,5,6,7]");

            int[] startParts = parseHourMinute(startTimeStr, 8, 0);
            int[] endParts = parseHourMinute(endTimeStr, 21, 0);
            Set<Integer> allowedDays = parseDaysSet(daysJson);
            Calendar nowCal = getEffectiveNowCalendar(context);

            List<StartSlot> slots = computeUpcomingStartSlots(nowCal, startParts[0], startParts[1], allowedDays, MAX_MORNING_SCHEDULE_DAYS);
            syncUpcomingStartAlarms(context, prefs, slots, "locked_boot");

            ActiveWindow win = computeActiveWindowForMoment(nowCal, startParts[0], startParts[1], endParts[0], endParts[1], allowedDays);
            long nextEndMs = win.isInside
                    ? win.endMs
                    : (slots.isEmpty() ? 0L : computeNextEndAfter(slots.get(0).triggerMs, startParts[0], startParts[1], endParts[0], endParts[1]));
            if (nextEndMs > nowCal.getTimeInMillis()) {
                scheduleScheduleAlarm(context, ALARM_SCHEDULE_END_CODE, ACTION_SCHEDULE_END, nextEndMs);
            }
            Log.d(TAG, "[VOCO_MORNING] Restored " + slots.size() + " start alarms in Direct Boot");
        }
    }

    public static void ensureMorningState(Context context, String source) {
        ensureMorningStateInternal(context, source, null, -1L);
    }

    private static void ensureMorningStateInternal(
            Context context,
            String source,
            String firedTargetDate,
            long firedExpectedMs) {
        if (!isUserUnlocked(context)) {
            restoreScheduleAlarmsDirectBoot(context);
            return;
        }

        synchronized (MORNING_LOCK) {
            SharedPreferences prefs = getPrefs(context);
            boolean enabled = prefs.getBoolean(KEY_SCHEDULE_ENABLED, false);
            if (!enabled) {
                cancelAllStoredStartAlarms(context, prefs);
                cancelMorningWatchdog(context);
                syncDirectBootScheduleMirror(context);
                return;
            }

            String startTimeStr = prefs.getString(KEY_SCHEDULE_START_TIME, "08:00");
            String endTimeStr = prefs.getString(KEY_SCHEDULE_END_TIME, "21:00");
            String daysJson = prefs.getString(KEY_SCHEDULE_DAYS, "[1,2,3,4,5,6,7]");
            boolean notify = prefs.getBoolean(KEY_SCHEDULE_NOTIFY, true);

            int[] startParts = parseHourMinute(startTimeStr, 8, 0);
            int[] endParts = parseHourMinute(endTimeStr, 21, 0);
            Set<Integer> allowedDays = parseDaysSet(daysJson);

            Calendar nowCal = getEffectiveNowCalendar(context);
            long nowEffectiveMs = nowCal.getTimeInMillis();

            // 1. Always top up next 7 valid DAY_START alarms + next DAY_END alarm & WorkManager watchdog
            List<StartSlot> desiredSlots = computeUpcomingStartSlots(
                    nowCal, startParts[0], startParts[1], allowedDays, MAX_MORNING_SCHEDULE_DAYS);
            syncUpcomingStartAlarms(context, prefs, desiredSlots, source);

            ActiveWindow win = computeActiveWindowForMoment(
                    nowCal, startParts[0], startParts[1], endParts[0], endParts[1], allowedDays);

            long nextEndMs = win.isInside
                    ? win.endMs
                    : (desiredSlots.isEmpty() ? 0L : computeNextEndAfter(desiredSlots.get(0).triggerMs, startParts[0], startParts[1], endParts[0], endParts[1]));
            if (nextEndMs > nowEffectiveMs) {
                ensureEndAlarmScheduled(context, nextEndMs);
            }

            if (!"reminder_tick".equals(source)) {
                ensureMorningWatchdogScheduled(context);
            }

            // 2. Active window enforcement + missed-alarm recovery
            boolean isAlarmTrigger = "alarm_start".equals(source);
            if (win.isInside) {
                String todayWindowDate = win.windowDateStr;
                if (isAlarmTrigger) {
                    prefs.edit().remove(KEY_SCHEDULE_PAUSED_DATE).apply();
                }

                String pausedDate = prefs.getString(KEY_SCHEDULE_PAUSED_DATE, null);
                boolean isPausedToday = todayWindowDate.equals(pausedDate);
                int intervalMins = prefs.getInt(KEY_INTERVAL, 5);
                String wordsJson = prefs.getString(KEY_WORDS, "[]");
                int wordsCount = 0;
                try {
                    wordsCount = new JSONArray(wordsJson).length();
                } catch (Exception ignored) {
                }

                if (!isPausedToday && !prefs.getBoolean(KEY_ENABLED, false) && wordsCount > 0) {
                    startReminderChain(context, intervalMins, wordsJson);
                }

                String lastPostedDate = prefs.getString(KEY_MORNING_LAST_POSTED_DATE, null);
                boolean alreadyPostedToday = todayWindowDate.equals(lastPostedDate);

                if (!alreadyPostedToday) {
                    boolean lateRecovery = !isAlarmTrigger && (nowEffectiveMs - win.startMs >= 60_000L);
                    String todayState = lateRecovery ? "missed_recovered" : "posted";
                    prefs.edit()
                            .putString(KEY_MORNING_LAST_POSTED_DATE, todayWindowDate)
                            .putLong(KEY_MORNING_LAST_FIRED_MS, System.currentTimeMillis())
                            .putString(KEY_MORNING_LAST_FIRED_SOURCE, isAlarmTrigger ? "alarm" : source)
                            .putString(KEY_MORNING_TODAY_STATE, todayState)
                            .putInt(KEY_MORNING_NOTE_REPOST_COUNT, 0)
                            .apply();

                    if (notify) {
                        String customTitle = prefs.getString(KEY_SCHEDULE_MORNING_NOTE_TITLE, "").trim();
                        String customText = prefs.getString(KEY_SCHEDULE_MORNING_NOTE_TEXT, "").trim();
                        String formattedEnd = formatTime12h(endTimeStr);
                        String notifTitle = customTitle.isEmpty() ? "Voco is on for today" : customTitle;
                        String notifText;
                        if (!customText.isEmpty()) {
                            notifText = resolvePlaceholders(customText, wordsCount, formattedEnd);
                        } else if (wordsCount > 0) {
                            notifText = "Word reminders every " + intervalMins + " min until " + formattedEnd + " ("
                                    + wordsCount + " words saved). Tap to open.";
                        } else {
                            notifText = "No saved words yet. Open Voco to add words and start reminders.";
                        }
                        showScheduleNotification(context, NOTIFICATION_SCHEDULE_START_ID, notifTitle, notifText, true, false, todayWindowDate);
                        logMorningDebug(context, (lateRecovery ? "MISSED_RECOVERY_POSTED" : "MORNING_POSTED")
                                + ": date=" + todayWindowDate + " source=" + source);
                    } else {
                        logMorningDebug(context, "SKIPPED_NOTE_POST: notifyOnStartEnd=false date=" + todayWindowDate + " source=" + source);
                    }
                } else {
                    if (isAlarmTrigger) {
                        logMorningDebug(context, "SKIPPED_DUPLICATE_START: already posted date=" + todayWindowDate);
                    }
                    reconcileMorningNoteNotification(context);
                }
            } else {
                if (isAlarmTrigger) {
                    logMorningDebug(context, "SKIPPED_START_OUTSIDE_WINDOW: firedTargetDate=" + firedTargetDate + " windowDate=" + win.windowDateStr);
                }
                reconcileMorningNoteNotification(context);
            }

            syncDirectBootScheduleMirror(context);
        }
    }

    private static void ensureEndAlarmScheduled(Context context, long nextEndMs) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        SharedPreferences prefs = getSchedulePrefsSafe(context);
        long prevEndMs = prefs.getLong("morning_next_end_scheduled_ms", 0L);

        Intent intent = new Intent(context, VocoAlarmReceiver.class);
        intent.setAction(ACTION_SCHEDULE_END);
        int checkFlags = PendingIntent.FLAG_NO_CREATE;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            checkFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent existing = PendingIntent.getBroadcast(context, ALARM_SCHEDULE_END_CODE, intent, checkFlags);
        if (existing != null && prevEndMs == nextEndMs) {
            return;
        }
        scheduleScheduleAlarm(context, ALARM_SCHEDULE_END_CODE, ACTION_SCHEDULE_END, nextEndMs);
        prefs.edit().putLong("morning_next_end_scheduled_ms", nextEndMs).apply();
    }

    /**
     * Sets up exact alarms for DAY_START (next 7 active days via setAlarmClock) and DAY_END,
     * plus runs immediate missed-alarm recovery if currently inside an active window.
     */
    public static void setupDailySchedule(Context context) {
        ensureMorningState(context, "schedule_save");
    }

    /**
     * Cancels both DAY_START (all 7 days) and DAY_END alarms, stops watchdog, and clears paused state.
     */
    public static void cancelDailySchedule(Context context) {
        synchronized (MORNING_LOCK) {
            SharedPreferences prefs = getSchedulePrefsSafe(context);
            cancelAllStoredStartAlarms(context, prefs);
            cancelScheduleAlarm(context, ALARM_SCHEDULE_END_CODE, ACTION_SCHEDULE_END);

            if (isUserUnlocked(context)) {
                cancelMorningWatchdog(context);
                markMorningNoteRead(context);
            }

            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(NOTIFICATION_SCHEDULE_START_ID);
                nm.cancel(NOTIFICATION_SCHEDULE_END_ID);
            }

            prefs.edit()
                    .putString(KEY_SCHEDULE_START_SLOTS, "[]")
                    .remove(KEY_MORNING_NEXT_SCHEDULED_MS)
                    .remove("morning_next_end_scheduled_ms")
                    .remove(KEY_SCHEDULE_PAUSED_DATE)
                    .apply();
            syncDirectBootScheduleMirror(context);
            Log.d(TAG, "Cancelled all daily schedule alarms and cleared paused date");
        }
    }

    /**
     * Handles DAY_START alarm trigger.
     */
    public static void handleScheduleStart(Context context) {
        handleScheduleStart(context, null);
    }

    public static void handleScheduleStart(Context context, Intent intent) {
        SharedPreferences prefs = getSchedulePrefsSafe(context);
        boolean enabled = prefs.getBoolean(KEY_SCHEDULE_ENABLED, false);
        long nowWall = System.currentTimeMillis();
        String expectedDate = (intent != null) ? intent.getStringExtra(EXTRA_TARGET_DATE) : null;
        long expectedMs = (intent != null) ? intent.getLongExtra(EXTRA_EXPECTED_START_MS, -1L) : -1L;
        if (expectedMs <= 0) {
            expectedMs = prefs.getLong(KEY_EXPECTED_START_MS, -1L);
        }
        long delayMs = expectedMs > 0 ? (nowWall - expectedMs) : -999999L;
        logMorningDebug(context, "ALARM_FIRED: ACTION_SCHEDULE_START enabled=" + enabled
                + " targetDate=" + expectedDate
                + " expected=" + (expectedMs > 0 ? new Date(expectedMs).toString() : "none")
                + " actual=" + new Date(nowWall).toString()
                + " delayMs=" + delayMs);
        if (!enabled) {
            logMorningDebug(context, "SKIPPED_START: schedule disabled");
            return;
        }
        ensureMorningStateInternal(context, "alarm_start", expectedDate, expectedMs);
    }

    /**
     * Handles DAY_END alarm trigger.
     * Stops day's reminders cleanly and leaves any unread Morning Note until the user opens it
     * (or until tomorrow's Morning Note replaces it).
     */
    public static void handleScheduleEnd(Context context) {
        SharedPreferences prefs = getSchedulePrefsSafe(context);
        boolean enabled = prefs.getBoolean(KEY_SCHEDULE_ENABLED, false);
        logMorningDebug(context, "ALARM_FIRED: ACTION_SCHEDULE_END enabled=" + enabled);
        if (!enabled) {
            logMorningDebug(context, "SKIPPED_END: schedule disabled");
            return;
        }

        Log.d(TAG, "handleScheduleEnd: Stopping day's reminders");

        // Cancel all future interval reminders
        cancelAlarms(context);

        if (isUserUnlocked(context)) {
            prefs.edit().putString(KEY_PENDING_QUEUE, "[]").apply();
            clearStrictPendingList(context);
        }

        String startTimeStr = prefs.getString(KEY_SCHEDULE_START_TIME, "08:00");
        boolean notify = prefs.getBoolean(KEY_SCHEDULE_NOTIFY, true);

        if (notify) {
            String formattedStart = formatTime12h(startTimeStr);
            String msg = "Reminders stopped. See you tomorrow at " + formattedStart + ".";
            showScheduleNotification(context, NOTIFICATION_SCHEDULE_END_ID, "Voco is done for today", msg);
        }

        // Top up next 7 start alarms and tomorrow's end alarm
        ensureMorningState(context, "schedule_end");
    }

    public static void scheduleScheduleAlarm(Context context, int requestCode, String action,
            long triggerWallClockMillis) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null)
            return;

        Intent intent = new Intent(context, VocoAlarmReceiver.class);
        intent.setAction(action);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }

        PendingIntent pi = PendingIntent.getBroadcast(context, requestCode, intent, flags);
        am.cancel(pi);

        if (canScheduleExactAlarms(context)) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerWallClockMillis, pi);
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
                    am.setExact(AlarmManager.RTC_WAKEUP, triggerWallClockMillis, pi);
                } else {
                    am.set(AlarmManager.RTC_WAKEUP, triggerWallClockMillis, pi);
                }
                Log.d(TAG, "Scheduled exact schedule alarm (" + action + ") at " + new Date(triggerWallClockMillis));
                return;
            } catch (SecurityException secEx) {
                Log.w(TAG, "scheduleScheduleAlarm exact SecurityException: " + secEx.getMessage());
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerWallClockMillis, pi);
        } else {
            am.set(AlarmManager.RTC_WAKEUP, triggerWallClockMillis, pi);
        }
        Log.w(TAG, "Scheduled allow-while-idle schedule alarm (" + action + ") at "
                + new Date(triggerWallClockMillis));
    }

    public static void cancelScheduleAlarm(Context context, int requestCode, String action) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null)
            return;

        Intent intent = new Intent(context, VocoAlarmReceiver.class);
        intent.setAction(action);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pi = PendingIntent.getBroadcast(context, requestCode, intent, flags);
        if (pi != null) {
            am.cancel(pi);
            pi.cancel();
        }
    }

    // ── Schedule Calculation Utilities ──

    public static String getTodayDateString() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    public static int[] parseHourMinute(String timeStr, int defHour, int defMin) {
        if (timeStr == null || !timeStr.contains(":")) {
            return new int[] { defHour, defMin };
        }
        try {
            String[] parts = timeStr.split(":");
            return new int[] { Integer.parseInt(parts[0].trim()), Integer.parseInt(parts[1].trim()) };
        } catch (Exception e) {
            return new int[] { defHour, defMin };
        }
    }

    public static Set<Integer> parseDaysSet(String daysJson) {
        Set<Integer> set = new HashSet<>();
        try {
            org.json.JSONArray arr = new org.json.JSONArray(daysJson);
            for (int i = 0; i < arr.length(); i++) {
                set.add(arr.getInt(i));
            }
        } catch (Exception e) {
            for (int d = 1; d <= 7; d++)
                set.add(d);
        }
        if (set.isEmpty()) {
            for (int d = 1; d <= 7; d++)
                set.add(d);
        }
        return set;
    }

    public static int getCalendarIsoDay(Calendar cal) {
        int dow = cal.get(Calendar.DAY_OF_WEEK);
        // Calendar.SUNDAY = 1 -> ISO 7, Calendar.MONDAY = 2 -> ISO 1
        return (dow == Calendar.SUNDAY) ? 7 : (dow - 1);
    }

    public static boolean isInsideScheduleWindow(
            Calendar cal,
            int startHour,
            int startMin,
            int endHour,
            int endMin,
            Set<Integer> allowedDays) {
        int currentMinutes = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE);
        int startMinutes = startHour * 60 + startMin;
        int endMinutes = endHour * 60 + endMin;
        int currentIsoDay = getCalendarIsoDay(cal);

        if (startMinutes < endMinutes) {
            // Normal daytime window (e.g. 08:00 - 21:00)
            return allowedDays.contains(currentIsoDay) && currentMinutes >= startMinutes && currentMinutes < endMinutes;
        } else if (startMinutes > endMinutes) {
            // Overnight window (e.g. 22:00 - 02:00)
            if (currentMinutes >= startMinutes) {
                // Evening portion: active if today was selected
                return allowedDays.contains(currentIsoDay);
            } else if (currentMinutes < endMinutes) {
                // Morning portion past midnight: active if yesterday was selected
                int prevIsoDay = (currentIsoDay == 1) ? 7 : (currentIsoDay - 1);
                return allowedDays.contains(prevIsoDay);
            }
        }
        return false;
    }

    public static long computeNextOccurrence(
            Calendar nowCal,
            int targetHour,
            int targetMinute,
            Set<Integer> allowedDays,
            boolean allowTodayIfFuture) {
        int currentMinutes = nowCal.get(Calendar.HOUR_OF_DAY) * 60 + nowCal.get(Calendar.MINUTE);
        int targetMinutes = targetHour * 60 + targetMinute;
        int currentIsoDay = getCalendarIsoDay(nowCal);

        if (allowTodayIfFuture && allowedDays.contains(currentIsoDay) && currentMinutes < targetMinutes) {
            Calendar target = (Calendar) nowCal.clone();
            target.set(Calendar.HOUR_OF_DAY, targetHour);
            target.set(Calendar.MINUTE, targetMinute);
            target.set(Calendar.SECOND, 0);
            target.set(Calendar.MILLISECOND, 0);
            return target.getTimeInMillis();
        }

        for (int offset = 1; offset <= 8; offset++) {
            Calendar candidate = (Calendar) nowCal.clone();
            candidate.add(Calendar.DAY_OF_YEAR, offset);
            int isoDay = getCalendarIsoDay(candidate);
            if (allowedDays.contains(isoDay)) {
                candidate.set(Calendar.HOUR_OF_DAY, targetHour);
                candidate.set(Calendar.MINUTE, targetMinute);
                candidate.set(Calendar.SECOND, 0);
                candidate.set(Calendar.MILLISECOND, 0);
                return candidate.getTimeInMillis();
            }
        }

        Calendar fallback = (Calendar) nowCal.clone();
        fallback.add(Calendar.DAY_OF_YEAR, 1);
        fallback.set(Calendar.HOUR_OF_DAY, targetHour);
        fallback.set(Calendar.MINUTE, targetMinute);
        fallback.set(Calendar.SECOND, 0);
        fallback.set(Calendar.MILLISECOND, 0);
        return fallback.getTimeInMillis();
    }

    public static long computeNextWindowEnd(
            Calendar nowCal,
            int startHour,
            int startMin,
            int endHour,
            int endMin) {
        int currentMinutes = nowCal.get(Calendar.HOUR_OF_DAY) * 60 + nowCal.get(Calendar.MINUTE);
        int startMinutes = startHour * 60 + startMin;
        int endMinutes = endHour * 60 + endMin;

        Calendar endCal = (Calendar) nowCal.clone();
        endCal.set(Calendar.HOUR_OF_DAY, endHour);
        endCal.set(Calendar.MINUTE, endMin);
        endCal.set(Calendar.SECOND, 0);
        endCal.set(Calendar.MILLISECOND, 0);

        if (startMinutes < endMinutes) {
            return endCal.getTimeInMillis();
        } else {
            if (currentMinutes >= startMinutes) {
                endCal.add(Calendar.DAY_OF_YEAR, 1);
            }
            return endCal.getTimeInMillis();
        }
    }

    public static long computeNextEndAfter(long startMillis, int startHour, int startMin, int endHour, int endMin) {
        Calendar cal = Calendar.getInstance();
        cal.setTimeInMillis(startMillis);

        int startMinutes = startHour * 60 + startMin;
        int endMinutes = endHour * 60 + endMin;

        cal.set(Calendar.HOUR_OF_DAY, endHour);
        cal.set(Calendar.MINUTE, endMin);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);

        if (startMinutes > endMinutes) {
            cal.add(Calendar.DAY_OF_YEAR, 1);
        }
        return cal.getTimeInMillis();
    }

    public static String formatTime12h(String time24) {
        if (time24 == null || !time24.contains(":"))
            return time24;
        try {
            String[] parts = time24.split(":");
            int hour = Integer.parseInt(parts[0].trim());
            int min = Integer.parseInt(parts[1].trim());
            String ampm = (hour >= 12) ? "PM" : "AM";
            int hour12 = hour % 12;
            if (hour12 == 0)
                hour12 = 12;
            return String.format(Locale.US, "%d:%02d %s", hour12, min, ampm);
        } catch (Exception e) {
            return time24;
        }
    }

    // ─────────────────────────────────────────────────────────────
    // ── Persistent Morning Note Methods ─────────────────────────
    // ─────────────────────────────────────────────────────────────

    public static boolean isMorningNotePersistent(Context context) {
        return getSchedulePrefsSafe(context).getBoolean(KEY_SCHEDULE_MORNING_NOTE_PERSISTENT, true);
    }

    public static boolean isMorningNoteUnread(Context context) {
        return getSchedulePrefsSafe(context).getBoolean(KEY_MORNING_NOTE_UNREAD, false);
    }

    public static void setMorningNoteUnread(Context context, boolean unread) {
        setMorningNoteUnread(context, unread, unread ? getTodayDateString(context) : null);
    }

    public static void setMorningNoteUnread(Context context, boolean unread, String unreadDateStr) {
        getSchedulePrefsSafe(context).edit()
                .putBoolean(KEY_MORNING_NOTE_UNREAD, unread)
                .putString(KEY_MORNING_NOTE_UNREAD_DATE, unread ? unreadDateStr : null)
                .apply();
        syncDirectBootScheduleMirror(context);
    }

    public static void markMorningNoteRead(Context context) {
        SharedPreferences prefs = getSchedulePrefsSafe(context);
        String unreadDate = prefs.getString(KEY_MORNING_NOTE_UNREAD_DATE, null);
        String todayDate = getTodayDateString(context);
        String readDate = (unreadDate != null && !unreadDate.isEmpty()) ? unreadDate : todayDate;

        SharedPreferences.Editor ed = prefs.edit()
                .putBoolean(KEY_MORNING_NOTE_UNREAD, false)
                .putString(KEY_MORNING_NOTE_UNREAD_DATE, null)
                .putString(KEY_MORNING_LAST_READ_DATE, readDate);
        if (todayDate.equals(readDate) || todayDate.equals(prefs.getString(KEY_MORNING_LAST_POSTED_DATE, null))) {
            ed.putString(KEY_MORNING_TODAY_STATE, "read");
        }
        ed.apply();

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.cancel(NOTIFICATION_SCHEDULE_START_ID);
        }
        cancelMorningNoteReconcileAlarm(context);
        syncDirectBootScheduleMirror(context);
        logMorningDebug(context, "MORNING_MARKED_READ: readDate=" + readDate + " unreadDateWas=" + unreadDate);
        Log.d(TAG, "[VOCO_MORNING] Morning note marked read (" + readDate + ") and persistent notification cleared");
    }

    public static void scheduleMorningNoteReconcileAlarm(Context context) {
        if (!isMorningNotePersistent(context) || !isMorningNoteUnread(context))
            return;

        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null)
            return;

        Intent intent = new Intent(context, VocoAlarmReceiver.class);
        intent.setAction(ACTION_MORNING_NOTE_RECONCILE);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }

        PendingIntent pi = PendingIntent.getBroadcast(context, ALARM_MORNING_NOTE_RECONCILE_CODE, intent, flags);
        long triggerAt = SystemClock.elapsedRealtime() + (90 * 1000L); // 90 seconds

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
        } else {
            am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi);
        }
    }

    public static void cancelMorningNoteReconcileAlarm(Context context) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null)
            return;

        Intent intent = new Intent(context, VocoAlarmReceiver.class);
        intent.setAction(ACTION_MORNING_NOTE_RECONCILE);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }

        PendingIntent pi = PendingIntent.getBroadcast(context, ALARM_MORNING_NOTE_RECONCILE_CODE, intent, flags);
        if (pi != null) {
            am.cancel(pi);
            pi.cancel();
        }
    }

    public static void onMorningNotePersistentChanged(Context context, boolean persistent) {
        if (!persistent) {
            cancelMorningNoteReconcileAlarm(context);
            if (isMorningNoteUnread(context)) {
                repostMorningNoteNotification(context);
            }
        } else {
            if (isMorningNoteUnread(context)) {
                repostMorningNoteNotification(context);
            }
        }
    }

    public static void handleMorningNoteDismissed(Context context) {
        if (!isMorningNotePersistent(context) || !isMorningNoteUnread(context)) {
            Log.d(TAG, "[VOCO_MORNING] Dismissed but persistent=false or unread=false, skipping repost");
            return;
        }

        long now = SystemClock.elapsedRealtime();
        SharedPreferences prefs = getSchedulePrefsSafe(context);
        long lastRepost = prefs.getLong(KEY_MORNING_NOTE_LAST_REPOST_MS, 0);
        if (now - lastRepost < 800) {
            Log.d(TAG,
                    "[VOCO_MORNING] Debounce: dismissed too fast (" + (now - lastRepost) + "ms), scheduling reconcile");
            scheduleMorningNoteReconcileAlarm(context);
            return;
        }

        long windowStart = prefs.getLong(KEY_MORNING_NOTE_REPOST_WINDOW_START, 0);
        int repostCount = prefs.getInt(KEY_MORNING_NOTE_REPOST_COUNT, 0);
        if (now - windowStart > 10000) {
            windowStart = now;
            repostCount = 0;
        }
        if (repostCount >= 8) {
            Log.w(TAG, "[VOCO_MORNING] Reached rapid repost cap (" + repostCount
                    + " in 10s), deferring to reconcile alarm");
            scheduleMorningNoteReconcileAlarm(context);
            return;
        }

        prefs.edit()
                .putLong(KEY_MORNING_NOTE_LAST_REPOST_MS, now)
                .putLong(KEY_MORNING_NOTE_REPOST_WINDOW_START, windowStart)
                .putInt(KEY_MORNING_NOTE_REPOST_COUNT, repostCount + 1)
                .apply();

        Log.d(TAG, "[VOCO_MORNING] Persistent morning note dismissed by user swipe/clear - reposting quietly");
        logMorningDebug(context, "DISMISS_REPOST: reposting unread persistent Morning Note quietly");
        repostMorningNoteNotification(context);
    }

    public static void repostMorningNoteNotification(Context context) {
        SharedPreferences prefs = getSchedulePrefsSafe(context);
        String endTimeStr = prefs.getString(KEY_SCHEDULE_END_TIME, "21:00");
        int intervalMins = prefs.getInt(KEY_INTERVAL, 5);
        String wordsJson = isUserUnlocked(context) ? prefs.getString(KEY_WORDS, "[]") : "[]";
        int wordsCount = 0;
        try {
            wordsCount = new JSONArray(wordsJson).length();
        } catch (Exception ignored) {
        }

        String customTitle = prefs.getString(KEY_SCHEDULE_MORNING_NOTE_TITLE, "").trim();
        String customText = prefs.getString(KEY_SCHEDULE_MORNING_NOTE_TEXT, "").trim();
        String formattedEnd = formatTime12h(endTimeStr);

        String notifTitle = customTitle.isEmpty() ? "Voco is on for today" : customTitle;
        String notifText;
        if (!customText.isEmpty()) {
            notifText = resolvePlaceholders(customText, wordsCount, formattedEnd);
        } else if (wordsCount > 0) {
            notifText = "Word reminders every " + intervalMins + " min until " + formattedEnd + " (" + wordsCount
                    + " words saved). Tap to open.";
        } else {
            notifText = "No saved words yet. Open Voco to add words and start reminders.";
        }

        String existingUnreadDate = prefs.getString(KEY_MORNING_NOTE_UNREAD_DATE, null);
        showScheduleNotification(context, NOTIFICATION_SCHEDULE_START_ID, notifTitle, notifText, true, true, existingUnreadDate);
    }

    public static void reconcileMorningNoteNotification(Context context) {
        if (!isMorningNotePersistent(context) || !isMorningNoteUnread(context)) {
            cancelMorningNoteReconcileAlarm(context);
            return;
        }

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            StatusBarNotification[] active = nm.getActiveNotifications();
            boolean found = false;
            if (active != null) {
                for (StatusBarNotification sbn : active) {
                    if (sbn.getId() == NOTIFICATION_SCHEDULE_START_ID) {
                        found = true;
                        break;
                    }
                }
            }
            if (!found) {
                Log.d(TAG,
                        "[VOCO_MORNING] Reconcile: Morning note notification missing from active notifications, reposting");
                logMorningDebug(context, "RECONCILE: notification missing while unread=true, reposting");
                repostMorningNoteNotification(context);
            } else {
                Log.d(TAG, "[VOCO_MORNING] Reconcile: Morning note notification is currently active");
                logMorningDebug(context, "RECONCILE: notification active");
            }
        } else {
            repostMorningNoteNotification(context);
        }

        scheduleMorningNoteReconcileAlarm(context);
    }

    public static JSONObject getMorningReliabilityStatus(Context context) {
        JSONObject ret = new JSONObject();
        try {
            SharedPreferences prefs = getSchedulePrefsSafe(context);
            boolean scheduleEnabled = prefs.getBoolean(KEY_SCHEDULE_ENABLED, false);
            long lastFiredMs = prefs.getLong(KEY_MORNING_LAST_FIRED_MS, 0L);
            String lastFiredSource = prefs.getString(KEY_MORNING_LAST_FIRED_SOURCE, "");
            long nextScheduledMs = prefs.getLong(KEY_MORNING_NEXT_SCHEDULED_MS, 0L);

            int scheduledCount = 0;
            try {
                JSONArray slots = new JSONArray(prefs.getString(KEY_SCHEDULE_START_SLOTS, "[]"));
                long nowMs = System.currentTimeMillis();
                for (int i = 0; i < slots.length(); i++) {
                    JSONObject s = slots.optJSONObject(i);
                    if (s != null && s.optLong("triggerMs", 0L) > nowMs) {
                        int code = s.optInt("code", -1);
                        if (code > 0 && buildScheduleStartPendingIntent(context, code, null, -1L, true) != null) {
                            scheduledCount++;
                            if (nextScheduledMs == 0L || s.optLong("triggerMs", 0L) < nextScheduledMs) {
                                nextScheduledMs = s.optLong("triggerMs", 0L);
                            }
                        }
                    }
                }
            } catch (Exception ignored) {
            }

            String todayStr = getTodayDateString(context);
            String lastPostedDate = prefs.getString(KEY_MORNING_LAST_POSTED_DATE, null);
            String lastReadDate = prefs.getString(KEY_MORNING_LAST_READ_DATE, null);
            boolean unread = prefs.getBoolean(KEY_MORNING_NOTE_UNREAD, false);
            String unreadDate = prefs.getString(KEY_MORNING_NOTE_UNREAD_DATE, null);
            String savedTodayState = prefs.getString(KEY_MORNING_TODAY_STATE, "");
            String pausedDate = prefs.getString(KEY_SCHEDULE_PAUSED_DATE, null);

            String todayStatus;
            if (!scheduleEnabled) {
                todayStatus = "off";
            } else if (todayStr.equals(lastPostedDate)) {
                if (!unread && todayStr.equals(lastReadDate)) {
                    todayStatus = "read";
                } else if ("missed_recovered".equals(savedTodayState)) {
                    todayStatus = "missed_recovered";
                } else {
                    todayStatus = "posted";
                }
            } else if (todayStr.equals(pausedDate)) {
                todayStatus = "paused";
            } else {
                todayStatus = "waiting";
            }

            ret.put("scheduleEnabled", scheduleEnabled);
            ret.put("lastFiredAt", lastFiredMs);
            ret.put("lastFiredSource", lastFiredSource != null ? lastFiredSource : "");
            ret.put("nextScheduledAt", scheduleEnabled ? nextScheduledMs : 0L);
            ret.put("scheduledCount", scheduleEnabled ? scheduledCount : 0);
            ret.put("todayNoteStatus", todayStatus);
            ret.put("todayDate", todayStr);
            ret.put("lastPostedDate", lastPostedDate != null ? lastPostedDate : "");
            ret.put("lastReadDate", lastReadDate != null ? lastReadDate : "");
            ret.put("unread", unread);
            ret.put("unreadDate", unreadDate != null ? unreadDate : "");
            ret.put("exactAlarmGranted", canScheduleExactAlarms(context));
            ret.put("notificationsEnabled", areNotificationsEnabledCompat(context));
            ret.put("channelBlockedOrLowered", isMorningChannelBlockedOrLowered(context));
            ret.put("channelImportance", getMorningChannelImportance(context));
            ret.put("batteryUnrestricted", isBatteryOptimizationIgnored(context));
            ret.put("manufacturer", Build.MANUFACTURER != null ? Build.MANUFACTURER : "");
        } catch (Exception e) {
            Log.w(TAG, "getMorningReliabilityStatus error: " + e.getMessage());
        }
        return ret;
    }
}
