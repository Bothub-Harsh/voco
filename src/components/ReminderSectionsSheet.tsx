import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Check, Clock, Layers, Lock, Play } from 'lucide-react';
import type { VocabularyWord, WordSection } from '../types';
import { ALL_WORDS_SECTION_ID } from '../db/indexedDb';
import {
  computeReminderUnionWords,
  sanitizeReminderSectionIds,
} from '../services/reminderSelection';
import { BottomSheet } from './BottomSheet';

export type ReminderSheetMode = 'start' | 'apply' | 'save';

interface ReminderSectionsSheetProps {
  isOpen: boolean;
  mode: ReminderSheetMode;
  onClose: () => void;
  onConfirm: (selectedSectionIds: string[]) => Promise<void> | void;
  allWords: VocabularyWord[];
  sections: WordSection[];
  sectionWordCounts: Record<string, number>;
  wordSectionMap: Record<string, string[]>;
  savedSectionIds: string[];
  intervalMinutes: number;
}

export const ReminderSectionsSheet: React.FC<ReminderSectionsSheetProps> = ({
  isOpen,
  mode,
  onClose,
  onConfirm,
  allWords,
  sections,
  sectionWordCounts,
  wordSectionMap,
  savedSectionIds,
  intervalMinutes,
}) => {
  const [draftIds, setDraftIds] = useState<string[]>([ALL_WORDS_SECTION_ID]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const knownCustomIdsRef = useRef<Set<string>>(new Set());

  const customSections = useMemo(
    () => sections.filter((s) => s.id !== ALL_WORDS_SECTION_ID),
    [sections]
  );

  // Sync draft selection when opening
  useEffect(() => {
    if (isOpen) {
      const sanitized = sanitizeReminderSectionIds(savedSectionIds, sections);
      setDraftIds(sanitized);
      knownCustomIdsRef.current = new Set(customSections.map((s) => s.id));
    } else {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }, [isOpen, savedSectionIds, sections, customSections]);

  // If a section is deleted or merged externally while the sheet is open, clean draft and fall back if needed
  useEffect(() => {
    if (!isOpen) return;
    const currentCustomIds = new Set(customSections.map((s) => s.id));
    const removedAny = Array.from(knownCustomIdsRef.current).some(
      (prevId) => !currentCustomIds.has(prevId)
    );
    knownCustomIdsRef.current = currentCustomIds;

    if (!removedAny) return;

    setDraftIds((prev) => {
      if (prev.includes(ALL_WORDS_SECTION_ID)) return prev;
      const hadSelectedRemoved = prev.some((id) => !currentCustomIds.has(id));
      if (!hadSelectedRemoved) return prev;
      const remaining = prev.filter((id) => currentCustomIds.has(id));
      return remaining.length > 0 ? remaining : [ALL_WORDS_SECTION_ID];
    });
  }, [isOpen, customSections]);

  const unionWords = useMemo(
    () => computeReminderUnionWords(allWords, draftIds, wordSectionMap),
    [allWords, draftIds, wordSectionMap]
  );

  const isAllSelected = draftIds.includes(ALL_WORDS_SECTION_ID);
  const totalWordsCount = sectionWordCounts[ALL_WORDS_SECTION_ID] ?? allWords.length;
  const noneTicked = draftIds.length === 0;
  const zeroUnion = !noneTicked && unionWords.length === 0;
  const canConfirm = !isSubmitting && !noneTicked && !zeroUnion;

  const toggleAllWords = () => {
    if (isAllSelected) {
      setDraftIds([]);
    } else {
      setDraftIds([ALL_WORDS_SECTION_ID]);
    }
  };

  const toggleCustomSection = (secId: string) => {
    setDraftIds((prev) => {
      if (prev.includes(ALL_WORDS_SECTION_ID)) {
        return [secId];
      }
      if (prev.includes(secId)) {
        return prev.filter((id) => id !== secId);
      }
      return [...prev, secId];
    });
  };

  const handleConfirmClick = async () => {
    if (!canConfirm || submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      await onConfirm(draftIds);
      onClose();
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const primaryLabel =
    mode === 'start' ? 'Start reminders' : mode === 'apply' ? 'Apply' : 'Save';

  const footerContent = (
    <div className="space-y-2.5">
      {/* Live union summary & interval indicator */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[12px]">
        <span
          data-testid="reminder-sheet-summary-count"
          className="font-semibold text-[var(--voco-text-primary)] flex items-center gap-1.5"
        >
          <Layers className="w-3.5 h-3.5 text-[var(--voco-accent)] shrink-0" />
          <span>
            {unionWords.length} {unionWords.length === 1 ? 'word' : 'words'} will be used
          </span>
        </span>
        <span className="inline-flex items-center gap-1 text-[var(--voco-text-muted)] font-medium">
          <Clock className="w-3.5 h-3.5 text-[var(--voco-accent)] shrink-0" />
          <span>Every {intervalMinutes} min</span>
        </span>
      </div>

      {/* Disabled hint when empty */}
      {(noneTicked || zeroUnion) && (
        <div
          role="alert"
          data-testid="reminder-sheet-empty-hint"
          className="px-3 py-2 rounded-xl border border-amber-500/35 bg-amber-500/10 text-[12px] font-medium text-amber-600 dark:text-amber-300 flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>
            {noneTicked
              ? 'Tick at least one section to use for reminders.'
              : 'Selected section has 0 words. Pick another section or add words first.'}
          </span>
        </div>
      )}

      {/* Primary + Secondary actions */}
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={onClose}
          disabled={isSubmitting}
          data-testid="reminder-sheet-cancel"
          className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[var(--voco-border)] bg-[var(--voco-bg-surface)] hover:bg-[var(--voco-bg-surface-hover)] text-[var(--voco-text-secondary)] text-[14px] font-semibold transition-colors disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleConfirmClick}
          disabled={!canConfirm}
          data-testid="reminder-sheet-confirm"
          className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[var(--voco-accent)] hover:bg-[var(--voco-accent-hover)] text-white text-[14px] font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-45 disabled:cursor-not-allowed shadow-sm"
        >
          {mode === 'start' && <Play className="w-4 h-4 fill-current shrink-0" />}
          <span>{isSubmitting ? (mode === 'start' ? 'Starting...' : 'Saving...') : primaryLabel}</span>
        </button>
      </div>
    </div>
  );

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={() => {
        if (!submittingRef.current) onClose();
      }}
      title="Choose words for reminders"
      subtitle="Select one or more sections. Duplicate words across sections are counted once."
      footer={footerContent}
      zIndexOverlay={70}
      zIndexSheet={80}
    >
      <div className="space-y-2" data-testid="reminder-sections-sheet-list">
        {/* All Words row */}
        <button
          type="button"
          onClick={toggleAllWords}
          data-testid="reminder-sheet-option-all"
          aria-pressed={isAllSelected}
          className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-left transition-colors ${
            isAllSelected
              ? 'border-[var(--voco-accent)] bg-[var(--voco-accent-soft)]'
              : 'border-[var(--voco-border-subtle)] bg-[var(--voco-bg-surface)] hover:bg-[var(--voco-bg-surface-hover)]'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <span
              role="checkbox"
              aria-checked={isAllSelected}
              className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                isAllSelected
                  ? 'bg-[var(--voco-accent)] border-[var(--voco-accent)] text-white'
                  : 'bg-[var(--voco-bg-card)] border-[var(--voco-border)]'
              }`}
            >
              {isAllSelected && <Check className="w-3.5 h-3.5" strokeWidth={2.75} />}
            </span>
            <div className="min-w-0">
              <p className="text-[14px] font-semibold text-[var(--voco-text-primary)] flex items-center gap-1.5">
                <span className="truncate">All Words</span>
                {sections.length <= 1 && (
                  <Lock className="w-3.5 h-3.5 text-[var(--voco-accent)] shrink-0" />
                )}
              </p>
              <p className="text-[12px] text-[var(--voco-text-muted)]">
                Every saved vocabulary word
              </p>
            </div>
          </div>
          <span className="text-[12px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--voco-bg-card)] text-[var(--voco-text-secondary)] border border-[var(--voco-border-subtle)] shrink-0">
            {totalWordsCount} {totalWordsCount === 1 ? 'word' : 'words'}
          </span>
        </button>

        {/* Custom Sections */}
        {customSections.map((sec) => {
          const isChecked = !isAllSelected && draftIds.includes(sec.id);
          const count = sectionWordCounts[sec.id] ?? 0;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => toggleCustomSection(sec.id)}
              data-testid={`reminder-sheet-option-${sec.id}`}
              aria-pressed={isChecked}
              className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-left transition-colors ${
                isChecked
                  ? 'border-[var(--voco-accent)] bg-[var(--voco-accent-soft)]'
                  : 'border-[var(--voco-border-subtle)] bg-[var(--voco-bg-surface)] hover:bg-[var(--voco-bg-surface-hover)]'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  role="checkbox"
                  aria-checked={isChecked}
                  className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                    isChecked
                      ? 'bg-[var(--voco-accent)] border-[var(--voco-accent)] text-white'
                      : 'bg-[var(--voco-bg-card)] border-[var(--voco-border)]'
                  }`}
                >
                  {isChecked && <Check className="w-3.5 h-3.5" strokeWidth={2.75} />}
                </span>
                <span className="text-[14px] font-semibold text-[var(--voco-text-primary)] truncate">
                  {sec.name}
                </span>
              </div>
              <span className="text-[12px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--voco-bg-card)] text-[var(--voco-text-secondary)] border border-[var(--voco-border-subtle)] shrink-0">
                {count} {count === 1 ? 'word' : 'words'}
              </span>
            </button>
          );
        })}
      </div>
    </BottomSheet>
  );
};

export default ReminderSectionsSheet;
