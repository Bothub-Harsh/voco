import React, { useRef } from 'react';
import type { RefObject } from 'react';
import { AlertCircle, Check, X } from 'lucide-react';
import {
  usePullToRefresh,
  type PullToRefreshOutcome,
} from '../hooks/usePullToRefresh';

interface PullToRefreshProps {
  tabId: string;
  scrollContainerRef: RefObject<HTMLElement | null>;
  onRefresh: () => Promise<PullToRefreshOutcome | void>;
  enabled: boolean;
  onPullActiveChange?: (active: boolean) => void;
  isExternalGestureBlocking?: () => boolean;
  contentClassName?: string;
  children: React.ReactNode;
}

const INDICATOR_RING_RADIUS = 9;
const INDICATOR_RING_CIRCUMFERENCE = 2 * Math.PI * INDICATOR_RING_RADIUS;

/**
 * Reusable pull-to-refresh container styled strictly with --voco-* theme tokens.
 */
export const PullToRefresh: React.FC<PullToRefreshProps> = ({
  tabId,
  scrollContainerRef,
  onRefresh,
  enabled,
  onPullActiveChange,
  isExternalGestureBlocking,
  contentClassName = '',
  children,
}) => {
  const contentRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLDivElement>(null);
  const spinnerRef = useRef<SVGSVGElement>(null);
  const ringArcRef = useRef<SVGCircleElement>(null);

  const { phase, notice, dismissNotice } = usePullToRefresh({
    containerRef: scrollContainerRef,
    contentRef,
    indicatorRef,
    spinnerRef,
    ringArcRef,
    onRefresh,
    enabled,
    onPullActiveChange,
    isExternalGestureBlocking,
  });

  const isConfirming = phase === 'confirming';
  const isRefreshing = phase === 'refreshing';
  const isReady = phase === 'ready';

  return (
    <div
      data-testid="pull-to-refresh-container"
      data-ptr-tab={tabId}
      data-ptr-phase={phase}
      className="voco-ptr-container relative w-full min-h-full"
    >
      {/* Floating Indicator (sits cleanly below sticky Header, moves only via GPU transform + opacity) */}
      <div
        ref={indicatorRef}
        data-testid="pull-to-refresh-indicator"
        aria-live="polite"
        aria-hidden={phase === 'idle'}
        className="voco-ptr-indicator pointer-events-none absolute top-0 left-1/2 z-30 select-none"
        style={{
          opacity: 0,
          transform: 'translate3d(-50%, -56px, 0)',
        }}
      >
        {isConfirming ? (
          <div className="h-9 px-3 rounded-pill bg-voco-card border border-voco-accent-border shadow-elevated inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="w-4 h-4 rounded-pill bg-voco-success-soft text-voco-success flex items-center justify-center shrink-0">
              <Check className="w-3 h-3" strokeWidth={2.75} />
            </span>
            <span className="text-xs font-bold text-voco-primary">
              Updated just now
            </span>
          </div>
        ) : (
          <div
            className={`w-10 h-10 rounded-pill bg-voco-card border flex items-center justify-center shadow-elevated ${
              isReady || isRefreshing
                ? 'border-voco-accent text-voco-accent'
                : 'border-voco-border text-voco-secondary'
            }`}
          >
            <svg
              ref={spinnerRef}
              viewBox="0 0 24 24"
              className={`w-5 h-5 ${isRefreshing ? 'voco-ptr-spinning' : ''}`}
              fill="none"
              aria-hidden="true"
            >
              <circle
                cx="12"
                cy="12"
                r={INDICATOR_RING_RADIUS}
                stroke="currentColor"
                strokeOpacity="0.16"
                strokeWidth="2.4"
              />
              <circle
                ref={ringArcRef}
                cx="12"
                cy="12"
                r={INDICATOR_RING_RADIUS}
                stroke={isReady || isRefreshing ? 'var(--voco-accent)' : 'currentColor'}
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeDasharray={INDICATOR_RING_CIRCUMFERENCE}
                strokeDashoffset={
                  isRefreshing ? INDICATOR_RING_CIRCUMFERENCE * 0.25 : INDICATOR_RING_CIRCUMFERENCE * 0.85
                }
                transform="rotate(-90 12 12)"
              />
            </svg>
          </div>
        )}
      </div>

      {/* Main Panel Content (translates vertically during pull) */}
      <div
        ref={contentRef}
        className={contentClassName ? `voco-ptr-content ${contentClassName}` : 'voco-ptr-content'}
      >
        {notice && (
          <div
            data-testid="pull-to-refresh-notice"
            className={`mb-2 px-3 py-2 rounded-control border text-xs font-semibold flex items-center justify-between gap-2 ${
              notice.tone === 'warning'
                ? 'bg-voco-warning-soft border-voco-warning/35 text-voco-warning'
                : 'bg-voco-success-soft border-voco-success/30 text-voco-success'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {notice.tone === 'warning' ? (
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Check className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate">{notice.message}</span>
            </div>
            <button
              type="button"
              onClick={dismissNotice}
              className="min-w-[44px] min-h-[44px] -my-2 -mr-2 flex items-center justify-center rounded-control hover:bg-voco-hover transition-colors shrink-0 cursor-pointer"
              aria-label="Dismiss refresh status"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
};
