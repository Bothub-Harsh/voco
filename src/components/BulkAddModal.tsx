import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { WordSection } from '../types';
import { ALL_WORDS_SECTION_ID } from '../db/indexedDb';
import BulkAddPanel from './BulkAddPanel';
import { BottomSheet } from './BottomSheet';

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

  const safeCreateSection =
    onCreateSection ??
    (async () => {
      throw new Error('Creating sections is unavailable here.');
    });

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      variant="dialog"
      maxWidthClass="max-w-lg"
      zIndexOverlay={50}
      zIndexSheet={55}
      rootTestId="bulk-add-modal"
      title="Add Multiple Words"
      subtitle="Up to 100 words at a time • Saved in batches of 3"
      closeButtonAriaLabel="Close bulk add dialog"
      closeDisabled={isRunning}
      closeOnBackdropClick={!isRunning}
      headerIcon={
        <div className="w-9 h-9 rounded-control bg-voco-accent-soft border border-voco-accent-border flex items-center justify-center text-voco-accent">
          <Sparkles className="w-4 h-4" />
        </div>
      }
    >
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
    </BottomSheet>
  );
};

export default BulkAddModal;
