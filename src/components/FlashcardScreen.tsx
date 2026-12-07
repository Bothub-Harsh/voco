import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Volume2 } from 'lucide-react';
import type { VocabularyWord } from '../types';
import { speak, isTtsAvailable } from '../services/tts';
import { FormattedMeaning } from './FormattedMeaning';
import { acquireBodyScrollLock } from '../utils/scrollLock';

interface FlashcardScreenProps {
  /** The word being shown on this flashcard */
  word: VocabularyWord;
  /** All saved vocabulary words */
  allSavedWords?: VocabularyWord[];
  /** How many more pending notification words remain after this one */
  remainingCount: number;
  /** Called when user marks the word as remembered */
  onRemember?: () => void;
  /** Called when user clicks Next or finishes remembered word */
  onNext: () => void;
  /** Called to fully close the flashcard overlay */
  onClose: () => void;
}

export const FlashcardScreen: React.FC<FlashcardScreenProps> = ({
  word,
  remainingCount,
  onRemember,
  onNext,
  onClose,
}) => {
  const [isFlipped, setIsFlipped] = useState(false);
  const [isFlipping, setIsFlipping] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const ttsAvailable = isTtsAvailable();
  const showNext = remainingCount > 0;
  const dialogRef = useRef<HTMLDivElement>(null);

  // Reset flip to front whenever the active word changes
  useEffect(() => {
    setIsFlipped(false);
    setIsFlipping(false);
  }, [word.id]);

  // Lock body scroll, focus dialog, & close on Escape while open
  useEffect(() => {
    const prevFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const releaseScrollLock = acquireBodyScrollLock();
    requestAnimationFrame(() => {
      try {
        dialogRef.current?.focus({ preventScroll: true });
      } catch { }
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
      } catch { }
    };
  }, [onClose]);

  const handleFlip = useCallback(() => {
    if (isFlipping) return;
    setIsFlipping(true);
    setIsFlipped((prev) => !prev);
    setTimeout(() => {
      setIsFlipping(false);
    }, 380);
  }, [isFlipping]);

  const handleDontRemember = useCallback(() => {
    // Return user to the front of the same card so they can try again
    if (isFlipped) {
      handleFlip();
    }
  }, [isFlipped, handleFlip]);

  const handleRememberClick = useCallback(() => {
    if (onRemember) {
      onRemember();
    }
    if (showNext) {
      onNext();
    } else {
      onClose();
    }
  }, [onRemember, showNext, onNext, onClose]);

  const handleSpeak = useCallback(
    async (e: React.MouseEvent) => {
      e.stopPropagation();
      if (isSpeaking) return;
      setIsSpeaking(true);
      try {
        await speak(word.word);
      } finally {
        setIsSpeaking(false);
      }
    },
    [word.word, isSpeaking]
  );

  const content = (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={`Flashcard for ${word.word}`}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-voco-scrim backdrop-blur-sm p-0 sm:p-4 animate-fade-in focus:outline-none"
    >
      {/* Card container */}
      <div
        className="w-full sm:max-w-md rounded-t-sheet sm:rounded-sheet shadow-elevated border border-voco-border bg-voco-card flex flex-col transition-colors"
        style={{ maxHeight: '92dvh' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-4 pb-2.5 shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold px-2.5 py-1 rounded-pill border border-voco-accent-border bg-voco-accent-soft text-voco-accent transition-colors">
              📖 Flashcard
            </span>
            {remainingCount > 0 && (
              <span className="text-xs font-bold text-voco-muted transition-colors">
                +{remainingCount} more
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] -mr-2 rounded-control flex items-center justify-center text-voco-muted hover:text-voco-primary hover:bg-voco-surface transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable body with 3D Flip Card */}
        <div className="flex-1 overflow-y-auto px-5 pb-5 flex flex-col justify-between">
          {/* 3D Flip Card Container */}
          <div
            className="w-full my-auto cursor-pointer select-none"
            style={{ perspective: '1000px' }}
            onClick={handleFlip}
          >
            <div
              className="relative w-full rounded-card transition-transform duration-500 ease-out"
              style={{
                transformStyle: 'preserve-3d',
                transform: isFlipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
              }}
            >
              {/* ── FRONT FACE (Word + Question + Tap to reveal hint) ── */}
              <div
                className={`w-full min-h-[200px] rounded-card p-6 border border-voco-border bg-voco-surface shadow-card flex flex-col items-center justify-center text-center transition-colors ${isFlipped ? 'pointer-events-none' : ''
                  }`}
                style={{
                  backfaceVisibility: 'hidden',
                  WebkitBackfaceVisibility: 'hidden',
                }}
              >
                <p className="text-3xl sm:text-4xl font-extrabold font-display tracking-tight leading-tight text-voco-primary transition-colors">
                  {word.word}
                </p>

                <p className="text-sm font-semibold mt-2 text-voco-muted transition-colors">
                  What does this word mean?
                </p>

                {ttsAvailable && (
                  <button
                    type="button"
                    onClick={handleSpeak}
                    disabled={isSpeaking}
                    className="mt-3 min-h-[44px] px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-voco-accent transition-colors disabled:opacity-50"
                    aria-label="Pronounce word"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    {isSpeaking ? 'Speaking…' : 'Pronounce'}
                  </button>
                )}

                <div className="mt-4 px-3.5 py-1.5 rounded-pill border border-voco-accent-border bg-voco-accent-soft text-voco-accent text-xs font-bold transition-colors">
                  👆 Tap card to reveal answer
                </div>
              </div>

              {/* ── BACK FACE (Saved English & Hindi Meanings + Example) ── */}
              <div
                className={`absolute inset-0 w-full min-h-[200px] rounded-card p-5 border border-voco-border bg-voco-surface shadow-card flex flex-col justify-between overflow-y-auto transition-colors ${!isFlipped ? 'pointer-events-none' : ''
                  }`}
                style={{
                  backfaceVisibility: 'hidden',
                  WebkitBackfaceVisibility: 'hidden',
                  transform: 'rotateY(180deg)',
                }}
              >
                <div className="space-y-3 text-left">
                  {/* English Meaning */}
                  <div>
                    <span className="text-[10px] font-extrabold tracking-wider uppercase text-voco-muted transition-colors">
                      English Meaning
                    </span>
                    <div className="text-sm sm:text-[15px] font-bold mt-0.5 leading-snug text-voco-primary transition-colors">
                      <FormattedMeaning text={word.meaning} targetWord={word.word} />
                    </div>
                  </div>

                  {/* Hindi Meaning (if available) */}
                  {word.hindiMeaning && word.hindiMeaning.trim() && (
                    <div>
                      <span className="text-[10px] font-extrabold tracking-wider uppercase text-voco-muted transition-colors">
                        Hindi Meaning
                      </span>
                      <p
                        lang="hi"
                        className="text-sm font-hindi font-semibold mt-0.5 leading-snug text-voco-primary transition-colors"
                      >
                        <FormattedMeaning text={word.hindiMeaning} targetWord={word.word} />
                      </p>
                    </div>
                  )}

                  {/* Example (if available) */}
                  {word.example && word.example.trim() && (
                    <div className="rounded-control p-2.5 border border-voco-border-subtle bg-voco-page transition-colors">
                      <span className="text-[10px] font-extrabold tracking-wider uppercase text-voco-muted transition-colors">
                        Example
                      </span>
                      <p className="text-xs sm:text-sm italic mt-0.5 leading-relaxed text-voco-secondary transition-colors">
                        <FormattedMeaning text={`"${word.example.trim()}"`} targetWord={word.word} />
                      </p>
                    </div>
                  )}
                </div>

                <p className="text-center text-[11px] font-semibold mt-2 text-voco-muted transition-colors">
                  👆 Tap card to flip back
                </p>
              </div>
            </div>
          </div>

          {/* ── Practice Actions: Don't Remember & Remember ── */}
          <div className="flex gap-3 w-full mt-4">
            <button
              type="button"
              onClick={handleDontRemember}
              className="flex-1 min-h-[44px] py-3 px-3 rounded-card border-2 border-voco-border text-voco-primary font-bold text-sm bg-voco-card hover:bg-voco-surface transition-all active:scale-95 shadow-card"
            >
              Don&apos;t Remember
            </button>
            <button
              type="button"
              onClick={handleRememberClick}
              className="flex-1 min-h-[44px] py-3 px-3 rounded-card border-2 border-voco-success text-voco-success font-bold text-sm bg-voco-success-soft hover:brightness-95 transition-all active:scale-95 shadow-card"
            >
              Remember
            </button>
          </div>

          {/* ── Dynamic Bottom Navigation: Next or Close ── */}
          <div className="w-full mt-2.5">
            {showNext ? (
              <button
                type="button"
                onClick={onNext}
                className="w-full min-h-[44px] py-3.5 px-4 bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent font-bold text-sm rounded-card transition-all shadow-card active:scale-95 flex items-center justify-center gap-1.5"
              >
                <span>Next</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[44px] py-3.5 px-4 bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent font-bold text-sm rounded-card transition-all shadow-card active:scale-95 flex items-center justify-center"
              >
                Close
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(content, document.body);
};

export default FlashcardScreen;
