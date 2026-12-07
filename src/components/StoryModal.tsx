import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { RefreshCw, BookOpen, Clock, AlertTriangle } from 'lucide-react';
import type { StoryGenerationResult } from '../services/api';
import { useStoryCooldownSeconds } from '../services/storyCooldown';
import { BottomSheet } from './BottomSheet';

export type StoryResult = StoryGenerationResult;

interface StoryModalProps {
  /** Story data when generation succeeds */
  story: StoryResult | null;
  /** Whether story is currently being generated */
  isGenerating: boolean;
  /** Real generation percentage (0 - 100) */
  progressPercent: number;
  /** Real backend stage status message */
  progressStatus: string;
  /** Error message if generation failed */
  error: string | null;
  /** Remaining cooldown time in seconds (optional; otherwise reads leaf cooldown store) */
  cooldownSeconds?: number;
  /** Total saved words in the vocabulary bank */
  totalSavedWords: number;
  /** Called when user clicks Regenerate */
  onRegenerate: () => void;
  /** Called when user closes the modal */
  onClose: () => void;
}

interface TooltipState {
  word: string;
  meaning: string;
  hindiMeaning?: string;
  x: number;
  y: number;
  showAbove: boolean;
}

function formatCooldown(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export const StoryModal: React.FC<StoryModalProps> = ({
  story,
  isGenerating,
  progressPercent,
  progressStatus,
  error,
  cooldownSeconds,
  totalSavedWords,
  onRegenerate,
  onClose,
}) => {
  const [activeTooltip, setActiveTooltip] = useState<TooltipState | null>(null);

  // Dismiss tooltip on touch scroll
  useEffect(() => {
    const dismissTooltip = () => setActiveTooltip(null);
    window.addEventListener('scroll', dismissTooltip, true);
    return () => window.removeEventListener('scroll', dismissTooltip, true);
  }, []);

  // Create dictionary lookup for fast meaning resolution (English + Hindi)
  const meaningMap = useMemo(() => {
    const map = new Map<string, { meaning: string; hindiMeaning?: string }>();
    if (!story?.wordsUsed) return map;
    for (const item of story.wordsUsed) {
      if (item && item.word) {
        map.set(item.word.toLowerCase().trim(), {
          meaning: item.meaning || '',
          hindiMeaning: (item as { word: string; meaning: string; hindiMeaning?: string }).hindiMeaning,
        });
      }
    }
    return map;
  }, [story?.wordsUsed]);

  // Helper to resolve the meaning for any bold word form (singular, past tense, etc.)
  const resolveMeaning = useCallback(
    (rawWord: string): { meaning: string; hindiMeaning?: string } | null => {
      const lower = rawWord.toLowerCase().trim();
      if (meaningMap.has(lower)) return meaningMap.get(lower)!;

      // Try stem heuristics for inflections
      if (lower.endsWith('s') && meaningMap.has(lower.slice(0, -1))) {
        return meaningMap.get(lower.slice(0, -1))!;
      }
      if (lower.endsWith('ed') && meaningMap.has(lower.slice(0, -2))) {
        return meaningMap.get(lower.slice(0, -2))!;
      }
      if (lower.endsWith('ing') && meaningMap.has(lower.slice(0, -3))) {
        return meaningMap.get(lower.slice(0, -3))!;
      }

      // Check substring matches
      for (const [key, val] of meaningMap.entries()) {
        if (lower.includes(key) || key.includes(lower)) return val;
      }
      return null;
    },
    [meaningMap]
  );

  // Show tooltip positioning near the touched or hovered element
  const showTooltipForElement = useCallback(
    (rawWord: string, el: HTMLElement) => {
      const entry = resolveMeaning(rawWord);
      if (!entry) return;

      const rect = el.getBoundingClientRect();
      const showAbove = rect.top > 120;
      const targetY = showAbove ? rect.top - 8 : rect.bottom + 8;
      const rawX = rect.left + rect.width / 2;
      // Clamp x so tooltip stays safely on screen
      const clampedX = Math.max(120, Math.min(window.innerWidth - 120, rawX));

      setActiveTooltip({
        word: rawWord,
        meaning: entry.meaning,
        hindiMeaning: entry.hindiMeaning,
        x: clampedX,
        y: targetY,
        showAbove,
      });
    },
    [resolveMeaning]
  );

  const hideTooltip = useCallback(() => {
    setActiveTooltip(null);
  }, []);

  // Parse story text into paragraphs and interactive words
  const parsedParagraphs = useMemo(() => {
    if (!story?.story) return [];
    const paragraphs = story.story.split(/\n\s*\n/).filter((p) => p.trim());

    return paragraphs.map((para, pIdx) => {
      const segments: Array<{ type: 'text' | 'word'; text: string; rawWord?: string }> = [];
      const regex = /\*\*(.+?)\*\*/g;
      let lastIndex = 0;
      let match: RegExpExecArray | null;

      while ((match = regex.exec(para)) !== null) {
        if (match.index > lastIndex) {
          segments.push({
            type: 'text',
            text: para.slice(lastIndex, match.index),
          });
        }
        segments.push({
          type: 'word',
          text: match[1],
          rawWord: match[1],
        });
        lastIndex = match.index + match[0].length;
      }

      if (lastIndex < para.length) {
        segments.push({
          type: 'text',
          text: para.slice(lastIndex),
        });
      }

      return { key: pIdx, segments };
    });
  }, [story?.story]);

  const liveCooldownSeconds = useStoryCooldownSeconds(cooldownSeconds);
  const wordsUsedCount = story?.wordsUsedCount ?? story?.wordsUsed?.length ?? 0;
  const totalWordsCount = story?.totalWords ?? totalSavedWords;
  const isCooldownActive = liveCooldownSeconds > 0;

  const titleNode = (
    <div className="min-w-0">
      <h2 className="text-sm font-bold font-display text-voco-primary leading-tight truncate">
        {isGenerating
          ? 'Writing your story...'
          : story
          ? story.title
          : 'AI Story Generator'}
      </h2>
      {story && !isGenerating && (
        <div className="flex flex-wrap items-center gap-2 mt-1">
          <span className="text-[11px] font-semibold text-voco-success bg-voco-success-soft px-2 py-0.5 rounded-pill border border-voco-success/30">
            {wordsUsedCount} of {totalWordsCount} words included
          </span>
          {story.validationSummary && (
            story.validationSummary.missing.length === 0 ? (
              <span className="text-[11px] font-semibold text-voco-success bg-voco-success-soft px-2 py-0.5 rounded-pill border border-voco-success/30">
                ✓ All words used
              </span>
            ) : (
              <span className="text-[11px] font-semibold text-voco-warning bg-voco-warning-soft px-2 py-0.5 rounded-pill border border-voco-warning/30">
                ⚠ {story.validationSummary.missing.length} word{story.validationSummary.missing.length === 1 ? '' : 's'} missed
              </span>
            )
          )}
        </div>
      )}
    </div>
  );

  return (
    <>
      <BottomSheet
        isOpen={true}
        onClose={onClose}
        variant="dialog"
        maxWidthClass="sm:max-w-lg"
        zIndexOverlay={50}
        zIndexSheet={55}
        closeDisabled={isGenerating}
        closeOnBackdropClick={!isGenerating}
        closeOnEscape={!isGenerating}
        ariaLabel={isGenerating ? 'Writing your story' : story?.title || 'AI Story Generator'}
        headerIcon={
          <div className="w-8 h-8 rounded-control bg-voco-accent-soft flex items-center justify-center text-voco-accent">
            <BookOpen className="w-4 h-4" />
          </div>
        }
        title={titleNode}
        bodyClassName="flex-1 overflow-y-auto px-5 py-4 space-y-5 overscroll-contain"
        footer={
          !isGenerating ? (
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 min-h-[44px] py-2.5 px-4 border border-voco-border hover:border-voco-border-strong hover:bg-voco-surface text-voco-primary text-xs font-bold rounded-control transition-all cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={onRegenerate}
                disabled={isCooldownActive}
                className={`flex-1 min-h-[44px] py-2.5 px-4 text-voco-on-accent text-xs font-bold rounded-control transition-all shadow-card flex items-center justify-center gap-1.5 ${
                  isCooldownActive
                    ? 'bg-voco-border-strong cursor-not-allowed opacity-75'
                    : 'bg-voco-accent hover:bg-voco-accent-hover cursor-pointer'
                }`}
              >
                {isCooldownActive ? (
                  <>
                    <Clock className="w-3.5 h-3.5" />
                    <span>Create another in {formatCooldown(liveCooldownSeconds)}</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Regenerate Story</span>
                  </>
                )}
              </button>
            </div>
          ) : undefined
        }
      >
        {/* Progress / Loading State */}
        {isGenerating && (
          <div className="flex flex-col items-center justify-center py-10 px-2 text-center animate-fade-in">
            <div className="w-14 h-14 rounded-card bg-voco-accent-soft border border-voco-accent-border flex items-center justify-center text-voco-accent mb-4 shadow-card">
              <BookOpen className="w-7 h-7 animate-pulse" />
            </div>

            <h3 className="text-base font-bold font-display text-voco-primary mb-1">
              Creating your story...
            </h3>

            <p className="text-3xl font-extrabold text-voco-accent my-2 font-mono">
              {progressPercent}%
            </p>

            {/* Real Progress Bar */}
            <div className="w-full max-w-xs h-3 bg-voco-surface rounded-pill overflow-hidden border border-voco-border shadow-inner mb-3 p-0.5">
              <div
                className="h-full bg-voco-accent rounded-pill transition-all duration-300 ease-out shadow-card"
                style={{ width: `${Math.max(4, Math.min(100, progressPercent))}%` }}
              />
            </div>

            <p className="text-xs font-semibold text-voco-muted min-h-[1.25rem]">
              {progressStatus || 'Preparing your vocabulary...'}
            </p>

            {totalSavedWords >= 20 && (
              <div className="mt-4 p-3.5 bg-voco-accent-soft rounded-card border border-voco-accent-border text-[11px] text-voco-secondary leading-relaxed max-w-xs text-center shadow-card">
                <span>
                  You have {totalSavedWords} saved words! 📚 Creating a complete story with all your vocabulary takes a little longer. We&apos;re connecting your words into one adventure.
                </span>
              </div>
            )}
          </div>
        )}

        {/* Error State */}
        {!isGenerating && error && (
          <div className="flex flex-col items-center gap-3 py-10 text-center animate-fade-in">
            <div className="w-12 h-12 rounded-card bg-voco-warning-soft border border-voco-warning/30 flex items-center justify-center text-voco-warning mb-1">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-voco-primary">
              Story Generation Paused
            </h3>
            <p className="text-xs text-voco-muted max-w-xs">{error}</p>
            <button
              type="button"
              onClick={onRegenerate}
              disabled={isCooldownActive}
              className="mt-2 min-h-[44px] px-5 py-2.5 bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent text-xs font-bold rounded-control transition-all shadow-card"
            >
              Try Again
            </button>
          </div>
        )}

        {/* Complete Story Display */}
        {!isGenerating && story && !error && (
          <div className="space-y-5 animate-fade-in">
            {/* Tip info bar */}
            <div className="px-3.5 py-2 rounded-control bg-voco-accent-soft border border-voco-accent-border flex items-center justify-between text-[11px] text-voco-accent">
              <span>💡 Touch any bold word to view its saved meaning</span>
            </div>

            {/* Story Narrative Box */}
            <div className="bg-voco-surface rounded-card p-4 sm:p-5 border border-voco-border shadow-card">
              <div className="space-y-3.5 text-sm sm:text-[15px] leading-relaxed text-voco-secondary">
                {parsedParagraphs.map(({ key, segments }) => (
                  <p key={key} className="text-justify">
                    {segments.map((seg, sIdx) => {
                      if (seg.type === 'text') {
                        return <span key={sIdx}>{seg.text}</span>;
                      }

                      const wordMeaning = seg.rawWord ? resolveMeaning(seg.rawWord) : null;
                      if (!wordMeaning) {
                        return (
                          <strong
                            key={sIdx}
                            className="font-bold text-voco-primary"
                          >
                            {seg.text}
                          </strong>
                        );
                      }

                      return (
                        <span
                          key={sIdx}
                          role="button"
                          tabIndex={0}
                          className="inline-block font-bold text-voco-accent underline decoration-voco-accent/40 decoration-1 underline-offset-2 cursor-pointer select-none transition-transform active:scale-95 px-0.5"
                          onTouchStart={(e) => {
                            e.preventDefault();
                            showTooltipForElement(seg.rawWord || seg.text, e.currentTarget);
                          }}
                          onTouchEnd={hideTooltip}
                          onTouchCancel={hideTooltip}
                          onMouseEnter={(e) => {
                            showTooltipForElement(seg.rawWord || seg.text, e.currentTarget);
                          }}
                          onMouseLeave={hideTooltip}
                          onClick={(e) => {
                            e.stopPropagation();
                            showTooltipForElement(seg.rawWord || seg.text, e.currentTarget);
                          }}
                        >
                          {seg.text}
                        </span>
                      );
                    })}
                  </p>
                ))}
              </div>
            </div>

            {/* Vocabulary Used Glossary */}
            {story.wordsUsed && story.wordsUsed.length > 0 && (
              <div>
                <h3 className="text-xs font-bold text-voco-muted uppercase tracking-wide mb-2.5 flex items-center gap-1.5">
                  <span>📚</span> Included Vocabulary ({story.wordsUsed.length})
                </h3>
                <div className="grid gap-2 max-h-56 overflow-y-auto pr-1">
                  {story.wordsUsed.map((w, i) => (
                    <div
                      key={i}
                      className="flex items-start gap-2.5 px-3 py-2 rounded-control bg-voco-card border border-voco-border"
                    >
                      <span className="text-[11px] font-extrabold text-voco-accent shrink-0 mt-0.5 w-4 text-center">
                        {i + 1}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-voco-primary">
                          {w.word}
                        </p>
                        <p className="text-[11px] text-voco-muted leading-snug">
                          {w.meaning}
                        </p>
                        {(w as { word: string; meaning: string; hindiMeaning?: string }).hindiMeaning && (
                          <p
                            lang="hi"
                            className="text-[10px] font-hindi text-voco-muted leading-snug italic mt-0.5"
                          >
                            {(w as { word: string; meaning: string; hindiMeaning?: string }).hindiMeaning}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </BottomSheet>

      {/* Floating Tooltip Popup for Pressed Word */}
      {activeTooltip && (
        <div
          className="fixed z-[80] pointer-events-none transform -translate-x-1/2 transition-opacity duration-150"
          style={{
            left: `${activeTooltip.x}px`,
            top: `${activeTooltip.y}px`,
            transform: `translate(-50%, ${activeTooltip.showAbove ? '-100%' : '0'})`,
          }}
        >
          <div className="bg-voco-card/95 text-voco-primary p-3 rounded-card shadow-elevated border border-voco-border-strong max-w-[260px] text-center backdrop-blur-sm animate-scale-in">
            <p className="text-xs font-bold text-voco-accent capitalize mb-0.5">
              {activeTooltip.word}
            </p>
            <p className="text-[11px] leading-snug text-voco-primary">
              {activeTooltip.meaning}
            </p>
            {activeTooltip.hindiMeaning && (
              <p lang="hi" className="text-[10px] font-hindi leading-snug text-voco-muted mt-1 italic">
                {activeTooltip.hindiMeaning}
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
};

export default StoryModal;
