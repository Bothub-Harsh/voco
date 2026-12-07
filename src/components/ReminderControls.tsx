import React, { useEffect, useState } from 'react';
import { Bell, BellOff, Send, Clock, Tag } from 'lucide-react';
import type { VocabularyWord } from '../types';
import {
  formatCountdownSeconds,
  getNextReminderTimestamp,
  setNextReminderTimestamp,
  subscribeNextReminderTimestamp,
} from '../services/notifications';

interface ReminderControlsProps {
  remindersActive: boolean;
  onStartReminders: () => void;
  onChangeWords: () => void;
  onStopReminders: () => void;
  onTestNotification: () => Promise<void>;
  words: VocabularyWord[];
  reminderPoolCount: number;
  selectedSectionsSummary: string;
  intervalMinutes: number;
  onChangeInterval: (minutes: number) => void;
  secondsRemaining?: number | null;
}

function computeRemainingSeconds(intervalMinutes: number, advanceIfExpired = false): number {
  const intervalMs = Math.max(1, intervalMinutes) * 60 * 1000;
  const target = getNextReminderTimestamp();
  const now = Date.now();
  if (!target || target <= now) {
    if (advanceIfExpired) {
      setNextReminderTimestamp(now + intervalMs);
    }
    return Math.max(0, Math.ceil(intervalMs / 1000));
  }
  return Math.max(0, Math.ceil((target - now) / 1000));
}

/**
 * Isolated leaf countdown so 1 Hz ticks never re-render App, WordList, or sibling ReminderControls chrome.
 */
const ReminderCountdownBanner: React.FC<{
  remindersActive: boolean;
  intervalMinutes: number;
  reminderPoolCount: number;
  externalSeconds?: number | null;
}> = ({ remindersActive, intervalMinutes, reminderPoolCount, externalSeconds }) => {
  const [internalSeconds, setInternalSeconds] = useState<number>(() =>
    computeRemainingSeconds(intervalMinutes, false)
  );

  useEffect(() => {
    if (!remindersActive || (externalSeconds !== undefined && externalSeconds !== null)) {
      return;
    }

    const update = () => {
      const next = computeRemainingSeconds(intervalMinutes, true);
      setInternalSeconds((prev) => (prev === next ? prev : next));
    };

    update();
    const unsub = subscribeNextReminderTimestamp(update);
    const ticker = setInterval(update, 1000);
    return () => {
      unsub();
      clearInterval(ticker);
    };
  }, [remindersActive, intervalMinutes, externalSeconds]);

  if (!remindersActive) return null;
  const displaySeconds =
    externalSeconds !== undefined && externalSeconds !== null ? externalSeconds : internalSeconds;

  return (
    <div className="mt-3 px-3 py-2 bg-voco-success-soft border border-voco-success/30 rounded-control flex items-center justify-between text-xs text-voco-success transition-colors">
      <div className="flex items-center space-x-2">
        <Clock className="w-3.5 h-3.5 animate-pulse shrink-0" />
        <span>Next reminder in</span>
        <strong className="font-mono font-bold text-voco-primary">
          {formatCountdownSeconds(displaySeconds)}
        </strong>
      </div>
      <span className="text-[11px] font-medium hidden xs:inline text-voco-success">
        {reminderPoolCount} {reminderPoolCount === 1 ? 'word' : 'words'} active
      </span>
    </div>
  );
};

const PRESET_INTERVALS = [1, 2, 3, 5, 10, 15, 30];

export const ReminderControls: React.FC<ReminderControlsProps> = ({
  remindersActive,
  onStartReminders,
  onChangeWords,
  onStopReminders,
  onTestNotification,
  words,
  reminderPoolCount,
  selectedSectionsSummary,
  intervalMinutes,
  onChangeInterval,
  secondsRemaining,
}) => {
  const hasAnySavedWords = words.length > 0;
  const hasTestWords = reminderPoolCount > 0;
  const [customInput, setCustomInput] = useState(String(intervalMinutes));

  const handleCustomChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setCustomInput(val);
    const parsed = parseInt(val, 10);
    if (!isNaN(parsed) && parsed >= 1) {
      onChangeInterval(parsed);
    }
  };

  const handlePresetSelect = (preset: number) => {
    setCustomInput(String(preset));
    onChangeInterval(preset);
  };

  return (
    <div className="bg-voco-card rounded-card shadow-card border border-voco-border p-4 sm:p-5 transition-colors">
      {/* ─── Top Header: Heading + Status + Actions ─── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {/* Left: Heading & Status Badge */}
        <div className="flex items-center flex-wrap gap-2">
          <h2 className="text-sm font-bold font-display text-voco-primary tracking-tight">
            Practice Reminders
          </h2>

          {/* Active or Stopped status with interval */}
          <span
            className={`text-[11px] px-2.5 py-0.5 rounded-pill font-semibold inline-flex items-center gap-1.5 transition-colors ${
              remindersActive
                ? 'bg-voco-success-soft text-voco-success border border-voco-success/35'
                : 'bg-voco-surface text-voco-secondary border border-voco-border'
            }`}
          >
            {remindersActive ? (
              <>
                <span className="w-1.5 h-1.5 rounded-pill bg-voco-success animate-pulse" />
                <span>Active · {intervalMinutes} min</span>
              </>
            ) : (
              <span>Stopped · {intervalMinutes} min</span>
            )}
          </span>
        </div>

        {/* Right: Start/Stop & Test Buttons */}
        <div className="flex items-center gap-2">
          {remindersActive ? (
            <button
              type="button"
              onClick={onStopReminders}
              data-testid="reminders-stop-button"
              className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 border border-voco-border bg-voco-surface hover:bg-voco-hover text-voco-primary text-xs font-semibold rounded-control transition-colors shadow-card"
            >
              <BellOff className="w-3.5 h-3.5 mr-1.5 text-voco-muted" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartReminders}
              disabled={!hasAnySavedWords}
              data-testid="reminders-start-button"
              className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 bg-voco-accent hover:bg-voco-accent-hover disabled:opacity-45 disabled:cursor-not-allowed text-voco-on-accent text-xs font-semibold rounded-control transition-colors shadow-card"
              title={!hasAnySavedWords ? 'Save at least one word first' : 'Choose sections and start reminders'}
            >
              <Bell className="w-3.5 h-3.5 mr-1.5" />
              <span>Start</span>
            </button>
          )}

          <button
            type="button"
            onClick={onTestNotification}
            disabled={!hasTestWords}
            data-testid="reminders-test-button"
            className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 border border-voco-border bg-voco-surface hover:bg-voco-hover disabled:opacity-40 disabled:cursor-not-allowed text-voco-primary text-xs font-semibold rounded-control transition-colors shadow-card"
            title={
              hasTestWords
                ? 'Test practice notification'
                : 'Selected sections have 0 words'
            }
          >
            <Send className="w-3.5 h-3.5 mr-1.5 text-voco-accent" />
            <span>Test</span>
          </button>
        </div>
      </div>

      {/* ─── Next Reminder Live Countdown Banner (Isolated Leaf State) ─── */}
      <ReminderCountdownBanner
        remindersActive={remindersActive}
        intervalMinutes={intervalMinutes}
        reminderPoolCount={reminderPoolCount}
        externalSeconds={secondsRemaining}
      />

      {/* ─── Active/Saved Words Source Strip + Change Words Action ─── */}
      {hasAnySavedWords && (
        <div className="mt-3 px-3 py-1.5 rounded-control border border-voco-border-subtle bg-voco-surface flex items-center justify-between gap-2.5">
          <div className="min-w-0 flex items-center gap-2">
            <Tag className="w-3.5 h-3.5 text-voco-accent shrink-0" />
            <span
              data-testid="reminders-selected-words-summary"
              className="text-xs font-medium text-voco-secondary truncate"
            >
              Words:{' '}
              <strong className="font-semibold text-voco-primary">
                {selectedSectionsSummary}
              </strong>{' '}
              <span className="text-voco-muted">({reminderPoolCount})</span>
            </span>
          </div>
          <button
            type="button"
            onClick={onChangeWords}
            data-testid="reminders-change-words-button"
            className="min-h-[44px] px-2.5 py-2 -my-1 -mr-1 rounded-control text-xs font-semibold text-voco-accent hover:bg-voco-accent-soft transition-colors shrink-0 inline-flex items-center"
          >
            Change words
          </button>
        </div>
      )}

      {/* ─── Directly Visible Reminder Interval Choices ─── */}
      <div className="mt-3 pt-3 border-t border-voco-border-subtle">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-voco-primary">
            Reminder Interval
          </span>
          <span className="text-[11px] text-voco-muted">
            Selected: <strong className="text-voco-accent font-semibold">{intervalMinutes} min</strong>
          </span>
        </div>

        {/* 1m | 2m | 3m | 5m | 10m | 15m | 30m + Custom Input */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {PRESET_INTERVALS.map((preset) => {
            const isSelected = intervalMinutes === preset;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => handlePresetSelect(preset)}
                className={`min-h-[44px] min-w-[44px] py-2 px-3 rounded-control text-xs font-semibold transition-colors duration-150 ${
                  isSelected
                    ? 'bg-voco-accent text-voco-on-accent shadow-card border border-voco-accent'
                    : 'bg-voco-surface hover:bg-voco-hover text-voco-secondary border border-voco-border'
                }`}
                aria-pressed={isSelected}
              >
                {preset}m
              </button>
            );
          })}

          {/* Compact Custom Input */}
          <div className="flex items-center space-x-1 pl-1">
            <input
              type="number"
              min="1"
              max="1440"
              value={customInput}
              onChange={handleCustomChange}
              className="w-12 min-h-[44px] px-1.5 py-1 text-xs text-center rounded-control border border-voco-border bg-voco-surface text-voco-primary focus:outline-none focus:ring-2 focus:ring-voco-accent-border font-medium shadow-card"
              title="Custom reminder minutes (min: 1)"
            />
            <span className="text-[11px] text-voco-muted font-medium">min</span>
          </div>
        </div>
      </div>
    </div>
  );
};
