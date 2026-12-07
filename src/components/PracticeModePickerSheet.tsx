import React, { useEffect, useRef, useState } from 'react';
import { Check, Layers, ListChecks, Shuffle } from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import {
  MIN_MCQ_WORDS,
  getSavedPracticeMode,
  getSavedPracticeShuffle,
  resolveInitialPickerMode,
  savePracticeMode,
  savePracticeShuffle,
  type PracticeMode,
} from '../services/flashcardSession';

interface PracticeModePickerSheetProps {
  isOpen: boolean;
  sectionName: string;
  wordCount: number;
  onClose: () => void;
  onStart: (mode: PracticeMode, shuffle: boolean) => void;
}

export const PracticeModePickerSheet: React.FC<PracticeModePickerSheetProps> = ({
  isOpen,
  sectionName,
  wordCount,
  onClose,
  onStart,
}) => {
  const [selectedMode, setSelectedMode] = useState<PracticeMode>(() =>
    resolveInitialPickerMode(wordCount, getSavedPracticeMode())
  );
  const [shuffleWords, setShuffleWords] = useState<boolean>(() =>
    getSavedPracticeShuffle()
  );

  const quizDisabled = wordCount < MIN_MCQ_WORDS;
  const canStart = wordCount > 0 && (selectedMode === 'flashcards' || !quizDisabled);

  // Sync saved preferences only when transitioning closed -> open (avoids extra commit on initial open)
  const prevOpenRef = useRef<boolean>(isOpen);
  useEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = isOpen;
    if (!isOpen || wasOpen) return;
    setSelectedMode(resolveInitialPickerMode(wordCount, getSavedPracticeMode()));
    setShuffleWords(getSavedPracticeShuffle());
  }, [isOpen, wordCount]);

  const handleToggleShuffle = () => {
    setShuffleWords((prev) => {
      const next = !prev;
      savePracticeShuffle(next);
      return next;
    });
  };

  const handleStartClick = () => {
    if (!canStart) return;
    const modeToStart: PracticeMode =
      selectedMode === 'quiz' && quizDisabled ? 'flashcards' : selectedMode;
    savePracticeMode(modeToStart);
    savePracticeShuffle(shuffleWords);
    onStart(modeToStart, shuffleWords);
  };

  const wordLabel = `${wordCount} ${wordCount === 1 ? 'word' : 'words'}`;

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Choose practice mode"
      subtitle={`${sectionName} • ${wordLabel}`}
      ariaLabel="Choose practice mode"
      footer={
        <button
          type="button"
          onClick={handleStartClick}
          disabled={!canStart}
          data-testid="practice-mode-start-btn"
          className={`w-full min-h-[48px] py-3 px-4 rounded-card text-sm font-bold transition-all active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed shadow-card cursor-pointer ${
            canStart
              ? 'bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent'
              : 'bg-voco-surface text-voco-muted'
          }`}
        >
          Start practice
        </button>
      }
    >
      <div className="space-y-3" data-testid="practice-mode-picker">
        {/* Option 1: Quiz (MCQ) */}
        <button
          type="button"
          disabled={quizDisabled}
          aria-disabled={quizDisabled}
          aria-pressed={!quizDisabled && selectedMode === 'quiz'}
          data-testid="practice-mode-card-quiz"
          onClick={() => {
            if (!quizDisabled) setSelectedMode('quiz');
          }}
          className={`w-full min-h-[68px] p-3.5 rounded-card border-2 text-left transition-all flex items-center gap-3 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer ${
            !quizDisabled && selectedMode === 'quiz'
              ? 'bg-voco-accent-soft border-voco-accent'
              : 'bg-voco-surface border-voco-border'
          }`}
        >
          <div
            className={`w-11 h-11 rounded-control flex items-center justify-center shrink-0 border ${
              !quizDisabled && selectedMode === 'quiz'
                ? 'bg-voco-accent border-voco-accent text-voco-on-accent'
                : 'bg-voco-card border-voco-border text-voco-accent'
            }`}
          >
            <ListChecks className="w-5 h-5" />
          </div>

          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold leading-snug text-voco-primary">
              Quiz (MCQ)
            </p>
            <p
              className={`text-xs mt-0.5 leading-snug ${
                quizDisabled ? 'text-voco-accent' : 'text-voco-muted'
              }`}
            >
              {quizDisabled
                ? `Needs at least ${MIN_MCQ_WORDS} saved words`
                : 'Pick the right meaning'}
            </p>
          </div>

          {!quizDisabled && selectedMode === 'quiz' && (
            <div className="w-6 h-6 rounded-pill flex items-center justify-center shrink-0 bg-voco-accent text-voco-on-accent">
              <Check className="w-3.5 h-3.5" />
            </div>
          )}
        </button>

        {/* Option 2: Flashcards */}
        <button
          type="button"
          aria-pressed={selectedMode === 'flashcards'}
          data-testid="practice-mode-card-flashcards"
          onClick={() => setSelectedMode('flashcards')}
          className={`w-full min-h-[68px] p-3.5 rounded-card border-2 text-left transition-all flex items-center gap-3 cursor-pointer ${
            selectedMode === 'flashcards'
              ? 'bg-voco-accent-soft border-voco-accent'
              : 'bg-voco-surface border-voco-border'
          }`}
        >
          <div
            className={`w-11 h-11 rounded-control flex items-center justify-center shrink-0 border ${
              selectedMode === 'flashcards'
                ? 'bg-voco-accent border-voco-accent text-voco-on-accent'
                : 'bg-voco-card border-voco-border text-voco-accent'
            }`}
          >
            <Layers className="w-5 h-5" />
          </div>

          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold leading-snug text-voco-primary">
              Flashcards
            </p>
            <p className="text-xs mt-0.5 leading-snug text-voco-muted">
              Flip and check yourself
            </p>
          </div>

          {selectedMode === 'flashcards' && (
            <div className="w-6 h-6 rounded-pill flex items-center justify-center shrink-0 bg-voco-accent text-voco-on-accent">
              <Check className="w-3.5 h-3.5" />
            </div>
          )}
        </button>

        {/* Shuffle words toggle */}
        <div className="px-3.5 py-2.5 rounded-card border border-voco-border bg-voco-surface flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Shuffle className="w-4 h-4 shrink-0 text-voco-accent" />
            <span className="text-xs sm:text-sm font-semibold text-voco-primary">
              Shuffle words
            </span>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={shuffleWords}
            aria-label="Shuffle words"
            data-testid="practice-mode-shuffle-switch"
            onClick={handleToggleShuffle}
            className="min-w-[48px] min-h-[44px] flex items-center justify-end cursor-pointer"
          >
            <span
              className={`w-11 h-6 rounded-pill p-1 flex items-center transition-colors ${
                shuffleWords ? 'bg-voco-accent' : 'bg-voco-border'
              }`}
            >
              <span
                className={`bg-voco-on-accent w-4 h-4 rounded-pill shadow-card transform transition-transform ${
                  shuffleWords ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </span>
          </button>
        </div>
      </div>
    </BottomSheet>
  );
};
