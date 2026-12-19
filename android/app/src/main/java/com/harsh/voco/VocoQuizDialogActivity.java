package com.harsh.voco;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.AnimatorSet;
import android.animation.ObjectAnimator;
import android.animation.ValueAnimator;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.Html;
import android.util.DisplayMetrics;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.animation.AccelerateInterpolator;
import android.view.animation.DecelerateInterpolator;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

public class VocoQuizDialogActivity extends AppCompatActivity {
    public static final String EXTRA_WORD_ID = "com.harsh.voco.EXTRA_WORD_ID";
    public static final String EXTRA_WORD = "com.harsh.voco.EXTRA_WORD";
    public static final String EXTRA_MEANING = "com.harsh.voco.EXTRA_MEANING";
    public static final String EXTRA_EXAMPLE = "com.harsh.voco.EXTRA_EXAMPLE";
    public static final String EXTRA_OPTIONS = "com.harsh.voco.EXTRA_OPTIONS";
    public static final String EXTRA_CORRECT_INDEX = "com.harsh.voco.EXTRA_CORRECT_INDEX";
    public static final String EXTRA_HINDI_MEANING = "com.harsh.voco.EXTRA_HINDI_MEANING";
    public static final String EXTRA_HINDI_EXAMPLE = "com.harsh.voco.EXTRA_HINDI_EXAMPLE";
    public static final String EXTRA_NOTIFICATION_ID = "com.harsh.voco.EXTRA_NOTIFICATION_ID";
    public static final String EXTRA_IS_TEST = "com.harsh.voco.EXTRA_IS_TEST";
    public static final String EXTRA_THEME = "com.harsh.voco.EXTRA_THEME";

    public static final String PREFS_QUIZ_STATS = "voco_quiz_stats";
    public static final String KEY_TOTAL_ANSWERED = "total_answered";
    public static final String KEY_CORRECT_ANSWERED = "correct_answered";
    public static final String KEY_LAST_RESULT_WORD = "last_result_word";
    public static final String KEY_LAST_RESULT_CORRECT = "last_result_correct";
    public static final String KEY_LAST_RESULT_TIME = "last_result_time";

    private String wordId = "";
    private String wordText = "";
    private String correctMeaning = "";
    private String exampleSentence = "";
    private String hindiMeaning = "";
    private String hindiExample = "";
    private int notificationId = -1;
    private int tappedNotifId = -1;
    private String tappedWordId = "";
    private boolean currentWordSolved = false;
    private boolean wasBackedByBrowseList = false;

    // Fixed in-session pending notification list (oldest first; solved entries remain in place)
    private final List<JSONObject> sessionList = new ArrayList<>();
    private int currentIndex = -1;
    private boolean isApplyingBrowseUpdate = false;

    private final SharedPreferences.OnSharedPreferenceChangeListener pendingPrefsListener = (sharedPreferences,
            key) -> {
        if (isApplyingBrowseUpdate)
            return;
        if (!VocoAlarmScheduler.KEY_STRICT_PENDING_LIST.equals(key)
                && !VocoAlarmScheduler.KEY_PENDING_QUEUE.equals(key)) {
            return;
        }
        runOnUiThread(() -> refreshLivePendingBrowseState(false));
    };

    // Flip & slide card state
    private boolean isShowingFront = true;
    private boolean isFlipping = false;
    private ObjectAnimator activeFlipOut;
    private ObjectAnimator activeFlipIn;
    private AnimatorSet activeSlideAnimator;
    private VocoTheme currentTheme;

    // Views
    private TextView textHeaderTag;
    private TextView textPendingBadge;
    private TextView textPendingSubBadge;
    private FrameLayout layoutFlipCard;
    private LinearLayout layoutCardFront;
    private TextView textWord;
    private TextView textQuestion;
    private LinearLayout layoutCardBack;
    private TextView textBackMeaning;
    private LinearLayout layoutBackHindi;
    private TextView textBackHindi;
    private LinearLayout layoutBackExample;
    private TextView textBackExample;
    private LinearLayout layoutBrowseBar;
    private ImageButton btnPrevWord;
    private TextView textBrowsePosition;
    private TextView textBrowseDone;
    private ImageButton btnNextWord;
    private Button btnBottomAction;

    private static final String STATE_WORD_ID = "state_word_id";
    private static final String STATE_WORD = "state_word";
    private static final String STATE_MEANING = "state_meaning";
    private static final String STATE_EXAMPLE = "state_example";
    private static final String STATE_HINDI_MEANING = "state_hindi_meaning";
    private static final String STATE_HINDI_EXAMPLE = "state_hindi_example";
    private static final String STATE_NOTIF_ID = "state_notif_id";
    private static final String STATE_TAPPED_NOTIF_ID = "state_tapped_notif_id";
    private static final String STATE_TAPPED_WORD_ID = "state_tapped_word_id";
    private static final String STATE_BACKED_BY_LIST = "state_backed_by_list";
    private static final String STATE_SESSION_LIST_JSON = "state_session_list_json";
    private static final String STATE_CURRENT_INDEX = "state_current_index";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_voco_quiz_dialog);

        // Configure window to match parent so transparent scrim dims background app
        getWindow().setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT);
        getWindow().setBackgroundDrawableResource(android.R.color.transparent);

        // Handle Android system back gesture cleanly
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                dismissQuiz();
            }
        });

        boolean restoredFromState = savedInstanceState != null && savedInstanceState.containsKey(STATE_WORD);
        if (restoredFromState) {
            wordId = savedInstanceState.getString(STATE_WORD_ID, "");
            wordText = savedInstanceState.getString(STATE_WORD, "Vocabulary");
            correctMeaning = savedInstanceState.getString(STATE_MEANING, "Learning vocabulary practice.");
            exampleSentence = savedInstanceState.getString(STATE_EXAMPLE, "");
            hindiMeaning = savedInstanceState.getString(STATE_HINDI_MEANING, "");
            hindiExample = savedInstanceState.getString(STATE_HINDI_EXAMPLE, "");
            notificationId = savedInstanceState.getInt(STATE_NOTIF_ID, -1);
            tappedNotifId = savedInstanceState.getInt(STATE_TAPPED_NOTIF_ID, notificationId);
            tappedWordId = savedInstanceState.getString(STATE_TAPPED_WORD_ID, wordId);
            wasBackedByBrowseList = savedInstanceState.getBoolean(STATE_BACKED_BY_LIST, false);
            restoreSessionList(savedInstanceState.getString(STATE_SESSION_LIST_JSON, ""));
            currentIndex = savedInstanceState.getInt(STATE_CURRENT_INDEX, -1);
            if (!sessionList.isEmpty()) {
                if (currentIndex < 0 || currentIndex >= sessionList.size()) {
                    currentIndex = Math.max(0, Math.min(0, sessionList.size() - 1));
                }
                JSONObject restoredItem = sessionList.get(currentIndex);
                bindItemFields(restoredItem);
                currentWordSolved = restoredItem.optBoolean("sessionSolved", false);
            }
        } else {
            readIntentData(getIntent());
            tappedNotifId = notificationId;
            tappedWordId = wordId != null ? wordId : "";
        }

        isApplyingBrowseUpdate = true;
        try {
            if (!restoredFromState) {
                // Cancel ONLY the specific notification the user tapped; leave others intact in status bar
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null && notificationId != -1) {
                    nm.cancel(notificationId);
                }
                if (!VocoAlarmScheduler.isStrictMode(this) && notificationId != -1) {
                    VocoAlarmScheduler.registerPopupTappedNotifId(this, notificationId);
                }
                initSessionFromPending(wordId, notificationId);
            } else {
                syncSessionWithNativePending(null, -1, false);
            }

            VocoAlarmScheduler.setOpenQuizWordId(this, currentWordSolved ? "" : wordId);
        } finally {
            isApplyingBrowseUpdate = false;
        }

        initThemeAndStyles();
        initViews();
        applyResponsiveCardWidth();
    }

    @Override
    protected void onSaveInstanceState(@NonNull Bundle outState) {
        super.onSaveInstanceState(outState);
        outState.putString(STATE_WORD_ID, wordId);
        outState.putString(STATE_WORD, wordText);
        outState.putString(STATE_MEANING, correctMeaning);
        outState.putString(STATE_EXAMPLE, exampleSentence);
        outState.putString(STATE_HINDI_MEANING, hindiMeaning);
        outState.putString(STATE_HINDI_EXAMPLE, hindiExample);
        outState.putInt(STATE_NOTIF_ID, notificationId);
        outState.putInt(STATE_TAPPED_NOTIF_ID, tappedNotifId);
        outState.putString(STATE_TAPPED_WORD_ID, tappedWordId);
        outState.putBoolean(STATE_BACKED_BY_LIST, wasBackedByBrowseList);
        outState.putString(STATE_SESSION_LIST_JSON, serializeSessionList());
        outState.putInt(STATE_CURRENT_INDEX, currentIndex);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        readIntentData(intent);
        tappedNotifId = notificationId;
        tappedWordId = wordId != null ? wordId : "";
        currentWordSolved = false;

        isApplyingBrowseUpdate = true;
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && notificationId != -1) {
                nm.cancel(notificationId);
            }
            if (!VocoAlarmScheduler.isStrictMode(this) && notificationId != -1) {
                VocoAlarmScheduler.registerPopupTappedNotifId(this, notificationId);
            }

            if (sessionList.isEmpty()) {
                initSessionFromPending(wordId, notificationId);
            } else {
                syncSessionWithNativePending(wordId, notificationId, true);
            }
            VocoAlarmScheduler.setOpenQuizWordId(this, currentWordSolved ? "" : wordId);
        } finally {
            isApplyingBrowseUpdate = false;
        }

        resetToFront();
        initThemeAndStyles();
        if (currentTheme != null) {
            currentTheme.applyToDialog(this);
        }
        populateCardData();
        updateBottomButton();
        applyResponsiveCardWidth();
    }

    private void initThemeAndStyles() {
        String themeId = getIntent() != null && getIntent().hasExtra(EXTRA_THEME)
                ? getIntent().getStringExtra(EXTRA_THEME)
                : VocoAlarmScheduler.getSelectedTheme(this);
        currentTheme = VocoTheme.get(themeId);
        if (getWindow() != null) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            if (lp != null) {
                lp.dimAmount = currentTheme.isDark ? 0.65f : 0.50f;
                getWindow().setAttributes(lp);
            }
        }
    }

    @Override
    protected void onStart() {
        super.onStart();
        getSharedPreferences(VocoAlarmScheduler.PREFS_NAME, MODE_PRIVATE)
                .registerOnSharedPreferenceChangeListener(pendingPrefsListener);
    }

    @Override
    protected void onStop() {
        getSharedPreferences(VocoAlarmScheduler.PREFS_NAME, MODE_PRIVATE)
                .unregisterOnSharedPreferenceChangeListener(pendingPrefsListener);
        super.onStop();
    }

    @Override
    protected void onResume() {
        super.onResume();
        refreshLivePendingBrowseState(true);
    }

    private void refreshLivePendingBrowseState(boolean forceThemeReapply) {
        if (isFinishing() || isDestroyed() || isApplyingBrowseUpdate)
            return;
        isApplyingBrowseUpdate = true;
        boolean stateChanged = false;
        try {
            int prevTotal = sessionList.size();
            boolean prevCurrentSolved = currentWordSolved;
            int prevUnsolvedCount = countUnsolvedInSession();

            syncSessionWithNativePending(null, -1, false);

            int newUnsolvedCount = countUnsolvedInSession();
            stateChanged = prevTotal != sessionList.size()
                    || prevCurrentSolved != currentWordSolved
                    || prevUnsolvedCount != newUnsolvedCount;
            VocoAlarmScheduler.setOpenQuizWordId(this, currentWordSolved ? "" : wordId);
        } finally {
            isApplyingBrowseUpdate = false;
        }

        if (forceThemeReapply) {
            initThemeAndStyles();
            if (currentTheme != null) {
                currentTheme.applyToDialog(this);
            }
        }

        if (forceThemeReapply || stateChanged) {
            updateBottomButton();
        }
    }

    @Override
    protected void onDestroy() {
        cancelFlipAnimations();
        cancelSlideAnimation();
        if (isFinishing()) {
            VocoAlarmScheduler.clearOpenQuizWordIdIfMatches(this, wordId);
            if (!VocoAlarmScheduler.isStrictMode(this)) {
                VocoAlarmScheduler.clearPopupOpenedNotifIds(this);
            }
        }
        super.onDestroy();
    }

    private void readIntentData(Intent intent) {
        if (intent != null) {
            wordId = intent.getStringExtra(EXTRA_WORD_ID);
            wordText = intent.getStringExtra(EXTRA_WORD);
            correctMeaning = intent.getStringExtra(EXTRA_MEANING);
            exampleSentence = intent.getStringExtra(EXTRA_EXAMPLE);
            hindiMeaning = intent.getStringExtra(EXTRA_HINDI_MEANING);
            hindiExample = intent.getStringExtra(EXTRA_HINDI_EXAMPLE);
            notificationId = intent.getIntExtra(EXTRA_NOTIFICATION_ID, -1);
        }

        if (wordId == null) {
            wordId = "";
        }
        if (wordText == null || wordText.isEmpty()) {
            wordText = "Vocabulary";
        }
        if (correctMeaning == null || correctMeaning.isEmpty()) {
            correctMeaning = "Learning vocabulary practice.";
        }
    }

    private String itemKey(JSONObject item) {
        if (item == null) return "";
        String wId = item.optString("wordId", "");
        if (!wId.isEmpty()) return "w:" + wId;
        int nId = item.optInt("notifId", -1);
        return nId != -1 ? ("n:" + nId) : "";
    }

    private JSONObject cloneSessionItem(JSONObject src, boolean solved) {
        JSONObject copy = new JSONObject();
        try {
            copy.put("wordId", src.optString("wordId", ""));
            String wText = src.optString("wordText", src.optString("word", ""));
            copy.put("wordText", wText);
            copy.put("meaning", src.optString("meaning", ""));
            copy.put("example", src.optString("example", ""));
            copy.put("hindiMeaning", src.optString("hindiMeaning", ""));
            copy.put("hindiExample", src.optString("hindiExample", ""));
            copy.put("notifId", src.optInt("notifId", -1));
            copy.put("timestamp", src.optLong("timestamp", 0L));
            copy.put("sessionSolved", solved);
        } catch (Exception ignored) {
        }
        return copy;
    }

    private String serializeSessionList() {
        JSONArray arr = new JSONArray();
        for (JSONObject obj : sessionList) {
            if (obj != null) {
                arr.put(obj);
            }
        }
        return arr.toString();
    }

    private void restoreSessionList(String rawJson) {
        sessionList.clear();
        if (rawJson == null || rawJson.isEmpty()) return;
        try {
            JSONArray arr = new JSONArray(rawJson);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj != null) {
                    sessionList.add(cloneSessionItem(obj, obj.optBoolean("sessionSolved", false)));
                }
            }
        } catch (Exception ignored) {
        }
    }

    /**
     * Builds the fixed session list once on popup open from all unsolved pending notifications,
     * oldest posted first. Solved entries stay in place for the lifetime of this dialog session.
     */
    private void initSessionFromPending(String targetWordId, int targetNotifId) {
        sessionList.clear();
        currentIndex = -1;
        Set<String> seen = new HashSet<>();

        VocoAlarmScheduler.setOpenQuizWordId(this, targetWordId);
        List<JSONObject> initialPending = VocoAlarmScheduler.getOrderedPendingBrowseList(this);
        for (JSONObject item : initialPending) {
            if (item == null) continue;
            String key = itemKey(item);
            if (!key.isEmpty() && seen.add(key)) {
                sessionList.add(cloneSessionItem(item, false));
            }
        }

        if (!sessionList.isEmpty()) {
            wasBackedByBrowseList = true;
        }

        int matched = findIndexInBrowseList(sessionList, targetWordId, targetNotifId);
        if (matched >= 0) {
            currentIndex = matched;
            bindItemFields(sessionList.get(matched));
            currentWordSolved = false;
            return;
        }

        if (!sessionList.isEmpty() && (targetWordId == null || targetWordId.isEmpty())) {
            currentIndex = 0;
            bindItemFields(sessionList.get(0));
            currentWordSolved = false;
            return;
        }

        currentIndex = -1;
        currentWordSolved = false;
    }

    /**
     * Synchronizes sessionList against live native pending notifications without shrinking or
     * reordering existing items: items no longer pending are marked solved, new arrivals are
     * appended to the end (no duplicates), and optional target jumps via onNewIntent are applied.
     */
    private void syncSessionWithNativePending(String jumpToWordId, int jumpToNotifId, boolean jumpIfPresent) {
        if (sessionList.isEmpty()) return;

        // Protect any unsolved currently displayed item in non-strict mode while reading sanitizePendingQueue
        if (!currentWordSolved && wordId != null && !wordId.isEmpty()) {
            VocoAlarmScheduler.setOpenQuizWordId(this, wordId);
        }
        List<JSONObject> livePending = VocoAlarmScheduler.getOrderedPendingBrowseList(this);

        Set<String> liveKeys = new HashSet<>();
        for (JSONObject live : livePending) {
            String key = itemKey(live);
            if (!key.isEmpty()) {
                liveKeys.add(key);
            }
        }

        Set<String> sessionKeys = new HashSet<>();
        for (int i = 0; i < sessionList.size(); i++) {
            JSONObject entry = sessionList.get(i);
            if (entry == null) continue;
            String key = itemKey(entry);
            if (!key.isEmpty()) {
                sessionKeys.add(key);
            }
            if (!entry.optBoolean("sessionSolved", false)) {
                // If solved or removed elsewhere mid-session, mark as solved in place
                if (!liveKeys.contains(key)) {
                    try {
                        entry.put("sessionSolved", true);
                    } catch (Exception ignored) {
                    }
                    if (i == currentIndex) {
                        currentWordSolved = true;
                    }
                }
            }
        }

        for (JSONObject live : livePending) {
            if (live == null) continue;
            String key = itemKey(live);
            if (!key.isEmpty() && sessionKeys.add(key)) {
                sessionList.add(cloneSessionItem(live, false));
            }
        }

        if (jumpIfPresent) {
            int matched = findIndexInBrowseList(sessionList, jumpToWordId, jumpToNotifId);
            if (matched >= 0) {
                currentIndex = matched;
                JSONObject item = sessionList.get(matched);
                bindItemFields(item);
                currentWordSolved = item.optBoolean("sessionSolved", false);
                return;
            }
        }

        if (currentIndex >= 0 && currentIndex < sessionList.size()) {
            currentWordSolved = sessionList.get(currentIndex).optBoolean("sessionSolved", false);
        }
    }

    private int countUnsolvedInSession() {
        int count = 0;
        for (JSONObject item : sessionList) {
            if (item != null && !item.optBoolean("sessionSolved", false)) {
                count++;
            }
        }
        return count;
    }

    /**
     * Finds the next unsolved entry after fromIndex, wrapping to the first earlier unsolved
     * entry (0 .. fromIndex - 1) if none remain after fromIndex. Returns -1 if all are solved.
     */
    private int findNextUnsolvedIndex(int fromIndex) {
        int size = sessionList.size();
        if (size == 0) return -1;
        for (int i = fromIndex + 1; i < size; i++) {
            JSONObject item = sessionList.get(i);
            if (item != null && !item.optBoolean("sessionSolved", false)) {
                return i;
            }
        }
        int end = Math.min(fromIndex, size);
        for (int i = 0; i < end; i++) {
            JSONObject item = sessionList.get(i);
            if (item != null && !item.optBoolean("sessionSolved", false)) {
                return i;
            }
        }
        return -1;
    }

    private int findIndexInBrowseList(List<JSONObject> list, String targetWordId, int targetNotifId) {
        if (list == null || list.isEmpty()) {
            return -1;
        }
        if (targetWordId != null && !targetWordId.isEmpty()) {
            for (int i = 0; i < list.size(); i++) {
                if (targetWordId.equals(list.get(i).optString("wordId", ""))) {
                    return i;
                }
            }
        }
        if (targetNotifId != -1) {
            for (int i = 0; i < list.size(); i++) {
                if (list.get(i).optInt("notifId", -1) == targetNotifId) {
                    return i;
                }
            }
        }
        return -1;
    }

    private void bindItemFields(JSONObject item) {
        if (item == null)
            return;
        wordId = item.optString("wordId", "");
        String wText = item.optString("wordText", item.optString("word", ""));
        wordText = (wText != null && !wText.isEmpty()) ? wText : "Vocabulary";
        String m = item.optString("meaning", "");
        correctMeaning = (m != null && !m.isEmpty()) ? m : "Learning vocabulary practice.";
        exampleSentence = item.optString("example", "");
        hindiMeaning = item.optString("hindiMeaning", "");
        hindiExample = item.optString("hindiExample", "");
        notificationId = item.optInt("notifId", -1);
    }

    private void applyResponsiveCardWidth() {
        DisplayMetrics dm = getResources().getDisplayMetrics();
        int screenWidth = dm.widthPixels;
        int maxDialogWidth = (int) (420 * dm.density);
        int targetWidth = Math.min((int) (screenWidth * 0.92), maxDialogWidth);

        View card = findViewById(R.id.quiz_card_container);
        if (card != null) {
            ViewGroup.LayoutParams lp = card.getLayoutParams();
            if (lp != null) {
                lp.width = targetWidth;
                card.setLayoutParams(lp);
            }
        }
    }

    private void initViews() {
        // Outside scrim touch listener: dismiss dialog
        View rootScrim = findViewById(R.id.quiz_root_scrim);
        if (rootScrim != null) {
            rootScrim.setOnClickListener(v -> dismissQuiz());
        }

        View cardContainer = findViewById(R.id.quiz_card_container);
        if (cardContainer != null) {
            cardContainer.setOnClickListener(v -> {
                // Absorb click inside card container
            });
        }

        textHeaderTag = findViewById(R.id.text_header_tag);
        textPendingBadge = findViewById(R.id.text_pending_badge);
        textPendingSubBadge = findViewById(R.id.text_pending_subbadge);
        ImageButton btnDismissX = findViewById(R.id.btn_dismiss_x);
        btnDismissX.setOnClickListener(v -> dismissQuiz());

        layoutFlipCard = findViewById(R.id.layout_flip_card);
        layoutCardFront = findViewById(R.id.layout_card_front);
        textWord = findViewById(R.id.text_word);
        textQuestion = findViewById(R.id.text_question);

        layoutCardBack = findViewById(R.id.layout_card_back);
        textBackMeaning = findViewById(R.id.text_back_meaning);
        layoutBackHindi = findViewById(R.id.layout_back_hindi);
        textBackHindi = findViewById(R.id.text_back_hindi);
        layoutBackExample = findViewById(R.id.layout_back_example);
        textBackExample = findViewById(R.id.text_back_example);

        layoutBrowseBar = findViewById(R.id.layout_browse_bar);
        btnPrevWord = findViewById(R.id.btn_prev_word);
        textBrowsePosition = findViewById(R.id.text_browse_position);
        textBrowseDone = findViewById(R.id.text_browse_done);
        btnNextWord = findViewById(R.id.btn_next_word);

        btnBottomAction = findViewById(R.id.btn_bottom_action);

        // Flashcard Flip Listener: tapping card triggers 3D flip between front and back
        layoutFlipCard.setOnClickListener(v -> flipCard());
        layoutCardFront.setOnClickListener(v -> flipCard());
        layoutCardBack.setOnClickListener(v -> flipCard());

        if (btnPrevWord != null) {
            btnPrevWord.setOnClickListener(v -> browsePendingWord(-1));
        }
        if (btnNextWord != null) {
            btnNextWord.setOnClickListener(v -> browsePendingWord(1));
        }

        populateCardData();
        updateBottomButton();

        if (currentTheme != null) {
            currentTheme.applyToDialog(this);
        }

        // ─── Dynamic Next / Close Button Listener (solves ONLY current word) ───
        btnBottomAction.setOnClickListener(v -> solveCurrentAndAdvanceOrClose());
    }

    private void populateCardData() {
        textWord.setText(wordText.toUpperCase());
        textQuestion.setText("What does this word mean?");

        // Back: English Meaning formatted with bold emphasis, no asterisks
        textBackMeaning.setText(formatRichExplanation(correctMeaning, wordText));

        // Back: Hindi Meaning (gracefully hidden if missing)
        if (hindiMeaning != null && !hindiMeaning.trim().isEmpty()) {
            layoutBackHindi.setVisibility(View.VISIBLE);
            textBackHindi.setText(formatRichExplanation(hindiMeaning.trim(), wordText));
        } else {
            layoutBackHindi.setVisibility(View.GONE);
        }

        // Back: Example sentence (gracefully hidden if missing)
        if (exampleSentence != null && !exampleSentence.trim().isEmpty()) {
            layoutBackExample.setVisibility(View.VISIBLE);
            textBackExample.setText(formatRichExplanation("\"" + exampleSentence.trim() + "\"", wordText));
        } else {
            layoutBackExample.setVisibility(View.GONE);
        }
    }

    /**
     * Updates bottom button ("Next"/"Close"), fixed-total position row, "Done" badge,
     * arrow visibility, and header "N left" chip.
     */
    public void updateBottomButton() {
        boolean isStrict = VocoAlarmScheduler.isStrictMode(this);
        int sessionSize = sessionList.size();
        int nextUnsolvedIdx = (currentIndex >= 0 && currentIndex < sessionSize)
                ? findNextUnsolvedIndex(currentIndex)
                : -1;
        boolean hasSession = sessionSize > 0 && currentIndex >= 0 && currentIndex < sessionSize;
        boolean isCurrentDone = hasSession && sessionList.get(currentIndex).optBoolean("sessionSolved", false);

        int otherPendingLegacy = isStrict
                ? VocoAlarmScheduler.getOtherStrictPendingCount(this, wordId)
                : VocoAlarmScheduler.getOtherPendingNotificationCount(this, wordId);
        boolean shouldShowNext = hasSession ? (nextUnsolvedIdx >= 0) : (otherPendingLegacy > 0);

        float density = getResources().getDisplayMetrics().density;
        if (currentTheme == null) {
            currentTheme = VocoTheme.get(VocoAlarmScheduler.getSelectedTheme(this));
        }

        if (btnBottomAction != null) {
            btnBottomAction.setBackground(
                    VocoTheme.createButtonDrawable(currentTheme.accent, currentTheme.accentHover, 12f, density));
            btnBottomAction.setTextColor(Color.WHITE);
            btnBottomAction.setText(shouldShowNext ? "Next" : "Close");
        }

        // Fixed-session position row + arrows + "Done" pill (visible whenever 2+ items exist in session)
        if (layoutBrowseBar != null && btnPrevWord != null && btnNextWord != null && textBrowsePosition != null) {
            if (sessionSize >= 2 && currentIndex >= 0) {
                boolean hasPrev = currentIndex > 0;
                boolean hasNext = currentIndex < sessionSize - 1;
                layoutBrowseBar.setVisibility(View.VISIBLE);
                btnPrevWord.setVisibility(hasPrev ? View.VISIBLE : View.INVISIBLE);
                btnPrevWord.setEnabled(hasPrev);
                btnNextWord.setVisibility(hasNext ? View.VISIBLE : View.INVISIBLE);
                btnNextWord.setEnabled(hasNext);
                textBrowsePosition.setText((currentIndex + 1) + " of " + sessionSize);
                if (textBrowseDone != null) {
                    textBrowseDone.setVisibility(isCurrentDone ? View.VISIBLE : View.GONE);
                }
            } else {
                layoutBrowseBar.setVisibility(View.GONE);
                btnPrevWord.setVisibility(View.INVISIBLE);
                btnPrevWord.setEnabled(false);
                btnNextWord.setVisibility(View.INVISIBLE);
                btnNextWord.setEnabled(false);
                if (textBrowseDone != null) {
                    textBrowseDone.setVisibility(View.GONE);
                }
            }
        }

        // Header badge always shows real remaining unsolved count ("N left") separately from position text
        if (isStrict) {
            VocoAlarmScheduler.StrictCounts counts = VocoAlarmScheduler.getStrictCounts(this);
            int totalLeft = counts.totalUnsolved;
            if (textPendingBadge != null) {
                if (totalLeft > 0) {
                    textPendingBadge.setVisibility(View.VISIBLE);
                    textPendingBadge.setText(totalLeft + " left");
                    textPendingBadge.setTextColor(currentTheme.textMuted);
                } else {
                    textPendingBadge.setVisibility(View.GONE);
                }
            }
            if (textPendingSubBadge != null) {
                if (totalLeft > 0 && counts.waitingCount > 0) {
                    String detail = counts.visibleCount + " shown, " + counts.waitingCount + " waiting";
                    textPendingSubBadge.setVisibility(View.VISIBLE);
                    textPendingSubBadge.setText(detail);
                    textPendingSubBadge.setTextColor(currentTheme.textMuted);
                    // Hide second line cleanly if it truncates on narrow screens or extra-large fonts
                    textPendingSubBadge.post(() -> {
                        android.text.Layout l = textPendingSubBadge.getLayout();
                        if (l != null && l.getEllipsisCount(0) > 0) {
                            textPendingSubBadge.setVisibility(View.GONE);
                        }
                    });
                } else {
                    textPendingSubBadge.setVisibility(View.GONE);
                }
            }
        } else {
            if (textPendingSubBadge != null) {
                textPendingSubBadge.setVisibility(View.GONE);
            }
            int realLeft = hasSession
                    ? countUnsolvedInSession()
                    : (otherPendingLegacy + (currentWordSolved ? 0 : 1));
            if (textPendingBadge != null) {
                if (realLeft > 0) {
                    textPendingBadge.setVisibility(View.VISIBLE);
                    textPendingBadge.setText(realLeft + " left");
                    textPendingBadge.setTextColor(currentTheme.textMuted);
                } else {
                    textPendingBadge.setVisibility(View.GONE);
                }
            }
        }
    }

    /**
     * Browses Previous (-1) or Forward (+1) through the fixed session list (including solved
     * entries marked "Done") without solving or cancelling any notifications.
     */
    private void browsePendingWord(int delta) {
        if (delta == 0 || isFinishing() || isDestroyed())
            return;

        isApplyingBrowseUpdate = true;
        try {
            if (sessionList.isEmpty()) {
                updateBottomButton();
                return;
            }

            syncSessionWithNativePending(null, -1, false);

            int targetIndex = currentIndex + delta;
            if (targetIndex < 0 || targetIndex >= sessionList.size()) {
                updateBottomButton();
                return;
            }

            currentIndex = targetIndex;
            JSONObject targetItem = sessionList.get(targetIndex);
            bindItemFields(targetItem);
            currentWordSolved = targetItem.optBoolean("sessionSolved", false);
            VocoAlarmScheduler.setOpenQuizWordId(this, currentWordSolved ? "" : wordId);

            resetToFront();
            populateCardData();
            playBrowseSlideAnimation(delta > 0 ? 1 : -1);
            updateBottomButton();
        } finally {
            isApplyingBrowseUpdate = false;
        }
    }

    private boolean isAnimatorDurationEnabled() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ValueAnimator.areAnimatorsEnabled()) {
                return false;
            }
            float scale = Settings.Global.getFloat(
                    getContentResolver(), Settings.Global.ANIMATOR_DURATION_SCALE, 1.0f);
            return scale > 0f;
        } catch (Exception ignored) {
            return true;
        }
    }

    private void cancelFlipAnimations() {
        if (activeFlipOut != null) {
            activeFlipOut.cancel();
            activeFlipOut = null;
        }
        if (activeFlipIn != null) {
            activeFlipIn.cancel();
            activeFlipIn = null;
        }
        isFlipping = false;
    }

    private void cancelSlideAnimation() {
        if (activeSlideAnimator != null) {
            activeSlideAnimator.cancel();
            activeSlideAnimator = null;
        }
        if (layoutFlipCard != null) {
            layoutFlipCard.setTranslationX(0f);
            layoutFlipCard.setAlpha(1f);
        }
    }

    private void playBrowseSlideAnimation(int direction) {
        if (layoutFlipCard == null)
            return;
        cancelSlideAnimation();
        if (!isAnimatorDurationEnabled()) {
            layoutFlipCard.setTranslationX(0f);
            layoutFlipCard.setAlpha(1f);
            return;
        }
        float density = getResources().getDisplayMetrics().density;
        float startX = direction * 28f * density;
        layoutFlipCard.setTranslationX(startX);
        layoutFlipCard.setAlpha(0.35f);

        ObjectAnimator moveX = ObjectAnimator.ofFloat(layoutFlipCard, View.TRANSLATION_X, startX, 0f);
        ObjectAnimator fadeIn = ObjectAnimator.ofFloat(layoutFlipCard, View.ALPHA, 0.35f, 1f);
        AnimatorSet set = new AnimatorSet();
        set.playTogether(moveX, fadeIn);
        set.setDuration(160);
        set.setInterpolator(new DecelerateInterpolator());
        set.addListener(new AnimatorListenerAdapter() {
            @Override
            public void onAnimationEnd(Animator animation) {
                layoutFlipCard.setTranslationX(0f);
                layoutFlipCard.setAlpha(1f);
                if (activeSlideAnimator == set) {
                    activeSlideAnimator = null;
                }
            }
        });
        activeSlideAnimator = set;
        set.start();
    }

    /**
     * Smooth 3D Flip Animation between Front and Back faces.
     */
    private void flipCard() {
        if (isFlipping)
            return;
        isFlipping = true;

        final View visibleCard = isShowingFront ? layoutCardFront : layoutCardBack;
        final View invisibleCard = isShowingFront ? layoutCardBack : layoutCardFront;

        float scale = getResources().getDisplayMetrics().density;
        float cameraDistance = 8000f * scale;
        layoutFlipCard.setCameraDistance(cameraDistance);
        visibleCard.setCameraDistance(cameraDistance);
        invisibleCard.setCameraDistance(cameraDistance);

        ObjectAnimator flipOut = ObjectAnimator.ofFloat(visibleCard, "rotationY", 0f, 90f);
        flipOut.setDuration(180);
        flipOut.setInterpolator(new AccelerateInterpolator());

        ObjectAnimator flipIn = ObjectAnimator.ofFloat(invisibleCard, "rotationY", -90f, 0f);
        flipIn.setDuration(180);
        flipIn.setInterpolator(new DecelerateInterpolator());

        activeFlipOut = flipOut;
        activeFlipIn = flipIn;

        flipOut.addListener(new AnimatorListenerAdapter() {
            private boolean cancelled = false;

            @Override
            public void onAnimationCancel(Animator animation) {
                cancelled = true;
            }

            @Override
            public void onAnimationEnd(Animator animation) {
                if (cancelled)
                    return;
                visibleCard.setVisibility(View.GONE);
                invisibleCard.setVisibility(View.VISIBLE);
                invisibleCard.setRotationY(-90f);
                flipIn.start();
            }
        });

        flipIn.addListener(new AnimatorListenerAdapter() {
            private boolean cancelled = false;

            @Override
            public void onAnimationCancel(Animator animation) {
                cancelled = true;
            }

            @Override
            public void onAnimationEnd(Animator animation) {
                if (cancelled)
                    return;
                isShowingFront = !isShowingFront;
                isFlipping = false;
                activeFlipOut = null;
                activeFlipIn = null;
            }
        });

        flipOut.start();
    }

    private void resetToFront() {
        cancelFlipAnimations();
        isShowingFront = true;
        isFlipping = false;
        if (layoutCardFront != null) {
            layoutCardFront.setVisibility(View.VISIBLE);
            layoutCardFront.setRotationY(0f);
        }
        if (layoutCardBack != null) {
            layoutCardBack.setVisibility(View.GONE);
            layoutCardBack.setRotationY(0f);
        }
    }

    /**
     * Handles bottom "Next"/"Close" click using the fixed session list:
     * - If current entry is unsolved, solves it once, marks it solved in place, and moves to
     *   the next unsolved entry (wrapping to the first earlier unsolved entry if needed).
     * - If current entry is already marked solved ("Done"), never re-solves it and simply
     *   advances to the next unsolved entry.
     * - Closes only when no unsolved entry remains anywhere in the session.
     */
    private void solveCurrentAndAdvanceOrClose() {
        if (isFinishing() || isDestroyed())
            return;

        isApplyingBrowseUpdate = true;
        try {
            if (sessionList.isEmpty() || currentIndex < 0 || currentIndex >= sessionList.size()) {
                solveStandaloneWordAndClose();
                return;
            }

            int prevIndex = currentIndex;
            JSONObject currentItem = sessionList.get(prevIndex);
            boolean alreadySolved = currentItem != null && currentItem.optBoolean("sessionSolved", false);

            if (!alreadySolved && currentItem != null) {
                String solvedWordId = currentItem.optString("wordId", wordId);
                int solvedNotifId = currentItem.optInt("notifId", notificationId);
                try {
                    currentItem.put("sessionSolved", true);
                } catch (Exception ignored) {
                }
                currentWordSolved = true;

                if (VocoAlarmScheduler.isStrictMode(this)) {
                    VocoAlarmScheduler.markStrictWordSolved(this, solvedWordId);
                } else {
                    VocoAlarmScheduler.removePendingNotification(this, solvedNotifId, solvedWordId);
                    NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    if (nm != null && solvedNotifId != -1) {
                        nm.cancel(solvedNotifId);
                    }
                }
                syncSessionWithNativePending(null, -1, false);
            }

            int nextUnsolvedIdx = findNextUnsolvedIndex(prevIndex);
            if (nextUnsolvedIdx < 0) {
                closeCompletedSession();
                return;
            }

            currentIndex = nextUnsolvedIdx;
            JSONObject nextItem = sessionList.get(nextUnsolvedIdx);
            bindItemFields(nextItem);
            currentWordSolved = nextItem.optBoolean("sessionSolved", false);
            VocoAlarmScheduler.setOpenQuizWordId(this, currentWordSolved ? "" : wordId);

            resetToFront();
            populateCardData();
            playBrowseSlideAnimation(nextUnsolvedIdx >= prevIndex ? 1 : -1);
            updateBottomButton();
        } finally {
            isApplyingBrowseUpdate = false;
        }
    }

    private void solveStandaloneWordAndClose() {
        String solvedWordId = wordId;
        int solvedNotifId = notificationId;
        if (!currentWordSolved) {
            currentWordSolved = true;
            if (VocoAlarmScheduler.isStrictMode(this)) {
                VocoAlarmScheduler.markStrictWordSolved(this, solvedWordId);
            } else {
                VocoAlarmScheduler.removePendingNotification(this, solvedNotifId, solvedWordId);
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null && solvedNotifId != -1) {
                    nm.cancel(solvedNotifId);
                }
            }
        }
        List<JSONObject> remaining = VocoAlarmScheduler.getOrderedPendingBrowseList(this);
        if (remaining.isEmpty()) {
            closeCompletedSession();
            return;
        }
        // New notification arrived while standalone card was displayed
        initSessionFromPending(remaining.get(0).optString("wordId", ""), remaining.get(0).optInt("notifId", -1));
        VocoAlarmScheduler.setOpenQuizWordId(this, wordId);
        resetToFront();
        populateCardData();
        playBrowseSlideAnimation(1);
        updateBottomButton();
    }

    private void closeCompletedSession() {
        currentIndex = -1;
        VocoAlarmScheduler.clearOpenQuizWordIdIfMatches(this, wordId);
        VocoAlarmScheduler.setOpenQuizWordId(this, "");
        VocoAlarmScheduler.clearPopupOpenedNotifIds(this);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            finishAndRemoveTask();
        } else {
            finish();
        }
    }

    /**
     * Formats explanation text with bold emphasis on important words and the target
     * vocabulary word.
     * Guaranteed: Never displays raw markdown asterisks (**) to the user.
     * Uses HTML <b> tags and Html.fromHtml() for actual rich text.
     */
    public static CharSequence formatRichExplanation(String raw, String targetWord) {
        if (raw == null || raw.trim().isEmpty()) {
            return "";
        }

        // 1. Unescape backslashes before formatting
        String text = raw.replaceAll("\\\\([*_`])", "$1");

        // 2. Convert existing markdown bold **phrase** or __phrase__ to <b>phrase</b>
        text = text.replaceAll("(?i)(\\*{2,3}|_{2,3})\\s*([^\\*_]+?)\\s*(\\*{2,3}|_{2,3})", "<b>$2</b>");

        // 3. Remove any remaining stray asterisks or underscores so raw markdown is
        // NEVER visible
        text = text.replaceAll("[*_]{2,}", "");

        // 4. Bold target vocabulary word wherever it appears if not already enclosed in
        // <b>
        if (targetWord != null && !targetWord.trim().isEmpty()) {
            String quoted = java.util.regex.Pattern.quote(targetWord.trim());
            text = text.replaceAll("(?i)(?<!<b>)\\b(" + quoted + ")\\b(?!<\\/b>)", "<b>$1</b>");
        }

        // 5. If text does NOT contain any <b> tags yet, naturally bold key definition
        // words
        if (!text.contains("<b>") && !text.contains("</b>")) {
            java.util.regex.Matcher m = java.util.regex.Pattern.compile(
                    "(?i)\\b(to\\s+[a-z]{3,15}(\\s+[a-z]{3,15})?|means\\s+[a-z]{3,15}|ability\\s+to\\s+[a-z]{3,15}|feeling\\s+of\\s+[a-z]{3,15})\\b")
                    .matcher(text);
            if (m.find()) {
                text = text.substring(0, m.start()) + "<b>" + m.group() + "</b>" + text.substring(m.end());
            }
        }

        // 6. Line breaks to HTML
        text = text.replace("\n", "<br/>");

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            return Html.fromHtml(text, Html.FROM_HTML_MODE_LEGACY);
        } else {
            return Html.fromHtml(text);
        }
    }

    private boolean isSessionWordSolved(String targetWordId) {
        if (targetWordId == null || targetWordId.isEmpty()) return false;
        for (JSONObject item : sessionList) {
            if (item != null && targetWordId.equals(item.optString("wordId", ""))) {
                return item.optBoolean("sessionSolved", false);
            }
        }
        return false;
    }

    private void dismissQuiz() {
        isApplyingBrowseUpdate = true;
        try {
            VocoAlarmScheduler.clearOpenQuizWordIdIfMatches(this, wordId);
            VocoAlarmScheduler.setOpenQuizWordId(this, "");
            if (VocoAlarmScheduler.isStrictMode(this)) {
                // Any solved entries already invoked markStrictWordSolved when Next was pressed;
                // reconcile so all still-unsolved pending words remain active in the shade.
                VocoAlarmScheduler.reconcileStrictNotifications(this);
            } else {
                // In non-strict mode, leave untouched shade notifications intact while cleaning up
                // any unsolved tapped notification whose drawer entry was cancelled on open.
                int cleanupNotifId = isSessionWordSolved(tappedWordId) ? -1 : tappedNotifId;
                String cleanupWordId = isSessionWordSolved(tappedWordId) ? "" : tappedWordId;
                VocoAlarmScheduler.cleanupPopupOpenedEntriesOnDismiss(this, cleanupNotifId, cleanupWordId);
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                finishAndRemoveTask();
            } else {
                finish();
            }
        } finally {
            isApplyingBrowseUpdate = false;
        }
    }

    private void recordQuizStats(String word, boolean isCorrect) {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_QUIZ_STATS, MODE_PRIVATE);
            int total = prefs.getInt(KEY_TOTAL_ANSWERED, 0) + 1;
            int correct = prefs.getInt(KEY_CORRECT_ANSWERED, 0) + (isCorrect ? 1 : 0);

            prefs.edit()
                    .putInt(KEY_TOTAL_ANSWERED, total)
                    .putInt(KEY_CORRECT_ANSWERED, correct)
                    .putString(KEY_LAST_RESULT_WORD, word)
                    .putBoolean(KEY_LAST_RESULT_CORRECT, isCorrect)
                    .putLong(KEY_LAST_RESULT_TIME, System.currentTimeMillis())
                    .apply();
        } catch (Exception ignored) {
        }
    }
}
