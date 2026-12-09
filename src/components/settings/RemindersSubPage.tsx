import React, { useState, useEffect, useCallback } from 'react';
import {
  Bell,
  Clock,
  Play,
  Square,
  CheckCircle2,
  Volume2,
  ArrowLeft,
  Tag,
  Lock,
} from 'lucide-react';
import type { WordSection } from '../../types';
import { ALL_WORDS_SECTION_ID } from '../../db/indexedDb';
import { formatReminderSectionsSummaryWithCount } from '../../services/reminderSelection';
import {
  openChannelSettings,
  BACKLOG_PAUSE_OPTIONS,
  computeStrictCountsSummary,
  getSavedBacklogPauseLimit,
  setBacklogPauseLimit,
  getStrictCountsState,
  type StrictCountsState,
} from '../../services/notifications';

const PRESET_INTERVALS = [1, 2, 3, 5, 10, 15, 30];

export interface RemindersSubPageProps {
  native: boolean;
  isActiveTab: boolean;
  totalWords: number;
  reminderInterval: number;
  onChangeInterval: (minutes: number) => void;
  remindersActive: boolean;
  onStartReminders: () => Promise<void>;
  onStopReminders: () => void;
  sections: WordSection[];
  selectedReminderSectionIds: string[];
  onOpenReminderSectionsPicker?: () => void;
  strictMode: boolean;
  onToggleStrictMode?: (enabled: boolean) => Promise<void>;
  reminderPoolCount?: number;
  refreshNonce?: number;
  onBack: () => void;
}

function getIsPageVisible(): boolean {
  if (typeof document === 'undefined') return true;
  return document.visibilityState === 'visible' && !document.hidden;
}

export const RemindersSubPage: React.FC<RemindersSubPageProps> = ({
  native,
  isActiveTab,
  totalWords,
  reminderInterval,
  onChangeInterval,
  remindersActive,
  onStartReminders,
  onStopReminders,
  sections,
  selectedReminderSectionIds = [ALL_WORDS_SECTION_ID],
  onOpenReminderSectionsPicker,
  strictMode,
  onToggleStrictMode,
  reminderPoolCount,
  refreshNonce = 0,
  onBack,
}) => {
  const [strictCounts, setStrictCounts] = useState<StrictCountsState>(() =>
    computeStrictCountsSummary(0, 0, getSavedBacklogPauseLimit(), strictMode)
  );
  const [isVisible, setIsVisible] = useState<boolean>(() => getIsPageVisible());

  const refreshStrictCounts = useCallback(async () => {
    const latest = await getStrictCountsState();
    setStrictCounts(latest);
  }, []);

  // Track foreground visibility (screen hidden / backgrounded / pagehide)
  useEffect(() => {
    const syncVisibility = () => {
      setIsVisible(getIsPageVisible());
    };
    const markHidden = () => {
      setIsVisible(false);
    };
    const markVisibleIfAllowed = () => {
      setIsVisible(getIsPageVisible());
    };

    document.addEventListener('visibilitychange', syncVisibility);
    window.addEventListener('pagehide', markHidden);
    window.addEventListener('pageshow', markVisibleIfAllowed);
    window.addEventListener('blur', markHidden);
    window.addEventListener('focus', markVisibleIfAllowed);
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
      window.removeEventListener('pagehide', markHidden);
      window.removeEventListener('pageshow', markVisibleIfAllowed);
      window.removeEventListener('blur', markHidden);
      window.removeEventListener('focus', markVisibleIfAllowed);
    };
  }, []);

  // Only refresh & run the 2.5s strict polling when Reminders subpage is actively open AND visible
  useEffect(() => {
    if (!isActiveTab || !isVisible) {
      return;
    }

    refreshStrictCounts();

    if (!strictMode) {
      return;
    }

    const poll = setInterval(() => {
      if (getIsPageVisible()) {
        refreshStrictCounts();
      }
    }, 2500);

    return () => {
      clearInterval(poll);
    };
  }, [isActiveTab, isVisible, strictMode, remindersActive, reminderPoolCount, refreshNonce, refreshStrictCounts]);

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
            Reminders
          </h3>
        </div>
        <span
          className={`inline-flex items-center px-2.5 py-1 rounded-pill text-xs font-bold border ${
            remindersActive
              ? 'bg-voco-success-soft text-voco-success border-voco-success/30'
              : 'bg-voco-surface text-voco-muted border-voco-border'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-pill mr-1.5 ${
              remindersActive ? 'bg-voco-success animate-pulse' : 'bg-voco-muted'
            }`}
          />
          {remindersActive ? 'Running' : 'Stopped'}
        </span>
      </div>

      {/* ── 4-Step Horizontal Diagram ── */}
      <div className="p-3.5 sm:p-4 rounded-card border border-voco-subtle bg-voco-card shadow-card transition-all space-y-2.5">
        <div className="text-[11px] font-bold text-voco-muted uppercase tracking-wider text-center">
          Practice Cycle
        </div>

        <div className="grid grid-cols-4 gap-1.5 items-center">
          <div
            className={`p-2 rounded-control flex flex-col items-center justify-center text-center transition-all border ${
              remindersActive
                ? 'bg-voco-accent-soft border-voco-accent text-voco-accent'
                : 'bg-voco-surface border-voco-subtle text-voco-muted'
            }`}
          >
            <Play className="w-3.5 h-3.5 mb-1" />
            <span className="text-[10px] font-bold">1. Start</span>
          </div>

          <div
            className={`p-2 rounded-control flex flex-col items-center justify-center text-center transition-all border ${
              remindersActive
                ? 'bg-voco-accent-soft border-voco-accent text-voco-accent'
                : 'bg-voco-surface border-voco-subtle text-voco-muted'
            }`}
          >
            <Clock className="w-3.5 h-3.5 mb-1" />
            <span className="text-[10px] font-bold">{reminderInterval}m</span>
          </div>

          <div className="p-2 rounded-control flex flex-col items-center justify-center text-center transition-all border bg-voco-surface border-voco-subtle text-voco-secondary">
            <Bell className="w-3.5 h-3.5 mb-1 text-voco-warning" />
            <span className="text-[10px] font-bold">Alert</span>
          </div>

          <div className="p-2 rounded-control flex flex-col items-center justify-center text-center transition-all border bg-voco-surface border-voco-subtle text-voco-secondary">
            <CheckCircle2 className="w-3.5 h-3.5 mb-1 text-voco-success" />
            <span className="text-[10px] font-bold">Quiz</span>
          </div>
        </div>
      </div>

      {/* ── Interval Selection ── */}
      <div className="p-3.5 sm:p-4 rounded-card border border-voco-subtle bg-voco-card shadow-card transition-all space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-voco-primary flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-voco-muted" />
            Reminder Interval
          </span>
          <span className="font-bold text-voco-accent">
            Every {reminderInterval} min
          </span>
        </div>

        <div className="grid grid-cols-7 gap-1">
          {PRESET_INTERVALS.map((preset) => {
            const isSelected = reminderInterval === preset;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => onChangeInterval(preset)}
                className={`min-h-[44px] py-2 text-center text-xs font-bold rounded-control transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-voco-accent text-voco-on-accent shadow-xs scale-[1.02]'
                    : 'border border-voco-subtle bg-voco-surface text-voco-secondary hover:bg-voco-hover'
                }`}
              >
                {preset}m
              </button>
            );
          })}
        </div>
      </div>

      {/* ── Large Start / Stop Button ── */}
      <div>
        {remindersActive ? (
          <button
            type="button"
            onClick={onStopReminders}
            className="w-full min-h-[44px] py-3 px-4 rounded-control border border-voco-danger/30 bg-voco-danger-soft hover:opacity-90 text-voco-danger text-xs font-bold transition-all flex items-center justify-center space-x-2 shadow-xs cursor-pointer"
          >
            <Square className="w-4 h-4 fill-current" />
            <span>Stop Practice Reminders</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onStartReminders}
            className="w-full min-h-[44px] py-3 px-4 rounded-control bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent text-xs font-bold transition-all flex items-center justify-center space-x-2 shadow-xs cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Start Practice Reminders</span>
          </button>
        )}
      </div>

      {/* ── Sound & Vibration Preference ── */}
      <div className="p-3.5 rounded-card border border-voco-subtle bg-voco-card shadow-card transition-all flex items-center justify-between">
        <div className="flex items-center space-x-2.5">
          <div className="w-8 h-8 rounded-control bg-voco-surface text-voco-secondary flex items-center justify-center">
            <Volume2 className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-voco-primary">
              Sound &amp; Vibration
            </h4>
            <p className="text-[10px] text-voco-muted">
              Chimes, vibration pattern &amp; lockscreen
            </p>
          </div>
        </div>
        {native ? (
          <button
            type="button"
            onClick={() => openChannelSettings()}
            className="min-h-[44px] px-2 text-xs font-bold text-voco-accent hover:underline cursor-pointer"
          >
            Configure
          </button>
        ) : (
          <span className="text-[10px] font-semibold text-voco-muted">
            Browser
          </span>
        )}
      </div>

      {/* ── Word Section Source for Reminders ── */}
      <div className="p-3.5 rounded-card border border-voco-subtle bg-voco-card shadow-card transition-all flex items-center justify-between">
        <div className="flex items-center space-x-2.5 min-w-0 pr-2">
          <div className="w-8 h-8 rounded-control bg-voco-surface text-voco-secondary flex items-center justify-center shrink-0">
            <Tag className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h4 className="text-xs font-bold text-voco-primary">
              Reminder words
            </h4>
            <p
              data-testid="settings-reminder-words-summary"
              className="text-[11px] text-voco-secondary truncate"
            >
              {formatReminderSectionsSummaryWithCount(
                selectedReminderSectionIds,
                sections,
                reminderPoolCount ?? totalWords
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onOpenReminderSectionsPicker?.()}
          data-testid="settings-reminder-words-change"
          className="min-h-[44px] px-2 text-xs font-bold text-voco-accent hover:underline shrink-0 cursor-pointer"
        >
          Change
        </button>
      </div>

      {/* ── Strict Reminder Mode & Backlog Pause ── */}
      <div className="p-3.5 rounded-card border border-voco-subtle bg-voco-card shadow-card transition-all space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2.5 min-w-0 pr-3">
            <div
              className={`w-8 h-8 rounded-control flex items-center justify-center shrink-0 ${
                strictMode ? 'bg-voco-accent-soft text-voco-accent' : 'bg-voco-surface text-voco-secondary'
              }`}
            >
              <Lock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h4 className="text-xs font-bold text-voco-primary">
                Strict Reminder Mode
              </h4>
              <p className="text-[11px] text-voco-muted">
                {strictMode
                  ? strictCounts.totalUnsolved > 0
                    ? strictCounts.summaryLine
                    : 'Unsolved words stack up • Up to 40 shown'
                  : 'Cannot swipe away reminder notification until solved'}
              </p>
              {strictMode && strictCounts.isBacklogPaused && (
                <p
                  data-testid="settings-strict-paused-line"
                  className="text-[11px] font-semibold text-voco-warning mt-0.5"
                >
                  {strictCounts.pausedLine}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={strictMode}
            onClick={async () => {
              if (onToggleStrictMode) {
                await onToggleStrictMode(!strictMode);
                await refreshStrictCounts();
              }
            }}
            data-testid="settings-strict-switch"
            className="min-w-[44px] min-h-[44px] -my-2 flex items-center justify-end cursor-pointer shrink-0"
            aria-label="Strict Reminder Mode"
          >
            <span
              className={`w-11 h-6 flex items-center rounded-pill p-1 transition-colors ${
                strictMode ? 'bg-voco-accent' : 'bg-voco-border-strong'
              }`}
            >
              <span
                className={`bg-voco-on-accent w-4 h-4 rounded-pill shadow-md transform transition-transform ${
                  strictMode ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </span>
          </button>
        </div>

        {strictMode && (
          <div className="pt-3 border-t border-voco-subtle space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-voco-primary">
                  Pause new words when unsolved is above
                </p>
                <p className="text-[11px] text-voco-muted">
                  Finish your backlog before more words arrive.
                </p>
              </div>
            </div>

            <div
              className="flex flex-wrap items-center gap-1.5"
              data-testid="backlog-pause-options"
            >
              {BACKLOG_PAUSE_OPTIONS.map((opt) => {
                const isSelected = strictCounts.backlogPauseLimit === opt;
                const label = opt === 0 ? 'Off' : String(opt);
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={async () => {
                      const updated = await setBacklogPauseLimit(opt);
                      setStrictCounts(updated);
                    }}
                    data-testid={`backlog-pause-chip-${opt}`}
                    aria-pressed={isSelected}
                    className={`min-h-[44px] px-3.5 py-2 rounded-control text-xs font-semibold border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-voco-accent border-voco-accent text-voco-on-accent shadow-xs'
                        : 'bg-voco-surface border-voco-border text-voco-secondary hover:bg-voco-hover'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default RemindersSubPage;
