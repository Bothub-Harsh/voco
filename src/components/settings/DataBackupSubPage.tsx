import React from 'react';
import { ArrowLeft } from 'lucide-react';
import type { WordSection } from '../../types';
import { BackupControls } from '../BackupControls';

export interface DataBackupSubPageProps {
  totalWords: number;
  onRefreshWords: () => Promise<unknown>;
  onStatusChange: (message: string, isError?: boolean) => void;
  sections: WordSection[];
  sectionWordCounts: Record<string, number>;
  activeSectionId?: string;
  onCreateSection?: (name: string) => Promise<WordSection>;
  onBack: () => void;
}

export const DataBackupSubPage: React.FC<DataBackupSubPageProps> = ({
  totalWords,
  onRefreshWords,
  onStatusChange,
  sections,
  sectionWordCounts,
  activeSectionId,
  onCreateSection,
  onBack,
}) => {
  return (
    <div className="space-y-4 animate-fade-in">
      {/* Sub-page Header */}
      <div className="flex items-center justify-between pb-1 border-b border-voco-subtle">
        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={onBack}
            className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-control text-voco-secondary hover:bg-voco-hover transition-colors cursor-pointer"
            aria-label="Back to Settings"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h3 className="text-base font-display font-bold text-voco-primary">
            Data &amp; Backup
          </h3>
        </div>
        <span className="inline-flex items-center px-2 py-0.5 rounded-pill text-[10px] font-bold border bg-voco-surface text-voco-secondary border-voco-subtle">
          {totalWords} Words
        </span>
      </div>

      {/* Storage Summary */}
      <div className="p-3.5 rounded-card border border-voco-subtle bg-voco-card shadow-card transition-all space-y-1">
        <div className="flex items-center justify-between text-xs font-bold text-voco-primary">
          <span>Local Storage</span>
          <span className="text-voco-success font-semibold">Ready</span>
        </div>
        <p className="text-[11px] text-voco-secondary leading-snug">
          All your vocabulary words are saved securely in your device storage and work offline.
        </p>
      </div>

      {/* Backup Controls Actions */}
      <BackupControls
        totalWords={totalWords}
        onRefreshWords={onRefreshWords}
        onStatusChange={onStatusChange}
        sections={sections}
        sectionWordCounts={sectionWordCounts}
        defaultSectionId={activeSectionId}
        onCreateSection={onCreateSection}
      />
    </div>
  );
};

export default DataBackupSubPage;
