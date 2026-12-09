import React, { useState, useEffect, useCallback } from 'react';
import {
  Bell,
  Clock,
  BatteryCharging,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';
import { BottomSheet } from './BottomSheet';
import {
  isNativeApp,
  checkNotificationPermission,
  requestNotificationPermission,
  checkExactAlarmPermission,
  openExactAlarmSettings,
  openBatterySettings,
  openAppSettings,
  openAutostartSettings,
  getMorningReliabilityStatus,
} from '../services/notifications';

interface ReliabilityBottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ReliabilityBottomSheet: React.FC<ReliabilityBottomSheetProps> = ({
  isOpen,
  onClose,
}) => {
  const [notifStatus, setNotifStatus] = useState<'granted' | 'denied' | 'prompt'>('prompt');
  const [exactStatus, setExactStatus] = useState<'granted' | 'prompt' | 'unsupported'>('prompt');
  const [batteryUnrestricted, setBatteryUnrestricted] = useState<boolean>(false);
  const [channelBlocked, setChannelBlocked] = useState<boolean>(false);

  const refreshPermissions = useCallback(async () => {
    try {
      const [nPerm, ePerm, rel] = await Promise.all([
        checkNotificationPermission(),
        checkExactAlarmPermission(),
        getMorningReliabilityStatus(),
      ]);
      setNotifStatus(nPerm);
      setExactStatus(ePerm);
      if (rel) {
        setBatteryUnrestricted(rel.batteryUnrestricted);
        setChannelBlocked(rel.channelBlockedOrLowered);
      }
    } catch {
      // Fallback
    }
  }, []);

  // Check permissions when sheet opens and whenever window regains focus (app resume)
  useEffect(() => {
    if (!isOpen) return;
    refreshPermissions();

    const handleFocus = () => {
      refreshPermissions();
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        refreshPermissions();
      }
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [isOpen, refreshPermissions]);

  const handleFixNotifications = async () => {
    if (notifStatus === 'prompt') {
      const granted = await requestNotificationPermission();
      if (granted) {
        setNotifStatus('granted');
        return;
      }
    }
    // If denied or requesting didn't resolve immediately, open settings
    await openAppSettings();
  };

  const handleFixExactAlarms = async () => {
    try {
      await openExactAlarmSettings();
    } catch {
      await openAppSettings();
    }
  };

  const handleFixBattery = async () => {
    try {
      await openBatterySettings();
    } catch {
      await openAppSettings();
    }
  };

  const isNative = isNativeApp();
  const notifOk = notifStatus === 'granted' && !channelBlocked;
  const exactOk = !isNative || exactStatus === 'granted';
  const batteryOk = !isNative || batteryUnrestricted;

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Keep Alarms Reliable"
      subtitle="Complete these 3 steps so alerts wake on time every day"
      maxWidthClass="max-w-md"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] py-3 px-4 rounded-control text-xs font-bold bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent transition-all shadow-card cursor-pointer active:scale-[0.99] flex items-center justify-center space-x-1.5"
        >
          <span>Got it</span>
        </button>
      }
    >
      <div className="space-y-2.5">
        {/* ── Step 1: Notifications ── */}
        <div
          className="p-3 rounded-card border transition-all flex items-center justify-between bg-voco-surface"
          style={{
            borderColor: notifOk ? 'var(--voco-border-subtle)' : 'var(--voco-accent-border)',
          }}
        >
          <div className="flex items-center space-x-3 min-w-0 pr-2">
            <div
              className={`w-8 h-8 rounded-control flex items-center justify-center shrink-0 ${
                notifOk
                  ? 'bg-voco-success-soft text-voco-success'
                  : 'bg-voco-warning-soft text-voco-warning'
              }`}
            >
              <Bell className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h4 className="text-xs font-bold text-voco-primary truncate">
                1. Allow notifications
              </h4>
              <p className="text-[11px] text-voco-muted truncate">
                Required for daily practice alerts
              </p>
            </div>
          </div>

          <div className="shrink-0">
            {notifOk ? (
              <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-pill text-[11px] font-bold bg-voco-success-soft text-voco-success border border-voco-success/35">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>OK</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={handleFixNotifications}
                className="min-h-[44px] px-3.5 py-2 rounded-control text-xs font-bold bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent transition-all shadow-card active:scale-95 cursor-pointer flex items-center space-x-1"
              >
                <span>Fix</span>
                <ExternalLink className="w-3 h-3 ml-0.5" />
              </button>
            )}
          </div>
        </div>

        {/* ── Step 2: Exact Alarms ── */}
        <div
          className="p-3 rounded-card border transition-all flex items-center justify-between bg-voco-surface"
          style={{
            borderColor: exactOk ? 'var(--voco-border-subtle)' : 'var(--voco-accent-border)',
          }}
        >
          <div className="flex items-center space-x-3 min-w-0 pr-2">
            <div
              className={`w-8 h-8 rounded-control flex items-center justify-center shrink-0 ${
                exactOk
                  ? 'bg-voco-success-soft text-voco-success'
                  : 'bg-voco-warning-soft text-voco-warning'
              }`}
            >
              <Clock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h4 className="text-xs font-bold text-voco-primary truncate">
                2. Allow exact alarms
              </h4>
              <p className="text-[11px] text-voco-muted truncate">
                Ensures alerts fire precisely on time
              </p>
            </div>
          </div>

          <div className="shrink-0">
            {exactOk ? (
              <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-pill text-[11px] font-bold bg-voco-success-soft text-voco-success border border-voco-success/35">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>OK</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={handleFixExactAlarms}
                className="min-h-[44px] px-3.5 py-2 rounded-control text-xs font-bold bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent transition-all shadow-card active:scale-95 cursor-pointer flex items-center space-x-1"
              >
                <span>Fix</span>
                <ExternalLink className="w-3 h-3 ml-0.5" />
              </button>
            )}
          </div>
        </div>

        {/* ── Step 3: Battery Unrestricted ── */}
        <div
          className="p-3 rounded-card border transition-all flex items-center justify-between bg-voco-surface"
          style={{
            borderColor: batteryOk ? 'var(--voco-border-subtle)' : 'var(--voco-accent-border)',
          }}
        >
          <div className="flex items-center space-x-3 min-w-0 pr-2">
            <div
              className={`w-8 h-8 rounded-control flex items-center justify-center shrink-0 ${
                batteryOk
                  ? 'bg-voco-success-soft text-voco-success'
                  : 'bg-voco-info-soft text-voco-info'
              }`}
            >
              <BatteryCharging className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h4 className="text-xs font-bold text-voco-primary truncate">
                3. Set battery to Unrestricted
              </h4>
              <p className="text-[11px] text-voco-muted truncate">
                Prevents system from freezing Voco
              </p>
            </div>
          </div>

          <div className="shrink-0">
            {isNative ? (
              batteryOk ? (
                <span className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-pill text-[11px] font-bold bg-voco-success-soft text-voco-success border border-voco-success/35">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>OK</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={handleFixBattery}
                  className="min-h-[44px] px-3.5 py-2 rounded-control text-xs font-bold transition-all border border-voco-border bg-voco-card hover:bg-voco-hover text-voco-primary shadow-card active:scale-95 cursor-pointer flex items-center space-x-1"
                >
                  <span>Fix</span>
                  <ExternalLink className="w-3 h-3 ml-0.5 opacity-70" />
                </button>
              )
            ) : (
              <span className="text-[10px] text-voco-muted font-medium">Browser</span>
            )}
          </div>
        </div>

        {/* ── OEM Autostart Callout ── */}
        <div className="p-3 rounded-card border border-voco-accent-border bg-voco-accent-soft space-y-1.5 transition-all text-xs">
          <div className="flex items-start space-x-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-voco-accent" />
            <div className="text-[11px] leading-relaxed text-voco-secondary">
              On <strong>Xiaomi, Oppo, Realme, Vivo, Samsung</strong>: also turn on{' '}
              <strong className="underline decoration-1">Autostart</strong> in App Settings so alarms wake even after phone restarts.
            </div>
          </div>
          {isNative && (
            <div className="pt-0.5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  void openAutostartSettings();
                }}
                className="min-h-[44px] px-3 text-[11px] font-bold rounded-control bg-voco-accent text-voco-on-accent hover:bg-voco-accent-hover inline-flex items-center space-x-1 cursor-pointer shadow-card"
              >
                <span>Open Autostart</span>
                <ExternalLink className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={openAppSettings}
                className="min-h-[44px] px-2.5 text-[11px] font-bold underline hover:opacity-80 inline-flex items-center space-x-1 cursor-pointer text-voco-accent rounded-control"
              >
                <span>App Settings</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
      </div>
    </BottomSheet>
  );
};
