import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { isBodyScrollLocked } from '../utils/scrollLock';

export type PullToRefreshPhase = 'idle' | 'pulling' | 'ready' | 'refreshing' | 'confirming';

export interface PullToRefreshOutcome {
  notice?: string | null;
  tone?: 'success' | 'warning';
}

export interface PullToRefreshNotice {
  message: string;
  tone: 'success' | 'warning';
}

export interface UsePullToRefreshOptions {
  containerRef: RefObject<HTMLElement | null>;
  contentRef: RefObject<HTMLElement | null>;
  indicatorRef: RefObject<HTMLElement | null>;
  spinnerRef?: RefObject<SVGSVGElement | null>;
  ringArcRef?: RefObject<SVGCircleElement | null>;
  onRefresh: () => Promise<PullToRefreshOutcome | void>;
  enabled?: boolean;
  threshold?: number;
  maxPull?: number;
  resistance?: number;
  loadingOffset?: number;
  minSpinnerMs?: number;
  confirmMs?: number;
  cooldownMs?: number;
  timeoutMs?: number;
  onPullActiveChange?: (active: boolean) => void;
  isExternalGestureBlocking?: () => boolean;
}

export interface UsePullToRefreshResult {
  phase: PullToRefreshPhase;
  notice: PullToRefreshNotice | null;
  dismissNotice: () => void;
  triggerRefreshForTest: () => Promise<void>;
}

const DEFAULT_THRESHOLD_PX = 70;
const DEFAULT_MAX_PULL_PX = 120;
const DEFAULT_RESISTANCE = 0.5;
const DEFAULT_LOADING_OFFSET_PX = 56;
const DEFAULT_MIN_SPINNER_MS = 600;
const DEFAULT_CONFIRM_MS = 500;
const DEFAULT_COOLDOWN_MS = 1500;
const DEFAULT_TIMEOUT_MS = 15000;
const GESTURE_LOCK_DISTANCE_PX = 8;
const PULL_MIN_ANGLE_DEG = 50; // Reject horizontal swipes (<28 deg) & shallow diagonals cleanly
const RING_CIRCUMFERENCE = 2 * Math.PI * 9; // r = 9 in 24x24 viewBox -> ~56.55

/**
 * Pure helper computing constrained vertical pull offset using finger resistance.
 */
export function computePullOffset(
  rawDy: number,
  resistance = DEFAULT_RESISTANCE,
  maxPull = DEFAULT_MAX_PULL_PX
): number {
  if (!Number.isFinite(rawDy) || rawDy <= 0) return 0;
  return Math.min(maxPull, rawDy * resistance);
}

/**
 * Determines whether movement locks into downward vertical pull vs horizontal tab swipe.
 */
export function classifyPullGesture(
  dx: number,
  dy: number,
  lockDistancePx = GESTURE_LOCK_DISTANCE_PX,
  minVerticalAngleDeg = PULL_MIN_ANGLE_DEG
): 'undecided' | 'pull' | 'reject' {
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  if (adx <= lockDistancePx && ady <= lockDistancePx) {
    return 'undecided';
  }
  if (dy <= 0) {
    return 'reject';
  }
  const angleDeg = (Math.atan2(ady, adx) * 180) / Math.PI;
  return angleDeg >= minVerticalAngleDeg ? 'pull' : 'reject';
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function shouldIgnoreTargetStart(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'input, textarea, select, [role="dialog"], [role="slider"], [contenteditable="true"], .no-pull'
    )
  );
}

/**
 * Reusable pull-to-refresh hook driving direct DOM transforms via refs so touchmove causes
 * zero React state re-renders, while safeguarding overlays, horizontal tab swipes, and timeouts.
 */
export function usePullToRefresh({
  containerRef,
  contentRef,
  indicatorRef,
  spinnerRef,
  ringArcRef,
  onRefresh,
  enabled = true,
  threshold = DEFAULT_THRESHOLD_PX,
  maxPull = DEFAULT_MAX_PULL_PX,
  resistance = DEFAULT_RESISTANCE,
  loadingOffset = DEFAULT_LOADING_OFFSET_PX,
  minSpinnerMs = DEFAULT_MIN_SPINNER_MS,
  confirmMs = DEFAULT_CONFIRM_MS,
  cooldownMs = DEFAULT_COOLDOWN_MS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  onPullActiveChange,
  isExternalGestureBlocking,
}: UsePullToRefreshOptions): UsePullToRefreshResult {
  const [phase, setPhase] = useState<PullToRefreshPhase>('idle');
  const [notice, setNotice] = useState<PullToRefreshNotice | null>(null);

  const phaseRef = useRef<PullToRefreshPhase>('idle');
  const enabledRef = useRef<boolean>(enabled);
  enabledRef.current = enabled;

  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  const onPullActiveChangeRef = useRef(onPullActiveChange);
  onPullActiveChangeRef.current = onPullActiveChange;

  const isExternalBlockingRef = useRef(isExternalGestureBlocking);
  isExternalBlockingRef.current = isExternalGestureBlocking;

  const lastRefreshEndedAtRef = useRef<number>(0);
  const refreshRunIdRef = useRef<number>(0);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resetAnimTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef<boolean>(true);

  const updatePhase = useCallback((next: PullToRefreshPhase) => {
    if (phaseRef.current === next) return;
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const showNotice = useCallback((nextNotice: PullToRefreshNotice | null) => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setNotice(nextNotice);
    if (nextNotice) {
      noticeTimerRef.current = setTimeout(() => {
        if (isMountedRef.current) {
          setNotice(null);
        }
      }, 4500);
    }
  }, []);

  const dismissNotice = useCallback(() => {
    showNotice(null);
  }, [showNotice]);

  const applyPullTransforms = useCallback(
    (pullY: number, animate: boolean, progressRatio?: number) => {
      const contentEl = contentRef.current;
      const indicatorEl = indicatorRef.current;
      const reduced = prefersReducedMotion();
      const transitionCss = animate
        ? reduced
          ? 'transform 120ms linear'
          : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
        : 'none';
      const indTransitionCss = animate
        ? reduced
          ? 'opacity 140ms linear'
          : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease'
        : 'none';

      if (contentEl) {
        contentEl.style.transition = transitionCss;
        contentEl.style.transform = pullY > 0 ? `translate3d(0, ${pullY}px, 0)` : 'translate3d(0, 0, 0)';
      }

      if (indicatorEl) {
        const clampedY = pullY <= 0 ? -56 : Math.min(26, pullY * 0.5 - 18);
        const opacity = pullY <= 0 ? 0 : Math.min(1, pullY / (threshold * 0.45));
        const scale =
          reduced || pullY <= 0
            ? 1
            : progressRatio !== undefined && progressRatio >= 1
              ? 1.04
              : 0.85 + Math.min(1, pullY / threshold) * 0.15;
        indicatorEl.style.transition = indTransitionCss;
        indicatorEl.style.opacity = String(opacity);
        indicatorEl.style.transform = `translate3d(-50%, ${clampedY}px, 0) scale(${scale})`;
      }

      if (spinnerRef?.current && phaseRef.current !== 'refreshing' && phaseRef.current !== 'confirming') {
        const ratio = Math.max(0, Math.min(1.25, pullY / threshold));
        spinnerRef.current.style.transform = `rotate(${Math.round(ratio * 270)}deg)`;
      }

      if (ringArcRef?.current && phaseRef.current !== 'refreshing' && phaseRef.current !== 'confirming') {
        const fill = Math.max(0.08, Math.min(1, pullY / threshold));
        ringArcRef.current.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;
        ringArcRef.current.style.strokeDashoffset = `${RING_CIRCUMFERENCE * (1 - fill)}`;
      }
    },
    [contentRef, indicatorRef, spinnerRef, ringArcRef, threshold]
  );

  const settleToIdle = useCallback(
    (animate = true) => {
      if (resetAnimTimerRef.current) {
        clearTimeout(resetAnimTimerRef.current);
        resetAnimTimerRef.current = null;
      }
      applyPullTransforms(0, animate, 0);
      updatePhase('idle');
      if (animate) {
        resetAnimTimerRef.current = setTimeout(() => {
          const contentEl = contentRef.current;
          if (contentEl && phaseRef.current === 'idle') {
            contentEl.style.transition = '';
            contentEl.style.transform = '';
          }
        }, 250);
      } else {
        const contentEl = contentRef.current;
        if (contentEl) {
          contentEl.style.transition = '';
          contentEl.style.transform = '';
        }
      }
    },
    [applyPullTransforms, contentRef, updatePhase]
  );

  const runRefreshCycle = useCallback(async () => {
    if (phaseRef.current === 'refreshing' || phaseRef.current === 'confirming') {
      return;
    }

    const runId = ++refreshRunIdRef.current;
    const startedAt = Date.now();
    showNotice(null);
    updatePhase('refreshing');
    applyPullTransforms(loadingOffset, true, 1);

    let outcome: PullToRefreshOutcome | void = undefined;
    let didTimeout = false;
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;

    try {
      const timeoutPromise = new Promise<'__PTR_TIMEOUT__'>((resolve) => {
        timeoutHandle = setTimeout(() => resolve('__PTR_TIMEOUT__'), timeoutMs);
      });

      const raced = await Promise.race([onRefreshRef.current(), timeoutPromise]);
      if (timeoutHandle) clearTimeout(timeoutHandle);

      if (raced === '__PTR_TIMEOUT__') {
        didTimeout = true;
      } else {
        outcome = raced;
      }
    } catch {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      outcome = {
        notice: 'Could not complete refresh.',
        tone: 'warning',
      };
    }

    if (!isMountedRef.current || refreshRunIdRef.current !== runId) {
      return;
    }

    const elapsed = Date.now() - startedAt;
    if (!didTimeout && elapsed < minSpinnerMs) {
      await new Promise((resolve) => setTimeout(resolve, minSpinnerMs - elapsed));
    }

    if (!isMountedRef.current || refreshRunIdRef.current !== runId) {
      return;
    }

    lastRefreshEndedAtRef.current = Date.now();

    if (didTimeout) {
      settleToIdle(true);
      showNotice({ message: 'Refresh timed out. Try again.', tone: 'warning' });
      return;
    }

    if (outcome && outcome.notice && outcome.tone === 'warning') {
      settleToIdle(true);
      showNotice({ message: outcome.notice, tone: 'warning' });
      return;
    }

    updatePhase('confirming');
    applyPullTransforms(loadingOffset, true, 1);
    if (outcome?.notice) {
      showNotice({ message: outcome.notice, tone: outcome.tone ?? 'success' });
    }

    if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    confirmTimerRef.current = setTimeout(() => {
      if (!isMountedRef.current || refreshRunIdRef.current !== runId) return;
      settleToIdle(true);
    }, confirmMs);
  }, [
    applyPullTransforms,
    confirmMs,
    loadingOffset,
    minSpinnerMs,
    settleToIdle,
    showNotice,
    timeoutMs,
    updatePhase,
  ]);

  // Abort mid-pull if disabled (e.g. sheet/modal opens, multi-select activates, tab changes)
  useEffect(() => {
    if (!enabled && (phaseRef.current === 'pulling' || phaseRef.current === 'ready')) {
      onPullActiveChangeRef.current?.(false);
      settleToIdle(true);
    }
  }, [enabled, settleToIdle]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const gesture = {
      tracking: false,
      isPulling: false,
      startX: 0,
      startY: 0,
      pullOriginY: 0,
      pullY: 0,
    };

    const stopTracking = (resetVisual: boolean) => {
      const wasPulling = gesture.isPulling;
      gesture.tracking = false;
      gesture.isPulling = false;
      gesture.pullY = 0;
      if (wasPulling) {
        onPullActiveChangeRef.current?.(false);
      }
      if (resetVisual && (phaseRef.current === 'pulling' || phaseRef.current === 'ready')) {
        settleToIdle(true);
      }
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (
        !enabledRef.current ||
        e.touches.length !== 1 ||
        phaseRef.current === 'refreshing' ||
        phaseRef.current === 'confirming' ||
        isBodyScrollLocked() ||
        isExternalBlockingRef.current?.() ||
        container.scrollTop > 0 ||
        shouldIgnoreTargetStart(e.target) ||
        Date.now() - lastRefreshEndedAtRef.current < cooldownMs
      ) {
        gesture.tracking = false;
        return;
      }

      gesture.tracking = true;
      gesture.isPulling = false;
      gesture.startX = e.touches[0].clientX;
      gesture.startY = e.touches[0].clientY;
      gesture.pullOriginY = e.touches[0].clientY;
      gesture.pullY = 0;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!gesture.tracking) return;

      if (
        !enabledRef.current ||
        e.touches.length !== 1 ||
        isBodyScrollLocked() ||
        isExternalBlockingRef.current?.()
      ) {
        stopTracking(true);
        return;
      }

      const touch = e.touches[0];
      const dx = touch.clientX - gesture.startX;
      const dy = touch.clientY - gesture.startY;

      if (!gesture.isPulling) {
        // If user scrolled down first, release immediately so scroll momentum isn't delayed
        if (container.scrollTop > 2) {
          stopTracking(false);
          return;
        }
        const decision = classifyPullGesture(dx, dy);
        if (decision === 'undecided') {
          return;
        }
        if (decision === 'reject') {
          stopTracking(false);
          return;
        }

        // Re-verify scrollTop is still strictly at 0 at the moment downward pull locks
        if (container.scrollTop > 0) {
          stopTracking(false);
          return;
        }

        gesture.isPulling = true;
        gesture.pullOriginY = gesture.startY + GESTURE_LOCK_DISTANCE_PX;
        onPullActiveChangeRef.current?.(true);
      }

      const rawPullDelta = touch.clientY - gesture.pullOriginY;
      const pullY = computePullOffset(rawPullDelta, resistance, maxPull);
      gesture.pullY = pullY;

      if (e.cancelable && pullY > 0) {
        e.preventDefault();
      }

      updatePhase(pullY >= threshold ? 'ready' : 'pulling');
      applyPullTransforms(pullY, false, pullY / threshold);
    };

    const handleTouchEnd = () => {
      if (!gesture.tracking) return;
      const wasPulling = gesture.isPulling;
      const finalPullY = gesture.pullY;
      gesture.tracking = false;
      gesture.isPulling = false;
      gesture.pullY = 0;
      if (wasPulling) {
        onPullActiveChangeRef.current?.(false);
      }
      if (!wasPulling) return;

      if (!enabledRef.current || finalPullY < threshold) {
        settleToIdle(true);
        return;
      }

      void runRefreshCycle();
    };

    const handleTouchCancel = () => {
      stopTracking(true);
    };

    const handleVisibilityOrBlur = () => {
      if (document.visibilityState === 'hidden' && gesture.isPulling) {
        stopTracking(true);
      }
    };

    container.addEventListener('touchstart', handleTouchStart, { passive: true });
    container.addEventListener('touchmove', handleTouchMove, { passive: false });
    container.addEventListener('touchend', handleTouchEnd, { passive: true });
    container.addEventListener('touchcancel', handleTouchCancel, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityOrBlur);
    window.addEventListener('blur', handleTouchCancel);

    return () => {
      container.removeEventListener('touchstart', handleTouchStart);
      container.removeEventListener('touchmove', handleTouchMove);
      container.removeEventListener('touchend', handleTouchEnd);
      container.removeEventListener('touchcancel', handleTouchCancel);
      document.removeEventListener('visibilitychange', handleVisibilityOrBlur);
      window.removeEventListener('blur', handleTouchCancel);
    };
  }, [
    applyPullTransforms,
    containerRef,
    cooldownMs,
    maxPull,
    resistance,
    runRefreshCycle,
    settleToIdle,
    threshold,
    updatePhase,
  ]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      if (resetAnimTimerRef.current) clearTimeout(resetAnimTimerRef.current);
    };
  }, []);

  return {
    phase,
    notice,
    dismissNotice,
    triggerRefreshForTest: runRefreshCycle,
  };
}
