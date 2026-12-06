import React from 'react';
import { BookOpen, Wifi, WifiOff, KeyRound, Palette, Loader2, AlertCircle, Moon } from 'lucide-react';
import type { BackendStatus } from '../types';
import { getThemeDefinition, type Theme } from '../services/theme';
import { useStyle } from '../services/style';

interface HeaderProps {
  isOnline: boolean;
  backendStatus: BackendStatus | null;
  savedWordsCount: number;
  theme: Theme;
  onToggleTheme: () => void;
  onCheckBackend?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  isOnline,
  backendStatus,
  savedWordsCount,
  theme,
  onToggleTheme,
  onCheckBackend,
}) => {
  const currentTheme = getThemeDefinition(theme);
  const { style } = useStyle();
  const isEditorial = style === 'editorial';
  const isBold = style === 'bold-blocks';
  const isPlayful = style === 'playful';

  const logoBoxClass = isEditorial
    ? 'w-9 h-9 sm:w-10 sm:h-10 rounded-control flex items-center justify-center bg-voco-surface text-voco-primary border border-voco-border shrink-0 transition-colors'
    : isBold
      ? 'w-9 h-9 sm:w-10 sm:h-10 rounded-control flex items-center justify-center bg-voco-accent text-voco-on-accent border-[2.5px] border-voco-border-strong shadow-[2px_2px_0_0_var(--voco-border-strong)] shrink-0 transition-colors'
      : isPlayful
        ? 'w-10 h-10 rounded-pill flex items-center justify-center bg-voco-accent text-voco-on-accent shadow-card shrink-0 transition-colors'
        : 'w-9 h-9 sm:w-10 sm:h-10 rounded-control flex items-center justify-center bg-voco-accent text-voco-on-accent shadow-card shrink-0 transition-colors';

  const themeBtnClass = isBold
    ? 'w-11 h-11 min-w-[44px] min-h-[44px] rounded-control text-voco-primary bg-voco-surface hover:bg-voco-hover border-[2.5px] border-voco-border-strong shadow-[2px_2px_0_0_var(--voco-border-strong)] transition-all focus:outline-none focus:ring-2 focus:ring-voco-accent-border flex items-center justify-center group cursor-pointer'
    : 'w-11 h-11 min-w-[44px] min-h-[44px] rounded-control text-voco-secondary hover:text-voco-primary bg-voco-surface hover:bg-voco-hover border border-voco-border transition-all focus:outline-none focus:ring-2 focus:ring-voco-accent-border shadow-card flex items-center justify-center group cursor-pointer';

  return (
    <header className="sticky top-0 z-40 w-full shrink-0 bg-voco-card border-b border-voco-border shadow-card safe-top transition-colors backdrop-blur-md">
      <div className="max-w-2xl w-full mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between">
        {/* Left: Logo + Title */}
        <div className="flex items-center space-x-2.5 sm:space-x-3 min-w-0">
          <div className={logoBoxClass}>
            <BookOpen className={isPlayful ? 'w-5 h-5' : 'w-4 h-4 sm:w-5 sm:h-5'} strokeWidth={2.2} />
          </div>
          <div className="min-w-0">
            <h1
              className={`font-bold font-display text-voco-primary tracking-tight leading-tight truncate ${
                isEditorial
                  ? 'text-lg sm:text-xl'
                  : isBold
                    ? 'text-base sm:text-lg uppercase'
                    : 'text-base sm:text-lg'
              }`}
            >
              Voco
            </h1>
            <p className="text-[11px] text-voco-muted font-medium leading-tight truncate">
              {savedWordsCount} {savedWordsCount === 1 ? 'word' : 'words'} saved
            </p>
          </div>
        </div>

        {/* Right: Actions & Status indicators */}
        <div className="flex items-center space-x-2 shrink-0">
          {/* Instant Theme Switcher Button (min 44x44 touch target, compact size across all styles) */}
          <button
            type="button"
            onClick={onToggleTheme}
            className={themeBtnClass}
            title={`Current theme: ${currentTheme.name}. Tap to cycle theme`}
            aria-label={`Current theme: ${currentTheme.name}. Tap to cycle theme`}
          >
            <Palette className={`${isPlayful ? 'w-5 h-5' : 'w-4 h-4'} transition-transform group-hover:rotate-12 text-voco-accent`} />
          </button>

          {/* Backend Status Pill */}
          {!isOnline || backendStatus?.state === 'offline' ? (
            <div
              className="flex items-center px-2.5 py-1 rounded-pill text-[11px] font-semibold transition-colors bg-voco-surface text-voco-muted border border-voco-border"
              title="No internet connection. Saved vocabulary and reminders work completely offline."
            >
              <WifiOff className="w-3 h-3 mr-1 text-voco-muted shrink-0" />
              <span>Offline</span>
            </div>
          ) : backendStatus?.state === 'checking' ? (
            <div
              className="flex items-center px-2.5 py-1 rounded-pill text-[11px] font-semibold transition-colors bg-voco-info-soft text-voco-info border border-voco-info/30"
              title="Checking connection to Render backend..."
            >
              <Loader2 className="w-3 h-3 mr-1 text-voco-info animate-spin shrink-0" />
              <span>Checking...</span>
            </div>
          ) : backendStatus?.state === 'waking' ? (
            <button
              type="button"
              onClick={onCheckBackend}
              className="flex items-center px-2.5 py-1 rounded-pill text-[11px] font-semibold transition-colors bg-voco-warning-soft text-voco-warning border border-voco-warning/35 cursor-pointer"
              title="Server is waking up from Render sleep. This can take up to a minute. Tap to check again."
            >
              <span className="relative flex h-2 w-2 mr-1.5 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-pill bg-voco-warning opacity-75"></span>
                <span className="relative inline-flex rounded-pill h-2 w-2 bg-voco-warning"></span>
              </span>
              <span>Waking up...</span>
            </button>
          ) : backendStatus?.state === 'ai_problem' ? (
            <button
              type="button"
              onClick={onCheckBackend}
              className="flex items-center px-2.5 py-1 rounded-pill text-[11px] font-semibold transition-colors bg-voco-warning-soft text-voco-warning border border-voco-warning/35 cursor-pointer"
              title="AI API key problem on server. Tap to re-check."
            >
              <KeyRound className="w-3 h-3 mr-1 text-voco-warning shrink-0" />
              <span>AI Problem</span>
            </button>
          ) : backendStatus?.keepAlive?.activeNow === false ? (
            <button
              type="button"
              onClick={onCheckBackend}
              className="flex items-center px-2.5 py-1 rounded-pill text-[11px] font-semibold transition-colors bg-voco-surface text-voco-secondary border border-voco-border cursor-pointer"
              title="Server is resting for the night. Wakes in the morning. Tap to check status."
            >
              <Moon className="w-3 h-3 mr-1 text-voco-accent shrink-0" />
              <span>Resting</span>
            </button>
          ) : backendStatus?.state === 'down' || (backendStatus?.state === 'unavailable' && backendStatus.reachable === false) ? (
            <button
              type="button"
              onClick={onCheckBackend}
              className="flex items-center px-2.5 py-1 rounded-pill text-[11px] font-semibold transition-colors bg-voco-danger-soft text-voco-danger border border-voco-danger/30 hover:opacity-90 cursor-pointer"
              title="Backend service down or sleeping. Tap to wake server."
            >
              <AlertCircle className="w-3 h-3 mr-1 text-voco-danger shrink-0" />
              <span>Wake server</span>
            </button>
          ) : (
            <div
              className="flex items-center px-2.5 py-1 rounded-pill text-[11px] font-semibold transition-colors bg-voco-success-soft text-voco-success border border-voco-success/30"
              title={`Backend online and responsive (${backendStatus?.responseTimeMs ? `${backendStatus.responseTimeMs}ms` : 'warm'}).`}
            >
              <Wifi className="w-3 h-3 mr-1 text-voco-success shrink-0" />
              <span>Online</span>
              {backendStatus?.responseTimeMs !== undefined && (
                <span className="ml-1 text-[9px] opacity-80 font-mono">
                  {backendStatus.responseTimeMs}ms
                </span>
              )}
            </div>
          )}

          {/* API key missing badge (only when server is online but unconfigured) */}
          {backendStatus && backendStatus.reachable && !backendStatus.configured && (
            <div
              className="hidden sm:flex items-center px-2.5 py-1 rounded-pill bg-voco-danger-soft text-voco-danger border border-voco-danger/30 text-[11px] font-medium"
              title="Groq API key not configured on backend server"
            >
              <KeyRound className="w-3 h-3 mr-1 text-voco-danger shrink-0" />
              <span>Key needed on server</span>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
