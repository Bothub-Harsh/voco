import React, { useState } from 'react';
import {
  Server,
  Smartphone,
  Sparkles,
  Clock,
  Play,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Loader2,
  WifiOff,
  Info,
  KeyRound,
  HelpCircle,
  X,
  ArrowLeft,
} from 'lucide-react';
import type { BackendStatus } from '../../types';
import { BottomSheet } from '../BottomSheet';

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

export interface ServerSubPageProps {
  isOnline: boolean;
  backendStatus?: BackendStatus | null;
  serverSummary: string;
  onCheckBackend?: () => void;
  onBack: () => void;
}

export const ServerSubPage: React.FC<ServerSubPageProps> = ({
  isOnline,
  backendStatus,
  serverSummary,
  onCheckBackend,
  onBack,
}) => {
  const [activeNodeTooltip, setActiveNodeTooltip] = useState<'phone' | 'server' | 'ai' | null>(null);
  const [showServerLegend, setShowServerLegend] = useState(false);

  const isChecking = backendStatus?.state === 'checking';
  const isWaking = backendStatus?.state === 'waking';
  const isDown =
    backendStatus?.state === 'down' ||
    (backendStatus?.state === 'unavailable' && backendStatus.reachable === false);
  const isOffline = !isOnline || backendStatus?.state === 'offline';
  const isAiProblem = backendStatus?.state === 'ai_problem';

  const aiNodeStatus =
    isOffline || isDown || isChecking || isWaking
      ? { label: 'Unknown', isOk: false, icon: HelpCircle, color: 'text-voco-muted' }
      : isAiProblem
        ? { label: 'Problem', isOk: false, icon: AlertTriangle, color: 'text-voco-warning' }
        : { label: 'Ready', isOk: true, icon: CheckCircle2, color: 'text-voco-success' };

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
            onClick={onBack}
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
              className={`inline-flex items-center px-3 py-1 rounded-pill text-xs font-bold border ${
                isOffline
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
};

export default ServerSubPage;
