import { Suspense, lazy, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { VocabularyWord, BackendStatus, StorageStatus, ActiveQuizSession, WordSection } from './types';
import {
  saveWord,
  saveManualWord,
  updateWord,
  deleteWord,
  deleteWords,
  getWordById,
  seedInitialWordIfEmpty,
  requestPersistentStorage,
  migrateFromLocalStorageIfPresent,
  getVocabularySnapshot,
  createSection,
  renameSection,
  deleteSection,
  mergeSections,
  undoMergeSections,
  undoDeleteSection,
  type MergeSectionResult,
  type DeleteSectionResult,
  addWordsToSection,
  removeWordsFromSection,
  setWordSections,
  setReminderSelectedSectionIds,
  getReminderWordPool,
  ALL_WORDS_SECTION_ID,
  DEFAULT_ALL_WORDS_SECTION,
} from './db/indexedDb';
import {
  generateVocabularyFromAI,
  refreshVocabularyFromAI,
  checkBackendStatus,
  isNetworkOrOfflineError,
  generateStoryFromAIStream,
  checkStoryCooldown,
} from './services/api';
import { generateFreshQuizSession, shuffleArray } from './services/quizGenerator';
import {
  isRemindersActive,
  setRemindersActive as persistRemindersActive,
  requestNotificationPermission,
  getNotificationPermission,
  checkNotificationPermissionAsync,
  pickNextReminderWord,
  dispatchWordNotification,
  getSavedReminderInterval,
  setSavedReminderInterval,
  getNextReminderTimestamp,
  setNextReminderTimestamp,
  setupNotificationListeners,
  isNativeApp,
  scheduleNativeReminders,
  syncWordsWithNativeScheduler,
  flushNativeWordSync,
  cancelAllNativeReminders,
  scheduleTestNotificationWithStatus,
  getNativeReminderStatus,
  checkExactAlarmPermission,
  openExactAlarmSettings,
  ensureNotificationChannel,
  getPendingNotificationQueue,
  dequeuePendingNotification,
  removePendingNotificationByWordId,
  type PendingNotificationItem,
  isStrictModeEnabled,
  setStrictModeEnabled,
  syncStrictModeFromNative,
  setupMorningNoteListener,
  checkLaunchIntent,
  markMorningNoteRead,
  getDailyScheduleConfig,
} from './services/notifications';
import {
  getStoryCooldownSeconds,
  startStoryCooldown,
  syncServerStoryCooldown,
} from './services/storyCooldown';
import { Header } from './components/Header';
import { AddWordForm } from './components/AddWordForm';
import { ReminderControls } from './components/ReminderControls';
import { WordList } from './components/WordList';
import { BottomNav, type TabId } from './components/BottomNav';
import { SettingsTab } from './components/SettingsTab';
import type { StoryResult } from './components/StoryModal';
import { PracticeModePickerSheet } from './components/PracticeModePickerSheet';
import {
  createFlashcardQueue,
  MIN_MCQ_WORDS,
  type PracticeMode,
} from './services/flashcardSession';
import {
  ReminderSectionsSheet,
  type ReminderSheetMode,
} from './components/ReminderSectionsSheet';
import {
  formatReminderSectionsSummary,
  hasSavedReminderSectionChoice,
} from './services/reminderSelection';
import { getCurrentTheme, toggleTheme, setTheme as setGlobalTheme, type ThemeId } from './services/theme';
import { getCurrentStyle, setStyle as setGlobalStyle, type StyleId } from './services/style';
import { PullToRefresh } from './components/PullToRefresh';
import type { PullToRefreshOutcome } from './hooks/usePullToRefresh';
import { CheckCircle2 } from 'lucide-react';

const QuizScreen = lazy(() => import('./components/QuizScreen'));
const FlashcardScreen = lazy(() => import('./components/FlashcardScreen'));
const StoryModal = lazy(() => import('./components/StoryModal'));
const MorningNoteScreen = lazy(() => import('./components/MorningNoteScreen'));
const PracticeFlashcardScreen = lazy(() => import('./components/PracticeFlashcardScreen'));

const TABS: TabId[] = ['add', 'saved', 'settings'];
const RESUME_SYNC_COOLDOWN_MS = 10_000;
const LEGACY_LOCAL_STORAGE_KEYS = [
  'my_vocabulary_words',
  'saved_words',
  'my_vocab_words',
  'vocab_words',
];

function preloadPracticeScreens(): void {
  void import('./components/QuizScreen');
  void import('./components/PracticeFlashcardScreen');
  void import('./components/FlashcardScreen');
}

function scheduleAfterFirstPaint(task: () => void, idleTimeoutMs = 600): () => void {
  let cancelled = false;
  let raf1 = 0;
  let raf2 = 0;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let idleId: number | null = null;

  const run = () => {
    if (!cancelled) task();
  };

  raf1 = requestAnimationFrame(() => {
    raf2 = requestAnimationFrame(() => {
      if (cancelled) return;
      const w = window as unknown as {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      };
      if (typeof w.requestIdleCallback === 'function') {
        idleId = w.requestIdleCallback(run, { timeout: idleTimeoutMs });
      } else {
        timerId = setTimeout(run, 50);
      }
    });
  });

  return () => {
    cancelled = true;
    if (raf1) cancelAnimationFrame(raf1);
    if (raf2) cancelAnimationFrame(raf2);
    if (timerId !== null) clearTimeout(timerId);
    const w = window as unknown as { cancelIdleCallback?: (id: number) => void };
    if (idleId !== null && typeof w.cancelIdleCallback === 'function') {
      w.cancelIdleCallback(idleId);
    }
  };
}

interface PracticeAllSessionState {
  words: VocabularyWord[];
  currentIndex: number;
  answers: { wordId: string; correct: boolean }[];
  isCompleted: boolean;
}

interface QuizModalState {
  quiz: ActiveQuizSession;
  practiceAll: PracticeAllSessionState | null;
}

const LazyOverlayFallback: React.FC = () => (
  <div className="fixed inset-0 z-50 bg-voco-scrim flex items-center justify-center">
    <div className="w-7 h-7 rounded-pill border-2 border-voco-accent border-t-transparent animate-spin" />
  </div>
);

function notifyVocabSync(): void {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel('voco_vocab_sync');
      ch.postMessage({ type: 'words_updated', at: Date.now() });
      ch.close();
    }
  } catch {}
}

/** Minimum horizontal swipe distance in px to trigger navigation */
const SWIPE_THRESHOLD_PX = 48;
/** Max angle from horizontal (in degrees) to count as a swipe, not a scroll */
const SWIPE_MAX_ANGLE_DEG = 28;
/** Max duration in ms for a swipe gesture to be recognised */
const SWIPE_MAX_MS = 700;

export function App() {
  // ─── UI State ───
  const [theme, setTheme] = useState<ThemeId>(() => getCurrentTheme());
  const [appStyle, setAppStyle] = useState<StyleId>(() => getCurrentStyle());
  const [activeTab, setActiveTab] = useState<TabId>('add');
  const [successMessage, setSuccessMessage] = useState<boolean>(false);

  // ─── Vocabulary & Database State ───
  const [words, setWords] = useState<VocabularyWord[]>([]);
  const [quizModalState, setQuizModalState] = useState<QuizModalState | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastFailedWord, setLastFailedWord] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  const [backendStatus, setBackendStatus] = useState<BackendStatus | null>(null);
  const [isPersistent, setIsPersistent] = useState<boolean>(false);
  const [refreshingWordId, setRefreshingWordId] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<{ wordId: string; message: string } | null>(null);
  const [highlightedWordId, setHighlightedWordId] = useState<string | null>(null);
  const [storageStatus, setStorageStatus] = useState<StorageStatus>({
    state: 'idle',
    message: 'Local database ready',
  });

  // ─── Practice Picker & Flashcard Sessions ───
  const [practicePickerContext, setPracticePickerContext] = useState<{
    sectionId: string;
    sectionName: string;
    words: VocabularyWord[];
  } | null>(null);
  const [flashcardPracticeSession, setFlashcardPracticeSession] = useState<{
    sectionId: string;
    sectionName: string;
    sourceWords: VocabularyWord[];
    initialQueue: VocabularyWord[];
    shuffle: boolean;
  } | null>(null);

  // ─── Smart Notification Queue State ───
  const [pendingNotificationQueue, setPendingNotificationQueue] = useState<PendingNotificationItem[]>(() =>
    getPendingNotificationQueue()
  );

  // ─── Flashcard Notification State ───
  const [activeFlashcard, setActiveFlashcard] = useState<VocabularyWord | null>(null);

  // ─── Story Generator State ───
  const [storyResult, setStoryResult] = useState<StoryResult | null>(null);
  const [isGeneratingStory, setIsGeneratingStory] = useState<boolean>(false);
  const [storyError, setStoryError] = useState<string | null>(null);
  const [storyProgressPercent, setStoryProgressPercent] = useState<number>(0);
  const [storyProgressStatus, setStoryProgressStatus] = useState<string>('Preparing your vocabulary...');

  const refreshPendingQueue = useCallback(() => {
    const next = getPendingNotificationQueue();
    setPendingNotificationQueue((prev) => {
      if (
        prev.length === next.length &&
        prev.every((item, i) => item.wordId === next[i]?.wordId && item.timestamp === next[i]?.timestamp)
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  // ─── Reminder & Notification State ───
  const [remindersActive, setRemindersActiveState] = useState<boolean>(isRemindersActive());
  const [reminderInterval, setReminderInterval] = useState<number>(getSavedReminderInterval());
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(
    getNotificationPermission()
  );

  // Refs synced synchronously for background/interval/resume comparisons
  const wordsRef = useRef<VocabularyWord[]>(words);
  wordsRef.current = words;
  const remindersActiveRef = useRef<boolean>(remindersActive);
  remindersActiveRef.current = remindersActive;
  const reminderIntervalRef = useRef<number>(reminderInterval);
  reminderIntervalRef.current = reminderInterval;
  const permissionRef = useRef<NotificationPermission | 'unsupported'>(permission);
  permissionRef.current = permission;

  // ─── Word Sections & Strict Mode State ───
  const [sections, setSections] = useState<WordSection[]>([DEFAULT_ALL_WORDS_SECTION]);
  const [activeSectionId, setActiveSectionId] = useState<string>(ALL_WORDS_SECTION_ID);
  const [sectionWordCounts, setSectionWordCounts] = useState<Record<string, number>>({});
  const [wordSectionMap, setWordSectionMap] = useState<Record<string, string[]>>({});
  const [selectedReminderSectionIds, setSelectedReminderSectionIds] = useState<string[]>([ALL_WORDS_SECTION_ID]);
  const [strictMode, setStrictMode] = useState<boolean>(() => isStrictModeEnabled());
  const strictModeRef = useRef<boolean>(strictMode);
  strictModeRef.current = strictMode;
  const [reminderPool, setReminderPool] = useState<VocabularyWord[]>([]);
  const [reminderSheetMode, setReminderSheetMode] = useState<ReminderSheetMode | null>(null);
  const [showMorningNote, setShowMorningNote] = useState<boolean>(false);
  const [isInitialized, setIsInitialized] = useState<boolean>(false);
  const [isSavedSelectionActive, setIsSavedSelectionActive] = useState<boolean>(false);
  const [settingsRefreshNonce, setSettingsRefreshNonce] = useState<number>(0);
  const isStartingRemindersRef = useRef<boolean>(false);
  const initializedRef = useRef<boolean>(false);
  const lastDataRefreshAtRef = useRef<number>(0);

  // ─── Data Loading (Single Promise.all Snapshot) ───
  const applyVocabularySnapshot = useCallback((snap: Awaited<ReturnType<typeof getVocabularySnapshot>>) => {
    setWords(snap.words);
    setSections(snap.sections);
    setSectionWordCounts(snap.sectionWordCounts);
    setWordSectionMap(snap.wordSectionMap);
    setSelectedReminderSectionIds(snap.selectedReminderSectionIds);
    setReminderPool(snap.reminderPool);
    setActiveSectionId((prev) => {
      if (prev === ALL_WORDS_SECTION_ID) return prev;
      return snap.sections.some((s) => s.id === prev) ? prev : ALL_WORDS_SECTION_ID;
    });
  }, []);

  const refreshVocabularyState = useCallback(
    async (explicitReminderIds?: string[]) => {
      try {
        lastDataRefreshAtRef.current = Date.now();
        const snap = await getVocabularySnapshot(explicitReminderIds);
        applyVocabularySnapshot(snap);
        return snap;
      } catch (err) {
        console.error('Failed to refresh vocabulary snapshot:', err);
        setStorageStatus({
          state: 'error',
          message: 'Failed to read words from IndexedDB',
        });
        return null;
      }
    },
    [applyVocabularySnapshot]
  );

  // Opens a fresh randomized quiz session for a saved word
  const openQuizForWord = useCallback((word: VocabularyWord) => {
    const freshSession = generateFreshQuizSession(word, wordsRef.current);
    setQuizModalState({
      quiz: freshSession,
      practiceAll: null,
    });
  }, []);

  // Opens a flashcard for a notification word (instead of jumping straight to quiz)
  const openFlashcardForWord = useCallback((word: VocabularyWord) => {
    setActiveFlashcard(word);
  }, []);

  // Generates a fresh set of options and distractors for another quiz attempt on the same word
  const handleTryAgainQuiz = useCallback((wordId: string) => {
    const currentWord = wordsRef.current.find((w) => w.id === wordId);
    if (!currentWord) return;
    setQuizModalState((prev) => {
      if (!prev) return null;
      const freshSession = generateFreshQuizSession(currentWord, wordsRef.current, prev.quiz.correctIndex);
      return {
        ...prev,
        quiz: freshSession,
      };
    });
  }, []);

  // ─── Section Practice (Mode Picker + Batched MCQ Quiz + Flashcards) ───
  const launchMcqPracticeSession = useCallback((pool: VocabularyWord[], shuffle: boolean) => {
    if (pool.length < MIN_MCQ_WORDS) return;
    const ordered = shuffle ? shuffleArray(pool) : [...pool];
    const firstQuiz = generateFreshQuizSession(ordered[0], wordsRef.current);
    setPracticePickerContext(null);
    setQuizModalState({
      quiz: firstQuiz,
      practiceAll: {
        words: ordered,
        currentIndex: 0,
        answers: [],
        isCompleted: false,
      },
    });
  }, []);

  const handleStartPracticeAll = useCallback(() => {
    const targetSectionId = activeSectionId || ALL_WORDS_SECTION_ID;
    const practicePool =
      targetSectionId !== ALL_WORDS_SECTION_ID
        ? wordsRef.current.filter((w) => (wordSectionMap[w.id] || []).includes(targetSectionId))
        : wordsRef.current;

    if (practicePool.length === 0) {
      alert('No words in this section to practice.');
      return;
    }

    const sectionName =
      targetSectionId === ALL_WORDS_SECTION_ID
        ? 'All Words'
        : sections.find((s) => s.id === targetSectionId)?.name || 'All Words';

    setPracticePickerContext({
      sectionId: targetSectionId,
      sectionName,
      words: practicePool,
    });
  }, [activeSectionId, wordSectionMap, sections]);

  const handleConfirmPracticeMode = useCallback(
    (mode: PracticeMode, shuffle: boolean) => {
      if (!practicePickerContext) return;
      const { sectionId, sectionName, words: pool } = practicePickerContext;
      if (pool.length === 0) {
        setPracticePickerContext(null);
        return;
      }

      if (mode === 'quiz') {
        launchMcqPracticeSession(pool, shuffle);
      } else {
        const queue = createFlashcardQueue(pool, shuffle);
        // Convert the closing BottomSheet history entry before unmounting it so its
        // asynchronous history.back() cleanup doesn't race the lazy PracticeFlashcardScreen mount.
        try {
          const st = window.history.state;
          if (st && st.vocoBottomSheet) {
            const nextState = { ...st, vocoFlashcardPractice: true };
            delete nextState.vocoBottomSheet;
            window.history.replaceState(nextState, '');
          }
        } catch {}
        setPracticePickerContext(null);
        setFlashcardPracticeSession({
          sectionId,
          sectionName,
          sourceWords: pool,
          initialQueue: queue,
          shuffle,
        });
      }
    },
    [practicePickerContext, launchMcqPracticeSession]
  );

  const handleSwitchFlashcardsToQuiz = useCallback(
    (pool: VocabularyWord[], shuffle: boolean) => {
      if (pool.length < MIN_MCQ_WORDS) {
        setFlashcardPracticeSession(null);
        return;
      }
      const ordered = shuffle ? shuffleArray(pool) : [...pool];
      const firstQuiz = generateFreshQuizSession(ordered[0], wordsRef.current);
      setFlashcardPracticeSession(null);
      setQuizModalState({
        quiz: firstQuiz,
        practiceAll: {
          words: ordered,
          currentIndex: 0,
          answers: [],
          isCompleted: false,
        },
      });
    },
    []
  );

  // ─── Section CRUD Handlers ───
  const handleCreateSection = useCallback(async (name: string) => {
    const created = await createSection(name);
    await refreshVocabularyState();
    return created;
  }, [refreshVocabularyState]);

  const handleBulkWordsCommitted = useCallback(async () => {
    const snap = await refreshVocabularyState();
    const updatedList = snap?.words ?? wordsRef.current;
    notifyVocabSync();

    if (isNativeApp()) {
      const poolToSync = snap?.reminderPool ?? updatedList;
      syncWordsWithNativeScheduler(poolToSync).catch(() => {});
    }

    setStorageStatus({
      state: 'saved',
      message: `${updatedList.length} ${updatedList.length === 1 ? 'word' : 'words'} saved locally`,
      lastSavedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    });
  }, [refreshVocabularyState]);

  const handleRenameSection = useCallback(async (id: string, newName: string) => {
    await renameSection(id, newName);
    await refreshVocabularyState();
  }, [refreshVocabularyState]);

  const handleDeleteSection = useCallback(async (id: string): Promise<DeleteSectionResult> => {
    const deleteResult = await deleteSection(id);
    if (activeSectionId === id) {
      setActiveSectionId(ALL_WORDS_SECTION_ID);
    }
    const snap = await refreshVocabularyState();
    if (snap && isNativeApp()) {
      syncWordsWithNativeScheduler(snap.reminderPool).catch(() => {});
      if (isRemindersActive() && snap.reminderPool.length === 0) {
        cancelAllNativeReminders().catch(() => {});
        persistRemindersActive(false);
        setRemindersActiveState(false);
        setNextReminderTimestamp(null);
      }
    }
    return deleteResult;
  }, [activeSectionId, refreshVocabularyState]);

  const handleMergeSections = useCallback(async (sourceId: string, targetId: string, deleteSource: boolean): Promise<MergeSectionResult> => {
    const mergeResult = await mergeSections(sourceId, targetId, deleteSource);
    if (activeSectionId === sourceId || activeSectionId === targetId) {
      setActiveSectionId(targetId);
    }
    const snap = await refreshVocabularyState();
    if (snap && isNativeApp()) {
      syncWordsWithNativeScheduler(snap.reminderPool).catch(() => {});
      if (isRemindersActive() && snap.reminderPool.length === 0) {
        cancelAllNativeReminders().catch(() => {});
        persistRemindersActive(false);
        setRemindersActiveState(false);
        setNextReminderTimestamp(null);
      }
    }
    return mergeResult;
  }, [activeSectionId, refreshVocabularyState]);

  const handleUndoMerge = useCallback(async (mergeResult: MergeSectionResult) => {
    await undoMergeSections(mergeResult);
    setActiveSectionId(mergeResult.sourceSection.id);
    const snap = await refreshVocabularyState();
    if (snap && isNativeApp()) {
      syncWordsWithNativeScheduler(snap.reminderPool).catch(() => {});
      if (isRemindersActive() && snap.reminderPool.length === 0) {
        cancelAllNativeReminders().catch(() => {});
        persistRemindersActive(false);
        setRemindersActiveState(false);
        setNextReminderTimestamp(null);
      }
    }
  }, [refreshVocabularyState]);

  const handleUndoDelete = useCallback(async (deleteResult: DeleteSectionResult) => {
    await undoDeleteSection(deleteResult);
    setActiveSectionId(deleteResult.deletedSection.id);
    const snap = await refreshVocabularyState();
    if (snap && isNativeApp()) {
      syncWordsWithNativeScheduler(snap.reminderPool).catch(() => {});
      if (isRemindersActive() && snap.reminderPool.length === 0) {
        cancelAllNativeReminders().catch(() => {});
        persistRemindersActive(false);
        setRemindersActiveState(false);
        setNextReminderTimestamp(null);
      }
    }
  }, [refreshVocabularyState]);

  const handleAddWordsToSection = useCallback(async (wordIds: string[], sectionId: string) => {
    await addWordsToSection(wordIds, sectionId);
    const snap = await refreshVocabularyState();
    if (snap && isNativeApp()) {
      syncWordsWithNativeScheduler(snap.reminderPool).catch(() => {});
    }
  }, [refreshVocabularyState]);

  const handleRemoveWordsFromSection = useCallback(async (wordIds: string[], sectionId: string) => {
    await removeWordsFromSection(wordIds, sectionId);
    const snap = await refreshVocabularyState();
    if (snap && isNativeApp()) {
      syncWordsWithNativeScheduler(snap.reminderPool).catch(() => {});
      if (isRemindersActive() && snap.reminderPool.length === 0) {
        cancelAllNativeReminders().catch(() => {});
        persistRemindersActive(false);
        setRemindersActiveState(false);
        setNextReminderTimestamp(null);
      }
    }
  }, [refreshVocabularyState]);

  const handleManageWordSections = useCallback(async (wordId: string, sectionIds: string[]) => {
    await setWordSections(wordId, sectionIds);
    const snap = await refreshVocabularyState();
    if (snap && isNativeApp()) {
      syncWordsWithNativeScheduler(snap.reminderPool).catch(() => {});
      if (isRemindersActive() && snap.reminderPool.length === 0) {
        cancelAllNativeReminders().catch(() => {});
        persistRemindersActive(false);
        setRemindersActiveState(false);
        setNextReminderTimestamp(null);
      }
    }
  }, [refreshVocabularyState]);

  const handleUpdateReminderSections = useCallback(async (sectionIds: string[]) => {
    setReminderSelectedSectionIds(sectionIds);
    const snap = await refreshVocabularyState(sectionIds);
    if (!snap) return;
    setReminderSelectedSectionIds(snap.selectedReminderSectionIds);
    if (isNativeApp()) {
      await syncWordsWithNativeScheduler(snap.reminderPool, { immediate: true });
      if (isRemindersActive() && snap.reminderPool.length === 0) {
        await cancelAllNativeReminders();
        persistRemindersActive(false);
        setRemindersActiveState(false);
        setNextReminderTimestamp(null);
      }
    }
  }, [refreshVocabularyState]);

  const handleToggleStrictMode = useCallback(async (enabled: boolean) => {
    setStrictMode(enabled);
    await setStrictModeEnabled(enabled);
  }, []);

  const handleAnswerSubmittedInPracticeAll = useCallback((isCorrect: boolean) => {
    setQuizModalState((prev) => {
      if (!prev || !prev.practiceAll) return prev;
      const pa = prev.practiceAll;
      const currentWord = pa.words[pa.currentIndex];
      const filtered = pa.answers.filter((a) => a.wordId !== currentWord.id);
      return {
        ...prev,
        practiceAll: {
          ...pa,
          answers: [...filtered, { wordId: currentWord.id, correct: isCorrect }],
        },
      };
    });
  }, []);

  const handleNextWordInPracticeAll = useCallback(() => {
    setQuizModalState((prev) => {
      if (!prev || !prev.practiceAll) return prev;
      const pa = prev.practiceAll;
      const nextIndex = pa.currentIndex + 1;
      if (nextIndex < pa.words.length) {
        const nextWord = pa.words[nextIndex];
        const freshSession = generateFreshQuizSession(nextWord, wordsRef.current);
        return {
          quiz: freshSession,
          practiceAll: {
            ...pa,
            currentIndex: nextIndex,
          },
        };
      }
      return {
        ...prev,
        practiceAll: {
          ...pa,
          isCompleted: true,
        },
      };
    });
  }, []);

  const handlePracticeAgainAll = useCallback(() => {
    if (wordsRef.current.length === 0) return;
    const shuffled = shuffleArray(wordsRef.current);
    const firstQuiz = generateFreshQuizSession(shuffled[0], wordsRef.current);
    setQuizModalState({
      quiz: firstQuiz,
      practiceAll: {
        words: shuffled,
        currentIndex: 0,
        answers: [],
        isCompleted: false,
      },
    });
  }, []);

  const handleCloseQuiz = useCallback(() => {
    setQuizModalState(null);
  }, []);

  // ─── Flashcard Handlers ───
  const handleFlashcardRemember = useCallback(async () => {
    if (activeFlashcard) {
      removePendingNotificationByWordId(activeFlashcard.id);
      refreshPendingQueue();
    }
  }, [activeFlashcard, refreshPendingQueue]);

  const handleFlashcardNext = useCallback(async () => {
    if (activeFlashcard) {
      removePendingNotificationByWordId(activeFlashcard.id);
    }
    let nextWord: VocabularyWord | null = null;
    while (!nextWord) {
      const nextItem = dequeuePendingNotification();
      if (!nextItem) break;
      const found = await getWordById(nextItem.wordId);
      if (found) {
        nextWord = found;
        break;
      }
    }
    refreshPendingQueue();
    setActiveFlashcard(nextWord);
  }, [activeFlashcard, refreshPendingQueue]);

  const handleFlashcardClose = useCallback(() => {
    if (activeFlashcard) {
      removePendingNotificationByWordId(activeFlashcard.id);
      refreshPendingQueue();
    }
    setActiveFlashcard(null);
  }, [activeFlashcard, refreshPendingQueue]);

  // ─── Story Generator Handlers ───
  const handleCreateStory = useCallback(async () => {
    if (wordsRef.current.length < 2) {
      alert('Save at least 2 words to generate a story.');
      return;
    }

    const activeCooldown = getStoryCooldownSeconds();
    if (activeCooldown > 0) {
      alert(`Story cooldown active. Please wait ${activeCooldown} seconds.`);
      return;
    }

    setIsGeneratingStory(true);
    setStoryError(null);
    setStoryResult(null);
    setStoryProgressPercent(0);
    setStoryProgressStatus('Preparing your vocabulary...');

    const wordPayload = wordsRef.current.map((w) => ({ 
      word: w.word, 
      meaning: w.meaning,
      hindiMeaning: w.hindiMeaning 
    }));
    try {
      const result = await generateStoryFromAIStream(wordPayload, (percent, status) => {
        setStoryProgressPercent(percent);
        setStoryProgressStatus(status);
      });
      setStoryResult(result);
      setStoryProgressPercent(100);
      setStoryProgressStatus('Story ready!');

      // Set 5-minute cooldown (300 seconds) in leaf store + localStorage
      startStoryCooldown(300);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate story. Please try again.';
      setStoryError(msg);
    } finally {
      setIsGeneratingStory(false);
    }
  }, []);

  const handleCloseStory = useCallback(() => {
    setStoryResult(null);
    setStoryError(null);
    setIsGeneratingStory(false);
  }, []);

  // ─── Smart Notification Queue Handlers ───
  const handleNextPendingNotification = useCallback(async () => {
    const nextItem = dequeuePendingNotification();
    refreshPendingQueue();
    if (nextItem) {
      const found = await getWordById(nextItem.wordId);
      if (found) {
        openQuizForWord(found);
        return;
      }
    }
    setQuizModalState(null);
  }, [openQuizForWord, refreshPendingQueue]);

  // Check URL params for ?quiz=<id> (from notifications) — opens flashcard
  const checkUrlForQuiz = useCallback(async () => {
    const params = new URLSearchParams(window.location.search);
    const quizId = params.get('quiz');
    if (quizId) {
      removePendingNotificationByWordId(quizId);
      refreshPendingQueue();
      const found = await getWordById(quizId);
      if (found) {
        openFlashcardForWord(found);
      }
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, [openFlashcardForWord, refreshPendingQueue]);

  // ─── Initialization (Single IDB Snapshot + Post-Paint Idle Deferral) ───
  useEffect(() => {
    let cancelIdleWork: (() => void) | null = null;
    let isDisposed = false;

    const initializeStorage = async () => {
      // 1. Only run legacy localStorage migration if legacy keys actually exist
      const hasLegacyKeys =
        typeof localStorage !== 'undefined' &&
        LEGACY_LOCAL_STORAGE_KEYS.some((k) => localStorage.getItem(k) !== null);
      if (hasLegacyKeys) {
        try {
          await migrateFromLocalStorageIfPresent();
        } catch (err) {
          console.warn('LocalStorage migration note:', err);
        }
      }

      // 2. Single Promise.all snapshot reading words, sections, and memberships once
      let snap = await getVocabularySnapshot();
      if (snap.needsStarterSeed) {
        try {
          await seedInitialWordIfEmpty();
          snap = await getVocabularySnapshot();
        } catch (err) {
          console.warn('Starter word seed note:', err);
        }
      }

      if (isDisposed) return;

      lastDataRefreshAtRef.current = Date.now();
      initializedRef.current = true;
      setIsInitialized(true);
      applyVocabularySnapshot(snap);
      setStorageStatus({
        state: 'saved',
        message: `${snap.words.length} word${snap.words.length === 1 ? '' : 's'} stored locally`,
        lastSavedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });

      // Check URL query param / native launch intent without stalling first render
      void checkUrlForQuiz();
      checkLaunchIntent().then((launch) => {
        if (!isDisposed && launch?.openMorningNote) {
          setShowMorningNote(true);
        }
      });

      // 3. Defer non-critical background checks, native sync, and idle screen preloading until after first paint
      cancelIdleWork = scheduleAfterFirstPaint(() => {
        if (isDisposed) return;

        preloadPracticeScreens();

        checkBackendStatus((status) => {
          if (status.state === 'checking') return;
          if (!isDisposed) {
            setBackendStatus((prev) =>
              prev &&
              prev.state === status.state &&
              prev.reachable === status.reachable &&
              prev.configured === status.configured
                ? prev
                : status
            );
          }
        });
        checkStoryCooldown()
          .then((serverCooldown) => {
            if (!isDisposed && serverCooldown > 0) {
              syncServerStoryCooldown(serverCooldown);
            }
          })
          .catch(() => {});

        requestPersistentStorage()
          .then((persistentGranted) => {
            if (!isDisposed && persistentGranted) {
              setIsPersistent((prev) => (prev === persistentGranted ? prev : persistentGranted));
            }
          })
          .catch(() => {});

        checkNotificationPermissionAsync()
          .then((perm) => {
            if (!isDisposed) {
              setPermission((prev) => (prev === perm ? prev : perm));
            }
          })
          .catch(() => {});

        if (isNativeApp()) {
          void (async () => {
            await ensureNotificationChannel();
            try {
              const [nativeStatus, nativeStrict] = await Promise.all([
                getNativeReminderStatus(),
                syncStrictModeFromNative(),
              ]);
              if (isDisposed) return;

              if (typeof nativeStrict === 'boolean' && nativeStrict !== strictModeRef.current) {
                setStrictMode(nativeStrict);
              }

              if (nativeStatus) {
                if (nativeStatus.active) {
                  persistRemindersActive(true);
                  if (!remindersActiveRef.current) {
                    setRemindersActiveState(true);
                  }
                  if (nativeStatus.intervalMinutes && nativeStatus.intervalMinutes !== reminderIntervalRef.current) {
                    setReminderInterval(nativeStatus.intervalMinutes);
                    setSavedReminderInterval(nativeStatus.intervalMinutes);
                  }
                  if (nativeStatus.nextTrigger && nativeStatus.nextTrigger > Date.now()) {
                    setNextReminderTimestamp(nativeStatus.nextTrigger);
                  }
                } else {
                  persistRemindersActive(false);
                  if (remindersActiveRef.current) {
                    setRemindersActiveState(false);
                  }
                  setNextReminderTimestamp(null);
                }
              }
            } catch (e) {
              console.warn('[Voco] Native status check note:', e);
            }

            // Skip if reminder pool matches last synced signature
            syncWordsWithNativeScheduler(snap.reminderPool).catch(() => {});
          })();
        }
      });
    };

    initializeStorage();

    // Setup native notification click listener — opens Flashcard, not direct quiz
    setupNotificationListeners(async (wordId) => {
      removePendingNotificationByWordId(wordId);
      refreshPendingQueue();
      const found = await getWordById(wordId);
      if (found) {
        openFlashcardForWord(found);
      }
    });

    // Setup native Morning Note listener (when app is already running / backgrounded)
    setupMorningNoteListener(() => {
      setShowMorningNote(true);
    });

    // Online/offline listeners
    const handleOnline = () => {
      setIsOnline(true);
      setErrorMessage((prev) => (prev === 'No internet connection. Please check your network.' ? null : prev));
      setRefreshError((prev) => (prev?.message === 'No internet connection. Please check your network.' ? null : prev));
      checkBackendStatus(setBackendStatus);
    };
    const handleOffline = () => {
      setIsOnline(false);
      setBackendStatus({
        configured: false,
        model: 'unknown',
        message: 'No internet connection. Please check your network.',
        reachable: false,
        state: 'unavailable',
      });
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // Listen for custom quiz open events — also open flashcard
    const handleOpenQuizEvent = async (e: Event) => {
      const customEvent = e as CustomEvent<{ wordId: string }>;
      if (customEvent.detail?.wordId) {
        const found = await getWordById(customEvent.detail.wordId);
        if (found) {
          openFlashcardForWord(found);
        }
      }
    };
    window.addEventListener('open-vocabulary-quiz', handleOpenQuizEvent);

    // Throttled resume sync (10s cooldown) + flush pending native word sync when backgrounding
    const maybeResumeRefresh = (forceExternal = false) => {
      refreshPendingQueue();
      if (!initializedRef.current) return;
      if (!forceExternal && document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (!forceExternal && now - lastDataRefreshAtRef.current < RESUME_SYNC_COOLDOWN_MS) {
        return;
      }
      void refreshVocabularyState();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void flushNativeWordSync();
        return;
      }
      if (document.visibilityState === 'visible') {
        maybeResumeRefresh(false);
      }
    };

    const handleFocusSync = () => {
      if (document.visibilityState === 'visible') {
        maybeResumeRefresh(false);
      }
    };

    const handleStorageSync = (e: StorageEvent) => {
      refreshPendingQueue();
      if (!e.key || e.key === 'voco_reminder_section_ids') {
        maybeResumeRefresh(true);
      }
    };

    const handlePageHide = () => {
      void flushNativeWordSync();
    };

    let syncChannel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        syncChannel = new BroadcastChannel('voco_vocab_sync');
        syncChannel.onmessage = () => {
          maybeResumeRefresh(true);
        };
      }
    } catch {}
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('storage', handleStorageSync);
    window.addEventListener('focus', handleFocusSync);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      isDisposed = true;
      cancelIdleWork?.();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('open-vocabulary-quiz', handleOpenQuizEvent);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('storage', handleStorageSync);
      window.removeEventListener('focus', handleFocusSync);
      window.removeEventListener('pagehide', handlePageHide);
      if (syncChannel) syncChannel.close();
    };
  }, [
    applyVocabularySnapshot,
    refreshVocabularyState,
    refreshPendingQueue,
    checkUrlForQuiz,
    openFlashcardForWord,
  ]);

  // Keep open Flashcard Practice session synchronized with edits/deletes across tabs
  useEffect(() => {
    setFlashcardPracticeSession((prev) => {
      if (!prev) return null;
      const livePool =
        prev.sectionId !== ALL_WORDS_SECTION_ID
          ? words.filter((w) => (wordSectionMap[w.id] || []).includes(prev.sectionId))
          : words;
      return {
        ...prev,
        sourceWords: livePool,
      };
    });
  }, [words, wordSectionMap]);

  // ─── Mobile Viewport Lock (Prevent window-level scroll offsets on soft keyboard show/hide) ───
  useEffect(() => {
    const resetScroll = () => {
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
    };
    window.addEventListener('scroll', resetScroll, { passive: true });
    window.addEventListener('blur', resetScroll, true);
    window.addEventListener('resize', resetScroll);
    return () => {
      window.removeEventListener('scroll', resetScroll);
      window.removeEventListener('blur', resetScroll, true);
      window.removeEventListener('resize', resetScroll);
    };
  }, []);

  // ─── Background Web Reminder Dispatcher (No 1Hz App React state updates) ───
  useEffect(() => {
    if (!remindersActive) {
      return;
    }

    const intervalMs = reminderInterval * 60 * 1000;
    let target = getNextReminderTimestamp();
    const now = Date.now();

    if (!target || target <= now) {
      target = now + intervalMs;
      setNextReminderTimestamp(target);
    }

    // Native Android runs reminders via AlarmManager; web fallback schedules a non-polling timeout
    if (isNativeApp()) {
      return;
    }

    let timerId: ReturnType<typeof setTimeout> | null = null;
    const scheduleNextWebCheck = () => {
      const currentTarget = getNextReminderTimestamp() || (Date.now() + intervalMs);
      const waitMs = Math.max(500, currentTarget - Date.now());
      timerId = setTimeout(() => {
        const latestTarget = getNextReminderTimestamp() || 0;
        if (Date.now() >= latestTarget) {
          setNextReminderTimestamp(Date.now() + intervalMs);
          const nextWord = pickNextReminderWord(wordsRef.current);
          if (nextWord) {
            dispatchWordNotification(nextWord, (w) => openQuizForWord(w));
          }
        }
        scheduleNextWebCheck();
      }, waitMs);
    };

    scheduleNextWebCheck();
    return () => {
      if (timerId) clearTimeout(timerId);
    };
  }, [remindersActive, reminderInterval, openQuizForWord]);

  // ─── Actions & Handlers ───

  const triggerSuccessMessage = () => {
    setSuccessMessage(true);
    setTimeout(() => {
      setSuccessMessage(false);
    }, 3000);
  };

  const handleChangeInterval = async (newMinutes: number) => {
    const clamped = Math.max(1, Math.floor(newMinutes));
    setReminderInterval(clamped);
    setSavedReminderInterval(clamped);

    if (remindersActive) {
      const newTarget = Date.now() + clamped * 60 * 1000;
      setNextReminderTimestamp(newTarget);

      if (isNativeApp()) {
        const activePool = reminderPool.length > 0 ? reminderPool : wordsRef.current;
        if (activePool.length > 0) {
          await scheduleNativeReminders(activePool, clamped);
        }
      }
    }
  };

  const handleAddWord = async (inputWord: string, targetSectionIds?: string[] | string) => {
    setIsLoading(true);
    setErrorMessage(null);
    setLastFailedWord(null);

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOnline(false);
      setErrorMessage('No internet connection. Please check your network.');
      setLastFailedWord(inputWord);
      setIsLoading(false);
      return;
    }

    try {
      const generated = await generateVocabularyFromAI(inputWord);
      const saved = await saveWord(generated);
      const sectionIdsToAttach = (
        Array.isArray(targetSectionIds)
          ? targetSectionIds
          : targetSectionIds
            ? [targetSectionIds]
            : []
      ).filter((id) => id && id !== ALL_WORDS_SECTION_ID);
      for (const secId of sectionIdsToAttach) {
        await addWordsToSection([saved.id], secId);
      }
      const snap = await refreshVocabularyState();
      const updatedList = snap?.words ?? wordsRef.current;

      if (isNativeApp()) {
        const poolToSync = snap?.reminderPool ?? updatedList;
        if (poolToSync.length > 0) {
          syncWordsWithNativeScheduler(poolToSync).catch(() => {});
        }
      }

      setStorageStatus({
        state: 'saved',
        message: `"${saved.word}" saved locally`,
        lastSavedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });

      setHighlightedWordId(saved.id);
      triggerSuccessMessage();
    } catch (err) {
      if (isNetworkOrOfflineError(err)) {
        setIsOnline(false);
        setErrorMessage('No internet connection. Please check your network.');
      } else {
        const msg = err instanceof Error ? err.message : 'Failed to add word.';
        setErrorMessage(msg);
      }
      setLastFailedWord(inputWord);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRetry = () => {
    if (lastFailedWord) {
      handleAddWord(lastFailedWord);
    }
  };

  const handleAddManualWord = async (
    inputWord: string,
    meaning: string,
    example?: string,
    hindiMeaning?: string,
    hindiExample?: string,
    targetSectionIds?: string[] | string
  ) => {
    setIsLoading(true);
    setErrorMessage(null);
    setLastFailedWord(null);

    try {
      const saved = await saveManualWord({
        word: inputWord,
        meaning,
        example,
        hindiMeaning,
        hindiExample,
      });
      const sectionIdsToAttach = (
        Array.isArray(targetSectionIds)
          ? targetSectionIds
          : targetSectionIds
            ? [targetSectionIds]
            : []
      ).filter((id) => id && id !== ALL_WORDS_SECTION_ID);
      for (const secId of sectionIdsToAttach) {
        await addWordsToSection([saved.id], secId);
      }
      const snap = await refreshVocabularyState();
      const updatedList = snap?.words ?? wordsRef.current;

      if (isNativeApp()) {
        const poolToSync = snap?.reminderPool ?? updatedList;
        if (poolToSync.length > 0) {
          syncWordsWithNativeScheduler(poolToSync).catch(() => {});
        }
      }

      setStorageStatus({
        state: 'saved',
        message: `"${saved.word}" saved locally`,
        lastSavedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });

      setHighlightedWordId(saved.id);
      triggerSuccessMessage();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save word.';
      setErrorMessage(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRefreshWord = async (wordToRefresh: VocabularyWord) => {
    setRefreshingWordId(wordToRefresh.id);
    setRefreshError(null);

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOnline(false);
      setRefreshError({
        wordId: wordToRefresh.id,
        message: 'No internet connection. Please check your network.',
      });
      setRefreshingWordId(null);
      return;
    }

    try {
      const refreshed = await refreshVocabularyFromAI(
        wordToRefresh.word,
        wordToRefresh.meaning,
        wordToRefresh.example
      );

      const updatedWord: VocabularyWord = {
        ...wordToRefresh,
        meaning: refreshed.meaning,
        example: refreshed.example,
        options: refreshed.options,
        correctIndex: refreshed.correctIndex,
        hindiMeaning: refreshed.hindiMeaning ?? wordToRefresh.hindiMeaning,
        hindiExample: refreshed.hindiExample ?? wordToRefresh.hindiExample,
      };

      await updateWord(updatedWord);
      const snap = await refreshVocabularyState();
      if (isNativeApp() && snap && snap.reminderPool.length > 0) {
        syncWordsWithNativeScheduler(snap.reminderPool).catch(() => {});
      }
    } catch (err) {
      if (isNetworkOrOfflineError(err)) {
        setIsOnline(false);
        setRefreshError({
          wordId: wordToRefresh.id,
          message: 'No internet connection. Please check your network.',
        });
      } else {
        const msg = err instanceof Error ? err.message : 'Failed to refresh explanation.';
        setRefreshError({ wordId: wordToRefresh.id, message: msg });
      }
    } finally {
      setRefreshingWordId(null);
    }
  };

  const handleClearRefreshError = (wordId: string) => {
    if (refreshError?.wordId === wordId) {
      setRefreshError(null);
    }
  };

  const handleUpdateWord = async (updated: VocabularyWord) => {
    try {
      await updateWord(updated);
      const snap = await refreshVocabularyState();
      notifyVocabSync();
      if (isNativeApp() && snap && snap.reminderPool.length > 0) {
        syncWordsWithNativeScheduler(snap.reminderPool).catch(() => {});
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Update failed';
      throw new Error(msg);
    }
  };

  const handleDeleteWord = async (id: string, wordSpelling: string) => {
    try {
      await deleteWord(id);
      const snap = await refreshVocabularyState();
      const remainingWords = snap?.words ?? [];
      notifyVocabSync();

      setStorageStatus({
        state: 'saved',
        message: `"${wordSpelling}" deleted`,
        lastSavedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });

      if (isNativeApp()) {
        const activePool = snap?.reminderPool ?? remainingWords;
        syncWordsWithNativeScheduler(activePool).catch(() => {});
        if (isRemindersActive() && activePool.length === 0) {
          cancelAllNativeReminders().catch(() => {});
          persistRemindersActive(false);
          setRemindersActiveState(false);
          setNextReminderTimestamp(null);
        }
      }

      if (quizModalState?.quiz.wordId === id) {
        setQuizModalState(null);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Delete failed';
      alert(`Could not delete word: ${msg}`);
    }
  };

  const handleDeleteBatch = async (ids: string[]) => {
    try {
      await deleteWords(ids);
      const snap = await refreshVocabularyState();
      const remainingWords = snap?.words ?? [];
      notifyVocabSync();

      setStorageStatus({
        state: 'saved',
        message: `${ids.length} word${ids.length === 1 ? '' : 's'} deleted`,
        lastSavedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });

      if (isNativeApp()) {
        const activePool = snap?.reminderPool ?? remainingWords;
        syncWordsWithNativeScheduler(activePool).catch(() => {});
        if (isRemindersActive() && activePool.length === 0) {
          cancelAllNativeReminders().catch(() => {});
          persistRemindersActive(false);
          setRemindersActiveState(false);
          setNextReminderTimestamp(null);
        }
      }

      if (quizModalState && ids.includes(quizModalState.quiz.wordId)) {
        setQuizModalState(null);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Delete failed';
      alert(`Could not delete words: ${msg}`);
    }
  };

  const handleBackupStatusChange = (message: string, isError = false) => {
    setStorageStatus({
      state: isError ? 'error' : 'saved',
      message,
      lastSavedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    });
  };

  const startRemindersWithPool = async (activePool: VocabularyWord[]): Promise<boolean> => {
    if (activePool.length === 0) {
      alert('Select at least one section with words before starting reminders.');
      return false;
    }

    const granted = await requestNotificationPermission();
    const currentPerm = await checkNotificationPermissionAsync();
    setPermission(currentPerm);

    if (granted) {
      if (isNativeApp()) {
        try {
          const exactStatus = await checkExactAlarmPermission();
          if (exactStatus === 'prompt') {
            const wantsToEnable = confirm(
              'For reminders to arrive at exact minute intervals in the background, Android requires the "Alarms & reminders" permission.\n\nOpen Settings to enable it?'
            );
            if (wantsToEnable) {
              await openExactAlarmSettings();
            }
          }
        } catch (e) {
          console.warn('[Voco] Exact alarm check note:', e);
        }

        const started = await scheduleNativeReminders(activePool, reminderInterval);
        if (!started) {
          return false;
        }
      }

      persistRemindersActive(true);
      setRemindersActiveState(true);

      const target = getNextReminderTimestamp() || (Date.now() + reminderInterval * 60 * 1000);
      setNextReminderTimestamp(target);
      return true;
    }

    if (isNativeApp()) {
      alert(
        'Notification permission was not granted. Please allow notifications in Android Settings > Apps > Voco > Notifications.'
      );
    } else {
      alert('Notification permission was not granted. Please allow notifications in your browser.');
    }
    return false;
  };

  const handleStartReminders = async () => {
    if (isStartingRemindersRef.current) return;
    isStartingRemindersRef.current = true;
    try {
      const activePool = await getReminderWordPool();
      await startRemindersWithPool(activePool);
    } finally {
      isStartingRemindersRef.current = false;
    }
  };

  const handleConfirmReminderSectionsSheet = async (chosenSectionIds: string[]) => {
    if (isStartingRemindersRef.current) return;
    isStartingRemindersRef.current = true;
    try {
      const currentMode = reminderSheetMode;
      setReminderSelectedSectionIds(chosenSectionIds);
      const snap = await refreshVocabularyState(chosenSectionIds);
      if (!snap) return;
      const pool = snap.reminderPool;

      if (pool.length === 0) {
        alert('Select at least one section with words first.');
        return;
      }

      if (isNativeApp()) {
        await syncWordsWithNativeScheduler(pool, { immediate: true });
      }

      if (currentMode === 'start') {
        await startRemindersWithPool(pool);
      }
    } finally {
      isStartingRemindersRef.current = false;
    }
  };

  const handleStopReminders = async () => {
    persistRemindersActive(false);
    setRemindersActiveState(false);
    setNextReminderTimestamp(null);

    if (isNativeApp()) {
      await cancelAllNativeReminders();
    }
  };

  const handleTestNotification = async () => {
    const granted = await requestNotificationPermission();
    const currentPerm = await checkNotificationPermissionAsync();
    setPermission(currentPerm);

    if (!granted) {
      alert('Please enable notifications to receive practice reminders.');
      return;
    }

    const activePool = hasSavedReminderSectionChoice()
      ? await getReminderWordPool()
      : wordsRef.current;

    const nextWord = pickNextReminderWord(activePool);
    if (!nextWord) {
      alert('The selected reminder sections currently have 0 words. Add words or change sections.');
      return;
    }

    if (isNativeApp()) {
      const testRes = await scheduleTestNotificationWithStatus(nextWord);
      if (!testRes.sent) {
        if (testRes.paused) {
          alert(testRes.message || 'Paused due to unsolved backlog. Solve some words first.');
        } else {
          alert('Could not deliver test notification. Check notification permissions.');
        }
      }
    } else {
      const sent = await dispatchWordNotification(nextWord, (w) => openFlashcardForWord(w), true);
      if (!sent) {
        alert('Could not deliver test notification. Check browser permissions.');
      }
    }
  };

  const handleRequestPermission = async () => {
    const granted = await requestNotificationPermission();
    const current = await checkNotificationPermissionAsync();
    setPermission(current);
    if (!granted && isNativeApp()) {
      await openExactAlarmSettings();
    }
  };

  const handleToggleTheme = () => {
    const next = toggleTheme();
    setTheme(next);
  };

  const handleSelectTheme = useCallback((themeId: ThemeId) => {
    setGlobalTheme(themeId);
    setTheme(themeId);
  }, []);

  const handleSelectStyle = useCallback((styleId: StyleId) => {
    setGlobalStyle(styleId);
    setAppStyle(styleId);
  }, []);

  const handleCheckBackendStatus = useCallback(async () => {
    await checkBackendStatus(setBackendStatus);
  }, []);

  const syncNativeReminderStatus = useCallback(async () => {
    if (!isNativeApp()) return;
    try {
      const [nativeStatus, nativeStrict] = await Promise.all([
        getNativeReminderStatus(),
        syncStrictModeFromNative(),
      ]);
      if (typeof nativeStrict === 'boolean' && nativeStrict !== strictModeRef.current) {
        setStrictMode(nativeStrict);
      }
      if (nativeStatus) {
        if (nativeStatus.active) {
          persistRemindersActive(true);
          if (!remindersActiveRef.current) {
            setRemindersActiveState(true);
          }
          if (nativeStatus.intervalMinutes && nativeStatus.intervalMinutes !== reminderIntervalRef.current) {
            setReminderInterval(nativeStatus.intervalMinutes);
            setSavedReminderInterval(nativeStatus.intervalMinutes);
          }
          if (nativeStatus.nextTrigger && nativeStatus.nextTrigger > Date.now()) {
            setNextReminderTimestamp(nativeStatus.nextTrigger);
          }
        } else {
          persistRemindersActive(false);
          if (remindersActiveRef.current) {
            setRemindersActiveState(false);
          }
          setNextReminderTimestamp(null);
        }
      }
    } catch (e) {
      console.warn('[Voco] Native status check note:', e);
    }
  }, []);

  const refreshAllForTab = useCallback(
    async (tab: TabId): Promise<PullToRefreshOutcome | void> => {
      const nowOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
      setIsOnline(nowOnline);

      const savedScrollTop = tab === 'saved' ? (savedPanelRef.current?.scrollTop ?? 0) : 0;

      const [snap] = await Promise.all([
        refreshVocabularyState(),
        syncNativeReminderStatus(),
        checkNotificationPermissionAsync()
          .then((perm) => setPermission((prev) => (prev === perm ? prev : perm)))
          .catch(() => {}),
      ]);

      if (snap && isNativeApp()) {
        // Skips native bridge automatically when reminder pool hash matches last sync
        syncWordsWithNativeScheduler(snap.reminderPool).catch(() => {});
      }

      if (tab === 'saved' && savedPanelRef.current && savedPanelRef.current.scrollTop !== savedScrollTop) {
        savedPanelRef.current.scrollTop = savedScrollTop;
      }

      if (tab === 'settings') {
        setSettingsRefreshNonce((n) => n + 1);
      }

      if (!nowOnline) {
        setBackendStatus({
          configured: false,
          model: 'unknown',
          message: 'No internet connection. Please check your network.',
          reachable: false,
          state: 'unavailable',
          lastCheckedAt: Date.now(),
        });
        return {
          notice: 'Server unreachable, local data refreshed',
          tone: 'warning',
        };
      }

      const status = await checkBackendStatus(setBackendStatus, {
        singleAttempt: true,
        timeoutMs: tab === 'saved' ? 4000 : 11000,
      });

      if (!status.reachable && status.state !== 'waking') {
        return {
          notice: 'Server unreachable, local data refreshed',
          tone: 'warning',
        };
      }
    },
    [refreshVocabularyState, syncNativeReminderStatus]
  );

  // ─── Swipe Navigation ───
  // Keep active tab index in a ref for touch handlers (avoids stale closures)
  const activeTabIndexRef = useRef<number>(TABS.indexOf('add'));
  const slideViewportRef = useRef<HTMLDivElement>(null);
  const addPanelRef = useRef<HTMLDivElement>(null);
  const savedPanelRef = useRef<HTMLDivElement>(null);
  const settingsPanelRef = useRef<HTMLDivElement>(null);
  const isPullActiveRef = useRef<boolean>(false);
  const isProgrammaticAnimatingRef = useRef<boolean>(false);
  const animCleanupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const animTransitionHandlerRef = useRef<((e: TransitionEvent) => void) | null>(null);

  // Sync ref when state changes (snap only if changed externally without navigateToTab)
  useEffect(() => {
    activeTabIndexRef.current = TABS.indexOf(activeTab);
    if (isProgrammaticAnimatingRef.current) {
      return;
    }
    const vp = slideViewportRef.current;
    if (!vp) return;
    vp.classList.remove('is-animating');
    vp.style.transform = `translateX(-${activeTabIndexRef.current * (100 / 3)}%)`;
  }, [activeTab]);

  const swipeState = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    active: boolean;
    directionLocked: boolean;
    isHorizontal: boolean;
  }>({
    startX: 0,
    startY: 0,
    startTime: 0,
    active: false,
    directionLocked: false,
    isHorizontal: false,
  });

  const navigateToTab = useCallback((index: number, animate = true) => {
    const clamped = Math.max(0, Math.min(TABS.length - 1, index));
    const vp = slideViewportRef.current;
    if (vp) {
      if (animCleanupTimerRef.current) {
        clearTimeout(animCleanupTimerRef.current);
        animCleanupTimerRef.current = null;
      }
      if (animTransitionHandlerRef.current) {
        vp.removeEventListener('transitionend', animTransitionHandlerRef.current);
        animTransitionHandlerRef.current = null;
      }

      const targetTransform = `translateX(-${clamped * (100 / 3)}%)`;
      const needsMove = vp.style.transform !== targetTransform;

      if (animate && needsMove) {
        isProgrammaticAnimatingRef.current = true;
        vp.classList.add('is-animating');

        const finishAnim = () => {
          isProgrammaticAnimatingRef.current = false;
          vp.classList.remove('is-animating');
          if (animCleanupTimerRef.current) {
            clearTimeout(animCleanupTimerRef.current);
            animCleanupTimerRef.current = null;
          }
          if (animTransitionHandlerRef.current) {
            vp.removeEventListener('transitionend', animTransitionHandlerRef.current);
            animTransitionHandlerRef.current = null;
          }
        };

        const onEnd = (e: TransitionEvent) => {
          if (e.target === vp && e.propertyName === 'transform') {
            finishAnim();
          }
        };
        animTransitionHandlerRef.current = onEnd;
        vp.addEventListener('transitionend', onEnd);
        animCleanupTimerRef.current = setTimeout(finishAnim, 300);
      } else {
        isProgrammaticAnimatingRef.current = false;
        vp.classList.remove('is-animating');
      }
      vp.style.transform = targetTransform;
    }
    activeTabIndexRef.current = clamped;
    setActiveTab(TABS[clamped]);
  }, []);

  const handleTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    // Only track single-finger touches
    if (e.touches.length > 1) {
      swipeState.current.active = false;
      return;
    }
    const target = e.target as HTMLElement | null;
    // Never intercept touches on interactive or scrollable elements
    if (target?.closest(
      'input, textarea, select, button, [role="dialog"], [role="slider"], .no-swipe, a'
    )) {
      swipeState.current.active = false;
      return;
    }
    swipeState.current = {
      startX: e.touches[0].clientX,
      startY: e.touches[0].clientY,
      startTime: Date.now(),
      active: true,
      directionLocked: false,
      isHorizontal: false,
    };
  }, []);

  const handleTouchMove = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    const s = swipeState.current;
    if (!s.active) return;

    if (isPullActiveRef.current) {
      s.active = false;
      return;
    }

    const dx = e.touches[0].clientX - s.startX;
    const dy = e.touches[0].clientY - s.startY;
    const adx = Math.abs(dx);
    const ady = Math.abs(dy);

    // Lock direction after 8px of movement to decide swipe vs scroll
    if (!s.directionLocked && (adx > 8 || ady > 8)) {
      s.directionLocked = true;
      const angleRad = Math.atan2(ady, adx);
      const angleDeg = (angleRad * 180) / Math.PI;
      s.isHorizontal = angleDeg < SWIPE_MAX_ANGLE_DEG;
    }

    if (!s.directionLocked || !s.isHorizontal) return;

    // Prevent vertical page scroll while tracking horizontal swipe
    e.preventDefault();

    // Drag the viewport with the finger (rubber-banded at edges)
    const vp = slideViewportRef.current;
    if (!vp) return;
    const currentIndex = activeTabIndexRef.current;
    const baseX = -(currentIndex * (100 / 3));
    // Convert pixel drag to percentage of total viewport (300% wide)
    const pct = (dx / window.innerWidth) * (100 / 3) * (100 / 100);
    const clampedPct = Math.max(
      -(((TABS.length - 1) * (100 / 3)) - baseX - (100 / 3)),
      Math.min(-(baseX - (100 / 3)), pct)
    );
    vp.classList.remove('is-animating');
    vp.style.transform = `translateX(${baseX + clampedPct}%)`;
  }, []);

  const handleTouchEnd = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    const s = swipeState.current;
    if (!s.active || !s.directionLocked || !s.isHorizontal) {
      swipeState.current.active = false;
      return;
    }
    swipeState.current.active = false;

    if (e.changedTouches.length === 0) return;
    const dx = e.changedTouches[0].clientX - s.startX;
    const dy = e.changedTouches[0].clientY - s.startY;
    const elapsed = Date.now() - s.startTime;
    const adx = Math.abs(dx);
    const ady = Math.abs(dy);

    // Confirm it's still mostly horizontal and within time limit
    if (adx < SWIPE_THRESHOLD_PX || ady > adx * Math.tan((SWIPE_MAX_ANGLE_DEG * Math.PI) / 180) || elapsed > SWIPE_MAX_MS) {
      // Snap back to current
      navigateToTab(activeTabIndexRef.current, true);
      return;
    }

    const currentIndex = activeTabIndexRef.current;
    if (dx < 0 && currentIndex < TABS.length - 1) {
      navigateToTab(currentIndex + 1);
    } else if (dx > 0 && currentIndex > 0) {
      navigateToTab(currentIndex - 1);
    } else {
      // Edge: snap back
      navigateToTab(currentIndex, true);
    }
  }, [navigateToTab]);

  const dailyScheduleForMorningNote = useMemo(
    () => (showMorningNote ? getDailyScheduleConfig() : null),
    [showMorningNote]
  );

  const hasActiveOverlay = Boolean(
    quizModalState ||
      activeFlashcard ||
      isGeneratingStory ||
      storyResult !== null ||
      storyError !== null ||
      practicePickerContext ||
      flashcardPracticeSession ||
      showMorningNote ||
      reminderSheetMode !== null
  );

  const handlePullActiveChange = useCallback((active: boolean) => {
    isPullActiveRef.current = active;
  }, []);

  const isPagerGestureBlocking = useCallback(() => {
    return (
      isProgrammaticAnimatingRef.current ||
      (swipeState.current.active && swipeState.current.directionLocked && swipeState.current.isHorizontal)
    );
  }, []);

  return (
    <div className="h-full h-[100dvh] bg-voco-page flex flex-col font-sans text-voco-primary safe-left safe-right transition-colors duration-300 overflow-hidden w-full relative">
      <Header
        isOnline={isOnline}
        backendStatus={backendStatus}
        savedWordsCount={words.length}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onCheckBackend={handleCheckBackendStatus}
      />

      {/* ── Swipe Viewport Outer Container ── */}
      <div
        className="flex-1 min-h-0 w-full overflow-hidden relative"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {/* 300%-wide sliding strip containing the 3 panels */}
        <div
          ref={slideViewportRef}
          className="slide-viewport h-full"
          style={{ transform: `translateX(-${TABS.indexOf(activeTab) * (100 / 3)}%)` }}
        >
          {/* ━━━ PANEL 1: ADD WORDS ━━━ */}
          <div ref={addPanelRef} className="slide-panel">
            <PullToRefresh
              tabId="add"
              scrollContainerRef={addPanelRef}
              onRefresh={() => refreshAllForTab('add')}
              enabled={isInitialized && activeTab === 'add' && !hasActiveOverlay}
              onPullActiveChange={handlePullActiveChange}
              isExternalGestureBlocking={isPagerGestureBlocking}
              contentClassName="max-w-2xl w-full mx-auto px-4 sm:px-6 pt-3 sm:pt-4 pb-6 sm:pb-8 space-y-3"
            >
              {/* Small Clean Success Message */}
              {successMessage && (
                <div className="px-3.5 py-2.5 bg-voco-success-soft border border-voco-success/30 rounded-control text-voco-success text-xs font-semibold flex items-center space-x-2 shadow-xs transition-opacity">
                  <CheckCircle2 className="w-4 h-4 text-voco-success shrink-0" />
                  <span>Word saved successfully!</span>
                </div>
              )}

              {/* Add Word Form */}
              <AddWordForm
                onAddWord={handleAddWord}
                onAddManualWord={handleAddManualWord}
                isLoading={isLoading}
                error={errorMessage}
                onRetry={handleRetry}
                lastFailedWord={lastFailedWord}
                backendStatus={backendStatus}
                onCheckBackend={handleCheckBackendStatus}
                sections={sections}
                sectionWordCounts={sectionWordCounts}
                totalWordsCount={words.length}
                defaultSectionId={activeSectionId}
                onCreateSection={handleCreateSection}
                onBulkWordsCommitted={handleBulkWordsCommitted}
              />

              {/* Practice Reminders */}
              <ReminderControls
                remindersActive={remindersActive}
                onStartReminders={() => setReminderSheetMode('start')}
                onChangeWords={() => setReminderSheetMode(remindersActive ? 'apply' : 'save')}
                onStopReminders={handleStopReminders}
                onTestNotification={handleTestNotification}
                words={words}
                reminderPoolCount={reminderPool.length}
                selectedSectionsSummary={formatReminderSectionsSummary(selectedReminderSectionIds, sections)}
                intervalMinutes={reminderInterval}
                onChangeInterval={handleChangeInterval}
              />
            </PullToRefresh>
          </div>

          {/* ━━━ PANEL 2: SAVED WORDS ━━━ */}
          <div ref={savedPanelRef} className="slide-panel">
            <PullToRefresh
              tabId="saved"
              scrollContainerRef={savedPanelRef}
              onRefresh={() => refreshAllForTab('saved')}
              enabled={isInitialized && activeTab === 'saved' && !hasActiveOverlay && !isSavedSelectionActive}
              onPullActiveChange={handlePullActiveChange}
              isExternalGestureBlocking={isPagerGestureBlocking}
              contentClassName="max-w-2xl w-full mx-auto px-4 sm:px-6 pt-3 sm:pt-4 pb-6 sm:pb-8"
            >
              <WordList
                words={words}
                onOpenQuiz={(word) => openQuizForWord(word)}
                onPracticeAll={handleStartPracticeAll}
                onCreateStory={handleCreateStory}
                onDeleteWord={handleDeleteWord}
                onDeleteBatch={handleDeleteBatch}
                onUpdateWord={handleUpdateWord}
                onRefreshWord={handleRefreshWord}
                refreshingWordId={refreshingWordId}
                refreshError={refreshError}
                onClearRefreshError={handleClearRefreshError}
                highlightedWordId={highlightedWordId}
                sections={sections}
                activeSectionId={activeSectionId}
                onSelectSection={setActiveSectionId}
                sectionWordCounts={sectionWordCounts}
                onCreateSection={async (name) => {
                  await handleCreateSection(name);
                }}
                onRenameSection={handleRenameSection}
                onDeleteSection={handleDeleteSection}
                onMergeSections={handleMergeSections}
                onUndoMerge={handleUndoMerge}
                onUndoDelete={handleUndoDelete}
                onAddWordsToSection={handleAddWordsToSection}
                onRemoveWordsFromSection={handleRemoveWordsFromSection}
                onManageWordSections={handleManageWordSections}
                wordSectionMap={wordSectionMap}
                onSelectionModeChange={setIsSavedSelectionActive}
              />
            </PullToRefresh>
          </div>

          {/* ━━━ PANEL 3: SETTINGS ━━━ */}
          <div ref={settingsPanelRef} className="slide-panel">
            <PullToRefresh
              tabId="settings"
              scrollContainerRef={settingsPanelRef}
              onRefresh={() => refreshAllForTab('settings')}
              enabled={isInitialized && activeTab === 'settings' && !hasActiveOverlay}
              onPullActiveChange={handlePullActiveChange}
              isExternalGestureBlocking={isPagerGestureBlocking}
              contentClassName="max-w-2xl w-full mx-auto px-4 sm:px-6 pt-3 sm:pt-4 pb-24 sm:pb-28"
            >
              <SettingsTab
                isActiveTab={activeTab === 'settings'}
                totalWords={words.length}
                onRefreshWords={handleBulkWordsCommitted}
                onStatusChange={handleBackupStatusChange}
                permission={permission}
                onRequestPermission={handleRequestPermission}
                isPersistent={isPersistent}
                isOnline={isOnline}
                backendStatus={backendStatus}
                onCheckBackend={handleCheckBackendStatus}
                storageStatus={storageStatus}
                reminderInterval={reminderInterval}
                onChangeInterval={handleChangeInterval}
                remindersActive={remindersActive}
                onStartReminders={handleStartReminders}
                onStopReminders={handleStopReminders}
                theme={theme}
                onSelectTheme={handleSelectTheme}
                onToggleTheme={handleToggleTheme}
                appStyle={appStyle}
                onSelectStyle={handleSelectStyle}
                sections={sections}
                sectionWordCounts={sectionWordCounts}
                activeSectionId={activeSectionId}
                onCreateSection={handleCreateSection}
                selectedReminderSectionIds={selectedReminderSectionIds}
                onUpdateReminderSections={handleUpdateReminderSections}
                onOpenReminderSectionsPicker={() =>
                  setReminderSheetMode(remindersActive ? 'apply' : 'save')
                }
                strictMode={strictMode}
                onToggleStrictMode={handleToggleStrictMode}
                reminderPoolCount={reminderPool.length}
                refreshNonce={settingsRefreshNonce}
              />
            </PullToRefresh>
          </div>
        </div>
      </div>

      {/* Quiz Modal Overlay (Lazy + Preloaded on Idle) */}
      {quizModalState && (
        <Suspense fallback={<LazyOverlayFallback />}>
          <QuizScreen
            quiz={quizModalState.quiz}
            onClose={handleCloseQuiz}
            onTryAgain={() => handleTryAgainQuiz(quizModalState.quiz.wordId)}
            practiceAll={
              quizModalState.practiceAll
                ? (() => {
                    const pa = quizModalState.practiceAll;
                    const correctCount = pa.answers.filter((a) => a.correct).length;
                    return {
                      currentIndex: pa.currentIndex,
                      totalWords: pa.words.length,
                      onNextWord: handleNextWordInPracticeAll,
                      onAnswerSubmitted: handleAnswerSubmittedInPracticeAll,
                      isCompleted: pa.isCompleted,
                      results: {
                        correctCount,
                        incorrectCount: pa.answers.length - correctCount,
                        total: pa.words.length,
                        score:
                          pa.words.length > 0
                            ? Math.round((correctCount / pa.words.length) * 100)
                            : 0,
                      },
                      onPracticeAgain: handlePracticeAgainAll,
                    };
                  })()
                : undefined
            }
            notificationQueue={
              !quizModalState.practiceAll && pendingNotificationQueue.length > 0
                ? {
                    remainingCount: pendingNotificationQueue.length,
                    onNext: handleNextPendingNotification,
                  }
                : undefined
            }
          />
        </Suspense>
      )}

      {/* Flashcard Notification Overlay (Lazy + Preloaded on Idle) */}
      {activeFlashcard && (
        <Suspense fallback={<LazyOverlayFallback />}>
          <FlashcardScreen
            word={activeFlashcard}
            allSavedWords={words}
            remainingCount={pendingNotificationQueue.filter((item) => item.wordId !== activeFlashcard.id).length}
            onRemember={handleFlashcardRemember}
            onNext={handleFlashcardNext}
            onClose={handleFlashcardClose}
          />
        </Suspense>
      )}

      {/* AI Story Modal (Lazy) */}
      {(isGeneratingStory || storyResult !== null || storyError !== null) && (
        <Suspense fallback={<LazyOverlayFallback />}>
          <StoryModal
            story={storyResult}
            isGenerating={isGeneratingStory}
            progressPercent={storyProgressPercent}
            progressStatus={storyProgressStatus}
            error={storyError}
            totalSavedWords={words.length}
            onRegenerate={handleCreateStory}
            onClose={handleCloseStory}
          />
        </Suspense>
      )}

      {/* Practice Mode Picker Sheet (Mounted only when open to avoid idle init commits) */}
      {practicePickerContext && (
        <PracticeModePickerSheet
          isOpen={true}
          sectionName={practicePickerContext.sectionName}
          wordCount={practicePickerContext.words.length}
          onClose={() => setPracticePickerContext(null)}
          onStart={handleConfirmPracticeMode}
        />
      )}

      {/* Interactive Flashcard Practice Session (Lazy + Preloaded on Idle) */}
      {flashcardPracticeSession && (
        <Suspense fallback={<LazyOverlayFallback />}>
          <PracticeFlashcardScreen
            sectionName={flashcardPracticeSession.sectionName}
            sourceWords={flashcardPracticeSession.sourceWords}
            initialQueue={flashcardPracticeSession.initialQueue}
            shuffleWords={flashcardPracticeSession.shuffle}
            onClose={() => setFlashcardPracticeSession(null)}
            onSwitchToQuiz={handleSwitchFlashcardsToQuiz}
          />
        </Suspense>
      )}

      {/* Morning Note Screen (Lazy — from Daily Schedule Start Notification) */}
      {showMorningNote && dailyScheduleForMorningNote && (
        <Suspense fallback={<LazyOverlayFallback />}>
          <MorningNoteScreen
            title={dailyScheduleForMorningNote.morningNoteTitle}
            text={dailyScheduleForMorningNote.morningNoteText}
            totalWords={words.length}
            endTime={dailyScheduleForMorningNote.endTime}
            intervalMinutes={reminderInterval}
            shuffleImages={Boolean(dailyScheduleForMorningNote.morningNoteShuffleImages)}
            onOpened={() => {
              markMorningNoteRead();
            }}
            onClose={() => setShowMorningNote(false)}
            onGoToSettings={() => {
              setShowMorningNote(false);
              navigateToTab(TABS.indexOf('settings'));
              window.history.pushState({ vocoSubPage: 'schedule' }, '');
              window.dispatchEvent(new PopStateEvent('popstate', { state: { vocoSubPage: 'schedule' } }));
            }}
          />
        </Suspense>
      )}

      {/* Shared Choose Words for Reminders Bottom Sheet */}
      <ReminderSectionsSheet
        isOpen={reminderSheetMode !== null}
        mode={reminderSheetMode ?? 'start'}
        onClose={() => setReminderSheetMode(null)}
        onConfirm={handleConfirmReminderSectionsSheet}
        allWords={words}
        sections={sections}
        sectionWordCounts={sectionWordCounts}
        wordSectionMap={wordSectionMap}
        savedSectionIds={selectedReminderSectionIds}
        intervalMinutes={reminderInterval}
      />

      {/* Fixed Bottom Navigation */}
      <BottomNav
        activeTab={activeTab}
        onTabChange={(tab) => navigateToTab(TABS.indexOf(tab))}
        savedWordsCount={words.length}
      />
    </div>
  );
}

export default App;
