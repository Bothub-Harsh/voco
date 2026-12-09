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

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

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

    // Ordered pending notification words list (oldest first) + current browse
    // cursor
    private final List<JSONObject> browseList = new ArrayList<>();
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

        if (savedInstanceState != null && savedInstanceState.containsKey(STATE_WORD)) {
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
        } else {
            readIntentData(getIntent());
            tappedNotifId = notificationId;
            tappedWordId = wordId != null ? wordId : "";
        }

        isApplyingBrowseUpdate = true;
        try {
            // Cancel ONLY the specific notification the user tapped; leave others intact in
            // status bar
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && notificationId != -1) {
                nm.cancel(notificationId);
            }
            if (!VocoAlarmScheduler.isStrictMode(this) && notificationId != -1) {
                VocoAlarmScheduler.registerPopupTappedNotifId(this, notificationId);
            }

            VocoAlarmScheduler.setOpenQuizWordId(this, wordId);
            reloadBrowseListAndLocate(wordId, notificationId, false);
            VocoAlarmScheduler.setOpenQuizWordId(this, wordId);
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

            VocoAlarmScheduler.setOpenQuizWordId(this, wordId);
            reloadBrowseListAndLocate(wordId, notificationId, false);
            VocoAlarmScheduler.setOpenQuizWordId(this, wordId);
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
        boolean closed = false;
        boolean switchedDueToExternalRemoval = false;
        boolean listShapeChanged = false;
        try {
            String previousWordId = wordId;
            int prevIdx = currentIndex;
            int prevTotal = browseList.size();

            reloadBrowseListAndLocate(wordId, notificationId, true);

            // If every pending item this popup was backed by got solved/cleared elsewhere
            // while backgrounded,
            // close cleanly without showing a stale word.
            if (wasBackedByBrowseList && browseList.isEmpty() && !currentWordSolved) {
                VocoAlarmScheduler.clearOpenQuizWordIdIfMatches(this, previousWordId);
                VocoAlarmScheduler.clearPopupOpenedNotifIds(this);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    finishAndRemoveTask();
                } else {
                    finish();
                }
                closed = true;
                return;
            }

            switchedDueToExternalRemoval = previousWordId != null && !previousWordId.equals(wordId)
                    && currentIndex >= 0;
            listShapeChanged = prevIdx != currentIndex || prevTotal != browseList.size();
            VocoAlarmScheduler.setOpenQuizWordId(this, wordId);
        } finally {
            isApplyingBrowseUpdate = false;
        }

        if (closed)
            return;

        if (forceThemeReapply) {
            initThemeAndStyles();
            if (currentTheme != null) {
                currentTheme.applyToDialog(this);
            }
        }

        if (switchedDueToExternalRemoval) {
            resetToFront();
            populateCardData();
        }
        if (forceThemeReapply || switchedDueToExternalRemoval || listShapeChanged) {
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

    /**
     * Rebuilds browseList fresh from native storage (oldest posted first) and
     * locates target wordId/notifId.
     * If target disappeared externally while popup stayed open and list is
     * non-empty, moves to closest valid index.
     */
    private void reloadBrowseListAndLocate(String targetWordId, int targetNotifId, boolean fallbackToNearestIfMissing) {
        int prevIndex = currentIndex;
        browseList.clear();
        browseList.addAll(VocoAlarmScheduler.getOrderedPendingBrowseList(this));

        if (!browseList.isEmpty()) {
            wasBackedByBrowseList = true;
        }

        int matched = findIndexInBrowseList(browseList, targetWordId, targetNotifId);
        if (matched >= 0) {
            currentIndex = matched;
            bindItemFields(browseList.get(matched));
            return;
        }

        if (!browseList.isEmpty() && (fallbackToNearestIfMissing || targetWordId == null || targetWordId.isEmpty())) {
            int safeIdx = Math.max(0, Math.min(Math.max(0, prevIndex), browseList.size() - 1));
            currentIndex = safeIdx;
            bindItemFields(browseList.get(safeIdx));
            return;
        }

        currentIndex = -1;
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
     * Updates bottom button ("Next"/"Close"), header position chip, and
     * Previous/Forward arrows
     * from the current ordered pending notification list.
     */
    public void updateBottomButton() {
        boolean isStrict = VocoAlarmScheduler.isStrictMode(this);
        int totalPending = browseList.size();
        int otherPending = (currentIndex >= 0 && totalPending > 0)
                ? (totalPending - 1)
                : (isStrict
                        ? VocoAlarmScheduler.getOtherStrictPendingCount(this, wordId)
                        : VocoAlarmScheduler.getOtherPendingNotificationCount(this, wordId));
        float density = getResources().getDisplayMetrics().density;
        if (currentTheme == null) {
            currentTheme = VocoTheme.get(VocoAlarmScheduler.getSelectedTheme(this));
        }

        if (btnBottomAction != null) {
            btnBottomAction.setBackground(
                    VocoTheme.createButtonDrawable(currentTheme.accent, currentTheme.accentHover, 12f, density));
            btnBottomAction.setTextColor(Color.WHITE);
            btnBottomAction.setText(otherPending > 0 ? "Next" : "Close");
        }

        // Previous / Forward arrows & centered position row (only visible when 2+
        // pending words exist)
        if (layoutBrowseBar != null && btnPrevWord != null && btnNextWord != null && textBrowsePosition != null) {
            if (totalPending >= 2 && currentIndex >= 0) {
                boolean hasPrev = currentIndex > 0;
                boolean hasNext = currentIndex < totalPending - 1;
                layoutBrowseBar.setVisibility(View.VISIBLE);
                btnPrevWord.setVisibility(hasPrev ? View.VISIBLE : View.INVISIBLE);
                btnPrevWord.setEnabled(hasPrev);
                btnNextWord.setVisibility(hasNext ? View.VISIBLE : View.INVISIBLE);
                btnNextWord.setEnabled(hasNext);
                textBrowsePosition.setText((currentIndex + 1) + " of " + totalPending);
            } else {
                layoutBrowseBar.setVisibility(View.GONE);
                btnPrevWord.setVisibility(View.INVISIBLE);
                btnPrevWord.setEnabled(false);
                btnNextWord.setVisibility(View.INVISIBLE);
                btnNextWord.setEnabled(false);
            }
        }

        if (isStrict) {
            VocoAlarmScheduler.StrictCounts counts = VocoAlarmScheduler.getStrictCounts(this);
            int totalLeft = totalPending > 0 ? Math.max(totalPending, counts.totalUnsolved) : counts.totalUnsolved;
            if (textPendingBadge != null) {
                if (totalPending >= 2 && currentIndex >= 0) {
                    textPendingBadge.setVisibility(View.VISIBLE);
                    textPendingBadge.setText((currentIndex + 1) + " of " + totalPending + " left");
                    textPendingBadge.setTextColor(currentTheme.textMuted);
                } else if (totalLeft > 0) {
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
                    // Hide second line cleanly if it truncates on narrow screens or extra-large
                    // fonts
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
            if (textPendingBadge != null) {
                if (totalPending >= 2 && currentIndex >= 0) {
                    textPendingBadge.setVisibility(View.VISIBLE);
                    textPendingBadge.setText((currentIndex + 1) + " of " + totalPending + " left");
                    textPendingBadge.setTextColor(currentTheme.textMuted);
                } else if (otherPending > 0) {
                    textPendingBadge.setVisibility(View.VISIBLE);
                    textPendingBadge.setText((otherPending + 1) + " left");
                    textPendingBadge.setTextColor(currentTheme.textMuted);
                } else {
                    textPendingBadge.setVisibility(View.GONE);
                }
            }
        }
    }

    /**
     * Browses Previous (-1) or Forward (+1) through pending notification words
     * WITHOUT solving or
     * cancelling any notifications. Refreshes list fresh from native storage on
     * every step.
     */
    private void browsePendingWord(int delta) {
        if (delta == 0)
            return;

        isApplyingBrowseUpdate = true;
        try {
            List<JSONObject> latest = VocoAlarmScheduler.getOrderedPendingBrowseList(this);
            browseList.clear();
            browseList.addAll(latest);

            if (browseList.isEmpty()) {
                currentIndex = -1;
                updateBottomButton();
                return;
            }

            int resolvedIndex = findIndexInBrowseList(browseList, wordId, notificationId);
            if (resolvedIndex < 0) {
                // Current word disappeared externally; clamp cleanly to valid range without
                // crashing
                int fallbackIdx = Math.max(0, Math.min(Math.max(0, currentIndex), browseList.size() - 1));
                currentIndex = fallbackIdx;
                bindItemFields(browseList.get(fallbackIdx));
                VocoAlarmScheduler.setOpenQuizWordId(this, wordId);
                resetToFront();
                populateCardData();
                updateBottomButton();
                return;
            }

            int targetIndex = resolvedIndex + delta;
            if (targetIndex < 0 || targetIndex >= browseList.size()) {
                currentIndex = resolvedIndex;
                updateBottomButton();
                return;
            }

            currentIndex = targetIndex;
            currentWordSolved = false;
            bindItemFields(browseList.get(targetIndex));
            VocoAlarmScheduler.setOpenQuizWordId(this, wordId);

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
     * Solves ONLY the currently shown word, rebuilds the pending list from native
     * storage,
     * and opens the next sensible pending word (or closes if none remain).
     */
    private void solveCurrentAndAdvanceOrClose() {
        isApplyingBrowseUpdate = true;
        try {
            String solvedWordId = wordId;
            int solvedNotifId = notificationId;
            int prevIndex = currentIndex;

            // Capture preferred next ID before solving so removal keeps browse position
            // intuitive
            String preferredNextWordId = "";
            if (prevIndex >= 0 && prevIndex + 1 < browseList.size()) {
                preferredNextWordId = browseList.get(prevIndex + 1).optString("wordId", "");
            } else if (prevIndex - 1 >= 0 && prevIndex - 1 < browseList.size()) {
                preferredNextWordId = browseList.get(prevIndex - 1).optString("wordId", "");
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

            List<JSONObject> remaining = VocoAlarmScheduler.getOrderedPendingBrowseList(this);
            browseList.clear();
            browseList.addAll(remaining);

            if (browseList.isEmpty()) {
                currentIndex = -1;
                VocoAlarmScheduler.clearOpenQuizWordIdIfMatches(this, solvedWordId);
                VocoAlarmScheduler.clearPopupOpenedNotifIds(this);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    finishAndRemoveTask();
                } else {
                    finish();
                }
                return;
            }

            int nextIdx = -1;
            if (!preferredNextWordId.isEmpty()) {
                nextIdx = findIndexInBrowseList(browseList, preferredNextWordId, -1);
            }
            if (nextIdx < 0) {
                nextIdx = (prevIndex >= 0)
                        ? Math.max(0, Math.min(prevIndex, browseList.size() - 1))
                        : 0;
            }

            currentIndex = nextIdx;
            currentWordSolved = false;
            bindItemFields(browseList.get(nextIdx));
            VocoAlarmScheduler.setOpenQuizWordId(this, wordId);

            resetToFront();
            populateCardData();
            playBrowseSlideAnimation(1);
            updateBottomButton();
        } finally {
            isApplyingBrowseUpdate = false;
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

    private void dismissQuiz() {
        isApplyingBrowseUpdate = true;
        try {
            VocoAlarmScheduler.clearOpenQuizWordIdIfMatches(this, wordId);
            if (VocoAlarmScheduler.isStrictMode(this)) {
                if (currentWordSolved) {
                    VocoAlarmScheduler.markStrictWordSolved(this, wordId);
                } else {
                    // In Strict mode, leaving without completing Next/Close keeps all words
                    // unsolved.
                    // Reconcile/re-post to ensure active shade notifications remain present.
                    VocoAlarmScheduler.reconcileStrictNotifications(this);
                }
            } else {
                // In non-strict mode, leave any un-tapped shade notifications queued intact
                // while cleaning up
                // tapped notifications whose drawer entries were cancelled on open.
                VocoAlarmScheduler.cleanupPopupOpenedEntriesOnDismiss(this, tappedNotifId, tappedWordId);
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
