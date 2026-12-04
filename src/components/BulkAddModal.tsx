import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles, X } from 'lucide-react';
import type { WordSection } from '../types';
import { ALL_WORDS_SECTION_ID } from '../db/indexedDb';
import BulkAddPanel from './BulkAddPanel';

interface BulkAddModalProps {
  isOpen: boolean;
  onClose: () => void;
  onWordsAdded: () => Promise<unknown> | void;
  sections?: WordSection[];
  sectionWordCounts?: Record<string, number>;
  defaultSectionId?: string;
  onCreateSection?: (name: string) => Promise<WordSection>;
  totalWordsCount?: number;
}

export const BulkAddModal: React.FC<BulkAddModalProps> = ({
  isOpen,
  onClose,
  onWordsAdded,
  sections = [],
  sectionWordCounts = {},
  defaultSectionId,
  onCreateSection,
  totalWordsCount,
}) => {
  const [selectedSectionIds, setSelectedSectionIds] = useState<string[]>([]);
  const [isRunning, setIsRunning] = useState(false);

  // Sync default section whenever modal opens
  useEffect(() => {
    if (isOpen) {
      if (
        defaultSectionId &&
        defaultSectionId !== ALL_WORDS_SECTION_ID &&
        sections.some((s) => s.id === defaultSectionId)
      ) {
        setSelectedSectionIds([defaultSectionId]);
      } else {
        setSelectedSectionIds([]);
      }
    }
  }, [isOpen, defaultSectionId, sections]);

  if (!isOpen || typeof document === 'undefined') return null;

  const safeCreateSection =
    onCreateSection ??
    (async () => {
      throw new Error('Creating sections is unavailable here.');
    });

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/55 backdrop-blur-sm animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isRunning) {
          onClose();
        }
      }}
      data-testid="bulk-add-modal"
    >
      <div
        className="w-full max-w-lg rounded-t-2xl sm:rounded-2xl border border-[var(--voco-border)] bg-[var(--voco-bg-card)] shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]"
        style={{ paddingBottom: 'var(--sab, 0px)' }}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--voco-border-subtle)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[var(--voco-accent-soft)] border border-[var(--voco-accent-border)] flex items-center justify-center text-[var(--voco-accent)] shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-[16px] font-bold text-[var(--voco-text-primary)] truncate">
                Add Multiple Words
              </h3>
              <p className="text-[12px] text-[var(--voco-text-muted)] truncate">
                Up to 100 words at a time • Saved in batches of 3
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isRunning}
            onClick={onClose}
            aria-label="Close bulk add dialog"
            className="min-w-[44px] min-h-[44px] -mr-2 rounded-xl flex items-center justify-center text-[var(--voco-text-muted)] hover:bg-[var(--voco-bg-surface)] disabled:opacity-40 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Shared Body */}
        <div className="p-5 overflow-y-auto">
          <BulkAddPanel
            sections={sections}
            sectionWordCounts={sectionWordCounts}
            selectedSectionIds={selectedSectionIds}
            onChangeSectionIds={setSelectedSectionIds}
            onCreateSection={safeCreateSection}
            totalWordsCount={totalWordsCount}
            onWordsCommitted={onWordsAdded}
            onRunningChange={setIsRunning}
            variant="modal"
            onCancelModal={onClose}
          />
        </div>
      </div>
    </div>,
    document.body
  );
};

export default BulkAddModal;
