import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  FolderCheck,
  Loader2,
  RefreshCw,
  Square,
  Sparkles,
  WifiOff,
  XCircle,
} from 'lucide-react';
import type { BulkWordFailure, GenerationErrorType, WordSection } from '../types';
import { addWordsToSection, getAllWords, saveWord } from '../db/indexedDb';
import { BatchProgressStatus, generateVocabularyBatch } from '../services/api';
import { MAX_BULK_WORDS, parseBulkWordsInput } from '../services/bulkAdd';
import SectionPickerField, { formatSelectedSectionsSummary } from './SectionPickerField';

const BATCH_SIZE = 3;
const INTER_BATCH_DELAY_MS = 1500;

interface BulkRunSummary {
  savedNewCount: number;
  attachedExistingCount: number;
  skippedExistingCount: number;
  failedCount: number;
  stoppedEarly: boolean;
  remainingCount: number;
  sectionSummaryLabel: string;
}

const ERROR_BADGE_MAP: Record<
  GenerationErrorType,
  { label: string; badgeClass: string; Icon: React.ElementType }
> = {
  RATE_LIMIT: {
    label: 'Rate Limit',
    badgeClass: 'bg-voco-warning-soft border-voco-warning/30 text-voco-warning',
    Icon: Clock,
  },
  SERVER_ERROR: {
    label: 'Server Error',
    badgeClass: 'bg-voco-danger-soft border-voco-danger/30 text-voco-danger',
    Icon: AlertCircle,
  },
  NETWORK_FAILURE: {
    label: 'Network / Timeout',
    badgeClass: 'bg-voco-warning-soft border-voco-warning/30 text-voco-warning',
    Icon: WifiOff,
  },
  MALFORMED_JSON: {
    label: 'Bad Format',
    badgeClass: 'bg-voco-accent-soft border-voco-accent-border text-voco-accent',
    Icon: AlertTriangle,
  },
  MISSING_FIELDS: {
    label: 'Incomplete Data',
    badgeClass: 'bg-voco-info-soft border-voco-info/30 text-voco-info',
    Icon: XCircle,
  },
};

function sleepInterruptible(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function getStatusNotice(status: BatchProgressStatus): {
  text: string;
  tone: 'accent' | 'warning';
} {
  switch (status) {
    case 'waking':
      return {
        text: 'AI server is waking up (can take up to 60 seconds). Keeping your queue active...',
        tone: 'warning',
      };
    case 'rate_limited':
      return {
        text: 'AI service asked us to slow down briefly. Waiting before the next batch...',
        tone: 'warning',
      };
    case 'retrying':
      return {
        text: 'Temporary connection issue — retrying current batch cleanly...',
        tone: 'warning',
      };
    default:
      return {
        text: 'Generating English & Hindi meanings in safe batches of 3...',
        tone: 'accent',
      };
  }
}

export interface BulkAddPanelProps {
  sections: WordSection[];
  sectionWordCounts: Record<string, number>;
  selectedSectionIds: string[];
  onChangeSectionIds: (sectionIds: string[]) => void;
  onCreateSection: (name: string) => Promise<WordSection>;
  totalWordsCount?: number;
  onWordsCommitted: () => Promise<unknown> | void;
  onRunningChange?: (running: boolean) => void;
  variant?: 'inline' | 'modal';
  onCancelModal?: () => void;
}

export const BulkAddPanel: React.FC<BulkAddPanelProps> = ({
  sections,
  sectionWordCounts,
  selectedSectionIds,
  onChangeSectionIds,
  onCreateSection,
  totalWordsCount,
  onWordsCommitted,
  onRunningChange,
  variant = 'inline',
  onCancelModal,
}) => {
  const [rawText, setRawText] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [progressProcessed, setProgressProcessed] = useState(0);
  const [progressTotal, setProgressTotal] = useState(0);
  const [batchStatus, setBatchStatus] = useState<BatchProgressStatus>('generating');
  const [failures, setFailures] = useState<BulkWordFailure[]>([]);
  const [summary, setSummary] = useState<BulkRunSummary | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const isRunningRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    onRunningChange?.(isRunning);
  }, [isRunning, onRunningChange]);

  const parsed = useMemo(() => parseBulkWordsInput(rawText), [rawText]);
  const sectionSummary = useMemo(
    () => formatSelectedSectionsSummary(sections, selectedSectionIds),
    [sections, selectedSectionIds]
  );

  const handleStop = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const runWordsQueue = useCallback(
    async (wordsToProcess: string[]) => {
      if (isRunningRef.current || wordsToProcess.length === 0) {
        return;
      }

      isRunningRef.current = true;
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setIsRunning(true);
      setFailures([]);
      setSummary(null);
      setBannerError(null);
      setBatchStatus('generating');

      const targetSectionIds = [...selectedSectionIds];
      const activeSectionLabel =
        targetSectionIds.length === 0
          ? 'All Words'
          : targetSectionIds.length === 1
            ? sections.find((s) => s.id === targetSectionIds[0])?.name || 'selected section'
            : `${targetSectionIds.length} sections`;

      let savedNewCount = 0;
      let attachedExistingCount = 0;
      let skippedExistingCount = 0;
      const runFailures: BulkWordFailure[] = [];
      let stoppedEarly = false;

      try {
        const existingList = await getAllWords();
        const existingMap = new Map(
          existingList.map((item) => [item.wordLower || item.word.trim().toLowerCase(), item])
        );

        const existingWordIds: string[] = [];
        const newWordsQueue: string[] = [];

        for (const w of wordsToProcess) {
          const match = existingMap.get(w.toLowerCase());
          if (match) {
            existingWordIds.push(match.id);
          } else {
            newWordsQueue.push(w);
          }
        }

        // Attach already-saved words to newly selected custom sections immediately without calling AI
        if (existingWordIds.length > 0) {
          if (targetSectionIds.length > 0) {
            for (const secId of targetSectionIds) {
              await addWordsToSection(existingWordIds, secId);
            }
            attachedExistingCount = existingWordIds.length;
            await onWordsCommitted();
          } else {
            skippedExistingCount = existingWordIds.length;
          }
        }

        if (newWordsQueue.length === 0) {
          setRawText('');
          setSummary({
            savedNewCount: 0,
            attachedExistingCount,
            skippedExistingCount,
            failedCount: 0,
            stoppedEarly: false,
            remainingCount: 0,
            sectionSummaryLabel: activeSectionLabel,
          });
          return;
        }

        // Immediate offline guard before firing network batches
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          const offlineFailures: BulkWordFailure[] = newWordsQueue.map((w) => ({
            word: w,
            type: 'NETWORK_FAILURE',
            reason: 'Offline: No internet connection. Please connect and retry.',
          }));
          setFailures(offlineFailures);
          setRawText(newWordsQueue.join('\n'));
          setBannerError('You are offline. Connect to the internet and tap Retry failed.');
          setSummary({
            savedNewCount,
            attachedExistingCount,
            skippedExistingCount,
            failedCount: offlineFailures.length,
            stoppedEarly: false,
            remainingCount: newWordsQueue.length,
            sectionSummaryLabel: activeSectionLabel,
          });
          return;
        }

        setProgressTotal(newWordsQueue.length);
        setProgressProcessed(0);

        let completedQueueIndex = 0;

        for (let i = 0; i < newWordsQueue.length; i += BATCH_SIZE) {
          if (controller.signal.aborted) {
            stoppedEarly = true;
            break;
          }

          const batch = newWordsQueue.slice(i, i + BATCH_SIZE);
          setBatchStatus('generating');

          const result = await generateVocabularyBatch(batch, {
            signal: controller.signal,
            onStatus: (status) => setBatchStatus(status),
          });

          if (result.aborted || controller.signal.aborted) {
            // Save any words that succeeded before abort if returned
            if (result.successful.length > 0) {
              const newlySavedIds: string[] = [];
              for (const item of result.successful) {
                const saved = await saveWord(item);
                newlySavedIds.push(saved.id);
                savedNewCount += 1;
              }
              if (targetSectionIds.length > 0 && newlySavedIds.length > 0) {
                for (const secId of targetSectionIds) {
                  await addWordsToSection(newlySavedIds, secId);
                }
              }
              await onWordsCommitted();
              const returnedSet = new Set(result.successful.map((s) => s.word.toLowerCase()));
              for (const bw of batch) {
                if (!returnedSet.has(bw.toLowerCase())) {
                  runFailures.push({
                    word: bw,
                    type: 'NETWORK_FAILURE',
                    reason: 'Stopped before this word finished.',
                  });
                }
              }
              completedQueueIndex = i + batch.length;
            }
            stoppedEarly = true;
            break;
          }

          if (result.successful.length > 0) {
            const newlySavedIds: string[] = [];
            for (const item of result.successful) {
              const saved = await saveWord(item);
              newlySavedIds.push(saved.id);
              savedNewCount += 1;
            }
            if (targetSectionIds.length > 0 && newlySavedIds.length > 0) {
              for (const secId of targetSectionIds) {
                await addWordsToSection(newlySavedIds, secId);
              }
            }
            await onWordsCommitted();
          }

          if (result.failed.length > 0) {
            runFailures.push(...result.failed);
          }

          completedQueueIndex = i + batch.length;
          setProgressProcessed(Math.min(completedQueueIndex, newWordsQueue.length));

          if (completedQueueIndex < newWordsQueue.length) {
            try {
              await sleepInterruptible(INTER_BATCH_DELAY_MS, controller.signal);
            } catch {
              stoppedEarly = true;
              break;
            }
          }
        }

        const unprocessedWords = stoppedEarly ? newWordsQueue.slice(completedQueueIndex) : [];
        const failedWords = runFailures.map((f) => f.word);
        const preservedWords = [...failedWords, ...unprocessedWords];

        setFailures(runFailures);
        setRawText(preservedWords.join('\n'));
        setSummary({
          savedNewCount,
          attachedExistingCount,
          skippedExistingCount,
          failedCount: runFailures.length,
          stoppedEarly,
          remainingCount: preservedWords.length,
          sectionSummaryLabel: activeSectionLabel,
        });
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Unexpected error while adding words.');
      } finally {
        isRunningRef.current = false;
        abortControllerRef.current = null;
        setIsRunning(false);
      }
    },
    [onWordsCommitted, sections, selectedSectionIds]
  );

  const handleStartAdd = () => {
    if (isRunningRef.current) return;
    if (parsed.words.length === 0 || parsed.exceedsLimit || parsed.invalidTokens.length > 0) {
      return;
    }
    void runWordsQueue(parsed.words);
  };

  const handleRetryFailed = () => {
    if (isRunningRef.current) return;
    const retryWords = parsed.words.length > 0 ? parsed.words : failures.map((f) => f.word);
    if (retryWords.length === 0) return;
    void runWordsQueue(retryWords);
  };

  const hasInvalidTokens = parsed.invalidTokens.length > 0;
  const canSubmit =
    !isRunning &&
    parsed.words.length > 0 &&
    !parsed.exceedsLimit &&
    !hasInvalidTokens;

  const progressPercent =
    progressTotal > 0 ? Math.min(100, Math.round((progressProcessed / progressTotal) * 100)) : 0;

  const statusNotice = getStatusNotice(batchStatus);
  const wordCountLabel = parsed.words.length === 1 ? '1 word' : `${parsed.words.length} words`;

  return (
    <div className="space-y-4">
      {/* Section Picker */}
      <SectionPickerField
        sections={sections}
        sectionWordCounts={sectionWordCounts}
        selectedSectionIds={selectedSectionIds}
        onChange={onChangeSectionIds}
        onCreateSection={onCreateSection}
        totalWordsCount={totalWordsCount}
        disabled={isRunning}
      />

      {/* Multi-line / comma-separated textarea */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor={`bulk-words-input-${variant}`}
            className="text-[12px] font-semibold uppercase tracking-wider text-voco-muted"
          >
            Words List
          </label>
          <span
            data-testid="bulk-word-count"
            className={`text-[12px] font-semibold px-2.5 py-0.5 rounded-pill border ${
              parsed.exceedsLimit
                ? 'bg-voco-danger-soft text-voco-danger border-voco-danger/30'
                : 'bg-voco-surface text-voco-secondary border-voco-border-subtle'
            }`}
          >
            {wordCountLabel}
          </span>
        </div>

        <textarea
          id={`bulk-words-input-${variant}`}
          rows={variant === 'modal' ? 6 : 5}
          disabled={isRunning}
          value={rawText}
          onChange={(e) => {
            setRawText(e.target.value);
            if (bannerError) setBannerError(null);
          }}
          placeholder="One word per line or comma-separated (up to 100 words at a time)..."
          data-testid="bulk-words-textarea"
          className="w-full px-3.5 py-3 rounded-control border border-voco-border bg-voco-surface text-[15px] text-voco-primary placeholder:text-voco-muted font-medium leading-relaxed resize-y focus:outline-none focus:border-voco-accent disabled:opacity-60"
        />

        {/* Dedup notice */}
        {parsed.duplicateCount > 0 && (
          <p
            data-testid="bulk-dedup-notice"
            className="text-[12px] font-medium text-voco-muted"
          >
            Ignored {parsed.duplicateCount} duplicate{' '}
            {parsed.duplicateCount === 1 ? 'entry' : 'entries'} in your list.
          </p>
        )}
      </div>

      {/* Invalid / Non-English rejection alert */}
      {hasInvalidTokens && (
        <div
          role="alert"
          data-testid="bulk-invalid-alert"
          className="p-3 rounded-control border border-voco-danger/35 bg-voco-danger-soft flex items-start gap-2.5 text-[13px] text-voco-danger"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">
              Only English words (2–50 letters) can be added. Remove non-English or invalid entries:
            </p>
            <p className="text-[12px] break-words">
              {parsed.invalidTokens.slice(0, 5).join(', ')}
              {parsed.invalidTokens.length > 5
                ? ` (+${parsed.invalidTokens.length - 5} more)`
                : ''}
            </p>
          </div>
        </div>
      )}

      {/* Over-100 limit alert */}
      {parsed.exceedsLimit && (
        <div
          role="alert"
          data-testid="bulk-limit-alert"
          className="p-3 rounded-control border border-voco-danger/35 bg-voco-danger-soft flex items-start gap-2.5 text-[13px] text-voco-danger"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <p className="font-medium">
            Up to {MAX_BULK_WORDS} words can be added at a time (you entered {parsed.words.length}).
            Please split your list into smaller batches.
          </p>
        </div>
      )}

      {/* General banner error */}
      {bannerError && (
        <div
          role="alert"
          className="p-3 rounded-control border border-voco-danger/35 bg-voco-danger-soft flex items-start gap-2.5 text-[13px] text-voco-danger"
        >
          <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />
          <p className="font-medium">{bannerError}</p>
        </div>
      )}

      {/* Live Batch Progress */}
      {isRunning && (
        <div
          role="status"
          data-testid="bulk-progress-card"
          className="p-3.5 rounded-control border border-voco-accent-border bg-voco-accent-soft space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2 text-[13px] font-semibold text-voco-primary">
            <span className="flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-voco-accent shrink-0" />
              {progressTotal > 0
                ? `Adding ${Math.min(progressProcessed + 1, progressTotal)} of ${progressTotal}...`
                : 'Checking saved words...'}
            </span>
            <span className="text-[12px] text-voco-accent">{progressPercent}%</span>
          </div>

          <div className="w-full h-2 rounded-pill overflow-hidden bg-voco-card border border-voco-border-subtle">
            <div
              className="h-full bg-voco-accent transition-all duration-300"
              style={{ width: `${Math.max(4, progressPercent)}%` }}
            />
          </div>

          <p
            className={`text-[12px] font-medium ${
              statusNotice.tone === 'warning' ? 'text-voco-warning' : 'text-voco-secondary'
            }`}
          >
            {statusNotice.text}
          </p>
        </div>
      )}

      {/* Run Summary */}
      {summary && !isRunning && (
        <div
          data-testid="bulk-summary-card"
          className="p-3.5 rounded-control border border-voco-border bg-voco-surface space-y-2"
        >
          <div className="flex items-center gap-2 text-[14px] font-semibold text-voco-primary">
            {summary.failedCount === 0 && !summary.stoppedEarly ? (
              <CheckCircle2 className="w-4 h-4 text-voco-success shrink-0" />
            ) : (
              <FolderCheck className="w-4 h-4 text-voco-accent shrink-0" />
            )}
            <span>
              {summary.stoppedEarly
                ? `Stopped cleanly — ${summary.remainingCount} ${summary.remainingCount === 1 ? 'word' : 'words'} kept in editor`
                : 'Bulk add finished'}
            </span>
          </div>

          <ul className="text-[13px] text-voco-secondary space-y-1">
            {summary.savedNewCount > 0 && (
              <li>
                Saved {summary.savedNewCount} new{' '}
                {summary.savedNewCount === 1 ? 'word' : 'words'} to {summary.sectionSummaryLabel}.
              </li>
            )}
            {summary.attachedExistingCount > 0 && (
              <li>
                {summary.attachedExistingCount}{' '}
                {summary.attachedExistingCount === 1 ? 'word was' : 'words were'} already saved, added
                to {summary.sectionSummaryLabel}.
              </li>
            )}
            {summary.skippedExistingCount > 0 && (
              <li>
                {summary.skippedExistingCount}{' '}
                {summary.skippedExistingCount === 1 ? 'word was' : 'words were'} already saved in
                All Words (skipped).
              </li>
            )}
            {summary.failedCount > 0 && (
              <li className="text-voco-danger font-medium">
                {summary.failedCount} {summary.failedCount === 1 ? 'word' : 'words'} failed and kept
                in the box above so you can retry.
              </li>
            )}
          </ul>
        </div>
      )}

      {/* Failure Breakdown List */}
      {failures.length > 0 && !isRunning && (
        <div className="space-y-2">
          <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
            {failures.map((item, idx) => {
              const cfg = ERROR_BADGE_MAP[item.type] || ERROR_BADGE_MAP.SERVER_ERROR;
              const Icon = cfg.Icon;
              return (
                <div
                  key={`${item.word}-${idx}`}
                  className="p-2.5 rounded-control border border-voco-border-subtle bg-voco-surface flex items-start justify-between gap-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-voco-primary truncate">
                      {item.word}
                    </p>
                    <p className="text-[12px] text-voco-muted break-words">
                      {item.reason}
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-pill text-[11px] font-semibold border shrink-0 ${cfg.badgeClass}`}
                  >
                    <Icon className="w-3 h-3" />
                    {cfg.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Primary Action Buttons */}
      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        {isRunning ? (
          <button
            type="button"
            onClick={handleStop}
            data-testid="bulk-stop-button"
            className="flex-1 min-h-[46px] px-4 py-2.5 rounded-control font-semibold text-[14px] bg-voco-danger hover:opacity-90 text-voco-on-accent flex items-center justify-center gap-2 transition-colors"
          >
            <Square className="w-4 h-4 fill-current" />
            Stop
          </button>
        ) : (
          <>
            {variant === 'modal' && onCancelModal && (
              <button
                type="button"
                onClick={onCancelModal}
                data-testid="bulk-modal-cancel"
                className="min-h-[46px] px-4 py-2.5 rounded-control font-semibold text-[14px] border border-voco-border bg-voco-surface hover:bg-voco-hover text-voco-secondary transition-colors"
              >
                Close
              </button>
            )}

            {failures.length > 0 && parsed.words.length > 0 && (
              <button
                type="button"
                onClick={handleRetryFailed}
                data-testid="bulk-retry-button"
                className="min-h-[46px] px-4 py-2.5 rounded-control font-semibold text-[14px] border border-voco-accent-border bg-voco-accent-soft text-voco-accent hover:brightness-95 flex items-center justify-center gap-2 transition-all"
              >
                <RefreshCw className="w-4 h-4" />
                Retry failed
              </button>
            )}

            <button
              type="button"
              disabled={!canSubmit}
              onClick={handleStartAdd}
              data-testid="bulk-submit-button"
              className="flex-1 min-h-[46px] px-4 py-2.5 rounded-control font-semibold text-[14px] bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent flex items-center justify-center gap-2 transition-colors disabled:opacity-45 disabled:cursor-not-allowed shadow-card"
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span className="truncate">
                {parsed.words.length === 0
                  ? `Add Words${sectionSummary.buttonSuffix}`
                  : `Add ${parsed.words.length} ${parsed.words.length === 1 ? 'Word' : 'Words'}${sectionSummary.buttonSuffix}`}
              </span>
            </button>
          </>
        )}
      </div>
    </div>
  );
};

export default BulkAddPanel;
