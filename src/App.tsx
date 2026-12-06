import { useState, useEffect, useCallback, useRef } from 'react';
import type { VocabularyWord, BackendStatus, StorageStatus, ActiveQuizSession, WordSection } from './types';
import {
  getAllWords,
  saveWord,
  saveManualWord,
  updateWord,
  deleteWord,
  deleteWords,
  getWordById,
  seedInitialWordIfEmpty,
  requestPersistentStorage,
  migrateFromLocalStorageIfPresent,
  getAllSections,
  createSection,
  renameSection,
  deleteSection,
  mergeSections,
  undoMergeSections,
  undoDeleteSection,
  type MergeSectionResult,
  type DeleteSectionResult,
  getSectionWordCounts,
  addWordsToSection,
  removeWordsFromSection,
  setWordSections,
  getWordSectionMapping,
  getReminderSelectedSectionIds,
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
  setStrictModeEnabled,
  syncStrictModeFromNative,
  setupMorningNoteListener,
  checkLaunchIntent,
  markMorningNoteRead,
  getDailyScheduleConfig,
} from './services/notifications';
import { Header } from './components/Header';
import { AddWordForm } from './components/AddWordForm';
import { ReminderControls } from './components/ReminderControls';
import { WordList } from './components/WordList';
import { QuizScreen } from './components/QuizScreen';
import { BottomNav, type TabId } from './components/BottomNav';
import { SettingsTab } from './components/SettingsTab';
import { FlashcardScreen } from './components/FlashcardScreen';
import { StoryModal, type StoryResult } from './components/StoryModal';
import { MorningNoteScreen } from './components/MorningNoteScreen';
import { PracticeModePickerSheet } from './components/PracticeModePickerSheet';
import { PracticeFlashcardScreen } from './components/PracticeFlashcardScreen';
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
  sanitizeReminderSectionIds,
} from './services/reminderSelection';
import { initTheme, toggleTheme, setTheme as setGlobalTheme, type ThemeId } from './services/theme';
import { initStyle, setStyle as setGlobalStyle, type StyleId } from './services/style';
import { CheckCircle2 } from 'lucide-react';

const TABS: TabId[] = ['add', 'saved', 'settings'];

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
  const [theme, setTheme] = useState<ThemeId>(() => initTheme());
  const [appStyle, setAppStyle] = useState<StyleId>(() => initStyle());
  const [activeTab, setActiveTab] = useState<TabId>('add');
  const [successMessage, setSuccessMessage] = useState<boolean>(false);

  // ─── Vocabulary & Database State ───
  const [words, setWords] = useState<VocabularyWord[]>([]);
  const [activeQuizSession, setActiveQuizSession] = useState<ActiveQuizSession | null>(null);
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

  // ─── Practice All Words State ───
  const [practiceAllSession, setPracticeAllSession] = useState<{
    words: VocabularyWord[];
    currentIndex: number;
    answers: { wordId: string; correct: boolean }[];
    isCompleted: boolean;
  } | null>(null);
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
  const [storyCooldownSeconds, setStoryCooldownSeconds] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('voco_story_last_completed_timestamp');
      if (saved) {
        const lastTime = parseInt(saved, 10);
        const elapsedSec = Math.floor((Date.now() - lastTime) / 1000);
        if (elapsedSec < 300) {
          return 300 - elapsedSec;
        }
      }
    } catch {}
    return 0;
  });

  const refreshPendingQueue = useCallback(() => {
    setPendingNotificationQueue(getPendingNotificationQueue());
  }, []);

  // ─── Reminder & Notification State ───
  const [remindersActive, setRemindersActiveState] = useState<boolean>(isRemindersActive());
  const [reminderInterval, setReminderInterval] = useState<number>(getSavedReminderInterval());
  const [secondsRemaining, setSecondsRemaining] = useState<number | null>(null);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(
    getNotificationPermission()
  );

  // Keep a ref to words so the reminder interval closure always has the latest words
  const wordsRef = useRef<VocabularyWord[]>(words);
  wordsRef.current = words;

  // ─── Word Sections & Strict Mode State ───
  const [sections, setSections] = useState<WordSection[]>([DEFAULT_ALL_WORDS_SECTION]);
  const [activeSectionId, setActiveSectionId] = useState<string>(ALL_WORDS_SECTION_ID);
  const [sectionWordCounts, setSectionWordCounts] = useState<Record<string, number>>({});
  const [wordSectionMap, setWordSectionMap] = useState<Record<string, string[]>>({});
  const [selectedReminderSectionIds, setSelectedReminderSectionIds] = useState<string[]>([ALL_WORDS_SECTION_ID]);
  const [strictMode, setStrictMode] = useState<boolean>(false);
  const [reminderPool, setReminderPool] = useState<VocabularyWord[]>([]);
  const [reminderSheetMode, setReminderSheetMode] = useState<ReminderSheetMode | null>(null);
  const [showMorningNote, setShowMorningNote] = useState<boolean>(false);
  const isStartingRemindersRef = useRef<boolean>(false);

  // ─── Data Loading ───
  const refreshSectionsData = useCallback(async () => {
    try {
      const [allSecs, counts, mapping, rawReminderSecIds, rawPool, isStrict] = await Promise.all([
        getAllSections(),
        getSectionWordCounts(),
        getWordSectionMapping(),
        getReminderSelectedSectionIds(),
        getReminderWordPool(),
        syncStrictModeFromNative(),
      ]);
      const reminderSecIds = sanitizeReminderSectionIds(rawReminderSecIds, allSecs);
      let pool = rawPool;
      if (
        reminderSecIds.length !== rawReminderSecIds.length ||
        reminderSecIds.some((id, i) => id !== rawReminderSecIds[i])
      ) {
        setReminderSelectedSectionIds(reminderSecIds);
        pool = await getReminderWordPool(reminderSecIds);
      }
      setSections(allSecs);
      setSectionWordCounts(counts);
      setWordSectionMap(mapping);
      setSelectedReminderSectionIds(reminderSecIds);
      setReminderPool(pool);
      setStrictMode(isStrict);
      return { allSecs, counts, mapping, reminderSecIds, pool };
    } catch (e) {
      console.error('Failed to load sections data:', e);
      return null;
    }
  }, []);

  const refreshWords = useCallback(async () => {
    try {
      const loaded = await getAllWords();
      setWords(loaded);
      return loaded;
    } catch (err) {
      console.error('Failed to load words from IndexedDB:', err);
      setStorageStatus({
        state: 'error',
        message: 'Failed to read words from IndexedDB',
      });
      return [];
    }
  }, []);

  useEffect(() => {
    refreshSectionsData();
  }, [refreshSectionsData]);

  // Opens a fresh randomized quiz session for a saved word
  const openQuizForWord = useCallback((word: VocabularyWord) => {
    const freshSession = generateFreshQuizSession(word, wordsRef.current);
    setActiveQuizSession(freshSession);
  }, []);

  // Opens a flashcard for a notification word (instead of jumping straight to quiz)
  const openFlashcardForWord = useCallback((word: VocabularyWord) => {
    setActiveFlashcard(word);
  }, []);

  // Generates a fresh set of options and distractors for another quiz attempt on the same word
  const handleTryAgainQuiz = useCallback((wordId: string) => {
    const currentWord = wordsRef.current.find((w) => w.id === wordId);
    if (currentWord) {
      const prevIdx = activeQuizSession?.correctIndex;
      const freshSession = generateFreshQuizSession(currentWord, wordsRef.current, prevIdx);
      setActiveQuizSession(freshSession);
    }
  }, [activeQuizSession]);

  // ─── Section Practice (Mode Picker + MCQ Quiz + Flashcards) ───
  const launchMcqPracticeSession = useCallback(
    (pool: VocabularyWord[], shuffle: boolean) => {
      if (pool.length < MIN_MCQ_WORDS) return;
      const ordered = shuffle ? shuffleArray(pool) : [...pool];
      setPracticeAllSession({
        words: ordered,
        currentIndex: 0,
        answers: [],
        isCompleted: false,
      });
      const firstQuiz = generateFreshQuizSession(ordered[0], wordsRef.current);
      setActiveQuizSession(firstQuiz);
    },
    []
  );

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
      setPracticePickerContext(null);
      if (pool.length === 0) return;

      if (mode === 'quiz') {
        launchMcqPracticeSession(pool, shuffle);
      } else {
        const queue = createFlashcardQueue(pool, shuffle);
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
      setFlashcardPracticeSession(null);
      launchMcqPracticeSession(pool, shuffle);
    },
    [launchMcqPracticeSession]
  );

  // ─── Section CRUD Handlers ───
  const handleCreateSection = useCallback(async (name: string) => {
    const created = await createSection(name);
    await refreshSectionsData();
    return created;
  }, [refreshSectionsData]);

  const handleBulkWordsCommitted = useCallback(async () => {
    const updatedList = await refreshWords();
    const res = await refreshSectionsData();
    notifyVocabSync();

    if (isNativeApp()) {
      const poolToSync = res?.pool ?? updatedList;
      syncWordsWithNativeScheduler(poolToSync).catch(() => {});
    }

    setStorageStatus({
      state: 'saved',
      message: `${updatedList.length} ${updatedList.length === 1 ? 'word' : 'words'} saved locally`,
      lastSavedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    });
  }, [refreshWords, refreshSectionsData]);

  const handleRenameSection = useCallback(async (id: string, newName: string) => {
    await renameSection(id, newName);
    await refreshSectionsData();
  }, [refreshSectionsData]);

  const handleDeleteSection = useCallback(async (id: string): Promise<DeleteSectionResult> => {
    const deleteResult = await deleteSection(id);
    if (activeSectionId === id) {
      setActiveSectionId(ALL_WORDS_SECTION_ID);
    }
    const res = await refreshSectionsData();
    if (res && isNativeApp()) {
      syncWordsWithNativeScheduler(res.pool).catch(() => {});
      if (isRemindersActive() && res.pool.length === 0) {
        cancelAllNativeReminders().catch(() => {});
        persistRemindersActive(false);
        setRemindersActiveState(false);
        setSecondsRemaining(null);
        setNextReminderTimestamp(null);
      }
    }
    return deleteResult;
  }, [activeSectionId, refreshSectionsData]);

  const handleMergeSections = useCallback(async (sourceId: string, targetId: string, deleteSource: boolean): Promise<MergeSectionResult> => {
    const mergeResult = await mergeSections(sourceId, targetId, deleteSource);
    if (activeSectionId === sourceId || activeSectionId === targetId) {
      setActiveSectionId(targetId);
    }
    const res = await refreshSectionsData();
    if (res && isNativeApp()) {
      syncWordsWithNativeScheduler(res.pool).catch(() => {});
      if (isRemindersActive() && res.pool.length === 0) {
        cancelAllNativeReminders().catch(() => {});
        persistRemindersActive(false);
        setRemindersActiveState(false);
        setSecondsRemaining(null);
        setNextReminderTimestamp(null);
      }
    }
    return mergeResult;
  }, [activeSectionId, refreshSectionsData]);

  const handleUndoMerge = useCallback(async (mergeResult: MergeSectionResult) => {
    await undoMergeSections(mergeResult);
    setActiveSectionId(mergeResult.sourceSection.id);
    const res = await refreshSectionsData();
    if (res && isNativeApp()) {
      syncWordsWithNativeScheduler(res.pool).catch(() => {});
      if (isRemindersActive() && res.pool.length === 0) {
        cancelAllNativeReminders().catch(() => {});
        persistRemindersActive(false);
        setRemindersActiveState(false);
        setSecondsRemaining(null);
        setNextReminderTimestamp(null);
      }
    }
  }, [refreshSectionsData]);

  const handleUndoDelete = useCallback(async (deleteResult: DeleteSectionResult) => {
    await undoDeleteSection(deleteResult);
    setActiveSectionId(deleteResult.deletedSection.id);
    const res = await refreshSectionsData();
    if (res && isNativeApp()) {
      syncWordsWithNativeScheduler(res.pool).catch(() => {});
      if (isRemindersActive() && res.pool.length === 0) {
        cancelAllNativeReminders().catch(() => {});
        persistRemindersActive(false);
        setRemindersActiveState(false);
        setSecondsRemaining(null);
        setNextReminderTimestamp(null);
      }
    }
  }, [refreshSectionsData]);

  const handleAddWordsToSection = useCallback(async (wordIds: string[], sectionId: string) => {
    await addWordsToSection(wordIds, sectionId);
    const res = await refreshSectionsData();
    if (res && isNativeApp()) {
      syncWordsWithNativeScheduler(res.pool).catch(() => {});
    }
  }, [refreshSectionsData]);

  const handleRemoveWordsFromSection = useCallback(async (wordIds: string[], sectionId: string) => {
    await removeWordsFromSection(wordIds, sectionId);
    const res = await refreshSectionsData();
    if (res && isNativeApp()) {
      syncWordsWithNativeScheduler(res.pool).catch(() => {});
      if (isRemindersActive() && res.pool.length === 0) {
        cancelAllNativeReminders().catch(() => {});
        persistRemindersActive(false);
        setRemindersActiveState(false);
        setSecondsRemaining(null);
        setNextReminderTimestamp(null);
      }
    }
  }, [refreshSectionsData]);

  const handleManageWordSections = useCallback(async (wordId: string, sectionIds: string[]) => {
    await setWordSections(wordId, sectionIds);
    const res = await refreshSectionsData();
    if (res && isNativeApp()) {
      syncWordsWithNativeScheduler(res.pool).catch(() => {});
      if (isRemindersActive() && res.pool.length === 0) {
        cancelAllNativeReminders().catch(() => {});
        persistRemindersActive(false);
        setRemindersActiveState(false);
        setSecondsRemaining(null);
        setNextReminderTimestamp(null);
      }
    }
  }, [refreshSectionsData]);

  const handleUpdateReminderSections = useCallback(async (sectionIds: string[]) => {
    const currentSecs = await getAllSections();
    const sanitized = sanitizeReminderSectionIds(sectionIds, currentSecs);
    setReminderSelectedSectionIds(sanitized);
    setSelectedReminderSectionIds(sanitized);
    const [pool, counts] = await Promise.all([
      getReminderWordPool(sanitized),
      getSectionWordCounts(),
    ]);
    setReminderPool(pool);
    setSectionWordCounts(counts);
    if (isNativeApp()) {
      await syncWordsWithNativeScheduler(pool);
      if (isRemindersActive() && pool.length === 0) {
        await cancelAllNativeReminders();
        persistRemindersActive(false);
        setRemindersActiveState(false);
        setSecondsRemaining(null);
        setNextReminderTimestamp(null);
      }
    }
  }, []);

  const handleToggleStrictMode = useCallback(async (enabled: boolean) => {
    setStrictMode(enabled);
    await setStrictModeEnabled(enabled);
  }, []);

  const handleAnswerSubmittedInPracticeAll = useCallback((isCorrect: boolean) => {
    setPracticeAllSession((prev) => {
      if (!prev) return null;
      const currentWord = prev.words[prev.currentIndex];
      const filtered = prev.answers.filter((a) => a.wordId !== currentWord.id);
      return {
        ...prev,
        answers: [...filtered, { wordId: currentWord.id, correct: isCorrect }],
      };
    });
  }, []);

  const handleNextWordInPracticeAll = useCallback(() => {
    setPracticeAllSession((prev) => {
      if (!prev) return null;
      const nextIndex = prev.currentIndex + 1;
      if (nextIndex < prev.words.length) {
        const nextWord = prev.words[nextIndex];
        const freshSession = generateFreshQuizSession(nextWord, wordsRef.current);
        setActiveQuizSession(freshSession);
        return {
          ...prev,
          currentIndex: nextIndex,
        };
      } else {
        return {
          ...prev,
          isCompleted: true,
        };
      }
    });
  }, []);

  const handlePracticeAgainAll = useCallback(() => {
    if (wordsRef.current.length === 0) return;
    const shuffled = shuffleArray(wordsRef.current);
    setPracticeAllSession({
      words: shuffled,
      currentIndex: 0,
      answers: [],
      isCompleted: false,
    });
    const firstQuiz = generateFreshQuizSession(shuffled[0], wordsRef.current);
    setActiveQuizSession(firstQuiz);
  }, []);

  const handleCloseQuiz = useCallback(() => {
    setActiveQuizSession(null);
    setPracticeAllSession(null);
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

  // ─── Story Cooldown Timer Ticker (Updates every second) ───
  useEffect(() => {
    if (storyCooldownSeconds <= 0) return;

    const intervalId = setInterval(() => {
      setStoryCooldownSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(intervalId);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(intervalId);
  }, [storyCooldownSeconds]);

  // Check backend cooldown on load
  useEffect(() => {
    checkStoryCooldown()
      .then((serverCooldown) => {
        if (serverCooldown > 0) {
          setStoryCooldownSeconds((cur) => Math.max(cur, serverCooldown));
        }
      })
      .catch(() => {});
  }, []);

  // ─── Story Generator Handlers ───
  const handleCreateStory = useCallback(async () => {
    if (wordsRef.current.length < 2) {
      alert('Save at least 2 words to generate a story.');
      return;
    }

    if (storyCooldownSeconds > 0) {
      alert(`Story cooldown active. Please wait ${storyCooldownSeconds} seconds.`);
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

      // Set 5-minute cooldown (300 seconds) in state and localStorage
      const now = Date.now();
      try {
        localStorage.setItem('voco_story_last_completed_timestamp', now.toString());
      } catch {}
      setStoryCooldownSeconds(300);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate story. Please try again.';
      setStoryError(msg);
    } finally {
      setIsGeneratingStory(false);
    }
  }, [storyCooldownSeconds]);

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
    setActiveQuizSession(null);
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

  // ─── Initialization ───
  useEffect(() => {
    const initializeStorage = async () => {
      // 1. Request persistent storage from browser
      const persistentGranted = await requestPersistentStorage();
      setIsPersistent(persistentGranted);

      // 2. Migrate legacy data if present
      try {
        await migrateFromLocalStorageIfPresent();
      } catch (err) {
        console.warn('LocalStorage migration note:', err);
      }

      // 3. Seed starter word if empty
      await seedInitialWordIfEmpty();

      // 4. Initialize native notification channel and sync state if running as Android APK
      if (isNativeApp()) {
        await ensureNotificationChannel();
        try {
          const nativeStatus = await getNativeReminderStatus();
          if (nativeStatus) {
            if (nativeStatus.active) {
              persistRemindersActive(true);
              setRemindersActiveState(true);
              if (nativeStatus.intervalMinutes) {
                setReminderInterval(nativeStatus.intervalMinutes);
                setSavedReminderInterval(nativeStatus.intervalMinutes);
              }
              if (nativeStatus.nextTrigger && nativeStatus.nextTrigger > Date.now()) {
                setNextReminderTimestamp(nativeStatus.nextTrigger);
              }
            } else {
              persistRemindersActive(false);
              setRemindersActiveState(false);
              setNextReminderTimestamp(null);
            }
          }
        } catch (e) {
          console.warn('[Voco] Native status check note:', e);
        }
      }

      // 5. Load words from IndexedDB
      const loaded = await refreshWords();
      setStorageStatus({
        state: 'saved',
        message: `${loaded.length} word${loaded.length === 1 ? '' : 's'} stored locally`,
        lastSavedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });

      // Keep native word bank synced strictly with the active reminder section pool (not always All Words)
      if (isNativeApp()) {
        const activePool = await getReminderWordPool();
        syncWordsWithNativeScheduler(activePool).catch(() => {});
      }

      // 6. Check if quiz was requested via URL query param
      checkUrlForQuiz();
    };

    initializeStorage();

    // Check backend status with progressive cold-start feedback
    checkBackendStatus(setBackendStatus);

    // Check notification permission on mount
    checkNotificationPermissionAsync().then(setPermission);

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

    // Check launch intent on cold start (when app was launched fresh from Morning Note notification)
    checkLaunchIntent().then((launch) => {
      if (launch?.openMorningNote) {
        setShowMorningNote(true);
      }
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

    // Keep notification queue & words fresh when resuming or when another tab edits/deletes
    const handleQueueSync = () => {
      refreshPendingQueue();
      if (document.visibilityState === 'visible') {
        refreshWords();
        refreshSectionsData();
      }
    };
    const handleFocusSync = () => {
      refreshWords();
      refreshSectionsData();
    };
    let syncChannel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        syncChannel = new BroadcastChannel('voco_vocab_sync');
        syncChannel.onmessage = () => {
          refreshWords();
          refreshSectionsData();
        };
      }
    } catch {}
    document.addEventListener('visibilitychange', handleQueueSync);
    window.addEventListener('storage', handleQueueSync);
    window.addEventListener('focus', handleFocusSync);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('open-vocabulary-quiz', handleOpenQuizEvent);
      document.removeEventListener('visibilitychange', handleQueueSync);
      window.removeEventListener('storage', handleQueueSync);
      window.removeEventListener('focus', handleFocusSync);
      if (syncChannel) syncChannel.close();
    };
  }, [refreshWords, refreshSectionsData, checkUrlForQuiz, openFlashcardForWord, openQuizForWord]);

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

  // ─── Reminder Timer (Runs continuously across all tabs) ───
  useEffect(() => {
    if (!remindersActive) {
      setSecondsRemaining(null);
      return;
    }

    const intervalMs = reminderInterval * 60 * 1000;
    let target = getNextReminderTimestamp();
    const now = Date.now();

    if (!target || target <= now) {
      target = now + intervalMs;
      setNextReminderTimestamp(target);
    }

    setSecondsRemaining(Math.max(0, Math.ceil((target - now) / 1000)));

    const ticker = setInterval(() => {
      const currentNow = Date.now();
      const currentTarget = getNextReminderTimestamp() || (currentNow + intervalMs);
      const diffMs = currentTarget - currentNow;
      const secs = Math.max(0, Math.ceil(diffMs / 1000));
      setSecondsRemaining(secs);

      if (diffMs <= 0) {
        const newTarget = Date.now() + intervalMs;
        setNextReminderTimestamp(newTarget);
        setSecondsRemaining(reminderInterval * 60);

        if (!isNativeApp()) {
          const currentWords = wordsRef.current;
          const nextWord = pickNextReminderWord(currentWords);
          if (nextWord) {
            dispatchWordNotification(nextWord, (w) => openQuizForWord(w));
          }
        }
      }
    }, 1000);

    return () => clearInterval(ticker);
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
      setSecondsRemaining(clamped * 60);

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
      const updatedList = await refreshWords();
      const res = await refreshSectionsData();

      if (isNativeApp()) {
        const poolToSync = res?.pool ?? updatedList;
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
      const updatedList = await refreshWords();
      const res = await refreshSectionsData();

      if (isNativeApp()) {
        const poolToSync = res?.pool ?? updatedList;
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
      await refreshWords();
      const res = await refreshSectionsData();
      if (isNativeApp() && res && res.pool.length > 0) {
        syncWordsWithNativeScheduler(res.pool).catch(() => {});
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
      await refreshWords();
      const res = await refreshSectionsData();
      notifyVocabSync();
      if (isNativeApp() && res && res.pool.length > 0) {
        syncWordsWithNativeScheduler(res.pool).catch(() => {});
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Update failed';
      throw new Error(msg);
    }
  };

  const handleDeleteWord = async (id: string, wordSpelling: string) => {
    try {
      await deleteWord(id);
      const remainingWords = await refreshWords();
      const res = await refreshSectionsData();
      notifyVocabSync();

      setStorageStatus({
        state: 'saved',
        message: `"${wordSpelling}" deleted`,
        lastSavedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });

      if (isNativeApp()) {
        const activePool = res?.pool ?? remainingWords;
        syncWordsWithNativeScheduler(activePool).catch(() => {});
        if (isRemindersActive() && activePool.length === 0) {
          cancelAllNativeReminders().catch(() => {});
          persistRemindersActive(false);
          setRemindersActiveState(false);
          setSecondsRemaining(null);
          setNextReminderTimestamp(null);
        }
      }

      if (activeQuizSession?.wordId === id) {
        setActiveQuizSession(null);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Delete failed';
      alert(`Could not delete word: ${msg}`);
    }
  };

  const handleDeleteBatch = async (ids: string[]) => {
    try {
      await deleteWords(ids);
      const remainingWords = await refreshWords();
      const res = await refreshSectionsData();
      notifyVocabSync();

      setStorageStatus({
        state: 'saved',
        message: `${ids.length} word${ids.length === 1 ? '' : 's'} deleted`,
        lastSavedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });

      if (isNativeApp()) {
        const activePool = res?.pool ?? remainingWords;
        syncWordsWithNativeScheduler(activePool).catch(() => {});
        if (isRemindersActive() && activePool.length === 0) {
          cancelAllNativeReminders().catch(() => {});
          persistRemindersActive(false);
          setRemindersActiveState(false);
          setSecondsRemaining(null);
          setNextReminderTimestamp(null);
        }
      }

      if (activeQuizSession && ids.includes(activeQuizSession.wordId)) {
        setActiveQuizSession(null);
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
      const remainingSecs = Math.max(0, Math.ceil((target - Date.now()) / 1000));
      setSecondsRemaining(remainingSecs > 0 ? remainingSecs : reminderInterval * 60);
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
      const currentSecs = await getAllSections();
      const sanitized = sanitizeReminderSectionIds(chosenSectionIds, currentSecs);
      setReminderSelectedSectionIds(sanitized);
      setSelectedReminderSectionIds(sanitized);

      const [pool, counts] = await Promise.all([
        getReminderWordPool(sanitized),
        getSectionWordCounts(),
      ]);
      setReminderPool(pool);
      setSectionWordCounts(counts);

      if (pool.length === 0) {
        alert('Select at least one section with words first.');
        return;
      }

      if (isNativeApp()) {
        await syncWordsWithNativeScheduler(pool);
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
    setSecondsRemaining(null);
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

  // ─── Swipe Navigation ───
  // Keep active tab index in a ref for touch handlers (avoids stale closures)
  const activeTabIndexRef = useRef<number>(TABS.indexOf('add'));
  const slideViewportRef = useRef<HTMLDivElement>(null);

  // Sync ref when state changes (e.g., bottom nav tap)
  useEffect(() => {
    activeTabIndexRef.current = TABS.indexOf(activeTab);
    // Snap to position immediately (no animation) when tab changes via bottom nav / external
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
      if (animate) {
        vp.classList.add('is-animating');
        const onEnd = () => {
          vp.classList.remove('is-animating');
          vp.removeEventListener('transitionend', onEnd);
        };
        vp.addEventListener('transitionend', onEnd);
      } else {
        vp.classList.remove('is-animating');
      }
      vp.style.transform = `translateX(-${clamped * (100 / 3)}%)`;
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
          <div className="slide-panel">
            <div className="max-w-2xl w-full mx-auto px-4 sm:px-6 pt-3 sm:pt-4 pb-6 sm:pb-8 space-y-3">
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
                secondsRemaining={secondsRemaining}
              />
            </div>
          </div>

          {/* ━━━ PANEL 2: SAVED WORDS ━━━ */}
          <div className="slide-panel">
            <div className="max-w-2xl w-full mx-auto px-4 sm:px-6 pt-3 sm:pt-4 pb-6 sm:pb-8">
              <WordList
                words={words}
                onOpenQuiz={(word) => openQuizForWord(word)}
                onPracticeAll={handleStartPracticeAll}
                onCreateStory={handleCreateStory}
                storyCooldownSeconds={storyCooldownSeconds}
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
              />
            </div>
          </div>

          {/* ━━━ PANEL 3: SETTINGS ━━━ */}
          <div className="slide-panel">
            <div className="max-w-2xl w-full mx-auto px-4 sm:px-6 pt-3 sm:pt-4 pb-24 sm:pb-28">
              <SettingsTab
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
              />
            </div>
          </div>
        </div>
      </div>

      {/* Quiz Modal Overlay */}
      {activeQuizSession && (
        <QuizScreen
          quiz={activeQuizSession}
          onClose={handleCloseQuiz}
          onTryAgain={() => handleTryAgainQuiz(activeQuizSession.wordId)}
          practiceAll={
            practiceAllSession
              ? {
                  currentIndex: practiceAllSession.currentIndex,
                  totalWords: practiceAllSession.words.length,
                  onNextWord: handleNextWordInPracticeAll,
                  onAnswerSubmitted: handleAnswerSubmittedInPracticeAll,
                  isCompleted: practiceAllSession.isCompleted,
                  results: {
                    correctCount: practiceAllSession.answers.filter((a) => a.correct).length,
                    incorrectCount:
                      practiceAllSession.answers.length -
                      practiceAllSession.answers.filter((a) => a.correct).length,
                    total: practiceAllSession.words.length,
                    score:
                      practiceAllSession.words.length > 0
                        ? Math.round(
                            (practiceAllSession.answers.filter((a) => a.correct).length /
                              practiceAllSession.words.length) *
                              100
                          )
                        : 0,
                  },
                  onPracticeAgain: handlePracticeAgainAll,
                }
              : undefined
          }
          notificationQueue={
            !practiceAllSession && pendingNotificationQueue.length > 0
              ? {
                  remainingCount: pendingNotificationQueue.length,
                  onNext: handleNextPendingNotification,
                }
              : undefined
          }
        />
      )}

      {/* Flashcard Notification Overlay */}
      {activeFlashcard && (
        <FlashcardScreen
          word={activeFlashcard}
          allSavedWords={words}
          remainingCount={pendingNotificationQueue.filter((item) => item.wordId !== activeFlashcard.id).length}
          onRemember={handleFlashcardRemember}
          onNext={handleFlashcardNext}
          onClose={handleFlashcardClose}
        />
      )}

      {/* AI Story Modal */}
      {(isGeneratingStory || storyResult !== null || storyError !== null) && (
        <StoryModal
          story={storyResult}
          isGenerating={isGeneratingStory}
          progressPercent={storyProgressPercent}
          progressStatus={storyProgressStatus}
          error={storyError}
          cooldownSeconds={storyCooldownSeconds}
          totalSavedWords={words.length}
          onRegenerate={handleCreateStory}
          onClose={handleCloseStory}
        />
      )}

      {/* Practice Mode Picker Sheet (Quiz vs Flashcards) */}
      <PracticeModePickerSheet
        isOpen={practicePickerContext !== null}
        sectionName={practicePickerContext?.sectionName || 'All Words'}
        wordCount={practicePickerContext?.words.length || 0}
        onClose={() => setPracticePickerContext(null)}
        onStart={handleConfirmPracticeMode}
      />

      {/* Interactive Flashcard Practice Session */}
      {flashcardPracticeSession && (
        <PracticeFlashcardScreen
          sectionName={flashcardPracticeSession.sectionName}
          sourceWords={flashcardPracticeSession.sourceWords}
          initialQueue={flashcardPracticeSession.initialQueue}
          shuffleWords={flashcardPracticeSession.shuffle}
          onClose={() => setFlashcardPracticeSession(null)}
          onSwitchToQuiz={handleSwitchFlashcardsToQuiz}
        />
      )}

      {/* Morning Note Screen (from Daily Schedule Start Notification) */}
      {showMorningNote && (
        <MorningNoteScreen
          title={getDailyScheduleConfig().morningNoteTitle}
          text={getDailyScheduleConfig().morningNoteText}
          totalWords={words.length}
          endTime={getDailyScheduleConfig().endTime}
          intervalMinutes={reminderInterval}
          shuffleImages={Boolean(getDailyScheduleConfig().morningNoteShuffleImages)}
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
