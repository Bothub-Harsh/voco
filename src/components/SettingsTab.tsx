import React, { Suspense, lazy, useState, useEffect, useCallback, useRef } from 'react';
import {
  Server,
  Bell,
  Calendar,
  Palette,
  Database,
  ShieldCheck,
  ArrowLeft,
  ChevronRight,
  Layers,
} from 'lucide-react';
import type { BackendStatus, StorageStatus, DailyScheduleConfig, WordSection } from '../types';
import { ALL_WORDS_SECTION_ID, DEFAULT_ALL_WORDS_SECTION } from '../db/indexedDb';
import { type ThemeId, getThemeDefinition } from '../services/theme';
import { type StyleId, getStyleDefinition } from '../services/style';
import {
  isNativeApp,
  checkExactAlarmPermission,
  getDailyScheduleConfig,
  saveDailySchedule,
  computeDailyScheduleStatus,
  formatTime12h,
  syncDailyScheduleFromNative,
} from '../services/notifications';

const ServerSubPage = lazy(() => import('./settings/ServerSubPage'));
const RemindersSubPage = lazy(() => import('./settings/RemindersSubPage'));
const ScheduleSubPage = lazy(() => import('./settings/ScheduleSubPage'));
const ThemesSubPage = lazy(() => import('./settings/ThemesSubPage'));
const AppStyleSubPage = lazy(() => import('./settings/AppStyleSubPage'));
const DataBackupSubPage = lazy(() => import('./settings/DataBackupSubPage'));
const DeviceBatterySubPage = lazy(() => import('./settings/DeviceBatterySubPage'));

interface SettingsTabProps {
  isActiveTab?: boolean;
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
  refreshNonce?: number;
}

export type SettingsSubPage = 'server' | 'reminders' | 'schedule' | 'themes' | 'style' | 'data' | 'device';

const SUBPAGE_TITLES: Record<SettingsSubPage, string> = {
  server: 'Server',
  reminders: 'Reminders',
  schedule: 'Daily Schedule',
  themes: 'App Themes',
  style: 'App Style',
  data: 'Data & Backup',
  device: 'Device & Battery',
};

const SettingsSubPageFallback: React.FC<{ title: string; onBack: () => void }> = ({ title, onBack }) => (
  <div className="space-y-4 animate-fade-in">
    <div className="flex items-center space-x-2 pb-1 border-b border-voco-subtle">
      <button
        type="button"
        onClick={onBack}
        className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-control text-voco-secondary hover:bg-voco-hover transition-colors cursor-pointer"
        aria-label="Back to Settings"
      >
        <ArrowLeft className="w-5 h-5" />
      </button>
      <h3 className="text-base font-display font-bold text-voco-primary">{title}</h3>
    </div>
    <div className="p-8 rounded-card border border-voco-subtle bg-voco-card flex items-center justify-center">
      <div className="w-5 h-5 rounded-pill border-2 border-voco-accent border-t-transparent animate-spin" />
    </div>
  </div>
);

export const SettingsTab: React.FC<SettingsTabProps> = ({
  isActiveTab = true,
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
  refreshNonce = 0,
}) => {
  const native = isNativeApp();
  const [exactAlarmStatus, setExactAlarmStatus] = useState<'granted' | 'prompt' | 'unsupported'>('prompt');
  const [subPage, setSubPage] = useState<SettingsSubPage | null>(null);
  const [scheduleConfig, setScheduleConfig] = useState<DailyScheduleConfig>(() => getDailyScheduleConfig());
  const [scheduleSaveStatus, setScheduleSaveStatus] = useState<string | null>(null);

  // Morning Note state
  const [noteTitle, setNoteTitle] = useState(scheduleConfig.morningNoteTitle ?? 'Good morning');
  const [noteText, setNoteText] = useState(scheduleConfig.morningNoteText ?? '');
  const [noteSaveStatus, setNoteSaveStatus] = useState<string | null>(null);
  const noteDebounceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const hasSyncedScheduleRef = useRef<boolean>(false);

  const currentTheme = getThemeDefinition(theme);
  const currentStyleDef = getStyleDefinition(appStyle);
  const isBentoStyle = currentStyleDef.id === 'soft-bento';
  const isBoldStyle = currentStyleDef.id === 'bold-blocks';
  const isEditorialStyle = currentStyleDef.id === 'editorial';
  const isPlayfulStyle = currentStyleDef.id === 'playful';

  // Sync daily schedule from native preferences only when Settings is active (or idle), avoiding startup overhead on Add Words
  useEffect(() => {
    if (!isActiveTab || hasSyncedScheduleRef.current) return;
    hasSyncedScheduleRef.current = true;
    syncDailyScheduleFromNative().then((synced) => {
      if (!synced) return;
      setScheduleConfig((prev) =>
        JSON.stringify(prev) === JSON.stringify(synced) ? prev : synced
      );
    });
  }, [isActiveTab]);

  // Keep local note inputs in sync when scheduleConfig updates externally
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

  const handleToggleSchedule = useCallback(
    async (enabled: boolean) => {
      const updated = { ...scheduleConfig, enabled };
      setScheduleConfig(updated);
      await saveDailySchedule(updated);
      setScheduleSaveStatus(enabled ? 'Schedule activated' : 'Schedule turned off');
      setTimeout(() => setScheduleSaveStatus(null), 3000);
      onStatusChange(enabled ? 'Automatic daily schedule enabled.' : 'Daily schedule turned off.');
    },
    [scheduleConfig, onStatusChange]
  );

  const handleUpdateTime = useCallback(
    async (field: 'startTime' | 'endTime', value: string) => {
      const updated = { ...scheduleConfig, [field]: value };
      setScheduleConfig(updated);
      if (updated.startTime !== updated.endTime) {
        await saveDailySchedule(updated);
        setScheduleSaveStatus('Saved');
        setTimeout(() => setScheduleSaveStatus(null), 2500);
      }
    },
    [scheduleConfig]
  );

  const handleToggleDay = useCallback(
    async (dayId: number) => {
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
    },
    [scheduleConfig, onStatusChange]
  );

  const handleToggleNotify = useCallback(
    async (notify: boolean) => {
      const updated = { ...scheduleConfig, notifyOnStartEnd: notify };
      setScheduleConfig(updated);
      await saveDailySchedule(updated);
      setScheduleSaveStatus('Saved');
      setTimeout(() => setScheduleSaveStatus(null), 2500);
    },
    [scheduleConfig]
  );

  const handleToggleMorningNotePersistent = useCallback(
    async (persistent: boolean) => {
      const updated = { ...scheduleConfig, morningNotePersistent: persistent };
      setScheduleConfig(updated);
      await saveDailySchedule(updated);
      setScheduleSaveStatus('Saved');
      setTimeout(() => setScheduleSaveStatus(null), 2500);
    },
    [scheduleConfig]
  );

  const handleToggleMorningNoteShuffle = useCallback(
    async (shuffle: boolean) => {
      const updated = { ...scheduleConfig, morningNoteShuffleImages: shuffle };
      setScheduleConfig(updated);
      await saveDailySchedule(updated);
      setScheduleSaveStatus('Saved');
      setTimeout(() => setScheduleSaveStatus(null), 2500);
    },
    [scheduleConfig]
  );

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

  const handleChangeNoteTitle = useCallback(
    (val: string) => {
      setNoteTitle(val);
      triggerDebouncedSave(val, noteText);
    },
    [noteText, triggerDebouncedSave]
  );

  const handleChangeNoteText = useCallback(
    (val: string) => {
      setNoteText(val);
      triggerDebouncedSave(noteTitle, val);
    },
    [noteTitle, triggerDebouncedSave]
  );

  const handleResetMorningNote = useCallback(async () => {
    setNoteTitle('Good morning');
    setNoteText('');
    await handleSaveMorningNote('Good morning', '');
  }, [handleSaveMorningNote]);

  // Check exact alarm permission only when Settings tab is active & visible (never on Add Words startup)
  useEffect(() => {
    if (!native || !isActiveTab) return;
    let isMounted = true;
    const checkPermissions = async () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      try {
        const res = await checkExactAlarmPermission();
        if (isMounted) {
          setExactAlarmStatus((prev) => (prev === res ? prev : res));
        }
      } catch {
        if (isMounted) {
          setExactAlarmStatus((prev) => (prev === 'unsupported' ? prev : 'unsupported'));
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
  }, [native, isActiveTab, subPage, refreshNonce]);

  // Explicit pull-to-refresh re-syncs native schedule config without requiring tab toggle
  useEffect(() => {
    if (refreshNonce <= 0) return;
    if (native) {
      syncDailyScheduleFromNative().then((synced) => {
        if (!synced) return;
        setScheduleConfig((prev) =>
          JSON.stringify(prev) === JSON.stringify(synced) ? prev : synced
        );
      });
    } else {
      const latest = getDailyScheduleConfig();
      setScheduleConfig((prev) =>
        JSON.stringify(prev) === JSON.stringify(latest) ? prev : latest
      );
    }
  }, [native, refreshNonce]);

  const scheduleStatus = computeDailyScheduleStatus(scheduleConfig, new Date(), remindersActive);

  // Derived summaries for Settings HOME rows
  const serverSummary = !isOnline || backendStatus?.state === 'offline'
    ? 'No internet'
    : backendStatus?.state === 'checking'
      ? 'Checking connection...'
      : backendStatus?.state === 'waking'
        ? 'Waking up...'
        : backendStatus?.state === 'down' || (backendStatus?.state === 'unavailable' && backendStatus.reachable === false)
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

  if (subPage !== null) {
    return (
      <Suspense fallback={<SettingsSubPageFallback title={SUBPAGE_TITLES[subPage]} onBack={handleBack} />}>
        {subPage === 'server' && (
          <ServerSubPage
            isOnline={isOnline}
            backendStatus={backendStatus}
            serverSummary={serverSummary}
            onCheckBackend={onCheckBackend}
            onBack={handleBack}
          />
        )}
        {subPage === 'reminders' && (
          <RemindersSubPage
            native={native}
            isActiveTab={isActiveTab}
            totalWords={totalWords}
            reminderInterval={reminderInterval}
            onChangeInterval={onChangeInterval}
            remindersActive={remindersActive}
            onStartReminders={onStartReminders}
            onStopReminders={onStopReminders}
            sections={sections}
            selectedReminderSectionIds={selectedReminderSectionIds}
            onOpenReminderSectionsPicker={onOpenReminderSectionsPicker}
            strictMode={strictMode}
            onToggleStrictMode={onToggleStrictMode}
            reminderPoolCount={reminderPoolCount}
            refreshNonce={refreshNonce}
            onBack={handleBack}
          />
        )}
        {subPage === 'schedule' && (
          <ScheduleSubPage
            native={native}
            totalWords={totalWords}
            reminderInterval={reminderInterval}
            remindersActive={remindersActive}
            sections={sections}
            selectedReminderSectionIds={selectedReminderSectionIds}
            reminderPoolCount={reminderPoolCount}
            onOpenReminderSectionsPicker={onOpenReminderSectionsPicker}
            onStatusChange={onStatusChange}
            scheduleConfig={scheduleConfig}
            scheduleSaveStatus={scheduleSaveStatus}
            noteTitle={noteTitle}
            noteText={noteText}
            noteSaveStatus={noteSaveStatus}
            onChangeNoteTitle={handleChangeNoteTitle}
            onChangeNoteText={handleChangeNoteText}
            onToggleSchedule={handleToggleSchedule}
            onUpdateTime={handleUpdateTime}
            onToggleDay={handleToggleDay}
            onToggleNotify={handleToggleNotify}
            onToggleMorningNotePersistent={handleToggleMorningNotePersistent}
            onToggleMorningNoteShuffle={handleToggleMorningNoteShuffle}
            onSaveMorningNote={handleSaveMorningNote}
            onResetMorningNote={handleResetMorningNote}
            refreshNonce={refreshNonce}
            onBack={handleBack}
          />
        )}
        {subPage === 'themes' && (
          <ThemesSubPage
            theme={theme}
            onSelectTheme={onSelectTheme}
            onBack={handleBack}
          />
        )}
        {subPage === 'style' && (
          <AppStyleSubPage
            theme={theme}
            appStyle={appStyle}
            onSelectStyle={onSelectStyle}
            onBack={handleBack}
          />
        )}
        {subPage === 'data' && (
          <DataBackupSubPage
            totalWords={totalWords}
            onRefreshWords={onRefreshWords}
            onStatusChange={onStatusChange}
            sections={sections}
            sectionWordCounts={sectionWordCounts}
            activeSectionId={activeSectionId}
            onCreateSection={onCreateSection}
            onBack={handleBack}
          />
        )}
        {subPage === 'device' && (
          <DeviceBatterySubPage
            native={native}
            permission={permission}
            exactAlarmStatus={exactAlarmStatus}
            onRequestPermission={onRequestPermission}
            onBack={handleBack}
          />
        )}
      </Suspense>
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
            className={`w-2 h-2 rounded-pill ${
              !isOnline || backendStatus?.state === 'offline'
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
