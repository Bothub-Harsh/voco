import React, { Suspense, lazy, useState, useEffect, useRef } from 'react';
import { Plus, Loader2, AlertCircle, RotateCcw, Sparkles, PenTool, Save, ListPlus } from 'lucide-react';
import type { BackendStatus, WordSection } from '../types';
import { ALL_WORDS_SECTION_ID } from '../db/indexedDb';
import {
  AddWordEntryMode,
  getSavedAddWordEntryMode,
  saveAddWordEntryMode,
} from '../services/bulkAdd';
import SectionPickerField from './SectionPickerField';

const BulkAddPanel = lazy(() => import('./BulkAddPanel'));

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
  const [hasEnteredBulkMode, setHasEnteredBulkMode] = useState<boolean>(() => entryMode === 'bulk');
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
    if (mode === 'bulk') {
      setHasEnteredBulkMode(true);
    }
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
    <div className="bg-voco-card rounded-card shadow-card border border-voco-border p-4 sm:p-5 mb-4 transition-colors">
      {/* Section Header */}
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center space-x-2">
          <div className="w-2 h-2 rounded-pill bg-voco-accent" />
          <h2 className="text-sm font-bold font-display text-voco-primary tracking-tight">
            Add Words
          </h2>
        </div>
        {isBulkRunning && entryMode !== 'bulk' && (
          <button
            type="button"
            onClick={() => handleSelectMode('bulk')}
            className="min-h-[44px] text-[11px] font-semibold px-3 py-1 rounded-pill bg-voco-accent-soft text-voco-accent border border-voco-accent-border animate-pulse"
          >
            Bulk adding in progress...
          </button>
        )}
      </div>

      {/* 3-Mode Segmented Control (scrollable on narrow screens, zero truncation) */}
      <div
        role="tablist"
        aria-label="Word entry mode"
        className="flex items-center gap-1.5 p-1 rounded-control mb-3.5 overflow-x-auto bg-voco-surface border border-voco-border no-scrollbar"
      >
        <button
          type="button"
          role="tab"
          aria-selected={entryMode === 'ai'}
          onClick={() => handleSelectMode('ai')}
          disabled={isLoading}
          data-testid="entry-mode-ai"
          className={`flex-1 min-w-[92px] min-h-[44px] px-3 py-2 rounded-control flex items-center justify-center gap-1.5 text-[13px] font-semibold whitespace-nowrap transition-colors ${
            entryMode === 'ai'
              ? 'bg-voco-card text-voco-accent shadow-card ring-1 ring-voco-border'
              : 'text-voco-secondary hover:text-voco-primary'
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
          className={`flex-1 min-w-[96px] min-h-[44px] px-3 py-2 rounded-control flex items-center justify-center gap-1.5 text-[13px] font-semibold whitespace-nowrap transition-colors ${
            entryMode === 'manual'
              ? 'bg-voco-card text-voco-accent shadow-card ring-1 ring-voco-border'
              : 'text-voco-secondary hover:text-voco-primary'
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
          className={`flex-1 min-w-[92px] min-h-[44px] px-3 py-2 rounded-control flex items-center justify-center gap-1.5 text-[13px] font-semibold whitespace-nowrap transition-colors ${
            entryMode === 'bulk'
              ? 'bg-voco-card text-voco-accent shadow-card ring-1 ring-voco-border'
              : 'text-voco-secondary hover:text-voco-primary'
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
              className="block text-xs font-semibold text-voco-secondary mb-1.5"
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
                className="flex-1 min-h-[44px] px-3.5 py-2.5 text-sm rounded-control border border-voco-border bg-voco-surface focus:outline-none focus:ring-2 focus:ring-voco-accent-border focus:border-voco-accent transition-colors text-voco-primary placeholder:text-voco-muted disabled:opacity-50"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck="false"
              />
              <button
                type="submit"
                disabled={isLoading || !inputWord.trim()}
                className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-control bg-voco-accent hover:bg-voco-accent-hover disabled:opacity-45 disabled:cursor-not-allowed text-voco-on-accent font-semibold text-sm transition-colors shadow-card shrink-0 min-w-[120px]"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-1.5 animate-spin text-voco-on-accent" />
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
              <div className="mt-2.5 px-3 py-2 bg-voco-warning-soft border border-voco-warning/30 rounded-control flex items-center space-x-2 text-[11px] text-voco-warning">
                <span className="relative flex h-2 w-2 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-pill bg-voco-warning opacity-75"></span>
                  <span className="relative inline-flex rounded-pill h-2 w-2 bg-voco-warning"></span>
                </span>
                <span className="leading-tight">
                  Backend is waking up... Words submitted now will process as soon as ready.
                </span>
              </div>
            )}

            {backendStatus?.state === 'unavailable' && !error && (
              <div className="mt-2.5 px-3 py-2 bg-voco-surface border border-voco-border rounded-control flex items-center justify-between text-[11px] text-voco-secondary">
                <div className="flex items-center space-x-2 min-w-0">
                  <AlertCircle className="w-3.5 h-3.5 text-voco-muted shrink-0" />
                  <span className="truncate">Backend unavailable. Please try again.</span>
                </div>
                {onCheckBackend && (
                  <button
                    type="button"
                    onClick={onCheckBackend}
                    className="min-h-[44px] px-2 text-[11px] font-semibold text-voco-accent hover:underline shrink-0 ml-2 -my-2"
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
              className="block text-xs font-semibold text-voco-secondary mb-1"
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
              className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-control border border-voco-border bg-voco-surface focus:outline-none focus:ring-2 focus:ring-voco-accent-border focus:border-voco-accent transition-all text-voco-primary placeholder:text-voco-muted disabled:opacity-50"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck="false"
              required
            />
          </div>

          <div>
            <label
              htmlFor="meaning-input-manual"
              className="block text-xs font-semibold text-voco-secondary mb-1"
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
              className="w-full px-3.5 py-2 text-sm rounded-control border border-voco-border bg-voco-surface focus:outline-none focus:ring-2 focus:ring-voco-accent-border focus:border-voco-accent transition-all text-voco-primary placeholder:text-voco-muted disabled:opacity-50 resize-none"
              required
            />
          </div>

          <div>
            <label
              htmlFor="example-input-manual"
              className="block text-xs font-semibold text-voco-secondary mb-1"
            >
              Example Sentence <span className="text-voco-muted font-normal">(Optional)</span>
            </label>
            <textarea
              id="example-input-manual"
              rows={2}
              value={manualExample}
              onChange={(e) => setManualExample(e.target.value)}
              placeholder="e.g. The quiet lake was peaceful and serene."
              disabled={isLoading}
              className="w-full px-3.5 py-2 text-sm rounded-control border border-voco-border bg-voco-surface focus:outline-none focus:ring-2 focus:ring-voco-accent-border focus:border-voco-accent transition-all text-voco-primary placeholder:text-voco-muted disabled:opacity-50 resize-none"
            />
          </div>

          <div>
            <label
              htmlFor="hindi-meaning-input-manual"
              className="block text-xs font-semibold text-voco-secondary mb-1"
            >
              Hindi Meaning <span className="text-voco-muted font-normal">(Optional)</span>
            </label>
            <textarea
              id="hindi-meaning-input-manual"
              rows={2}
              value={manualHindiMeaning}
              onChange={(e) => setManualHindiMeaning(e.target.value)}
              placeholder="e.g. शांत और स्थिर — अशांति से मुक्त।"
              disabled={isLoading}
              className="w-full px-3.5 py-2 text-sm font-hindi rounded-control border border-voco-border bg-voco-surface focus:outline-none focus:ring-2 focus:ring-voco-accent-border focus:border-voco-accent transition-all text-voco-primary placeholder:text-voco-muted disabled:opacity-50 resize-none"
            />
          </div>

          <div>
            <label
              htmlFor="hindi-example-input-manual"
              className="block text-xs font-semibold text-voco-secondary mb-1"
            >
              Hindi Example <span className="text-voco-muted font-normal">(Optional)</span>
            </label>
            <textarea
              id="hindi-example-input-manual"
              rows={2}
              value={manualHindiExample}
              onChange={(e) => setManualHindiExample(e.target.value)}
              placeholder="e.g. वह शांत झील के किनारे बैठा था।"
              disabled={isLoading}
              className="w-full px-3.5 py-2 text-sm font-hindi rounded-control border border-voco-border bg-voco-surface focus:outline-none focus:ring-2 focus:ring-voco-accent-border focus:border-voco-accent transition-all text-voco-primary placeholder:text-voco-muted disabled:opacity-50 resize-none"
            />
          </div>

          <div className="pt-0.5">
            <button
              type="submit"
              disabled={isLoading || !inputWord.trim() || !manualMeaning.trim()}
              className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-control bg-voco-accent hover:bg-voco-accent-hover disabled:opacity-45 disabled:cursor-not-allowed text-voco-on-accent font-semibold text-sm transition-all shadow-card min-w-[120px]"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 mr-1.5 animate-spin text-voco-on-accent" />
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

      {/* Bulk Mode Panel (lazy-loaded on first visit, then stays mounted so in-flight batches survive mode/tab switches) */}
      {hasEnteredBulkMode && (
        <div className={entryMode === 'bulk' ? 'block' : 'hidden'}>
          <Suspense
            fallback={
              <div className="py-6 flex items-center justify-center">
                <div className="w-6 h-6 rounded-pill border-2 border-voco-accent border-t-transparent animate-spin" />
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
              onWordsCommitted={safeBulkCommitted}
              onRunningChange={setIsBulkRunning}
              variant="inline"
            />
          </Suspense>
        </div>
      )}

      {/* Validation Error for AI & Manual modes */}
      {entryMode !== 'bulk' && validationError && (
        <div className="mt-3 p-2.5 bg-voco-danger-soft border border-voco-danger/30 rounded-control text-xs text-voco-danger flex items-center space-x-2">
          <AlertCircle className="w-4 h-4 text-voco-danger shrink-0" />
          <span>{validationError}</span>
        </div>
      )}

      {/* Error banner with retry for AI & Manual modes */}
      {entryMode !== 'bulk' && error && !isLoading && (
        <div className="mt-3 p-3 bg-voco-danger-soft border border-voco-danger/30 rounded-control flex items-start justify-between gap-2 text-voco-danger">
          <div className="flex items-start space-x-2 min-w-0">
            <AlertCircle className="w-4 h-4 text-voco-danger shrink-0 mt-0.5" />
            <span className="text-xs break-words leading-snug">{error}</span>
          </div>
          {lastFailedWord && entryMode === 'ai' && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center min-h-[44px] px-3 py-1 bg-voco-danger hover:opacity-90 text-voco-on-accent text-xs font-semibold rounded-control transition-colors shrink-0 shadow-card"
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
