import React, { Suspense, lazy, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  ArrowLeft,
  Sun,
  Moon,
  Tag,
  Eye,
  Info,
  RotateCcw,
  BatteryCharging,
} from 'lucide-react';
import type { DailyScheduleConfig, WordSection } from '../../types';
import { formatReminderSectionsSummary } from '../../services/reminderSelection';
import {
  computeDailyScheduleStatus,
  isOvernightWindow,
  formatTime12h,
  DAY_CHIPS,
} from '../../services/notifications';
import { ReliabilityBottomSheet } from '../ReliabilityBottomSheet';
import { MorningNoteImagesSettings } from '../MorningNoteImagesSettings';

const MorningNoteScreen = lazy(() => import('../MorningNoteScreen'));

export interface ScheduleSubPageProps {
  native: boolean;
  totalWords: number;
  reminderInterval: number;
  remindersActive: boolean;
  sections: WordSection[];
  selectedReminderSectionIds: string[];
  reminderPoolCount?: number;
  onOpenReminderSectionsPicker?: () => void;
  onStatusChange: (message: string, isError?: boolean) => void;
  scheduleConfig: DailyScheduleConfig;
  scheduleSaveStatus: string | null;
  noteTitle: string;
  noteText: string;
  noteSaveStatus: string | null;
  onChangeNoteTitle: (val: string) => void;
  onChangeNoteText: (val: string) => void;
  onToggleSchedule: (enabled: boolean) => void;
  onUpdateTime: (field: 'startTime' | 'endTime', value: string) => void;
  onToggleDay: (dayId: number) => void;
  onToggleNotify: (notify: boolean) => void;
  onToggleMorningNotePersistent: (persistent: boolean) => void;
  onToggleMorningNoteShuffle: (shuffle: boolean) => void;
  onSaveMorningNote: (newTitle?: string, newText?: string) => void;
  onResetMorningNote: () => void;
  onBack: () => void;
}

export const ScheduleSubPage: React.FC<ScheduleSubPageProps> = ({
  native,
  totalWords,
  reminderInterval,
  remindersActive,
  sections,
  selectedReminderSectionIds,
  reminderPoolCount,
  onOpenReminderSectionsPicker,
  onStatusChange,
  scheduleConfig,
  scheduleSaveStatus,
  noteTitle,
  noteText,
  noteSaveStatus,
  onChangeNoteTitle,
  onChangeNoteText,
  onToggleSchedule,
  onUpdateTime,
  onToggleDay,
  onToggleNotify,
  onToggleMorningNotePersistent,
  onToggleMorningNoteShuffle,
  onSaveMorningNote,
  onResetMorningNote,
  onBack,
}) => {
  const [showBatteryGuide, setShowBatteryGuide] = useState(false);
  const [showMorningNotePreview, setShowMorningNotePreview] = useState(false);

  const scheduleStatus = computeDailyScheduleStatus(scheduleConfig, new Date(), remindersActive);
  const isOvernight = isOvernightWindow(scheduleConfig.startTime, scheduleConfig.endTime);
  const isEqualTime = scheduleConfig.startTime === scheduleConfig.endTime;

  const getMinutesFromTime = (timeStr: string) => {
    const [h, m] = timeStr.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const startMin = getMinutesFromTime(scheduleConfig.startTime);
  const endMin = getMinutesFromTime(scheduleConfig.endTime);
  const totalMinutes = 24 * 60;
  const startPct = Math.min(100, Math.max(0, (startMin / totalMinutes) * 100));
  const endPct = Math.min(100, Math.max(0, (endMin / totalMinutes) * 100));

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
            Daily Schedule
          </h3>
        </div>
        <span
          className={`inline-flex items-center px-2 py-0.5 rounded-pill text-[10px] font-bold border ${
            scheduleStatus.state === 'active'
              ? 'bg-voco-success-soft text-voco-success border-voco-success/30'
              : scheduleStatus.state === 'paused'
                ? 'bg-voco-warning-soft text-voco-warning border-voco-warning/30'
                : scheduleStatus.state === 'scheduled'
                  ? 'bg-voco-accent-soft text-voco-accent border-voco-accent-border'
                  : 'bg-voco-surface text-voco-muted border-voco-border'
          }`}
        >
          {scheduleStatus.state === 'active' && (
            <span className="w-1.5 h-1.5 rounded-pill bg-voco-success mr-1 animate-pulse" />
          )}
          {scheduleStatus.label}
        </span>
      </div>

      {/* ── 24-Hour Visual Bar ── */}
      <div className="p-3.5 sm:p-4 rounded-card border border-voco-subtle bg-voco-card shadow-card transition-all space-y-2.5">
        <div className="flex items-center justify-between text-[11px] font-bold text-voco-muted uppercase tracking-wider">
          <span>24h Timeline</span>
          <span className="text-voco-accent">
            {formatTime12h(scheduleConfig.startTime)} – {formatTime12h(scheduleConfig.endTime)}
          </span>
        </div>

        {/* Timeline Bar */}
        <div className="relative w-full h-4 rounded-pill bg-voco-surface border border-voco-border overflow-hidden">
          {scheduleConfig.enabled &&
            !isEqualTime &&
            (isOvernight ? (
              <>
                <div
                  className="absolute top-0 bottom-0 transition-all opacity-85 bg-voco-accent"
                  style={{
                    left: `${startPct}%`,
                    right: '0%',
                  }}
                />
                <div
                  className="absolute top-0 bottom-0 transition-all opacity-85 bg-voco-accent"
                  style={{
                    left: '0%',
                    width: `${endPct}%`,
                  }}
                />
              </>
            ) : (
              <div
                className="absolute top-0 bottom-0 transition-all opacity-85 bg-voco-accent"
                style={{
                  left: `${startPct}%`,
                  width: `${Math.max(2, endPct - startPct)}%`,
                }}
              />
            ))}
        </div>

        <div className="flex justify-between text-[9px] font-semibold text-voco-muted px-0.5">
          <span>12 AM</span>
          <span>6 AM</span>
          <span>12 PM</span>
          <span>6 PM</span>
          <span>12 AM</span>
        </div>
      </div>

      {/* ── Schedule Configuration Controls ── */}
      <div className="p-3.5 sm:p-4 rounded-card border border-voco-subtle bg-voco-card shadow-card transition-all space-y-3.5">
        {/* Top Row: Master Toggle */}
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-control bg-voco-accent-soft text-voco-accent flex items-center justify-center shrink-0">
              <Calendar className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-voco-primary">
                Automatic Daily Schedule
              </h4>
              <p className="text-[10px] text-voco-muted">
                Starts in morning &amp; stops at night
              </p>
            </div>
          </div>

          <label className="relative min-w-[44px] min-h-[44px] -my-2 inline-flex items-center justify-end cursor-pointer">
            <input
              type="checkbox"
              checked={scheduleConfig.enabled}
              onChange={(e) => onToggleSchedule(e.target.checked)}
              className="sr-only peer"
            />
            <div
              className={`w-9 h-5 rounded-pill peer transition-colors relative ${
                scheduleConfig.enabled ? 'bg-voco-accent' : 'bg-voco-border-strong'
              }`}
            >
              <div
                className={`absolute top-0.5 left-0.5 bg-voco-on-accent w-4 h-4 rounded-pill transition-transform ${
                  scheduleConfig.enabled ? 'transform translate-x-4' : ''
                }`}
              />
            </div>
          </label>
        </div>

        {scheduleConfig.enabled && (
          <div className="space-y-3 pt-2 border-t border-voco-subtle animate-fade-in">
            {/* Start & Stop Time Pickers */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-2.5 rounded-control bg-voco-surface border border-voco-subtle">
                <label className="text-[10px] font-semibold text-voco-secondary flex items-center gap-1 mb-1">
                  <Sun className="w-3 h-3 text-voco-warning" />
                  Start Morning
                </label>
                <input
                  type="time"
                  value={scheduleConfig.startTime}
                  onChange={(e) => onUpdateTime('startTime', e.target.value)}
                  className="w-full min-h-[36px] text-xs font-bold bg-transparent text-voco-primary border-none outline-hidden p-0 cursor-pointer"
                />
              </div>

              <div className="p-2.5 rounded-control bg-voco-surface border border-voco-subtle">
                <label className="text-[10px] font-semibold text-voco-secondary flex items-center gap-1 mb-1">
                  <Moon className="w-3 h-3 text-voco-accent" />
                  Stop Night
                </label>
                <input
                  type="time"
                  value={scheduleConfig.endTime}
                  onChange={(e) => onUpdateTime('endTime', e.target.value)}
                  className="w-full min-h-[36px] text-xs font-bold bg-transparent text-voco-primary border-none outline-hidden p-0 cursor-pointer"
                />
              </div>
            </div>

            {/* Day selector chips */}
            <div>
              <span className="text-[10px] font-semibold text-voco-secondary block mb-1.5">
                Active Days
              </span>
              <div className="grid grid-cols-7 gap-1">
                {DAY_CHIPS.map((chip) => {
                  const isSelected = (scheduleConfig.days || []).includes(chip.id);
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => onToggleDay(chip.id)}
                      className={`min-h-[44px] py-1.5 text-center text-xs font-bold rounded-control transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-voco-accent text-voco-on-accent shadow-xs'
                          : 'bg-voco-surface text-voco-secondary hover:bg-voco-hover border border-voco-subtle'
                      }`}
                      title={chip.full}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Notify on Start/End toggle */}
            <div className="flex items-center justify-between pt-1">
              <div>
                <p className="text-xs font-semibold text-voco-primary">
                  Notify me when Voco starts and ends
                </p>
                <p className="text-[10px] text-voco-muted">
                  Low-noise reminder status alerts
                </p>
              </div>
              <input
                type="checkbox"
                checked={scheduleConfig.notifyOnStartEnd}
                onChange={(e) => onToggleNotify(e.target.checked)}
                className="w-5 h-5 rounded text-voco-accent accent-voco-accent focus:ring-0 cursor-pointer"
              />
            </div>

            {/* Summary line */}
            <div className="pt-2 border-t border-voco-subtle flex items-center justify-between text-[10px]">
              <span className="text-voco-secondary font-medium truncate">
                {scheduleStatus.summary}
              </span>
              {scheduleSaveStatus && (
                <span className="text-voco-success font-semibold shrink-0 ml-2">
                  {scheduleSaveStatus}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Reminder words used for automatic start (always visible & tappable) */}
        <button
          type="button"
          onClick={() => onOpenReminderSectionsPicker?.()}
          data-testid="daily-schedule-uses-row"
          className="w-full min-h-[44px] px-3 py-2 rounded-control border border-voco-subtle bg-voco-surface hover:bg-voco-hover flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
        >
          <div className="min-w-0 flex items-center gap-2">
            <Tag className="w-3.5 h-3.5 text-voco-accent shrink-0" />
            <span className="text-xs text-voco-secondary truncate">
              Uses:{' '}
              <strong className="font-semibold text-voco-primary">
                {formatReminderSectionsSummary(selectedReminderSectionIds, sections)}
              </strong>{' '}
              <span className="text-voco-muted">
                ({reminderPoolCount ?? totalWords} {(reminderPoolCount ?? totalWords) === 1 ? 'word' : 'words'})
              </span>
            </span>
          </div>
          <span className="text-xs font-bold text-voco-accent shrink-0">
            Change
          </span>
        </button>
      </div>

      {/* ── Morning Note Card ── */}
      <div className="p-4 rounded-sheet border border-voco-subtle bg-voco-card shadow-card space-y-3.5 transition-all">
        {/* Header Row */}
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-control bg-voco-surface text-voco-accent flex items-center justify-center">
              <Sun className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-voco-primary">
                Morning Note
              </h4>
              <p className="text-[10px] text-voco-muted">
                Custom start alert &amp; message
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-2">
            {noteSaveStatus && (
              <span className="text-[11px] font-semibold text-voco-success animate-fade-in">
                {noteSaveStatus}
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowMorningNotePreview(true)}
              className="px-3 py-2 min-h-[44px] rounded-control text-xs font-semibold flex items-center space-x-1.5 border border-voco-border bg-voco-surface text-voco-accent hover:bg-voco-hover transition-colors cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Preview</span>
            </button>
          </div>
        </div>

        {/* Title Input */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] font-semibold text-voco-secondary">
            <label htmlFor="morning-note-title">Notification Title</label>
            <span className="text-[10px] text-voco-muted">
              {noteTitle.length}/60
            </span>
          </div>
          <input
            id="morning-note-title"
            type="text"
            maxLength={60}
            value={noteTitle}
            onChange={(e) => onChangeNoteTitle(e.target.value.slice(0, 60))}
            onBlur={() => onSaveMorningNote(noteTitle, noteText)}
            placeholder="Good morning"
            className="w-full min-h-[44px] px-3 py-2 rounded-control text-xs font-medium border border-voco-border bg-voco-surface text-voco-primary placeholder:text-voco-muted transition-colors outline-hidden focus:ring-2 focus:ring-voco-accent-ring focus:border-voco-accent"
          />
        </div>

        {/* Text Multi-line Input */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] font-semibold text-voco-secondary">
            <label htmlFor="morning-note-text">Morning Note Text</label>
            <span className="text-[10px] text-voco-muted">
              {noteText.length}/500
            </span>
          </div>
          <textarea
            id="morning-note-text"
            rows={3}
            maxLength={500}
            value={noteText}
            onChange={(e) => onChangeNoteText(e.target.value.slice(0, 500))}
            onBlur={() => onSaveMorningNote(noteTitle, noteText)}
            placeholder="Rise and shine! Ready to practice today's words?"
            className="w-full px-3 py-2 rounded-control text-xs font-medium border border-voco-border bg-voco-surface text-voco-primary placeholder:text-voco-muted transition-colors outline-hidden focus:ring-2 focus:ring-voco-accent-ring focus:border-voco-accent resize-none"
          />
        </div>

        {/* Placeholder Hint Line */}
        <p className="text-[10px] text-voco-muted leading-snug">
          Hint: Use <code className="px-1 py-0.5 rounded bg-voco-surface font-mono text-[9px] text-voco-accent">{'{words}'}</code> for saved word count and <code className="px-1 py-0.5 rounded bg-voco-surface font-mono text-[9px] text-voco-accent">{'{end}'}</code> for stop time.
        </p>

        {/* Morning Note Images Grid & Shuffle Toggle */}
        <MorningNoteImagesSettings
          shuffleImages={Boolean(scheduleConfig.morningNoteShuffleImages)}
          onToggleShuffle={onToggleMorningNoteShuffle}
          onStatusChange={onStatusChange}
        />

        {/* Keep Until Read Toggle */}
        <div className="flex items-center justify-between pt-1">
          <div>
            <p className="text-xs font-semibold text-voco-primary">
              Keep until I read it
            </p>
            <p className="text-[10px] text-voco-muted">
              The morning notification stays until you open it.
            </p>
            <p className="text-[9px] text-voco-muted/80">
              Some phones may still allow clearing — Voco brings it back.
            </p>
          </div>
          <input
            type="checkbox"
            data-testid="morning-note-persistent-toggle"
            checked={scheduleConfig.morningNotePersistent !== false}
            onChange={(e) => onToggleMorningNotePersistent(e.target.checked)}
            className="w-5 h-5 rounded text-voco-accent accent-voco-accent focus:ring-0 cursor-pointer shrink-0"
          />
        </div>

        {/* Notification Off Notice */}
        {!scheduleConfig.notifyOnStartEnd && (
          <div className="p-2.5 rounded-control border text-[11px] flex items-start space-x-2 bg-voco-warning-soft border-voco-warning/30 text-voco-warning">
            <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              Start/stop alerts are off. This note will not be sent as a notification, but you can still preview and open it from Settings.
            </span>
          </div>
        )}

        {/* Actions: Reset to Default & Manual Save */}
        <div className="pt-1 flex items-center justify-between border-t border-voco-subtle">
          <button
            type="button"
            onClick={onResetMorningNote}
            className="min-h-[44px] px-2 text-[11px] font-semibold text-voco-muted hover:text-voco-primary flex items-center space-x-1 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset to default</span>
          </button>

          <button
            type="button"
            onClick={() => onSaveMorningNote(noteTitle, noteText)}
            className="px-4 min-h-[44px] py-2 rounded-control text-xs font-bold bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent transition-all shadow-xs cursor-pointer active:scale-95"
          >
            Save Note
          </button>
        </div>
      </div>

      {/* ── Short Reliability Row (Opens Bottom Sheet, No Inline Paragraph) ── */}
      {native && (
        <div className="p-3.5 rounded-card border border-voco-subtle bg-voco-card shadow-card transition-all flex items-center justify-between">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-control bg-voco-surface text-voco-secondary flex items-center justify-center">
              <BatteryCharging className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-xs font-bold text-voco-primary">
                Alarm Reliability
              </h4>
              <p className="text-[10px] text-voco-muted">
                Autostart and battery guide
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowBatteryGuide(true)}
            className="min-h-[44px] px-2 text-xs font-bold text-voco-accent hover:underline cursor-pointer"
          >
            Keep Alarms Reliable
          </button>
        </div>
      )}

      {/* Battery Guide / Reliability Bottom Sheet */}
      <ReliabilityBottomSheet
        isOpen={showBatteryGuide}
        onClose={() => setShowBatteryGuide(false)}
      />

      {/* Morning Note Preview Screen (Lazy) */}
      {showMorningNotePreview &&
        createPortal(
          <Suspense
            fallback={
              <div className="fixed inset-0 z-50 bg-voco-page/90 flex items-center justify-center">
                <div className="w-7 h-7 rounded-pill border-2 border-voco-accent border-t-transparent animate-spin" />
              </div>
            }
          >
            <MorningNoteScreen
              title={noteTitle}
              text={noteText}
              totalWords={totalWords}
              endTime={scheduleConfig.endTime}
              intervalMinutes={reminderInterval}
              shuffleImages={Boolean(scheduleConfig.morningNoteShuffleImages)}
              onClose={() => setShowMorningNotePreview(false)}
            />
          </Suspense>,
          document.body
        )}
    </div>
  );
};

export default ScheduleSubPage;
