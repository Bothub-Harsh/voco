import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Server,
  Bell,
  Calendar,
  Palette,
  Database,
  Smartphone,
  Sparkles,
  Clock,
  Play,
  Square,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Volume2,
  RefreshCw,
  Loader2,
  WifiOff,
  Info,
  KeyRound,
  Sun,
  Moon,
  HelpCircle,
  X,
  ArrowLeft,
  ChevronRight,
  BatteryCharging,
  Tag,
  Lock,
  RotateCcw,
  Eye,
  Layers,
} from 'lucide-react';
import type { BackendStatus, StorageStatus, DailyScheduleConfig, WordSection } from '../types';
import { ALL_WORDS_SECTION_ID, DEFAULT_ALL_WORDS_SECTION } from '../db/indexedDb';
import {
  formatReminderSectionsSummary,
  formatReminderSectionsSummaryWithCount,
} from '../services/reminderSelection';
import { type ThemeId, THEME_LIST, getThemeDefinition } from '../services/theme';
import {
  type StyleId,
  STYLE_LIST,
  getStyleDefinition,
  applyReduceEffects,
  useStyle,
} from '../services/style';
import { BackupControls } from './BackupControls';
import { BottomSheet } from './BottomSheet';
import { ReliabilityBottomSheet } from './ReliabilityBottomSheet';
import { MorningNoteScreen } from './MorningNoteScreen';
import { MorningNoteImagesSettings } from './MorningNoteImagesSettings';
import {
  isNativeApp,
  openExactAlarmSettings,
  openBatterySettings,
  openChannelSettings,
  checkExactAlarmPermission,
  getDailyScheduleConfig,
  saveDailySchedule,
  computeDailyScheduleStatus,
  isOvernightWindow,
  formatTime12h,
  DAY_CHIPS,
  syncDailyScheduleFromNative,
  BACKLOG_PAUSE_OPTIONS,
  computeStrictCountsSummary,
  getSavedBacklogPauseLimit,
  setBacklogPauseLimit,
  getStrictCountsState,
  type StrictCountsState,
} from '../services/notifications';

interface SettingsTabProps {
  totalWords: number;
  onRefreshWords: () => Promise<unknown>;
  onStatusChange: (message: string, isError?: boolean) => void;
  permission: NotificationPermission | 'unsupported';
  onRequestPermission: () => Promise<void>;
  isPersistent?: boolean;
  isOnline?: boolean;
  backendStatus?: BackendStatus | null;
  onCheckBackend?: () => void;
  storageStatus?: StorageStatus;
  reminderInterval: number;
  onChangeInterval: (minutes: number) => void;
  remindersActive: boolean;
  onStartReminders: () => Promise<void>;
  onStopReminders: () => void;
  theme: ThemeId;
  onSelectTheme: (themeId: ThemeId) => void;
  onToggleTheme?: () => void;
  appStyle?: StyleId;
  onSelectStyle?: (styleId: StyleId) => void;
  // Word Sections & Strict Mode props
  sections?: WordSection[];
  sectionWordCounts?: Record<string, number>;
  activeSectionId?: string;
  onCreateSection?: (name: string) => Promise<WordSection>;
  selectedReminderSectionIds?: string[];
  onUpdateReminderSections?: (sectionIds: string[]) => Promise<void>;
  onOpenReminderSectionsPicker?: () => void;
  strictMode?: boolean;
  onToggleStrictMode?: (enabled: boolean) => Promise<void>;
  reminderPoolCount?: number;
}

const PRESET_INTERVALS = [1, 2, 3, 5, 10, 15, 30];

export type SettingsSubPage = 'server' | 'reminders' | 'schedule' | 'themes' | 'style' | 'data' | 'device';

function formatUptime(seconds?: number): string {
  if (typeof seconds !== 'number' || seconds <= 0) return 'Just started';
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remainingMins = mins % 60;
  return `${hours}h ${remainingMins}m`;
}

function formatTime(timestamp?: number | string | null): string {
  if (!timestamp) return 'Not yet';
  const d = new Date(timestamp);
  if (isNaN(d.getTime())) return 'Recently';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  totalWords,
  onRefreshWords,
  onStatusChange,
  permission,
  onRequestPermission,
  isOnline = true,
  backendStatus,
  onCheckBackend,
  reminderInterval,
  onChangeInterval,
  remindersActive,
  onStartReminders,
  onStopReminders,
  theme,
  onSelectTheme,
  appStyle = 'classic',
  onSelectStyle,
  sections = [DEFAULT_ALL_WORDS_SECTION],
  sectionWordCounts = {},
  activeSectionId,
  onCreateSection,
  selectedReminderSectionIds = [ALL_WORDS_SECTION_ID],
  onOpenReminderSectionsPicker,
  strictMode = false,
  onToggleStrictMode,
  reminderPoolCount,
}) => {
  const native = isNativeApp();
  const [exactAlarmStatus, setExactAlarmStatus] = useState<'granted' | 'prompt' | 'unsupported'>('prompt');
  const [subPage, setSubPage] = useState<SettingsSubPage | null>(null);
  const [scheduleConfig, setScheduleConfig] = useState<DailyScheduleConfig>(() => getDailyScheduleConfig());
  const [scheduleSaveStatus, setScheduleSaveStatus] = useState<string | null>(null);
  const [activeNodeTooltip, setActiveNodeTooltip] = useState<'phone' | 'server' | 'ai' | null>(null);
  const [showServerLegend, setShowServerLegend] = useState(false);
  const [showBatteryGuide, setShowBatteryGuide] = useState(false);
  const [strictCounts, setStrictCounts] = useState<StrictCountsState>(() =>
    computeStrictCountsSummary(0, 0, getSavedBacklogPauseLimit(), strictMode)
  );

  const refreshStrictCounts = useCallback(async () => {
    const latest = await getStrictCountsState();
    setStrictCounts(latest);
  }, []);

  useEffect(() => {
    refreshStrictCounts();
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        refreshStrictCounts();
      }
    };
    document.addEventListener('visibilitychange', onFocusOrVisible);
    window.addEventListener('focus', onFocusOrVisible);
    const poll =
      subPage === 'reminders' && strictMode
        ? setInterval(refreshStrictCounts, 2500)
        : null;
    return () => {
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.removeEventListener('focus', onFocusOrVisible);
      if (poll) clearInterval(poll);
    };
  }, [refreshStrictCounts, subPage, strictMode, remindersActive, reminderPoolCount]);

  // Morning Note state
  const [noteTitle, setNoteTitle] = useState(scheduleConfig.morningNoteTitle ?? 'Good morning');
  const [noteText, setNoteText] = useState(scheduleConfig.morningNoteText ?? '');
  const [noteSaveStatus, setNoteSaveStatus] = useState<string | null>(null);
  const [showMorningNotePreview, setShowMorningNotePreview] = useState(false);
  const noteDebounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  const currentTheme = getThemeDefinition(theme);
  const { reduceEffects, glassFallback } = useStyle();
  const currentStyleDef = getStyleDefinition(appStyle);
  const isBentoStyle = currentStyleDef.id === 'soft-bento';
  const isBoldStyle = currentStyleDef.id === 'bold-blocks';
  const isEditorialStyle = currentStyleDef.id === 'editorial';
  const isPlayfulStyle = currentStyleDef.id === 'playful';

  // Sync daily schedule from native preferences on mount
  useEffect(() => {
    syncDailyScheduleFromNative().then((synced) => {
      if (synced) setScheduleConfig(synced);
    });
  }, []);

  // Keep local note inputs in sync when scheduleConfig updates
  useEffect(() => {
    if (scheduleConfig.morningNoteTitle !== undefined) {
      setNoteTitle(scheduleConfig.morningNoteTitle || 'Good morning');
    }
    if (scheduleConfig.morningNoteText !== undefined) {
      setNoteText(scheduleConfig.morningNoteText || '');
    }
  }, [scheduleConfig.morningNoteTitle, scheduleConfig.morningNoteText]);

  // Listen to browser popstate so Android back button returns to Settings home
  useEffect(() => {
    const handlePopState = (e: PopStateEvent) => {
      if (e.state && e.state.vocoSubPage) {
        setSubPage(e.state.vocoSubPage);
      } else {
        setSubPage(null);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const openSubPage = useCallback((page: SettingsSubPage) => {
    window.history.pushState({ vocoSubPage: page }, '');
    setSubPage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleBack = useCallback(() => {
    if (window.history.state?.vocoSubPage) {
      window.history.back();
    } else {
      setSubPage(null);
    }
  }, []);

  const handleToggleSchedule = async (enabled: boolean) => {
    const updated = { ...scheduleConfig, enabled };
    setScheduleConfig(updated);
    await saveDailySchedule(updated);
    setScheduleSaveStatus(enabled ? 'Schedule activated' : 'Schedule turned off');
    setTimeout(() => setScheduleSaveStatus(null), 3000);
    onStatusChange(enabled ? 'Automatic daily schedule enabled.' : 'Daily schedule turned off.');
  };

  const handleUpdateTime = async (field: 'startTime' | 'endTime', value: string) => {
    const updated = { ...scheduleConfig, [field]: value };
    setScheduleConfig(updated);
    if (updated.startTime !== updated.endTime) {
      await saveDailySchedule(updated);
      setScheduleSaveStatus('Saved');
      setTimeout(() => setScheduleSaveStatus(null), 2500);
    }
  };

  const handleToggleDay = async (dayId: number) => {
    const currentDays = scheduleConfig.days || [1, 2, 3, 4, 5, 6, 7];
    let newDays: number[];
    if (currentDays.includes(dayId)) {
      if (currentDays.length <= 1) {
        onStatusChange('Please keep at least one active day.', true);
        return;
      }
      newDays = currentDays.filter((d) => d !== dayId);
    } else {
      newDays = [...currentDays, dayId].sort();
    }
    const updated = { ...scheduleConfig, days: newDays };
    setScheduleConfig(updated);
    await saveDailySchedule(updated);
    setScheduleSaveStatus('Days updated');
    setTimeout(() => setScheduleSaveStatus(null), 2500);
  };

  const handleToggleNotify = async (notify: boolean) => {
    const updated = { ...scheduleConfig, notifyOnStartEnd: notify };
    setScheduleConfig(updated);
    await saveDailySchedule(updated);
    setScheduleSaveStatus('Saved');
    setTimeout(() => setScheduleSaveStatus(null), 2500);
  };

  const handleToggleMorningNotePersistent = async (persistent: boolean) => {
    const updated = { ...scheduleConfig, morningNotePersistent: persistent };
    setScheduleConfig(updated);
    await saveDailySchedule(updated);
    setScheduleSaveStatus('Saved');
    setTimeout(() => setScheduleSaveStatus(null), 2500);
  };

  const handleToggleMorningNoteShuffle = async (shuffle: boolean) => {
    const updated = { ...scheduleConfig, morningNoteShuffleImages: shuffle };
    setScheduleConfig(updated);
    await saveDailySchedule(updated);
    setScheduleSaveStatus('Saved');
    setTimeout(() => setScheduleSaveStatus(null), 2500);
  };

  const handleSaveMorningNote = useCallback(
    async (newTitle?: string, newText?: string) => {
      if (noteDebounceTimerRef.current) {
        clearTimeout(noteDebounceTimerRef.current);
        noteDebounceTimerRef.current = null;
      }
      const t = (newTitle !== undefined ? newTitle : noteTitle).slice(0, 60);
      const m = (newText !== undefined ? newText : noteText).slice(0, 500);
      const updated: DailyScheduleConfig = {
        ...scheduleConfig,
        morningNoteTitle: t,
        morningNoteText: m,
      };
      setScheduleConfig(updated);
      await saveDailySchedule(updated);
      setNoteSaveStatus('Saved');
      setTimeout(() => setNoteSaveStatus(null), 2500);
    },
    [scheduleConfig, noteTitle, noteText]
  );

  const triggerDebouncedSave = useCallback(
    (newTitle: string, newText: string) => {
      if (noteDebounceTimerRef.current) {
        clearTimeout(noteDebounceTimerRef.current);
      }
      noteDebounceTimerRef.current = setTimeout(() => {
        handleSaveMorningNote(newTitle, newText);
      }, 800);
    },
    [handleSaveMorningNote]
  );

  const handleResetMorningNote = useCallback(async () => {
    setNoteTitle('Good morning');
    setNoteText('');
    await handleSaveMorningNote('Good morning', '');
  }, [handleSaveMorningNote]);

  const scheduleStatus = computeDailyScheduleStatus(scheduleConfig, new Date(), remindersActive);
  const isOvernight = isOvernightWindow(scheduleConfig.startTime, scheduleConfig.endTime);
  const isEqualTime = scheduleConfig.startTime === scheduleConfig.endTime;

  // Check alarm permissions on mount and window focus
  useEffect(() => {
    let isMounted = true;
    const checkPermissions = async () => {
      if (native) {
        try {
          const res = await checkExactAlarmPermission();
          if (isMounted) setExactAlarmStatus(res);
        } catch {
          if (isMounted) setExactAlarmStatus('unsupported');
        }
      }
    };
    checkPermissions();
    const onFocus = () => {
      checkPermissions();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      isMounted = false;
      window.removeEventListener('focus', onFocus);
    };
  }, [native]);

  // Derived summaries for Settings HOME rows
  const serverSummary = !isOnline || backendStatus?.state === 'offline'
    ? 'No internet'
    : backendStatus?.state === 'checking'
      ? 'Checking connection...'
      : backendStatus?.state === 'waking'
        ? 'Waking up...'
        : backendStatus?.state === 'down'
          ? 'Offline or sleeping'
          : backendStatus?.state === 'ai_problem'
            ? 'Key error'
            : backendStatus?.responseTimeMs !== undefined
              ? `Online • ${backendStatus.responseTimeMs}ms`
              : 'Online';

  const remindersSummary = `Every ${reminderInterval} min • ${remindersActive ? 'Running' : 'Stopped'}`;

  const scheduleSummary = scheduleConfig.enabled
    ? `${formatTime12h(scheduleConfig.startTime)} – ${formatTime12h(scheduleConfig.endTime)} • ${scheduleStatus.label}`
    : 'Off • Starts morning & stops night';

  const dataSummary = `${totalWords} ${totalWords === 1 ? 'word' : 'words'} • Export / Import`;

  const deviceSummary = permission === 'granted' && (!native || exactAlarmStatus === 'granted')
    ? 'All permissions ready'
    : 'Needs permission setup';

  // 24-hour bar calculation for Schedule Sub-page
  const getMinutesFromTime = (timeStr: string) => {
    const [h, m] = timeStr.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };
  const startMin = getMinutesFromTime(scheduleConfig.startTime);
  const endMin = getMinutesFromTime(scheduleConfig.endTime);
  const totalMinutes = 24 * 60;
  const startPct = Math.min(100, Math.max(0, (startMin / totalMinutes) * 100));
  const endPct = Math.min(100, Math.max(0, (endMin / totalMinutes) * 100));

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // SUB-PAGE: SERVER (Architecture Diagram instead of text)
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (subPage === 'server') {
    const isChecking = backendStatus?.state === 'checking';
    const isWaking = backendStatus?.state === 'waking';
    const isDown = backendStatus?.state === 'down';
    const isOffline = !isOnline || backendStatus?.state === 'offline';
    const isAiProblem = backendStatus?.state === 'ai_problem';

    // Status for AI Node
    const aiNodeStatus = isOffline || isDown || isChecking || isWaking
      ? { label: 'Unknown', isOk: false, icon: HelpCircle, color: 'text-voco-muted' }
      : isAiProblem
        ? { label: 'Problem', isOk: false, icon: AlertTriangle, color: 'text-voco-warning' }
        : { label: 'Ready', isOk: true, icon: CheckCircle2, color: 'text-voco-success' };

    // Status for Server Node
    const serverNodeStatus = isOffline
      ? { label: 'Offline', isOk: false, icon: WifiOff, color: 'text-voco-muted' }
      : isChecking
        ? { label: 'Checking', isOk: null, icon: Loader2, color: 'text-voco-info' }
        : isWaking
          ? { label: 'Waking', isOk: null, icon: Clock, color: 'text-voco-warning' }
          : isDown
            ? { label: 'Down', isOk: false, icon: AlertTriangle, color: 'text-voco-danger' }
            : { label: `${backendStatus?.responseTimeMs ?? 0}ms`, isOk: true, icon: CheckCircle2, color: 'text-voco-success' };

    return (
      <div className="space-y-4 animate-fade-in">
        {/* Sub-page Header */}
        <div className="flex items-center justify-between pb-1 border-b border-voco-subtle">
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={handleBack}
              className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-control text-voco-secondary hover:bg-voco-hover transition-colors cursor-pointer"
              aria-label="Back to Settings"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h3 className="text-base font-display font-bold text-voco-primary">
              Server
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setShowServerLegend(true)}
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-control text-voco-muted hover:text-voco-primary hover:bg-voco-hover transition-colors cursor-pointer"
            title="Status legend"
            aria-label="Status legend"
          >
            <Info className="w-4 h-4" />
          </button>
        </div>

        {/* ── Architecture Diagram ── */}
        <div className="p-4 rounded-card border border-voco-subtle bg-voco-card shadow-card transition-all space-y-4">
          <div className="text-[11px] font-bold text-voco-muted uppercase tracking-wider text-center">
            System Architecture
          </div>

          <div className="relative flex items-center justify-between px-1 sm:px-4 py-2">
            {/* SVG Connecting Lines with optional checking animation */}
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none"
              style={{ zIndex: 0 }}
            >
              <line
                x1="22%"
                y1="36%"
                x2="45%"
                y2="36%"
                stroke="currentColor"
                strokeWidth="2"
                strokeDasharray={isChecking ? '4 4' : 'none'}
                className={`text-voco-border ${isChecking ? 'animate-pulse' : ''}`}
              />
              <line
                x1="55%"
                y1="36%"
                x2="78%"
                y2="36%"
                stroke="currentColor"
                strokeWidth="2"
                strokeDasharray={isChecking ? '4 4' : 'none'}
                className={`text-voco-border ${isChecking ? 'animate-pulse' : ''}`}
              />
            </svg>

            {/* Node 1: Phone */}
            <button
              type="button"
              onClick={() => setActiveNodeTooltip(activeNodeTooltip === 'phone' ? null : 'phone')}
              className="relative z-10 min-w-[44px] min-h-[44px] flex flex-col items-center group cursor-pointer focus:outline-none"
            >
              <div className="w-13 h-13 rounded-card bg-voco-surface border border-voco-subtle text-voco-accent flex items-center justify-center shadow-xs transition-transform group-hover:scale-105">
                <Smartphone className="w-6 h-6" />
              </div>
              <span className="text-xs font-bold text-voco-primary mt-1.5">
                Phone
              </span>
              <span className="text-[10px] text-voco-muted -mt-0.5">
                This app
              </span>
              <div className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-voco-success">
                <CheckCircle2 className="w-3 h-3" />
                <span>Ready</span>
              </div>
            </button>

            {/* Node 2: Server */}
            <button
              type="button"
              onClick={() => setActiveNodeTooltip(activeNodeTooltip === 'server' ? null : 'server')}
              className="relative z-10 min-w-[44px] min-h-[44px] flex flex-col items-center group cursor-pointer focus:outline-none"
            >
              <div className="w-13 h-13 rounded-card bg-voco-surface border border-voco-subtle text-voco-accent flex items-center justify-center shadow-xs transition-transform group-hover:scale-105">
                <Server className="w-6 h-6" />
              </div>
              <span className="text-xs font-bold text-voco-primary mt-1.5">
                Server
              </span>
              <span className="text-[10px] text-voco-muted -mt-0.5">
                Render
              </span>
              <div className={`mt-1 flex items-center gap-1 text-[10px] font-semibold ${serverNodeStatus.color}`}>
                <serverNodeStatus.icon className={`w-3 h-3 ${isChecking ? 'animate-spin' : ''}`} />
                <span>{serverNodeStatus.label}</span>
              </div>
            </button>

            {/* Node 3: AI */}
            <button
              type="button"
              onClick={() => setActiveNodeTooltip(activeNodeTooltip === 'ai' ? null : 'ai')}
              className="relative z-10 min-w-[44px] min-h-[44px] flex flex-col items-center group cursor-pointer focus:outline-none"
            >
              <div className="w-13 h-13 rounded-card bg-voco-surface border border-voco-subtle text-voco-accent flex items-center justify-center shadow-xs transition-transform group-hover:scale-105">
                <Sparkles className="w-6 h-6" />
              </div>
              <span className="text-xs font-bold text-voco-primary mt-1.5">
                AI
              </span>
              <span className="text-[10px] text-voco-muted -mt-0.5">
                Groq
              </span>
              <div className={`mt-1 flex items-center gap-1 text-[10px] font-semibold ${aiNodeStatus.color}`}>
                <aiNodeStatus.icon className="w-3 h-3" />
                <span>{aiNodeStatus.label}</span>
              </div>
            </button>
          </div>

          {/* Single-sentence Node Callout on Tap (max 12 words) */}
          {activeNodeTooltip && (
            <div className="p-2.5 rounded-control text-xs font-semibold text-center border border-voco-subtle bg-voco-surface text-voco-secondary animate-fade-in flex items-center justify-between">
              <span className="w-full text-center">
                {activeNodeTooltip === 'phone' && 'Your words are saved here. Works offline.'}
                {activeNodeTooltip === 'server' && 'Keeps the AI key safe and private.'}
                {activeNodeTooltip === 'ai' && 'Writes definitions, examples and practice stories.'}
              </span>
              <button
                type="button"
                onClick={() => setActiveNodeTooltip(null)}
                className="min-w-[44px] min-h-[44px] -my-2 -mr-2 flex items-center justify-center text-voco-muted hover:text-voco-primary cursor-pointer"
                aria-label="Close tooltip"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Primary Status Pill & Action Buttons */}
          <div className="pt-2 border-t border-voco-subtle space-y-2.5">
            <div className="flex items-center justify-center">
              <span
                className={`inline-flex items-center px-3 py-1 rounded-pill text-xs font-bold border ${isOffline
                  ? 'bg-voco-surface text-voco-secondary border-voco-border'
                  : isChecking
                    ? 'bg-voco-info-soft text-voco-info border-voco-info/30'
                    : isWaking
                      ? 'bg-voco-warning-soft text-voco-warning border-voco-warning/30'
                      : isAiProblem
                        ? 'bg-voco-warning-soft text-voco-warning border-voco-warning/30'
                        : isDown
                          ? 'bg-voco-danger-soft text-voco-danger border-voco-danger/30'
                          : 'bg-voco-success-soft text-voco-success border-voco-success/30'
                  }`}
              >
                {isChecking ? (
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin text-voco-info" />
                ) : isWaking ? (
                  <Clock className="w-3.5 h-3.5 mr-1.5 text-voco-warning animate-pulse" />
                ) : isDown ? (
                  <AlertTriangle className="w-3.5 h-3.5 mr-1.5 text-voco-danger" />
                ) : isAiProblem ? (
                  <KeyRound className="w-3.5 h-3.5 mr-1.5 text-voco-warning" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 mr-1.5 text-voco-success" />
                )}
                <span>{serverSummary}</span>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onCheckBackend}
                disabled={isChecking}
                className="min-h-[44px] py-2.5 px-4 rounded-control text-xs font-bold bg-voco-surface border border-voco-subtle text-voco-primary hover:bg-voco-hover transition-all flex items-center justify-center space-x-2 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
                <span>Check Status</span>
              </button>

              {(isWaking || isDown) && (
                <button
                  type="button"
                  onClick={onCheckBackend}
                  className="min-h-[44px] py-2.5 px-4 rounded-control text-xs font-bold bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent transition-all flex items-center justify-center space-x-2 shadow-xs cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Wake Server</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* ── Why the Server Sleeps: 3-step Timeline ── */}
        <div className="p-3.5 sm:p-4 rounded-card border border-voco-subtle bg-voco-card shadow-card transition-all space-y-3">
          <div className="flex items-center justify-between text-[11px] font-bold text-voco-muted uppercase tracking-wider">
            <span>Sleep Schedule</span>
            <span className="text-voco-accent">Free Cloud Tier</span>
          </div>

          {/* 3-Step Horizontal Timeline */}
          <div className="grid grid-cols-3 gap-2 text-center pt-1">
            <div className="p-2 rounded-control bg-voco-surface border border-voco-subtle">
              <span className="text-[10px] font-bold text-voco-success block">
                1. Active
              </span>
              <span className="text-[10px] text-voco-secondary">
                Ready in ms
              </span>
            </div>
            <div className="p-2 rounded-control bg-voco-surface border border-voco-subtle">
              <span className="text-[10px] font-bold text-voco-warning block">
                2. Idle 15m
              </span>
              <span className="text-[10px] text-voco-secondary">
                No requests
              </span>
            </div>
            <div className="p-2 rounded-control bg-voco-surface border border-voco-subtle">
              <span className="text-[10px] font-bold text-voco-secondary block">
                3. Sleeping
              </span>
              <span className="text-[10px] text-voco-secondary">
                Conserves power
              </span>
            </div>
          </div>

          <p className="text-[11px] text-voco-secondary text-center">
            First request after sleep takes up to a minute.
          </p>

          <div className="pt-2 border-t border-voco-subtle flex items-center justify-between text-[11px] font-medium text-voco-secondary">
            <span>Keep-alive: every 10 min</span>
            <span className="text-voco-muted">
              Last check: {formatTime(backendStatus?.lastPingAt)}
            </span>
          </div>
        </div>

        {/* ── Telemetry Compact Row (3 Chips) ── */}
        <div className="grid grid-cols-3 gap-2">
          <div className="p-3 rounded-card border border-voco-subtle bg-voco-card text-center transition-all">
            <span className="text-[10px] font-bold text-voco-muted block">
              Response
            </span>
            <span className="text-xs font-bold text-voco-primary mt-0.5 block truncate">
              {backendStatus?.responseTimeMs !== undefined ? `${backendStatus.responseTimeMs}ms` : 'Not yet'}
            </span>
          </div>

          <div className="p-3 rounded-card border border-voco-subtle bg-voco-card text-center transition-all">
            <span className="text-[10px] font-bold text-voco-muted block">
              Running
            </span>
            <span className="text-xs font-bold text-voco-primary mt-0.5 block truncate">
              {formatUptime(backendStatus?.uptimeSeconds)}
            </span>
          </div>

          <div className="p-3 rounded-card border border-voco-subtle bg-voco-card text-center transition-all">
            <span className="text-[10px] font-bold text-voco-muted block">
              Last Check
            </span>
            <span className="text-xs font-bold text-voco-primary mt-0.5 block truncate">
              {formatTime(backendStatus?.lastPingAt)}
            </span>
          </div>
        </div>

        {/* Status Guide Bottom Sheet Modal */}
        <BottomSheet
          isOpen={showServerLegend}
          onClose={() => setShowServerLegend(false)}
          title="Status Legend"
          maxWidthClass="max-w-sm"
        >
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between py-1">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-pill bg-voco-success" />
                <span className="font-semibold text-voco-primary">Online</span>
              </div>
              <span className="text-voco-secondary">Ready</span>
            </div>
            <div className="flex items-center justify-between py-1">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-pill bg-voco-warning" />
                <span className="font-semibold text-voco-primary">Waking</span>
              </div>
              <span className="text-voco-secondary">Starting up</span>
            </div>
            <div className="flex items-center justify-between py-1">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-pill bg-voco-danger" />
                <span className="font-semibold text-voco-primary">Down</span>
              </div>
              <span className="text-voco-secondary">Offline or sleeping</span>
            </div>
            <div className="flex items-center justify-between py-1">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-pill bg-voco-warning" />
                <span className="font-semibold text-voco-primary">AI Problem</span>
              </div>
              <span className="text-voco-secondary">Key error</span>
            </div>
            <div className="flex items-center justify-between py-1">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-pill bg-voco-info" />
                <span className="font-semibold text-voco-primary">Checking</span>
              </div>
              <span className="text-voco-secondary">Verifying</span>
            </div>
          </div>
        </BottomSheet>
      </div>
    );
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // SUB-PAGE: REMINDERS (Visual Flow, Intervals, Start/Stop)
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (subPage === 'reminders') {
    return (
      <div className="space-y-4 animate-fade-in">
        {/* Sub-page Header */}
        <div className="flex items-center justify-between pb-1 border-b border-voco-subtle">
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={handleBack}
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
            className={`inline-flex items-center px-2.5 py-1 rounded-pill text-xs font-bold border ${remindersActive
              ? 'bg-voco-success-soft text-voco-success border-voco-success/30'
              : 'bg-voco-surface text-voco-muted border-voco-border'
              }`}
          >
            <span
              className={`w-2 h-2 rounded-pill mr-1.5 ${remindersActive ? 'bg-voco-success animate-pulse' : 'bg-voco-muted'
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
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // SUB-PAGE: SCHEDULE (24h Bar, Start/Stop Pickers, Reliability Modal)
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (subPage === 'schedule') {
    return (
      <div className="space-y-4 animate-fade-in">
        {/* Sub-page Header */}
        <div className="flex items-center justify-between pb-1 border-b border-voco-subtle">
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={handleBack}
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
            className={`inline-flex items-center px-2 py-0.5 rounded-pill text-[10px] font-bold border ${scheduleStatus.state === 'active'
              ? 'bg-voco-success-soft text-voco-success border-voco-success/30'
              : scheduleStatus.state === 'paused'
                ? 'bg-voco-warning-soft text-voco-warning border-voco-warning/30'
                : scheduleStatus.state === 'scheduled'
                  ? 'bg-voco-accent-soft text-voco-accent border-voco-accent-border'
                  : 'bg-voco-surface text-voco-muted border-voco-border'
              }`}
          >
            {scheduleStatus.state === 'active' && <span className="w-1.5 h-1.5 rounded-pill bg-voco-success mr-1 animate-pulse" />}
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
            {scheduleConfig.enabled && !isEqualTime && (
              isOvernight ? (
                <>
                  {/* Segment from start to end of day */}
                  <div
                    className="absolute top-0 bottom-0 transition-all opacity-85 bg-voco-accent"
                    style={{
                      left: `${startPct}%`,
                      right: '0%',
                    }}
                  />
                  {/* Segment from start of day to stop */}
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
              )
            )}
          </div>

          {/* Time markers (12 AM, 6 AM, 12 PM, 6 PM, 12 AM) */}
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
                onChange={(e) => handleToggleSchedule(e.target.checked)}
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
                    onChange={(e) => handleUpdateTime('startTime', e.target.value)}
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
                    onChange={(e) => handleUpdateTime('endTime', e.target.value)}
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
                        onClick={() => handleToggleDay(chip.id)}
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
                  onChange={(e) => handleToggleNotify(e.target.checked)}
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
              onChange={(e) => {
                const val = e.target.value.slice(0, 60);
                setNoteTitle(val);
                triggerDebouncedSave(val, noteText);
              }}
              onBlur={() => handleSaveMorningNote(noteTitle, noteText)}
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
              onChange={(e) => {
                const val = e.target.value.slice(0, 500);
                setNoteText(val);
                triggerDebouncedSave(noteTitle, val);
              }}
              onBlur={() => handleSaveMorningNote(noteTitle, noteText)}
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
            onToggleShuffle={handleToggleMorningNoteShuffle}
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
              onChange={(e) => handleToggleMorningNotePersistent(e.target.checked)}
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
              onClick={handleResetMorningNote}
              className="min-h-[44px] px-2 text-[11px] font-semibold text-voco-muted hover:text-voco-primary flex items-center space-x-1 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset to default</span>
            </button>

            <button
              type="button"
              onClick={() => handleSaveMorningNote(noteTitle, noteText)}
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

        {/* Morning Note Preview Screen */}
        {showMorningNotePreview && createPortal(
          <MorningNoteScreen
            title={noteTitle}
            text={noteText}
            totalWords={totalWords}
            endTime={scheduleConfig.endTime}
            intervalMinutes={reminderInterval}
            shuffleImages={Boolean(scheduleConfig.morningNoteShuffleImages)}
            onClose={() => setShowMorningNotePreview(false)}
          />,
          document.body
        )}
      </div>
    );
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // SUB-PAGE: THEMES (8 Instant Themes Grid)
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (subPage === 'themes') {
    return (
      <div className="space-y-4 animate-fade-in">
        {/* Sub-page Header */}
        <div className="flex items-center justify-between pb-1 border-b border-voco-subtle">
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={handleBack}
              className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-control text-voco-secondary hover:bg-voco-hover transition-colors cursor-pointer"
              aria-label="Back to Settings"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h3 className="text-base font-display font-bold text-voco-primary">
              App Themes
            </h3>
          </div>
          <span className="inline-flex items-center px-2 py-0.5 rounded-pill text-[10px] font-bold border bg-voco-accent-soft text-voco-accent border-voco-accent-border">
            {currentTheme.name}
          </span>
        </div>

        {/* 8 Themes 2-column grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          {THEME_LIST.map((t) => {
            const isSelected = t.id === theme;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectTheme(t.id)}
                aria-pressed={isSelected}
                className={`min-h-[44px] p-3.5 rounded-card border text-left transition-all relative flex flex-col justify-between group cursor-pointer ${
                  isSelected ? 'shadow-elevated ring-2' : 'hover:shadow-card'
                }`}
                style={{
                  backgroundColor: t.colors.bgCard,
                  borderColor: isSelected ? t.colors.accent : t.colors.border,
                  boxShadow: isSelected ? `0 0 0 2px ${t.colors.accent}40` : undefined,
                }}
              >
                <div className="flex items-center justify-between mb-2.5">
                  {/* Swatches */}
                  <div
                    className="flex items-center space-x-1.5 p-1 rounded-control border"
                    style={{
                      backgroundColor: t.colors.bgSurface,
                      borderColor: t.colors.borderSubtle,
                    }}
                  >
                    {t.previewColors.map((hex, idx) => (
                      <span
                        key={idx}
                        className="w-4 h-4 rounded-pill border border-black/15 shadow-2xs shrink-0"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>

                  {isSelected ? (
                    <span
                      className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-pill text-[10px] font-bold shadow-2xs"
                      style={{
                        backgroundColor: t.colors.accent,
                        color: t.colors.onAccent,
                      }}
                    >
                      <CheckCircle2 className="w-3 h-3" style={{ color: t.colors.onAccent }} />
                      <span>Active</span>
                    </span>
                  ) : (
                    <span
                      className="text-[10px] font-medium px-2 py-0.5 rounded-pill border opacity-70 group-hover:opacity-100 transition-opacity"
                      style={{
                        color: t.colors.textMuted,
                        borderColor: t.colors.borderSubtle,
                      }}
                    >
                      {t.isDark ? 'Dark' : 'Light'}
                    </span>
                  )}
                </div>

                <div>
                  <h4
                    className="text-xs font-bold leading-tight"
                    style={{ color: t.colors.textPrimary }}
                  >
                    {t.name}
                  </h4>
                  <p
                    className="text-[10px] mt-0.5 line-clamp-1 leading-snug"
                    style={{ color: t.colors.textMuted }}
                  >
                    {t.subtitle}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // SUB-PAGE: APP STYLE (Registry-driven Style Pack Selector + Live Preview)
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (subPage === 'style') {
    return (
      <div className="space-y-4 animate-fade-in">
        {/* Sub-page Header */}
        <div className="flex items-center justify-between pb-1 border-b border-voco-subtle">
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={handleBack}
              className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-control text-voco-secondary hover:bg-voco-hover transition-colors cursor-pointer"
              aria-label="Back to Settings"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h3 className="text-base font-display font-bold text-voco-primary">
              App Style
            </h3>
          </div>
          <span className="inline-flex items-center px-2 py-0.5 rounded-pill text-[10px] font-bold border bg-voco-accent-soft text-voco-accent border-voco-accent-border">
            {currentStyleDef.name}
          </span>
        </div>

        <p className="text-xs text-voco-secondary leading-relaxed">
          Active style: <strong className="text-voco-primary">{currentStyleDef.name}</strong> with{' '}
          <strong className="text-voco-primary">{currentTheme.name}</strong> theme. Tap any pack below to apply instantly.
        </p>

        {/* Registry Style Pack Cards (2 columns >= 340px, 1 column < 340px) */}
        <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-3 pt-1">
          {STYLE_LIST.map((s) => {
            const isSelected = s.id === currentStyleDef.id;
            const isCardEditorial = s.id === 'editorial';
            const isCardBold = s.id === 'bold-blocks';
            const isCardGlass = s.id === 'glass';
            const isCardPlayful = s.id === 'playful';
            const isCardBento = s.id === 'soft-bento';

            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectStyle?.(s.id)}
                data-testid={`style-option-${s.id}`}
                aria-pressed={isSelected}
                className={`min-h-[44px] p-3 text-left transition-all relative flex flex-col justify-between cursor-pointer ${
                  isSelected
                    ? 'border-voco-accent ring-2 ring-voco-accent-ring shadow-elevated'
                    : 'border-voco-border hover:border-voco-border-strong shadow-card'
                } bg-voco-card`}
                style={{
                  borderRadius: s.tokens.radiusCard,
                  borderStyle: 'solid',
                  borderWidth: s.tokens.borderWidth === '0px' && isSelected ? '2px' : s.tokens.borderWidth,
                  boxShadow: isCardBold ? s.tokens.shadowCard : undefined,
                  borderColor: isCardBold ? 'var(--voco-border-strong)' : undefined,
                }}
              >
                {/* Live Mini-App Preview using this Style Pack's own variables */}
                <div
                  className="w-full p-2.5 mb-2.5 space-y-2 overflow-hidden"
                  style={{
                    backgroundColor: isCardGlass ? 'var(--voco-glass-surface)' : 'var(--voco-bg-surface)',
                    borderRadius: s.tokens.radiusCard,
                    borderStyle: 'solid',
                    borderWidth: s.tokens.borderWidth,
                    borderColor: isCardGlass
                      ? 'var(--voco-glass-border)'
                      : isCardBold
                        ? 'var(--voco-border-strong)'
                        : 'var(--voco-border)',
                    fontFamily: s.tokens.fontSans,
                    backdropFilter: isCardGlass && !glassFallback ? 'blur(10px)' : undefined,
                  }}
                >
                  {/* Mini Word Card */}
                  <div
                    className="p-2 space-y-1"
                    style={{
                      backgroundColor: isCardGlass ? 'var(--voco-glass-card)' : 'var(--voco-bg-card)',
                      borderRadius: isCardEditorial ? '0px' : s.tokens.radiusControl,
                      borderStyle: 'solid',
                      borderWidth: isCardEditorial ? '0px 0px 1px 0px' : s.tokens.borderWidth,
                      borderColor: isCardBold
                        ? 'var(--voco-border-strong)'
                        : isCardGlass
                          ? 'var(--voco-glass-border)'
                          : 'var(--voco-border-subtle)',
                      boxShadow: s.tokens.shadowCard,
                    }}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className="text-xs font-bold text-voco-primary truncate"
                        style={{ fontFamily: s.tokens.fontDisplay }}
                      >
                        Serene
                      </span>
                      <span
                        className="text-[9px] font-bold px-2 py-0.5 text-voco-on-accent shrink-0"
                        style={{
                          backgroundColor: 'var(--voco-accent)',
                          backgroundImage: isCardGlass
                            ? 'linear-gradient(135deg, var(--voco-accent), var(--voco-accent-hover))'
                            : undefined,
                          borderRadius: s.tokens.radiusControl,
                          border: isCardBold ? '1.5px solid var(--voco-border-strong)' : undefined,
                        }}
                      >
                        Add
                      </span>
                    </div>
                    <p className="text-[9px] text-voco-secondary truncate leading-tight">
                      Calm and peaceful.
                    </p>
                  </div>

                  {/* Mini Bottom Nav Representation */}
                  <div
                    className="px-1.5 py-1 flex items-center justify-between gap-1"
                    style={{
                      backgroundColor: isCardGlass
                        ? 'var(--voco-glass-card)'
                        : isCardBold
                          ? 'transparent'
                          : 'var(--voco-bg-card)',
                      borderRadius:
                        isCardBento || isCardPlayful
                          ? '9999px'
                          : isCardGlass
                            ? '16px'
                            : s.tokens.radiusControl,
                      borderStyle: isCardBento || isCardBold ? 'none' : 'solid',
                      borderWidth: isCardBento || isCardBold ? '0px' : '1px',
                      borderColor: isCardGlass ? 'var(--voco-glass-border)' : 'var(--voco-border-subtle)',
                      boxShadow: isCardBento || isCardGlass ? s.tokens.shadowCard : undefined,
                    }}
                  >
                    {isCardEditorial ? (
                      <>
                        <span className="flex-1 text-center text-[8px] font-bold text-voco-accent border-b-2 border-voco-accent">
                          ADD
                        </span>
                        <span className="flex-1 text-center text-[8px] text-voco-muted">WORDS</span>
                        <span className="flex-1 text-center text-[8px] text-voco-muted">SET</span>
                      </>
                    ) : isCardBold ? (
                      <>
                        <span
                          className="flex-1 h-3 rounded-[4px] border-[1.5px] border-voco-border-strong"
                          style={{ backgroundColor: 'var(--voco-accent)' }}
                        />
                        <span className="flex-1 h-3 rounded-[4px] border-[1.5px] border-voco-border-strong bg-voco-card" />
                        <span className="flex-1 h-3 rounded-[4px] border-[1.5px] border-voco-border-strong bg-voco-card" />
                      </>
                    ) : isCardPlayful ? (
                      <>
                        <span
                          className="flex-[1.6] h-3 rounded-full"
                          style={{ backgroundColor: 'var(--voco-accent)' }}
                        />
                        <span className="w-3 h-3 rounded-full bg-voco-surface border border-voco-border" />
                        <span className="w-3 h-3 rounded-full bg-voco-surface border border-voco-border" />
                      </>
                    ) : (
                      <>
                        <span
                          className="flex-1 h-2.5"
                          style={{
                            backgroundColor: 'var(--voco-accent)',
                            borderRadius: s.tokens.radiusPill,
                          }}
                        />
                        <span
                          className="flex-1 h-2.5 bg-voco-surface"
                          style={{ borderRadius: s.tokens.radiusPill }}
                        />
                        <span
                          className="flex-1 h-2.5 bg-voco-surface"
                          style={{ borderRadius: s.tokens.radiusPill }}
                        />
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-start justify-between gap-1.5">
                  <div className="min-w-0">
                    <h4
                      className="text-xs font-bold text-voco-primary leading-tight"
                      style={{ fontFamily: s.tokens.fontDisplay }}
                    >
                      {s.name}
                    </h4>
                    <p className="text-[10px] text-voco-muted mt-0.5 leading-snug">
                      {s.subtitle}
                    </p>
                  </div>

                  {isSelected && (
                    <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-pill text-[9px] font-bold bg-voco-accent text-voco-on-accent shrink-0 shadow-2xs">
                      <CheckCircle2 className="w-2.5 h-2.5" />
                      <span>Active</span>
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Reduce Effects Toggle (Glass blur fallback / low-end safeguard) */}
        <div className="p-3.5 rounded-card border border-voco-border bg-voco-card shadow-card flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h4 className="text-xs font-bold text-voco-primary">
              Reduce effects
            </h4>
            <p className="text-[11px] text-voco-muted mt-0.5 leading-snug">
              Uses solid translucent surfaces instead of blur
              {glassFallback && !reduceEffects ? ' (auto fallback active on this device)' : ''}
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={reduceEffects}
            aria-label="Reduce effects"
            data-testid="settings-reduce-effects-switch"
            onClick={() => applyReduceEffects(!reduceEffects)}
            className="min-w-[48px] min-h-[44px] flex items-center justify-end cursor-pointer shrink-0"
          >
            <span
              className={`w-11 h-6 flex items-center rounded-pill p-1 transition-colors ${
                reduceEffects ? 'bg-voco-accent' : 'bg-voco-border-strong'
              }`}
            >
              <span
                className={`bg-voco-on-accent w-4 h-4 rounded-pill shadow-md transform transition-transform ${
                  reduceEffects ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </span>
          </button>
        </div>
      </div>
    );
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // SUB-PAGE: DATA & BACKUP (Export, Import, Add-by-text)
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (subPage === 'data') {
    return (
      <div className="space-y-4 animate-fade-in">
        {/* Sub-page Header */}
        <div className="flex items-center justify-between pb-1 border-b border-voco-subtle">
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={handleBack}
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
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // SUB-PAGE: DEVICE & BATTERY (3-Item Checklist)
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  if (subPage === 'device') {
    const isNotifOk = permission === 'granted';
    const isExactOk = !native || exactAlarmStatus === 'granted';

    return (
      <div className="space-y-4 animate-fade-in">
        {/* Sub-page Header */}
        <div className="flex items-center justify-between pb-1 border-b border-voco-subtle">
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={handleBack}
              className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-control text-voco-secondary hover:bg-voco-hover transition-colors cursor-pointer"
              aria-label="Back to Settings"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h3 className="text-base font-display font-bold text-voco-primary">
              Device &amp; Battery
            </h3>
          </div>
          <span
            className={`inline-flex items-center px-2.5 py-1 rounded-pill text-xs font-bold border ${
              isNotifOk && isExactOk
                ? 'bg-voco-success-soft text-voco-success border-voco-success/30'
                : 'bg-voco-warning-soft text-voco-warning border-voco-warning/30'
            }`}
          >
            {isNotifOk && isExactOk ? 'Ready' : 'Needs Setup'}
          </span>
        </div>

        {/* 3-Item Checklist */}
        <div className="rounded-card border border-voco-subtle bg-voco-card shadow-card divide-y divide-voco-subtle transition-all overflow-hidden">
          {/* Item 1: Notifications */}
          <div className="p-3.5 flex items-center justify-between">
            <div className="flex items-center space-x-2.5">
              <div
                className={`w-8 h-8 rounded-control flex items-center justify-center shrink-0 ${
                  isNotifOk
                    ? 'bg-voco-success-soft text-voco-success'
                    : 'bg-voco-warning-soft text-voco-warning'
                }`}
              >
                {isNotifOk ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
              </div>
              <div>
                <h4 className="text-xs font-bold text-voco-primary">
                  Notifications Allowed
                </h4>
                <p className="text-[10px] text-voco-muted">
                  Delivers vocabulary flashcards
                </p>
              </div>
            </div>
            {!isNotifOk && (
              <button
                type="button"
                onClick={onRequestPermission}
                className="min-h-[44px] px-3 py-1.5 rounded-control bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent font-bold text-xs shadow-xs cursor-pointer"
              >
                Enable
              </button>
            )}
          </div>

          {/* Item 2: Exact Alarms */}
          <div className="p-3.5 flex items-center justify-between">
            <div className="flex items-center space-x-2.5">
              <div
                className={`w-8 h-8 rounded-control flex items-center justify-center shrink-0 ${
                  isExactOk
                    ? 'bg-voco-success-soft text-voco-success'
                    : 'bg-voco-warning-soft text-voco-warning'
                }`}
              >
                {isExactOk ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
              </div>
              <div>
                <h4 className="text-xs font-bold text-voco-primary">
                  Exact Alarms Allowed
                </h4>
                <p className="text-[10px] text-voco-muted">
                  Wakes reminders on schedule
                </p>
              </div>
            </div>
            {!isExactOk && (
              <button
                type="button"
                onClick={() => openExactAlarmSettings()}
                className="min-h-[44px] px-3 py-1.5 rounded-control bg-voco-warning hover:opacity-90 text-voco-on-accent font-bold text-xs shadow-xs cursor-pointer"
              >
                Allow
              </button>
            )}
          </div>

          {/* Item 3: Battery Unrestricted */}
          <div className="p-3.5 flex items-center justify-between">
            <div className="flex items-center space-x-2.5">
              <div className="w-8 h-8 rounded-control bg-voco-surface text-voco-secondary flex items-center justify-center shrink-0">
                <BatteryCharging className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-voco-primary">
                  Battery Unrestricted
                </h4>
                <p className="text-[10px] text-voco-muted">
                  Prevents system from stopping alarms
                </p>
              </div>
            </div>
            {native ? (
              <button
                type="button"
                onClick={() => openBatterySettings()}
                className="min-h-[44px] px-3 py-1.5 rounded-control text-xs font-bold border border-voco-subtle bg-voco-surface text-voco-primary hover:bg-voco-hover transition-colors cursor-pointer"
              >
                Configure
              </button>
            ) : (
              <span className="text-[10px] font-semibold text-voco-muted">
                Browser
              </span>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // SETTINGS HOME: SHORT PROGRESSIVE DISCLOSURE OVERVIEW
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  return (
    <div className="space-y-4 animate-fade-in pb-4">
      {/* ── Top Status Strip ── */}
      <div className="p-3.5 rounded-card border border-voco-subtle bg-voco-surface transition-all flex items-center justify-between shadow-2xs">
        <div className="flex items-center space-x-2">
          <span
            className={`w-2 h-2 rounded-pill ${!isOnline || backendStatus?.state === 'offline'
              ? 'bg-voco-muted'
              : backendStatus?.state === 'waking' || backendStatus?.state === 'ai_problem'
                ? 'bg-voco-warning'
                : backendStatus?.state === 'down'
                  ? 'bg-voco-danger'
                  : 'bg-voco-success'
              }`}
          />
          <span className="text-xs font-bold text-voco-primary">
            {serverSummary}
          </span>
        </div>

        <div className="flex items-center space-x-1.5 text-xs font-semibold text-voco-secondary">
          <Bell className="w-3.5 h-3.5 text-voco-accent" />
          <span>{remindersActive ? `Running (${reminderInterval}m)` : 'Stopped'}</span>
        </div>
      </div>

      {/* ── Focused Tappable Rows ── */}
      <div
        className={
          isBentoStyle
            ? 'space-y-2.5'
            : isBoldStyle
              ? 'space-y-2.5'
              : isEditorialStyle
                ? 'border-y border-voco-border bg-voco-card divide-y divide-voco-border transition-all overflow-hidden'
                : 'rounded-card border border-voco-subtle bg-voco-card divide-y divide-voco-subtle transition-all overflow-hidden shadow-card'
        }
      >
        {[
          {
            id: 'server' as const,
            title: 'Server',
            summary: serverSummary,
            Icon: Server,
            testId: undefined,
          },
          {
            id: 'reminders' as const,
            title: 'Reminders',
            summary: remindersSummary,
            Icon: Bell,
            testId: undefined,
          },
          {
            id: 'schedule' as const,
            title: 'Daily Schedule',
            summary: scheduleSummary,
            Icon: Calendar,
            testId: undefined,
          },
          {
            id: 'themes' as const,
            title: 'App Themes',
            summary: `${currentTheme.name} • 8 instant themes`,
            Icon: Palette,
            testId: undefined,
          },
          {
            id: 'style' as const,
            title: 'App Style',
            summary: `${currentStyleDef.name} • ${currentTheme.name}`,
            Icon: Layers,
            testId: 'settings-app-style-row',
          },
          {
            id: 'data' as const,
            title: 'Data & Backup',
            summary: dataSummary,
            Icon: Database,
            testId: undefined,
          },
          {
            id: 'device' as const,
            title: 'Device & Battery',
            summary: deviceSummary,
            Icon: ShieldCheck,
            testId: undefined,
          },
        ].map(({ id, title, summary, Icon, testId }) => {
          const rowVariantClass = isBentoStyle
            ? 'w-full min-h-[56px] p-3.5 rounded-card bg-voco-card shadow-card flex items-center justify-between text-left transition-all hover:bg-voco-hover cursor-pointer'
            : isBoldStyle
              ? 'w-full min-h-[56px] p-3.5 rounded-card border-[2.5px] border-voco-border-strong bg-voco-card shadow-card flex items-center justify-between text-left transition-all hover:bg-voco-hover cursor-pointer'
              : 'w-full min-h-[56px] p-3.5 flex items-center justify-between text-left transition-colors hover:bg-voco-hover cursor-pointer';

          const iconBoxClass = isEditorialStyle
            ? 'w-9 h-9 rounded-control bg-voco-surface border border-voco-border text-voco-primary flex items-center justify-center shrink-0'
            : isPlayfulStyle
              ? 'w-10 h-10 rounded-pill bg-voco-accent-soft text-voco-accent flex items-center justify-center shrink-0'
              : isBoldStyle
                ? 'w-9 h-9 rounded-control bg-voco-accent text-voco-on-accent border-[2px] border-voco-border-strong flex items-center justify-center shrink-0'
                : 'w-9 h-9 rounded-control bg-voco-accent-soft text-voco-accent flex items-center justify-center shrink-0';

          return (
            <button
              key={id}
              type="button"
              onClick={() => openSubPage(id)}
              data-testid={testId}
              className={rowVariantClass}
            >
              <div className="flex items-center space-x-3 min-w-0">
                <div className={iconBoxClass}>
                  <Icon className={isPlayfulStyle ? 'w-[18px] h-[18px]' : 'w-4 h-4'} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs font-bold font-display text-voco-primary truncate">
                    {title}
                  </h3>
                  <p className="text-[11px] text-voco-secondary truncate">
                    {summary}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-voco-muted shrink-0 ml-2" />
            </button>
          );
        })}
      </div>

      {/* App Version Footer */}
      <div className="pt-2 text-center">
        <p className="text-[10px] font-semibold text-voco-muted">
          Voco Vocabulary • v1.2.0
        </p>
      </div>
    </div>
  );
};
