import React, { useState, useEffect, useRef } from 'react';
import { Plus, Loader2, AlertCircle, RotateCcw, Sparkles, PenTool, Save, ListPlus } from 'lucide-react';
import type { BackendStatus, WordSection } from '../types';
import { ALL_WORDS_SECTION_ID } from '../db/indexedDb';
import {
  AddWordEntryMode,
  getSavedAddWordEntryMode,
  saveAddWordEntryMode,
} from '../services/bulkAdd';
import SectionPickerField from './SectionPickerField';
import BulkAddPanel from './BulkAddPanel';

interface AddWordFormProps {
  onAddWord: (word: string, targetSectionIds?: string[] | string) => Promise<void>;
  onAddManualWord: (
    word: string,
    meaning: string,
    example?: string,
    hindiMeaning?: string,
    hindiExample?: string,
    targetSectionIds?: string[] | string
  ) => Promise<void>;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  lastFailedWord: string | null;
  backendStatus?: BackendStatus | null;
  onCheckBackend?: () => void;
  sections?: WordSection[];
  sectionWordCounts?: Record<string, number>;
  totalWordsCount?: number;
  defaultSectionId?: string;
  onCreateSection?: (name: string) => Promise<WordSection>;
  onBulkWordsCommitted?: () => Promise<void> | void;
}

export const AddWordForm: React.FC<AddWordFormProps> = ({
  onAddWord,
  onAddManualWord,
  isLoading,
  error,
  onRetry,
  lastFailedWord,
  backendStatus,
  onCheckBackend,
  sections = [],
  sectionWordCounts = {},
  totalWordsCount,
  defaultSectionId,
  onCreateSection,
  onBulkWordsCommitted,
}) => {
  const [entryMode, setEntryMode] = useState<AddWordEntryMode>(() => getSavedAddWordEntryMode());
  const [inputWord, setInputWord] = useState('');
  const [manualMeaning, setManualMeaning] = useState('');
  const [manualExample, setManualExample] = useState('');
  const [manualHindiMeaning, setManualHindiMeaning] = useState('');
  const [manualHindiExample, setManualHindiExample] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [isBulkRunning, setIsBulkRunning] = useState(false);

  const [selectedSectionIds, setSelectedSectionIds] = useState<string[]>(() =>
    defaultSectionId && defaultSectionId !== ALL_WORDS_SECTION_ID ? [defaultSectionId] : []
  );

  const prevDefaultSectionIdRef = useRef<string | undefined>(defaultSectionId);

  useEffect(() => {
    if (prevDefaultSectionIdRef.current !== defaultSectionId) {
      prevDefaultSectionIdRef.current = defaultSectionId;
      if (!isBulkRunning) {
        if (defaultSectionId && defaultSectionId !== ALL_WORDS_SECTION_ID) {
          setSelectedSectionIds([defaultSectionId]);
        } else {
          setSelectedSectionIds([]);
        }
      }
    }
  }, [defaultSectionId, isBulkRunning]);

  const handleSelectMode = (mode: AddWordEntryMode) => {
    setEntryMode(mode);
    saveAddWordEntryMode(mode);
    setValidationError(null);
  };

  const handleAiSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    const trimmed = inputWord.trim();
    if (!trimmed || isLoading) return;

    await onAddWord(trimmed, selectedSectionIds);
    if (!error) {
      setInputWord('');
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    const trimmedWord = inputWord.trim();
    const trimmedMeaning = manualMeaning.trim();
    const trimmedExample = manualExample.trim();

    if (!trimmedWord) {
      setValidationError('Please enter an English word.');
      return;
    }

    if (!trimmedMeaning) {
      setValidationError('Please enter a meaning for this word.');
      return;
    }

    await onAddManualWord(
      trimmedWord,
      trimmedMeaning,
      trimmedExample || undefined,
      manualHindiMeaning.trim() || undefined,
      manualHindiExample.trim() || undefined,
      selectedSectionIds
    );
    if (!error) {
      setInputWord('');
      setManualMeaning('');
      setManualExample('');
      setManualHindiMeaning('');
      setManualHindiExample('');
    }
  };

  const safeCreateSection =
    onCreateSection ??
    (async () => {
      throw new Error('Creating sections is unavailable here.');
    });

  const safeBulkCommitted = onBulkWordsCommitted ?? (() => {});

  return (
    <div className="bg-[var(--voco-bg-card)] rounded-2xl shadow-card border border-[var(--voco-border)] p-4 sm:p-5 mb-4 transition-colors">
      {/* Section Header */}
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center space-x-2">
          <div className="w-2 h-2 rounded-full bg-[var(--voco-accent)]" />
          <h2 className="text-sm font-bold text-[var(--voco-text-primary)] tracking-tight">
            Add Words
          </h2>
        </div>
        {isBulkRunning && entryMode !== 'bulk' && (
          <button
            type="button"
            onClick={() => handleSelectMode('bulk')}
            className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[var(--voco-accent-soft)] text-[var(--voco-accent)] border border-[var(--voco-accent-border)] animate-pulse"
          >
            Bulk adding in progress...
          </button>
        )}
      </div>

      {/* 3-Mode Segmented Control (scrollable on narrow screens, zero truncation) */}
      <div
        role="tablist"
        aria-label="Word entry mode"
        className="flex items-center gap-1.5 p-1 rounded-xl mb-3.5 overflow-x-auto bg-[var(--voco-bg-surface)] border border-[var(--voco-border)] no-scrollbar"
      >
        <button
          type="button"
          role="tab"
          aria-selected={entryMode === 'ai'}
          onClick={() => handleSelectMode('ai')}
          disabled={isLoading}
          data-testid="entry-mode-ai"
          className={`flex-1 min-w-[92px] min-h-[44px] px-3 py-2 rounded-lg flex items-center justify-center gap-1.5 text-[13px] font-semibold whitespace-nowrap transition-all ${
            entryMode === 'ai'
              ? 'bg-[var(--voco-bg-card)] text-[var(--voco-accent)] shadow-xs ring-1 ring-[var(--voco-border)]'
              : 'text-[var(--voco-text-secondary)] hover:text-[var(--voco-text-primary)]'
          }`}
        >
          <Sparkles className="w-4 h-4 shrink-0" />
          <span>AI</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={entryMode === 'manual'}
          onClick={() => handleSelectMode('manual')}
          disabled={isLoading}
          data-testid="entry-mode-manual"
          className={`flex-1 min-w-[96px] min-h-[44px] px-3 py-2 rounded-lg flex items-center justify-center gap-1.5 text-[13px] font-semibold whitespace-nowrap transition-all ${
            entryMode === 'manual'
              ? 'bg-[var(--voco-bg-card)] text-[var(--voco-accent)] shadow-xs ring-1 ring-[var(--voco-border)]'
              : 'text-[var(--voco-text-secondary)] hover:text-[var(--voco-text-primary)]'
          }`}
        >
          <PenTool className="w-4 h-4 shrink-0" />
          <span>Manual</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={entryMode === 'bulk'}
          onClick={() => handleSelectMode('bulk')}
          disabled={isLoading}
          data-testid="entry-mode-bulk"
          className={`flex-1 min-w-[92px] min-h-[44px] px-3 py-2 rounded-lg flex items-center justify-center gap-1.5 text-[13px] font-semibold whitespace-nowrap transition-all ${
            entryMode === 'bulk'
              ? 'bg-[var(--voco-bg-card)] text-[var(--voco-accent)] shadow-xs ring-1 ring-[var(--voco-border)]'
              : 'text-[var(--voco-text-secondary)] hover:text-[var(--voco-text-primary)]'
          }`}
        >
          <ListPlus className="w-4 h-4 shrink-0" />
          <span>Bulk</span>
        </button>
      </div>

      {/* Section Picker for single-word AI & Manual modes */}
      {entryMode !== 'bulk' && onCreateSection && (
        <div className="mb-3.5">
          <SectionPickerField
            sections={sections}
            sectionWordCounts={sectionWordCounts}
            selectedSectionIds={selectedSectionIds}
            onChange={setSelectedSectionIds}
            onCreateSection={safeCreateSection}
            totalWordsCount={totalWordsCount}
            disabled={isLoading}
          />
        </div>
      )}

      {/* AI Mode Form */}
      {entryMode === 'ai' && (
        <form onSubmit={handleAiSubmit} className="space-y-3">
          <div>
            <label
              htmlFor="word-input-ai"
              className="block text-xs font-semibold text-[var(--voco-text-secondary)] mb-1.5"
            >
              English Word
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="word-input-ai"
                type="text"
                value={inputWord}
                onChange={(e) => setInputWord(e.target.value)}
                placeholder="e.g. Compassion, Serene..."
                disabled={isLoading}
                className="flex-1 min-h-[44px] px-3.5 py-2.5 text-sm rounded-xl border border-[var(--voco-border)] bg-[var(--voco-bg-surface)] focus:outline-none focus:ring-2 focus:ring-[var(--voco-accent)]/30 focus:border-[var(--voco-accent)] transition-all text-[var(--voco-text-primary)] placeholder:text-[var(--voco-text-muted)] disabled:opacity-50"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck="false"
              />
              <button
                type="submit"
                disabled={isLoading || !inputWord.trim()}
                className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--voco-accent)] hover:bg-[var(--voco-accent-hover)] disabled:opacity-45 disabled:cursor-not-allowed text-white font-semibold text-sm transition-all shadow-xs shrink-0 min-w-[120px]"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-1.5 animate-spin text-white/90" />
                    <span>Adding...</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4 mr-1" strokeWidth={2.5} />
                    <span>Add Word</span>
                  </>
                )}
              </button>
            </div>

            {backendStatus?.state === 'waking' && !error && (
              <div className="mt-2.5 px-3 py-2 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-center space-x-2 text-[11px] text-amber-600 dark:text-amber-300">
                <span className="relative flex h-2 w-2 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
                </span>
                <span className="leading-tight">
                  Backend is waking up... Words submitted now will process as soon as ready.
                </span>
              </div>
            )}

            {backendStatus?.state === 'unavailable' && !error && (
              <div className="mt-2.5 px-3 py-2 bg-[var(--voco-bg-surface)] border border-[var(--voco-border)] rounded-xl flex items-center justify-between text-[11px] text-[var(--voco-text-secondary)]">
                <div className="flex items-center space-x-2 min-w-0">
                  <AlertCircle className="w-3.5 h-3.5 text-[var(--voco-text-muted)] shrink-0" />
                  <span className="truncate">Backend unavailable. Please try again.</span>
                </div>
                {onCheckBackend && (
                  <button
                    type="button"
                    onClick={onCheckBackend}
                    className="text-[11px] font-semibold text-[var(--voco-accent)] hover:underline shrink-0 ml-2"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}
          </div>
        </form>
      )}

      {/* Manual Mode Form */}
      {entryMode === 'manual' && (
        <form onSubmit={handleManualSubmit} className="space-y-3">
          <div>
            <label
              htmlFor="word-input-manual"
              className="block text-xs font-semibold text-[var(--voco-text-secondary)] mb-1"
            >
              English Word
            </label>
            <input
              id="word-input-manual"
              type="text"
              value={inputWord}
              onChange={(e) => setInputWord(e.target.value)}
              placeholder="e.g. Serene"
              disabled={isLoading}
              className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-xl border border-[var(--voco-border)] bg-[var(--voco-bg-surface)] focus:outline-none focus:ring-2 focus:ring-[var(--voco-accent)]/30 focus:border-[var(--voco-accent)] transition-all text-[var(--voco-text-primary)] placeholder:text-[var(--voco-text-muted)] disabled:opacity-50"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck="false"
              required
            />
          </div>

          <div>
            <label
              htmlFor="meaning-input-manual"
              className="block text-xs font-semibold text-[var(--voco-text-secondary)] mb-1"
            >
              Meaning
            </label>
            <textarea
              id="meaning-input-manual"
              rows={2}
              value={manualMeaning}
              onChange={(e) => setManualMeaning(e.target.value)}
              placeholder="Write a clear, simple meaning..."
              disabled={isLoading}
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-[var(--voco-border)] bg-[var(--voco-bg-surface)] focus:outline-none focus:ring-2 focus:ring-[var(--voco-accent)]/30 focus:border-[var(--voco-accent)] transition-all text-[var(--voco-text-primary)] placeholder:text-[var(--voco-text-muted)] disabled:opacity-50 resize-none"
              required
            />
          </div>

          <div>
            <label
              htmlFor="example-input-manual"
              className="block text-xs font-semibold text-[var(--voco-text-secondary)] mb-1"
            >
              Example Sentence <span className="text-[var(--voco-text-muted)] font-normal">(Optional)</span>
            </label>
            <textarea
              id="example-input-manual"
              rows={2}
              value={manualExample}
              onChange={(e) => setManualExample(e.target.value)}
              placeholder="e.g. The quiet lake was peaceful and serene."
              disabled={isLoading}
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-[var(--voco-border)] bg-[var(--voco-bg-surface)] focus:outline-none focus:ring-2 focus:ring-[var(--voco-accent)]/30 focus:border-[var(--voco-accent)] transition-all text-[var(--voco-text-primary)] placeholder:text-[var(--voco-text-muted)] disabled:opacity-50 resize-none"
            />
          </div>

          <div>
            <label
              htmlFor="hindi-meaning-input-manual"
              className="block text-xs font-semibold text-[var(--voco-text-secondary)] mb-1"
            >
              Hindi Meaning <span className="text-[var(--voco-text-muted)] font-normal">(Optional)</span>
            </label>
            <textarea
              id="hindi-meaning-input-manual"
              rows={2}
              value={manualHindiMeaning}
              onChange={(e) => setManualHindiMeaning(e.target.value)}
              placeholder="e.g. शांत और स्थिर — अशांति से मुक्त।"
              disabled={isLoading}
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-[var(--voco-border)] bg-[var(--voco-bg-surface)] focus:outline-none focus:ring-2 focus:ring-[var(--voco-accent)]/30 focus:border-[var(--voco-accent)] transition-all text-[var(--voco-text-primary)] placeholder:text-[var(--voco-text-muted)] disabled:opacity-50 resize-none"
            />
          </div>

          <div>
            <label
              htmlFor="hindi-example-input-manual"
              className="block text-xs font-semibold text-[var(--voco-text-secondary)] mb-1"
            >
              Hindi Example <span className="text-[var(--voco-text-muted)] font-normal">(Optional)</span>
            </label>
            <textarea
              id="hindi-example-input-manual"
              rows={2}
              value={manualHindiExample}
              onChange={(e) => setManualHindiExample(e.target.value)}
              placeholder="e.g. वह शांत झील के किनारे बैठा था।"
              disabled={isLoading}
              className="w-full px-3.5 py-2 text-sm rounded-xl border border-[var(--voco-border)] bg-[var(--voco-bg-surface)] focus:outline-none focus:ring-2 focus:ring-[var(--voco-accent)]/30 focus:border-[var(--voco-accent)] transition-all text-[var(--voco-text-primary)] placeholder:text-[var(--voco-text-muted)] disabled:opacity-50 resize-none"
            />
          </div>

          <div className="pt-0.5">
            <button
              type="submit"
              disabled={isLoading || !inputWord.trim() || !manualMeaning.trim()}
              className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--voco-accent)] hover:bg-[var(--voco-accent-hover)] disabled:opacity-45 disabled:cursor-not-allowed text-white font-semibold text-sm transition-all shadow-xs min-w-[120px]"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 mr-1.5 animate-spin text-white/90" />
                  <span>Saving...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4 mr-1.5" />
                  <span>Save Word</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {/* Bulk Mode Panel (stays mounted so in-flight batch runs keep progressing across mode/tab switches) */}
      <div className={entryMode === 'bulk' ? 'block' : 'hidden'}>
        <BulkAddPanel
          sections={sections}
          sectionWordCounts={sectionWordCounts}
          selectedSectionIds={selectedSectionIds}
          onChangeSectionIds={setSelectedSectionIds}
          onCreateSection={safeCreateSection}
          totalWordsCount={totalWordsCount}
          onWordsCommitted={safeBulkCommitted}
          onRunningChange={setIsBulkRunning}
          variant="inline"
        />
      </div>

      {/* Validation Error for AI & Manual modes */}
      {entryMode !== 'bulk' && validationError && (
        <div className="mt-3 p-2.5 bg-rose-500/10 border border-rose-500/30 rounded-xl text-xs text-rose-500 flex items-center space-x-2">
          <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
          <span>{validationError}</span>
        </div>
      )}

      {/* Error banner with retry for AI & Manual modes */}
      {entryMode !== 'bulk' && error && !isLoading && (
        <div className="mt-3 p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl flex items-start justify-between gap-2 text-rose-500">
          <div className="flex items-start space-x-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
            <span className="text-xs break-words leading-snug">{error}</span>
          </div>
          {lastFailedWord && entryMode === 'ai' && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center min-h-[36px] px-2.5 py-1 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-lg transition-colors shrink-0 shadow-xs mt-0.5"
            >
              <RotateCcw className="w-3 h-3 mr-1" />
              <span>Retry</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
