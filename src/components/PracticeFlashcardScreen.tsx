import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ChevronLeft,
  Layers,
  ListChecks,
  RotateCcw,
  Volume2,
  CheckCircle2,
} from 'lucide-react';
import type { VocabularyWord } from '../types';
import { speak, isTtsAvailable } from '../services/tts';
import { FormattedMeaning } from './FormattedMeaning';
import { acquireBodyScrollLock } from '../utils/scrollLock';
import {
  MIN_MCQ_WORDS,
  computeFlashcardSummary,
  createFlashcardQueue,
  reconcileFlashcardWords,
  stripMarkdownAsterisks,
  type FlashcardRating,
} from '../services/flashcardSession';

interface PracticeFlashcardScreenProps {
  sectionName: string;
  sourceWords: VocabularyWord[];
  initialQueue: VocabularyWord[];
  shuffleWords: boolean;
  onClose: () => void;
  onSwitchToQuiz: (words: VocabularyWord[], shuffle: boolean) => void;
}

const SWIPE_LOCK_PX = 12;
const SWIPE_MAX_ANGLE_DEG = 32;
const SWIPE_THRESHOLD_PX = 56;
const SWIPE_FLICK_PX = 30;
const SWIPE_FLICK_MS = 260;

export const PracticeFlashcardScreen: React.FC<PracticeFlashcardScreenProps> = ({
  sectionName,
  sourceWords,
  initialQueue,
  shuffleWords,
  onClose,
  onSwitchToQuiz,
}) => {
  const [queue, setQueue] = useState<VocabularyWord[]>(() => initialQueue);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [ratings, setRatings] = useState<Record<string, FlashcardRating | undefined>>({});
  const [isFlipped, setIsFlipped] = useState<boolean>(false);
  const [isCompleted, setIsCompleted] = useState<boolean>(false);
  const [passNonce, setPassNonce] = useState<number>(0);
  const [slideDir, setSlideDir] = useState<'none' | 'next' | 'prev'>('none');
  const [showExitConfirm, setShowExitConfirm] = useState<boolean>(false);
  const [isSpeaking, setIsSpeaking] = useState<boolean>(false);
  const [dragOffsetPx, setDragOffsetPx] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const ttsAvailable = isTtsAvailable();

  const cardStageRef = useRef<HTMLDivElement | null>(null);
  const isAdvancingRef = useRef<boolean>(false);
  const suppressClickUntilRef = useRef<number>(0);

  // Refs for back-button & touch gesture closures
  const isCompletedRef = useRef(isCompleted);
  isCompletedRef.current = isCompleted;
  const showExitConfirmRef = useRef(showExitConfirm);
  showExitConfirmRef.current = showExitConfirm;
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const ratingsRef = useRef(ratings);
  ratingsRef.current = ratings;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const hasProgress = !isCompleted && (Object.keys(ratings).length > 0 || currentIndex > 0);
  const hasProgressRef = useRef(hasProgress);
  hasProgressRef.current = hasProgress;

  // Body scroll lock is managed via acquireBodyScrollLock() alongside dialog lifecycle below.

  // Reconcile if words are edited or deleted in another tab/view while session is open
  useEffect(() => {
    setQueue((prevQueue) => {
      const reconciled = reconcileFlashcardWords(prevQueue, sourceWords);
      if (reconciled.length === 0) {
        return prevQueue.length > 0 ? [] : prevQueue;
      }
      return reconciled;
    });

    const validIds = new Set(sourceWords.map((w) => w.id));
    setRatings((prev) => {
      let changed = false;
      const next: Record<string, FlashcardRating | undefined> = {};
      for (const [id, val] of Object.entries(prev)) {
        if (validIds.has(id)) {
          next[id] = val;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [sourceWords]);

  // Clamp index or end gracefully if all words in active pass were deleted
  useEffect(() => {
    if (queue.length === 0 && !isCompleted) {
      onCloseRef.current();
      return;
    }
    if (queue.length > 0 && currentIndex >= queue.length) {
      setCurrentIndex(queue.length - 1);
    }
  }, [queue.length, currentIndex, isCompleted]);

  // Unlock rapid-tap advance lock after card index / pass changes
  useEffect(() => {
    isAdvancingRef.current = false;
    setIsSpeaking(false);
  }, [currentIndex, isCompleted, passNonce]);

  const requestExit = useCallback(() => {
    if (isCompletedRef.current || !hasProgressRef.current) {
      onCloseRef.current();
      return;
    }
    setShowExitConfirm(true);
  }, []);

  // Hardware Android back, Escape key, scroll lock & focus handling
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prevFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const releaseScrollLock = acquireBodyScrollLock();
    requestAnimationFrame(() => {
      try {
        dialogRef.current?.focus({ preventScroll: true });
      } catch {}
    });

    let poppedByBack = false;
    const currentState = window.history.state || {};
    try {
      if (currentState.vocoBottomSheet) {
        const nextState = { ...currentState, vocoFlashcardPractice: true };
        delete nextState.vocoBottomSheet;
        window.history.replaceState(nextState, '');
      } else if (!currentState.vocoFlashcardPractice) {
        window.history.pushState({ ...currentState, vocoFlashcardPractice: true }, '');
      }
    } catch {}

    const handleHardwareBack = () => {
      if (showExitConfirmRef.current) {
        setShowExitConfirm(false);
        return;
      }
      if (!isCompletedRef.current && hasProgressRef.current) {
        setShowExitConfirm(true);
        return;
      }
      onCloseRef.current();
    };

    const w = window as unknown as {
      __vocoSheetCloseStack?: Array<() => void>;
      __vocoCloseTopSheet?: () => boolean;
    };
    if (!Array.isArray(w.__vocoSheetCloseStack)) {
      w.__vocoSheetCloseStack = [];
    }
    w.__vocoSheetCloseStack.push(handleHardwareBack);
    w.__vocoCloseTopSheet = () => {
      const stack = w.__vocoSheetCloseStack;
      if (stack && stack.length > 0) {
        stack[stack.length - 1]();
        return true;
      }
      return false;
    };

    const handlePopState = () => {
      if (showExitConfirmRef.current) {
        setShowExitConfirm(false);
        try {
          window.history.pushState({ ...(window.history.state || {}), vocoFlashcardPractice: true }, '');
        } catch {}
        return;
      }
      if (!isCompletedRef.current && hasProgressRef.current) {
        setShowExitConfirm(true);
        try {
          window.history.pushState({ ...(window.history.state || {}), vocoFlashcardPractice: true }, '');
        } catch {}
        return;
      }
      poppedByBack = true;
      onCloseRef.current();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleHardwareBack();
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      releaseScrollLock();
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
      if (w.__vocoSheetCloseStack) {
        const idx = w.__vocoSheetCloseStack.lastIndexOf(handleHardwareBack);
        if (idx !== -1) w.__vocoSheetCloseStack.splice(idx, 1);
      }
      if (!poppedByBack && window.history.state?.vocoFlashcardPractice) {
        try {
          window.history.back();
        } catch {}
      }
      try {
        prevFocus?.focus?.();
      } catch {}
    };
  }, []);

  const currentWord = queue[currentIndex] || null;

  const advanceToNext = useCallback(() => {
    const total = queueRef.current.length;
    const idx = currentIndexRef.current;
    if (idx + 1 < total) {
      setSlideDir('next');
      setIsFlipped(false);
      setCurrentIndex(idx + 1);
    } else {
      setIsFlipped(false);
      setIsCompleted(true);
    }
  }, []);

  const goToPrevious = useCallback(() => {
    const idx = currentIndexRef.current;
    if (idx <= 0 || isAdvancingRef.current) return;
    isAdvancingRef.current = true;
    setSlideDir('prev');
    setIsFlipped(false);
    setCurrentIndex(idx - 1);
  }, []);

  const handleRate = useCallback(
    (rating: 'got_it' | 'still_learning') => {
      if (!isFlipped || isAdvancingRef.current) return;
      const word = queueRef.current[currentIndexRef.current];
      if (!word) return;
      isAdvancingRef.current = true;
      setRatings((prev) => ({
        ...prev,
        [word.id]: rating,
      }));
      advanceToNext();
    },
    [isFlipped, advanceToNext]
  );

  const handleSwipeNext = useCallback(() => {
    if (isAdvancingRef.current || isCompletedRef.current) return;
    const word = queueRef.current[currentIndexRef.current];
    if (!word) return;
    isAdvancingRef.current = true;
    // Swipe left counts as skip if this card was not rated yet
    if (!ratingsRef.current[word.id]) {
      setRatings((prev) => ({
        ...prev,
        [word.id]: prev[word.id] || 'skipped',
      }));
    }
    advanceToNext();
  }, [advanceToNext]);

  const handleCardFlip = useCallback(() => {
    if (Date.now() < suppressClickUntilRef.current) return;
    if (isAdvancingRef.current || isCompletedRef.current) return;
    setIsFlipped((prev) => !prev);
  }, []);

  const handleSpeak = useCallback(
    async (e: React.MouseEvent) => {
      e.stopPropagation();
      const word = queueRef.current[currentIndexRef.current];
      if (!word || isSpeaking) return;
      setIsSpeaking(true);
      try {
        await speak(word.word);
      } finally {
        setTimeout(() => setIsSpeaking(false), 1200);
      }
    },
    [isSpeaking]
  );

  // Touch & mouse horizontal swipe (while letting vertical scroll inside back face work cleanly)
  useEffect(() => {
    const el = cardStageRef.current;
    if (!el || isCompleted) return;

    const gesture = {
      active: false,
      mode: 'none' as 'none' | 'touch' | 'mouse',
      startX: 0,
      startY: 0,
      startTime: 0,
      locked: false,
      isHorizontal: false,
      lastDx: 0,
      startedInScroll: false,
    };

    const start = (clientX: number, clientY: number, mode: 'touch' | 'mouse', target: EventTarget | null) => {
      const targetEl = target as HTMLElement | null;
      if (targetEl?.closest('button, a, input, [data-no-swipe="true"]')) return;
      gesture.active = true;
      gesture.mode = mode;
      gesture.startX = clientX;
      gesture.startY = clientY;
      gesture.startTime = Date.now();
      gesture.locked = false;
      gesture.isHorizontal = false;
      gesture.lastDx = 0;
      gesture.startedInScroll = Boolean(targetEl?.closest('[data-flashcard-scrollable="true"]'));
    };

    const move = (clientX: number, clientY: number, preventDefault?: () => void) => {
      if (!gesture.active) return;
      const dx = clientX - gesture.startX;
      const dy = clientY - gesture.startY;
      const adx = Math.abs(dx);
      const ady = Math.abs(dy);

      if (!gesture.locked && (adx > SWIPE_LOCK_PX || ady > SWIPE_LOCK_PX)) {
        gesture.locked = true;
        const angleDeg = (Math.atan2(ady, adx) * 180) / Math.PI;
        gesture.isHorizontal = angleDeg < SWIPE_MAX_ANGLE_DEG;
        if (!gesture.isHorizontal) {
          // Vertical scroll inside back face (or vertical jitter): abandon swipe cleanly
          gesture.active = false;
          if (gesture.startedInScroll || ady > 8) {
            suppressClickUntilRef.current = Date.now() + 260;
          }
          return;
        }
        setIsDragging(true);
      }

      if (!gesture.locked || !gesture.isHorizontal) return;
      preventDefault?.();

      // Light resistance when swiping right on the very first card
      const clampedDx =
        currentIndexRef.current === 0 && dx > 0 ? Math.round(dx * 0.25) : dx;
      gesture.lastDx = clampedDx;
      setDragOffsetPx(clampedDx);
    };

    const end = () => {
      if (!gesture.active) return;
      const wasHorizontal = gesture.locked && gesture.isHorizontal;
      const dx = gesture.lastDx;
      const elapsed = Date.now() - gesture.startTime;

      gesture.active = false;
      gesture.mode = 'none';
      setIsDragging(false);
      setDragOffsetPx(0);

      if (!wasHorizontal) return;
      suppressClickUntilRef.current = Date.now() + 260;

      const isDistance = Math.abs(dx) >= SWIPE_THRESHOLD_PX;
      const isFlick = Math.abs(dx) >= SWIPE_FLICK_PX && elapsed <= SWIPE_FLICK_MS;

      if (isDistance || isFlick) {
        if (dx < 0) {
          handleSwipeNext();
        } else if (dx > 0 && currentIndexRef.current > 0) {
          goToPrevious();
        }
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        gesture.active = false;
        return;
      }
      start(e.touches[0].clientX, e.touches[0].clientY, 'touch', e.target);
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!gesture.active || gesture.mode !== 'touch' || e.touches.length !== 1) return;
      move(e.touches[0].clientX, e.touches[0].clientY, () => e.preventDefault());
    };

    const onTouchEnd = () => {
      if (gesture.mode === 'touch') end();
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      start(e.clientX, e.clientY, 'mouse', e.target);
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!gesture.active || gesture.mode !== 'mouse') return;
      move(e.clientX, e.clientY);
    };

    const onMouseUp = () => {
      if (gesture.mode === 'mouse') end();
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    el.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [isCompleted, handleSwipeNext, goToPrevious]);

  const summary = useMemo(
    () => computeFlashcardSummary(queue, ratings),
    [queue, ratings]
  );

  const startNewPass = useCallback(
    (wordsForPass: VocabularyWord[]) => {
      if (wordsForPass.length === 0) return;
      setQueue(createFlashcardQueue(wordsForPass, shuffleWords));
      setCurrentIndex(0);
      setRatings({});
      setIsFlipped(false);
      setIsCompleted(false);
      setSlideDir('none');
      setPassNonce((n) => n + 1);
    },
    [shuffleWords]
  );

  const canSwitchToQuiz = sourceWords.length >= MIN_MCQ_WORDS;

  if (typeof document === 'undefined') return null;

  // ━━━ STEP 4: SUMMARY VIEW ━━━
  if (isCompleted) {
    const gotPct = summary.total > 0 ? (summary.gotItCount / summary.total) * 100 : 0;
    const learningPct = summary.total > 0 ? (summary.stillLearningCount / summary.total) * 100 : 0;
    const skippedPct = summary.total > 0 ? Math.max(0, 100 - gotPct - learningPct) : 0;

    return createPortal(
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="fixed inset-0 z-50 flex items-center justify-center p-4 safe-top safe-bottom overflow-y-auto focus:outline-none"
        style={{ backgroundColor: 'var(--voco-bg-page)' }}
        role="dialog"
        aria-modal="true"
        aria-label="Flashcard Summary"
        data-testid="flashcard-summary-screen"
      >
        <div className="w-full max-w-md rounded-sheet border border-voco-border bg-voco-card shadow-elevated p-6 space-y-5 my-auto">
          <div className="text-center space-y-1.5">
            <div className="w-12 h-12 rounded-card mx-auto flex items-center justify-center border border-voco-accent-border bg-voco-accent-soft text-voco-accent">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-extrabold font-display tracking-tight text-voco-primary">
              Session Complete
            </h2>
            <p className="text-xs font-medium text-voco-muted">
              {sectionName} • {summary.total} {summary.total === 1 ? 'card' : 'cards'} reviewed
            </p>
          </div>

          {/* Segmented Progress Bar */}
          <div className="space-y-3">
            <div
              className="w-full h-3 rounded-pill overflow-hidden flex border border-voco-border bg-voco-surface"
              aria-label="Session breakdown progress bar"
            >
              {gotPct > 0 && (
                <div
                  className="h-full transition-all duration-300 bg-voco-success"
                  style={{ width: `${gotPct}%` }}
                />
              )}
              {learningPct > 0 && (
                <div
                  className="h-full transition-all duration-300 bg-voco-warning"
                  style={{ width: `${learningPct}%` }}
                />
              )}
              {skippedPct > 0 && (
                <div
                  className="h-full transition-all duration-300 bg-voco-muted opacity-40"
                  style={{ width: `${skippedPct}%` }}
                />
              )}
            </div>

            {/* Stats Grid */}
            <div className="rounded-card border border-voco-border bg-voco-surface p-3.5 space-y-2">
              <div className="flex items-center justify-between text-sm font-bold">
                <span className="flex items-center gap-2 text-voco-primary">
                  <span className="w-2.5 h-2.5 rounded-pill inline-block bg-voco-success" />
                  Got it: {summary.gotItCount}
                </span>
                <span className="text-xs font-semibold text-voco-muted">
                  {summary.total > 0 ? Math.round(gotPct) : 0}%
                </span>
              </div>

              <div className="flex items-center justify-between text-sm font-bold">
                <span className="flex items-center gap-2 text-voco-primary">
                  <span className="w-2.5 h-2.5 rounded-pill inline-block bg-voco-warning" />
                  Still learning: {summary.stillLearningCount}
                </span>
                <span className="text-xs font-semibold text-voco-muted">
                  {summary.total > 0 ? Math.round(learningPct) : 0}%
                </span>
              </div>

              <div className="flex items-center justify-between text-sm font-bold">
                <span className="flex items-center gap-2 text-voco-secondary">
                  <span className="w-2.5 h-2.5 rounded-pill inline-block bg-voco-muted opacity-60" />
                  Skipped: {summary.skippedCount}
                </span>
                <span className="text-xs font-semibold text-voco-muted">
                  {summary.total > 0 ? Math.round(skippedPct) : 0}%
                </span>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="space-y-2.5 pt-1">
            {summary.stillLearningCount > 0 && (
              <button
                type="button"
                onClick={() => startNewPass(summary.stillLearningWords)}
                data-testid="flashcard-practice-missed-btn"
                className="w-full min-h-[48px] py-3 px-4 rounded-card text-sm font-bold bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent shadow-card transition-all active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Practice {summary.stillLearningCount} again</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => startNewPass(sourceWords)}
              data-testid="flashcard-practice-all-again-btn"
              className={`w-full min-h-[46px] py-2.5 px-4 rounded-card text-sm font-bold border transition-all active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer ${
                summary.stillLearningCount === 0
                  ? 'bg-voco-accent hover:bg-voco-accent-hover border-voco-accent text-voco-on-accent'
                  : 'bg-voco-surface hover:bg-voco-hover border-voco-border text-voco-primary'
              }`}
            >
              <Layers className="w-4 h-4" />
              <span>Practice all again</span>
            </button>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={!canSwitchToQuiz}
                onClick={() => {
                  if (canSwitchToQuiz) {
                    onSwitchToQuiz(sourceWords, shuffleWords);
                  }
                }}
                data-testid="flashcard-switch-to-quiz-btn"
                title={
                  canSwitchToQuiz
                    ? 'Switch to Quiz (MCQ)'
                    : `Needs at least ${MIN_MCQ_WORDS} saved words`
                }
                className="min-h-[46px] py-2.5 px-3 rounded-card text-xs font-bold border border-voco-border bg-voco-surface hover:bg-voco-hover text-voco-primary transition-all disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ListChecks className="w-4 h-4 shrink-0" />
                <span>Switch to Quiz</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                data-testid="flashcard-summary-done-btn"
                className="min-h-[46px] py-2.5 px-3 rounded-card text-xs font-bold border border-voco-border bg-voco-surface hover:bg-voco-hover text-voco-primary transition-all flex items-center justify-center cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      </div>,
      document.body
    );
  }

  if (!currentWord) return null;

  const displayWord = stripMarkdownAsterisks(currentWord.word);
  const currentRating = ratings[currentWord.id];
  const progressPct = queue.length > 0 ? Math.round(((currentIndex + 1) / queue.length) * 100) : 0;
  const hasHindi = Boolean(currentWord.hindiMeaning && currentWord.hindiMeaning.trim());
  const hasExample = Boolean(currentWord.example && currentWord.example.trim());
  const slideAnimClass =
    slideDir === 'next'
      ? 'animate-flashcard-next'
      : slideDir === 'prev'
        ? 'animate-flashcard-prev'
        : '';

  return createPortal(
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex flex-col bg-voco-page safe-top safe-bottom focus:outline-none"
      role="dialog"
      aria-modal="true"
      aria-label="Flashcard practice"
      data-testid="flashcard-practice-screen"
    >
      <div className="w-full max-w-lg mx-auto flex-1 flex flex-col px-4 pt-3 pb-4 min-h-0">
        {/* ── Top Header: Exit + CARD X OF N ── */}
        <div className="flex items-center justify-between gap-2 pb-2.5 shrink-0">
          <button
            type="button"
            onClick={requestExit}
            data-testid="flashcard-exit-btn"
            className="min-h-[44px] px-2.5 -ml-2 rounded-control inline-flex items-center gap-1.5 text-xs font-bold text-voco-secondary hover:text-voco-primary transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Exit</span>
          </button>

          <span
            data-testid="flashcard-progress-chip"
            className="text-[11px] font-extrabold uppercase tracking-wider px-3 py-1.5 rounded-pill border bg-voco-accent-soft border-voco-accent-border text-voco-accent shrink-0"
          >
            CARD {currentIndex + 1} OF {queue.length}
          </span>
        </div>

        {/* ── Progress Bar ── */}
        <div className="w-full h-2 rounded-pill overflow-hidden border bg-voco-surface border-voco-border mb-4 shrink-0">
          <div
            className="h-full transition-all duration-300 rounded-pill bg-voco-accent"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* ── Card Stage (Swipe + Tap to Flip) ── */}
        <div
          ref={cardStageRef}
          className="flex-1 min-h-0 flex flex-col justify-center py-1 select-none"
          data-testid="flashcard-stage"
        >
          <div
            key={`${passNonce}-${currentWord.id}-${currentIndex}`}
            className={`voco-flashcard-perspective w-full flex-1 max-h-[540px] min-h-[260px] flex flex-col cursor-pointer ${slideAnimClass}`}
            style={{
              transform: dragOffsetPx !== 0 ? `translateX(${dragOffsetPx}px)` : undefined,
              transition: isDragging ? 'none' : 'transform 180ms ease-out',
            }}
            onClick={handleCardFlip}
            data-testid="flashcard-card"
          >
            <div className={`voco-flashcard-inner flex-1 w-full ${isFlipped ? 'is-flipped' : ''}`}>
              {/* ── FRONT FACE ── */}
              <div
                className={`voco-flashcard-face absolute inset-0 rounded-sheet border border-voco-border shadow-elevated p-6 flex flex-col items-center justify-between text-center ${
                  isFlipped ? 'pointer-events-none' : ''
                }`}
                aria-hidden={isFlipped}
                data-testid="flashcard-front"
              >
                <div className="text-[11px] font-semibold truncate max-w-full text-voco-muted">
                  {sectionName}
                </div>

                <div className="flex flex-col items-center justify-center gap-4 my-auto max-w-full px-1">
                  <h2
                    className="text-3xl sm:text-4xl font-display font-extrabold tracking-tight leading-tight break-words max-w-full text-voco-primary"
                    data-testid="flashcard-front-word"
                  >
                    {displayWord}
                  </h2>

                  {ttsAvailable && (
                    <button
                      type="button"
                      onClick={handleSpeak}
                      disabled={isSpeaking}
                      data-testid="flashcard-speak-btn"
                      aria-label="Pronounce word"
                      className="min-h-[44px] min-w-[44px] px-4 py-2 rounded-pill border bg-voco-accent-soft border-voco-accent-border text-voco-accent inline-flex items-center justify-center gap-2 text-xs font-bold transition-all active:scale-95 disabled:opacity-60 cursor-pointer"
                    >
                      <Volume2 className={`w-4 h-4 ${isSpeaking ? 'animate-pulse' : ''}`} />
                      <span>{isSpeaking ? 'Speaking…' : 'Pronounce'}</span>
                    </button>
                  )}
                </div>

                <p className="text-xs font-semibold px-3.5 py-1.5 rounded-pill border bg-voco-surface border-voco-border text-voco-muted">
                  Tap to reveal meaning
                </p>
              </div>

              {/* ── BACK FACE (Scrollable independently without breaking flip/swipe) ── */}
              <div
                className={`voco-flashcard-back absolute inset-0 rounded-sheet border border-voco-border shadow-elevated p-5 flex flex-col min-h-0 ${
                  !isFlipped ? 'pointer-events-none' : ''
                }`}
                aria-hidden={!isFlipped}
                data-testid="flashcard-back"
              >
                <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-voco-subtle shrink-0">
                  <span className="text-sm font-extrabold truncate text-voco-primary">
                    {displayWord}
                  </span>
                  <span className="text-[11px] font-semibold shrink-0 text-voco-muted">
                    Tap to flip
                  </span>
                </div>

                <div
                  data-flashcard-scrollable="true"
                  data-testid="flashcard-back-scroll"
                  className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain pr-1 space-y-3.5 text-left"
                  style={{ touchAction: 'pan-y' }}
                >
                  {/* English Meaning */}
                  <div>
                    <p className="text-[10px] font-extrabold uppercase tracking-wider mb-1 text-voco-muted">
                      Meaning
                    </p>
                    <div
                      className="text-sm sm:text-[15px] font-medium leading-relaxed break-words text-voco-primary"
                      data-testid="flashcard-back-meaning"
                    >
                      <FormattedMeaning
                        text={currentWord.meaning}
                        targetWord={displayWord}
                      />
                    </div>
                  </div>

                  {/* Hindi Meaning (hidden cleanly if missing) */}
                  {hasHindi && (
                    <div className="pt-2.5 border-t border-voco-subtle">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider mb-1 text-voco-muted">
                        Hindi Meaning
                      </p>
                      <div
                        lang="hi"
                        className="text-sm sm:text-[15px] font-hindi font-medium leading-relaxed break-words text-voco-primary"
                        data-testid="flashcard-back-hindi"
                      >
                        <FormattedMeaning
                          text={currentWord.hindiMeaning || ''}
                          targetWord={displayWord}
                        />
                      </div>
                    </div>
                  )}

                  {/* Example Sentence (hidden cleanly if missing) */}
                  {hasExample && (
                    <div className="rounded-card border bg-voco-surface border-voco-border p-3">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider mb-1 text-voco-muted">
                        Example
                      </p>
                      <p
                        className="text-xs sm:text-sm italic leading-relaxed break-words text-voco-secondary"
                        data-testid="flashcard-back-example"
                      >
                        &ldquo;
                        <FormattedMeaning
                          text={currentWord.example.trim()}
                          targetWord={displayWord}
                        />
                        &rdquo;
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ── Bottom Rating & Back Navigation Controls ── */}
        <div className="pt-3 shrink-0 space-y-2">
          {isFlipped && (
            <div className="grid grid-cols-2 gap-2.5" data-testid="flashcard-rating-actions">
              <button
                type="button"
                onClick={() => handleRate('still_learning')}
                data-testid="flashcard-still-learning-btn"
                className={`min-h-[48px] py-3 px-3 rounded-card border-2 text-xs sm:text-sm font-bold text-voco-primary transition-all active:scale-[0.98] cursor-pointer ${
                  currentRating === 'still_learning'
                    ? 'bg-voco-warning-soft border-voco-warning'
                    : 'bg-voco-card border-voco-border'
                }`}
              >
                Still learning
              </button>

              <button
                type="button"
                onClick={() => handleRate('got_it')}
                data-testid="flashcard-got-it-btn"
                className={`min-h-[48px] py-3 px-3 rounded-card border-2 text-xs sm:text-sm font-bold text-voco-on-accent transition-all active:scale-[0.98] cursor-pointer ${
                  currentRating === 'got_it'
                    ? 'bg-voco-success border-voco-success'
                    : 'bg-voco-accent border-voco-accent'
                }`}
              >
                Got it
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 min-h-[44px]">
            <button
              type="button"
              onClick={goToPrevious}
              disabled={currentIndex === 0}
              data-testid="flashcard-prev-btn"
              className="min-h-[44px] px-3 rounded-control border border-voco-border bg-voco-card text-voco-primary inline-flex items-center gap-1 text-xs font-bold transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Back</span>
            </button>

            <span className="text-[11px] font-medium text-right truncate text-voco-muted">
              Swipe left to skip · right for previous
            </span>
          </div>
        </div>
      </div>

      {/* ── Leave Practice Confirmation Dialog ── */}
      {showExitConfirm && (
        <div
          className="fixed inset-0 z-[60] bg-voco-scrim backdrop-blur-xs flex items-center justify-center p-4"
          data-testid="flashcard-exit-confirm-modal"
          onClick={() => setShowExitConfirm(false)}
        >
          <div
            className="w-full max-w-xs rounded-card border border-voco-border bg-voco-card p-5 shadow-elevated space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1">
              <h3 className="text-base font-extrabold font-display text-voco-primary">
                Leave practice?
              </h3>
              <p className="text-xs leading-relaxed text-voco-muted">
                Your progress from this session will not be saved.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setShowExitConfirm(false)}
                data-testid="flashcard-confirm-stay"
                className="min-h-[44px] py-2.5 px-3 rounded-control border border-voco-border bg-voco-surface text-voco-primary text-xs font-bold cursor-pointer"
              >
                Keep going
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowExitConfirm(false);
                  onClose();
                }}
                data-testid="flashcard-confirm-leave"
                className="min-h-[44px] py-2.5 px-3 rounded-control bg-voco-accent text-voco-on-accent text-xs font-bold cursor-pointer"
              >
                Leave
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
};

export default PracticeFlashcardScreen;
