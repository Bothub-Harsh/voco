import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Volume2,
  Sparkles,
  BookOpen,
  Trophy,
} from 'lucide-react';
import type { ActiveQuizSession } from '../types';
import { speak, isTtsAvailable } from '../services/tts';
import { acquireBodyScrollLock } from '../utils/scrollLock';
import { FormattedMeaning } from './FormattedMeaning';

export interface PracticeAllResult {
  correctCount: number;
  incorrectCount: number;
  total: number;
  score: number;
}

interface QuizScreenProps {
  quiz: ActiveQuizSession;
  onClose: () => void;
  onTryAgain: () => void;
  practiceAll?: {
    currentIndex: number;
    totalWords: number;
    onNextWord: () => void;
    onAnswerSubmitted?: (correct: boolean) => void;
    isCompleted?: boolean;
    results?: PracticeAllResult;
    onPracticeAgain?: () => void;
  };
  notificationQueue?: {
    remainingCount: number;
    onNext: () => void;
  };
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

export const QuizScreen: React.FC<QuizScreenProps> = ({
  quiz,
  onClose,
  onTryAgain,
  practiceAll,
  notificationQueue,
}) => {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [hasSubmitted, setHasSubmitted] = useState<boolean>(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const ttsAvailable = isTtsAvailable();
  const dialogRef = useRef<HTMLDivElement>(null);

  // Prevent background scrolling, focus dialog, & handle Escape while quiz modal is open
  useEffect(() => {
    const prevFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const releaseScrollLock = acquireBodyScrollLock();
    requestAnimationFrame(() => {
      try {
        dialogRef.current?.focus({ preventScroll: true });
      } catch {}
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      releaseScrollLock();
      window.removeEventListener('keydown', onKeyDown);
      try {
        prevFocus?.focus?.();
      } catch {}
    };
  }, [onClose]);

  // Reset local selection state only when switching to a different quiz session
  const prevQuizRef = useRef<ActiveQuizSession>(quiz);
  useEffect(() => {
    if (prevQuizRef.current === quiz) return;
    prevQuizRef.current = quiz;
    setSelectedIndex(null);
    setHasSubmitted(false);
    setIsSpeaking(false);
  }, [quiz]);

  const isCorrect = selectedIndex !== null && selectedIndex === quiz.correctIndex;

  const handleSelectOption = (index: number) => {
    if (hasSubmitted) return;
    setSelectedIndex(index);
  };

  const handleCheckAnswer = () => {
    if (selectedIndex === null || hasSubmitted) return;
    const answeredCorrectly = selectedIndex === quiz.correctIndex;
    setHasSubmitted(true);
    if (practiceAll?.onAnswerSubmitted) {
      practiceAll.onAnswerSubmitted(answeredCorrectly);
    }
  };

  const handleTryAgain = () => {
    setSelectedIndex(null);
    setHasSubmitted(false);
    setIsSpeaking(false);
    onTryAgain();
  };

  const handleSpeak = useCallback(async () => {
    if (isSpeaking) return;
    setIsSpeaking(true);
    try {
      await speak(quiz.word);
    } finally {
      setTimeout(() => setIsSpeaking(false), 2500);
    }
  }, [isSpeaking, quiz.word]);

  // ━━━ Practice All Words Completion View ━━━
  if (practiceAll?.isCompleted && practiceAll.results) {
    const { correctCount, incorrectCount, total, score } = practiceAll.results;

    return createPortal(
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Practice Complete"
        className="fixed inset-0 z-50 bg-voco-scrim backdrop-blur-sm flex items-center justify-center p-3.5 sm:p-6 overflow-y-auto safe-top safe-bottom transition-colors focus:outline-none"
      >
        <div className="bg-voco-card w-full max-w-md rounded-card sm:rounded-sheet shadow-elevated border border-voco-border p-6 sm:p-8 text-center relative my-auto transition-colors animate-fade-in-up">
          {/* Trophy Header */}
          <div className="w-16 h-16 rounded-card bg-voco-warning text-voco-on-accent flex items-center justify-center mx-auto mb-4 shadow-elevated">
            <Trophy className="w-8 h-8" />
          </div>

          <h2 className="text-xl sm:text-2xl font-extrabold font-display text-voco-primary tracking-tight mb-1">
            Practice Complete! 🎉
          </h2>
          <p className="text-xs sm:text-sm text-voco-muted mb-5">
            You practiced all {total} saved {total === 1 ? 'word' : 'words'}.
          </p>

          {/* Score Card */}
          <div className="bg-voco-surface border border-voco-border rounded-card p-4 mb-5">
            <div className="text-3xl font-black text-voco-accent mb-1">
              {score}%
            </div>
            <p className="text-xs font-semibold text-voco-muted">
              Overall Accuracy
            </p>

            <div className="grid grid-cols-2 gap-3 mt-4 pt-3 border-t border-voco-border-subtle">
              <div className="p-2.5 rounded-control bg-voco-success-soft border border-voco-success/35 text-voco-success flex items-center justify-center space-x-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-voco-success" />
                <span className="text-xs font-bold">{correctCount} Correct</span>
              </div>
              <div className="p-2.5 rounded-control bg-voco-danger-soft border border-voco-danger/35 text-voco-danger flex items-center justify-center space-x-2">
                <XCircle className="w-4 h-4 shrink-0 text-voco-danger" />
                <span className="text-xs font-bold">{incorrectCount} Incorrect</span>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex gap-2.5">
            {practiceAll.onPracticeAgain && (
              <button
                type="button"
                onClick={practiceAll.onPracticeAgain}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center py-2.5 px-4 bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent text-xs font-semibold rounded-control transition-all shadow-card"
              >
                <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                <span>Practice Again</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[44px] py-2.5 px-4 border border-voco-border hover:bg-voco-hover text-voco-primary text-xs font-semibold rounded-control transition-all shadow-card"
            >
              Done
            </button>
          </div>
        </div>
      </div>,
      document.body
    );
  }

  return createPortal(
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Practice Quiz"
      className="fixed inset-0 z-50 bg-voco-scrim backdrop-blur-sm flex items-center justify-center p-3.5 sm:p-6 overflow-y-auto safe-top safe-bottom transition-colors focus:outline-none"
    >
      <div className="bg-voco-card w-full max-w-lg rounded-card sm:rounded-sheet shadow-elevated border border-voco-border p-5 sm:p-7 relative my-auto transition-colors">
        {/* Navigation & Header */}
        <div className="flex items-center justify-between mb-3 sm:mb-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] inline-flex items-center text-xs font-semibold text-voco-muted hover:text-voco-primary transition-colors px-2 -ml-2 rounded-control hover:bg-voco-surface"
          >
            <ArrowLeft className="w-4 h-4 mr-1" />
            <span>{practiceAll ? 'Exit' : 'Back'}</span>
          </button>
          {practiceAll ? (
            <span className="text-[10px] font-bold uppercase tracking-wider text-voco-accent bg-voco-accent-soft px-2.5 py-1 rounded-pill border border-voco-accent-border flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-voco-accent" />
              <span>Word {practiceAll.currentIndex + 1} of {practiceAll.totalWords}</span>
            </span>
          ) : (
            <span className="text-[10px] font-bold uppercase tracking-wider text-voco-accent bg-voco-accent-soft px-2.5 py-1 rounded-pill border border-voco-accent-border flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-voco-accent" />
              <span>Practice Quiz</span>
            </span>
          )}
        </div>

        {/* Progress Bar for Practice All Words */}
        {practiceAll && (
          <div className="w-full bg-voco-surface h-1.5 rounded-pill overflow-hidden mb-4 border border-voco-border-subtle">
            <div
              className="bg-voco-accent h-full transition-all duration-300 rounded-pill"
              style={{
                width: `${Math.round(((practiceAll.currentIndex + 1) / practiceAll.totalWords) * 100)}%`,
              }}
            />
          </div>
        )}

        {/* Target Word */}
        <div className="text-center mb-5 sm:mb-6">
          <div className="inline-flex items-center justify-center space-x-2">
            <h2 className="text-2xl sm:text-3xl font-extrabold font-display text-voco-primary capitalize tracking-tight">
              {quiz.word.replace(/\*+/g, '')}
            </h2>
            {ttsAvailable && (
              <button
                type="button"
                onClick={handleSpeak}
                disabled={isSpeaking}
                className={`min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-pill transition-colors shrink-0 ${
                  isSpeaking
                    ? 'text-voco-accent bg-voco-accent-soft animate-pulse'
                    : 'text-voco-muted hover:text-voco-accent hover:bg-voco-accent-soft'
                }`}
                title={isSpeaking ? 'Speaking…' : 'Pronounce word'}
                aria-label="Pronounce word"
              >
                <Volume2 className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
            )}
          </div>
          <p className="text-xs sm:text-sm text-voco-muted font-medium mt-1">
            Choose the meaning that best describes this word:
          </p>
        </div>

        {/* Multiple-Choice Options */}
        <div className="space-y-2.5 mb-5 sm:mb-6">
          {quiz.options.map((option, index) => {
            const letter = OPTION_LETTERS[index];
            const isSelected = selectedIndex === index;
            const isThisOptionCorrect = index === quiz.correctIndex;

            let cardClasses = 'border-voco-border bg-voco-card hover:border-voco-border-strong hover:bg-voco-surface text-voco-primary shadow-card';
            let badgeClasses = 'bg-voco-surface text-voco-secondary border border-voco-border';

            if (!hasSubmitted) {
              if (isSelected) {
                cardClasses = 'border-voco-accent bg-voco-accent-soft text-voco-primary ring-2 ring-voco-accent-border shadow-card font-semibold';
                badgeClasses = 'bg-voco-accent text-voco-on-accent shadow-card border-voco-accent';
              }
            } else {
              if (isThisOptionCorrect) {
                cardClasses = 'border-voco-success bg-voco-success-soft text-voco-success ring-2 ring-voco-success/30 font-semibold';
                badgeClasses = 'bg-voco-success text-voco-on-accent border-voco-success';
              } else if (isSelected && !isThisOptionCorrect) {
                cardClasses = 'border-voco-danger bg-voco-danger-soft text-voco-danger ring-2 ring-voco-danger/20';
                badgeClasses = 'bg-voco-danger text-voco-on-accent border-voco-danger';
              } else {
                cardClasses = 'border-voco-border-subtle bg-voco-surface/40 text-voco-muted opacity-60';
                badgeClasses = 'bg-voco-surface text-voco-muted border-transparent';
              }
            }

            return (
              <button
                key={index}
                type="button"
                onClick={() => handleSelectOption(index)}
                disabled={hasSubmitted}
                className={`w-full text-left p-3 sm:p-3.5 rounded-control sm:rounded-card border transition-all flex items-center space-x-3 focus:outline-none min-h-[56px] sm:min-h-[60px] ${cardClasses}`}
              >
                <span
                  className={`w-7 h-7 sm:w-8 sm:h-8 rounded-control flex items-center justify-center font-bold text-xs shrink-0 transition-colors ${badgeClasses}`}
                >
                  {letter}
                </span>
                <span className="text-xs sm:text-sm font-medium flex-1 text-left leading-relaxed">
                  <FormattedMeaning text={option} />
                </span>

                {hasSubmitted && isThisOptionCorrect && (
                  <CheckCircle2 className="w-5 h-5 text-voco-success shrink-0 self-center" />
                )}
                {hasSubmitted && isSelected && !isThisOptionCorrect && (
                  <XCircle className="w-5 h-5 text-voco-danger shrink-0 self-center" />
                )}
              </button>
            );
          })}
        </div>

        {/* Action Controls & Feedback */}
        {!hasSubmitted ? (
          <button
            type="button"
            onClick={handleCheckAnswer}
            disabled={selectedIndex === null}
            className="w-full min-h-[44px] py-3 px-6 rounded-control bg-voco-accent hover:bg-voco-accent-hover disabled:bg-voco-surface disabled:text-voco-muted disabled:border disabled:border-voco-border disabled:cursor-not-allowed text-voco-on-accent font-bold text-sm transition-all shadow-card focus:outline-none focus:ring-4 focus:ring-voco-accent-border"
          >
            {selectedIndex === null ? 'Select an Answer' : 'Check Answer'}
          </button>
        ) : (
          <div className="space-y-3.5 animate-fade-in-up">
            {isCorrect ? (
              /* ── Correct Answer Feedback ── */
              <div className="p-3.5 sm:p-4 rounded-control border bg-voco-success-soft border-voco-success/40 text-voco-primary shadow-card">
                <div className="flex items-center space-x-1.5 mb-2 text-voco-success font-bold text-sm sm:text-base">
                  <CheckCircle2 className="w-5 h-5 text-voco-success" />
                  <span>Brilliant! That&apos;s correct.</span>
                </div>
                <div className="text-xs text-voco-primary leading-relaxed">
                  <FormattedMeaning text={quiz.meaning} />
                </div>
                {quiz.hindiMeaning && (
                  <div
                    lang="hi"
                    className="text-xs font-hindi text-voco-secondary leading-relaxed mt-1.5 font-medium flex items-start gap-1"
                  >
                    <span>🇮🇳</span>
                    <FormattedMeaning text={quiz.hindiMeaning} />
                  </div>
                )}
              </div>
            ) : (
              /* ── Incorrect Answer Feedback ── */
              <div className="rounded-control border border-voco-danger/40 overflow-hidden shadow-card">
                {/* Wrong-answer header */}
                <div className="bg-voco-danger-soft px-3.5 py-2.5 flex items-center space-x-1.5 border-b border-voco-danger/30">
                  <XCircle className="w-4 h-4 text-voco-danger shrink-0" />
                  <span className="text-xs font-bold text-voco-danger">Not quite — here&apos;s the correct answer</span>
                </div>

                {/* Correct answer body */}
                <div className="bg-voco-surface px-3.5 py-3 space-y-2.5">
                  {/* Correct Answer heading + meaning */}
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-voco-muted mb-1">
                      Correct Answer
                    </p>
                    <div className="text-sm font-semibold text-voco-primary leading-relaxed">
                      <FormattedMeaning text={quiz.meaning} />
                    </div>
                  </div>

                  {/* Hindi meaning */}
                  {quiz.hindiMeaning && (
                    <div className="pt-2 border-t border-voco-border-subtle">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-voco-muted mb-1">
                        Hindi Meaning
                      </p>
                      <div
                        lang="hi"
                        className="text-sm font-hindi text-voco-secondary leading-relaxed flex items-start gap-1"
                      >
                        <span>🇮🇳</span>
                        <FormattedMeaning text={quiz.hindiMeaning} />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Example sentence */}
            {quiz.example && (
              <div className="bg-voco-surface rounded-control p-3 sm:p-3.5 border border-voco-border">
                <p className="text-[10px] font-bold uppercase tracking-wider text-voco-muted mb-1 flex items-center gap-1">
                  <BookOpen className="w-3 h-3 text-voco-accent" />
                  <span>Example in context</span>
                </p>
                <div className="text-xs sm:text-sm text-voco-primary italic leading-relaxed">
                  &ldquo;<FormattedMeaning text={quiz.example} />&rdquo;
                </div>
                {quiz.hindiExample && !isCorrect && (
                  <div
                    lang="hi"
                    className="text-xs font-hindi text-voco-muted italic leading-relaxed mt-1.5"
                  >
                    &ldquo;<FormattedMeaning text={quiz.hindiExample} />&rdquo;
                  </div>
                )}
              </div>
            )}

            {/* Actions: Try Again, Next / See Results, Done */}
            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleTryAgain}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center py-2.5 px-4 border border-voco-border hover:bg-voco-hover text-voco-primary text-xs font-semibold rounded-control transition-all shadow-card"
              >
                <RotateCcw className="w-3.5 h-3.5 mr-1.5 text-voco-muted" />
                <span>Try Again</span>
              </button>

              {practiceAll ? (
                <button
                  type="button"
                  onClick={practiceAll.onNextWord}
                  className="flex-1 min-h-[44px] inline-flex items-center justify-center py-2.5 px-4 bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent text-xs font-semibold rounded-control transition-all shadow-card space-x-1.5"
                >
                  <span>
                    {practiceAll.currentIndex < practiceAll.totalWords - 1 ? 'Next Word' : 'See Results'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : notificationQueue && notificationQueue.remainingCount > 0 ? (
                <button
                  type="button"
                  onClick={notificationQueue.onNext}
                  className="flex-1 min-h-[44px] inline-flex items-center justify-center py-2.5 px-4 bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent text-xs font-semibold rounded-control transition-all shadow-card space-x-1.5"
                >
                  <span>Next</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 min-h-[44px] py-2.5 px-4 bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent text-xs font-semibold rounded-control transition-all shadow-card"
                >
                  Done
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

export default QuizScreen;
