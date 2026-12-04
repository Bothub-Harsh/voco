import React, { useState } from 'react';
import { Bell, BellOff, Send, Clock, Tag } from 'lucide-react';
import type { VocabularyWord } from '../types';
import { formatCountdownSeconds } from '../services/notifications';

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
  secondsRemaining: number | null;
}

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
    <div className="bg-[var(--voco-bg-card)] rounded-2xl shadow-card border border-[var(--voco-border)] p-4 sm:p-5 transition-colors">
      {/* ─── Top Header: Heading + Status + Actions ─── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {/* Left: Heading & Status Badge */}
        <div className="flex items-center flex-wrap gap-2">
          <h2 className="text-sm font-bold text-[var(--voco-text-primary)] tracking-tight">
            Practice Reminders
          </h2>

          {/* Active or Stopped status with interval */}
          <span
            className={`text-[11px] px-2.5 py-0.5 rounded-full font-semibold inline-flex items-center gap-1.5 transition-colors ${
              remindersActive
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-[#28C995] border border-emerald-500/35'
                : 'bg-[var(--voco-bg-surface)] text-[var(--voco-text-secondary)] border border-[var(--voco-border)]'
            }`}
          >
            {remindersActive ? (
              <>
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-[#28C995] animate-pulse" />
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
              className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 border border-[var(--voco-border)] bg-[var(--voco-bg-surface)] hover:bg-[var(--voco-bg-surface-hover)] text-[var(--voco-text-primary)] text-xs font-semibold rounded-xl transition-all shadow-xs"
            >
              <BellOff className="w-3.5 h-3.5 mr-1.5 text-[var(--voco-text-muted)]" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartReminders}
              disabled={!hasAnySavedWords}
              data-testid="reminders-start-button"
              className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 bg-[var(--voco-accent)] hover:bg-[var(--voco-accent-hover)] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-xl transition-all shadow-xs"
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
            className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 border border-[var(--voco-border)] bg-[var(--voco-bg-surface)] hover:bg-[var(--voco-bg-surface-hover)] disabled:opacity-40 disabled:cursor-not-allowed text-[var(--voco-text-primary)] text-xs font-semibold rounded-xl transition-all shadow-xs"
            title={
              hasTestWords
                ? 'Test practice notification'
                : 'Selected sections have 0 words'
            }
          >
            <Send className="w-3.5 h-3.5 mr-1.5 text-[var(--voco-accent)]" />
            <span>Test</span>
          </button>
        </div>
      </div>

      {/* ─── Next Reminder Live Countdown Banner (When Active) ─── */}
      {remindersActive && secondsRemaining !== null && (
        <div className="mt-3 px-3 py-2 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-center justify-between text-xs text-emerald-700 dark:text-[#28C995] transition-colors">
          <div className="flex items-center space-x-2">
            <Clock className="w-3.5 h-3.5 animate-pulse shrink-0" />
            <span>Next reminder in</span>
            <strong className="font-mono font-bold text-[var(--voco-text-primary)]">
              {formatCountdownSeconds(secondsRemaining)}
            </strong>
          </div>
          <span className="text-[11px] font-medium hidden xs:inline text-emerald-600 dark:text-[#28C995]">
            {reminderPoolCount} {reminderPoolCount === 1 ? 'word' : 'words'} active
          </span>
        </div>
      )}

      {/* ─── Active/Saved Words Source Strip + Change Words Action ─── */}
      {hasAnySavedWords && (
        <div className="mt-3 px-3 py-2 rounded-xl border border-[var(--voco-border-subtle)] bg-[var(--voco-bg-surface)] flex items-center justify-between gap-2.5">
          <div className="min-w-0 flex items-center gap-2">
            <Tag className="w-3.5 h-3.5 text-[var(--voco-accent)] shrink-0" />
            <span
              data-testid="reminders-selected-words-summary"
              className="text-xs font-medium text-[var(--voco-text-secondary)] truncate"
            >
              Words:{' '}
              <strong className="font-semibold text-[var(--voco-text-primary)]">
                {selectedSectionsSummary}
              </strong>{' '}
              <span className="text-[var(--voco-text-muted)]">({reminderPoolCount})</span>
            </span>
          </div>
          <button
            type="button"
            onClick={onChangeWords}
            data-testid="reminders-change-words-button"
            className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[var(--voco-accent)] hover:bg-[var(--voco-accent-soft)] transition-colors shrink-0"
          >
            Change words
          </button>
        </div>
      )}

      {/* ─── Directly Visible Reminder Interval Choices ─── */}
      <div className="mt-3 pt-3 border-t border-[var(--voco-border-subtle)]">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-[var(--voco-text-primary)]">
            Reminder Interval
          </span>
          <span className="text-[11px] text-[var(--voco-text-muted)]">
            Selected: <strong className="text-[var(--voco-accent)] font-semibold">{intervalMinutes} min</strong>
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
                className={`min-h-[36px] py-1.5 px-3 rounded-xl text-xs font-semibold transition-all duration-150 ${
                  isSelected
                    ? 'bg-[var(--voco-accent)] text-white shadow-xs border border-[var(--voco-accent)]'
                    : 'bg-[var(--voco-bg-surface)] hover:bg-[var(--voco-bg-surface-hover)] text-[var(--voco-text-secondary)] border border-[var(--voco-border)]'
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
              className="w-12 min-h-[36px] px-1.5 py-1 text-xs text-center rounded-xl border border-[var(--voco-border)] bg-[var(--voco-bg-surface)] text-[var(--voco-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--voco-accent)]/30 font-medium shadow-xs"
              title="Custom reminder minutes (min: 1)"
            />
            <span className="text-[11px] text-[var(--voco-text-muted)] font-medium">min</span>
          </div>
        </div>
      </div>
    </div>
  );
};
