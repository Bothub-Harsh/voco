import React from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  BatteryCharging,
} from 'lucide-react';
import {
  openExactAlarmSettings,
  openBatterySettings,
} from '../../services/notifications';

export interface DeviceBatterySubPageProps {
  native: boolean;
  permission: NotificationPermission | 'unsupported';
  exactAlarmStatus: 'granted' | 'prompt' | 'unsupported';
  onRequestPermission: () => Promise<void>;
  onBack: () => void;
}

export const DeviceBatterySubPage: React.FC<DeviceBatterySubPageProps> = ({
  native,
  permission,
  exactAlarmStatus,
  onRequestPermission,
  onBack,
}) => {
  const isNotifOk = permission === 'granted';
  const isExactOk = !native || exactAlarmStatus === 'granted';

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
};

export default DeviceBatterySubPage;
