import React, { Suspense, lazy, useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  Sun,
  Settings,
  X,
  Calendar,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  ImageOff,
  Trash2,
} from 'lucide-react';
import { acquireBodyScrollLock } from '../utils/scrollLock';
import type { MorningImageMeta } from '../types';
import {
  getAllMorningImageMetas,
  getMorningImageRecord,
  deleteMorningImage,
  MORNING_IMAGES_UPDATED_EVENT,
} from '../db/indexedDb';
import {
  formatTime12h,
  resolveNotePlaceholders,
  getDailyScheduleConfig,
} from '../services/notifications';
import { getOrderedMorningImages } from '../services/morningImages';
const MorningImageLightbox = lazy(() => import('./MorningImageLightbox'));

export interface MorningNoteScreenProps {
  title?: string;
  text?: string;
  totalWords: number;
  endTime?: string;
  intervalMinutes?: number;
  shuffleImages?: boolean;
  dateOverride?: Date; // Optional deterministic date override for tests
  onOpened?: () => void;
  onClose: () => void;
  onGoToSettings?: () => void;
}

const SWIPE_LOCK_PX = 8;
const SWIPE_MAX_ANGLE_DEG = 35;
const SWIPE_DISTANCE_RATIO = 0.2;
const SWIPE_FLICK_MIN_PX = 36;
const SWIPE_FLICK_MAX_MS = 260;

type SlideLoadStatus = 'loading' | 'loaded' | 'error';

export const MorningNoteScreen: React.FC<MorningNoteScreenProps> = ({
  title,
  text,
  totalWords,
  endTime = '21:00',
  intervalMinutes = 5,
  shuffleImages,
  dateOverride,
  onOpened,
  onClose,
  onGoToSettings,
}) => {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onOpenedRef = useRef(onOpened);
  onOpenedRef.current = onOpened;

  const [rawMetas, setRawMetas] = useState<MorningImageMeta[]>([]);
  const [imagesLoaded, setImagesLoaded] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  // Windowed object URLs & explicit state only for [currentIndex - 1 .. currentIndex + 1]
  const [slideUrls, setSlideUrls] = useState<Record<string, string>>({});
  const [slideStatuses, setSlideStatuses] = useState<Record<string, SlideLoadStatus>>({});
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const objectUrlMapRef = useRef<Map<string, string>>(new Map());
  const inFlightIdsRef = useRef<Set<string>>(new Set());
  const neededIdsRef = useRef<Set<string>>(new Set());
  const retriedIdsRef = useRef<Set<string>>(new Set());
  const pendingRevokeRef = useRef<Set<string>>(new Set());
  const mountedImgSrcCountRef = useRef<Map<string, number>>(new Map());
  const predecodeMapRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const isMountedRef = useRef(true);
  const unmountCleanupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Fullscreen zoom viewer state
  const [lightboxSlide, setLightboxSlide] = useState<{
    id: string;
    url: string;
    label: string;
    alt: string;
  } | null>(null);
  const lightboxOpenRef = useRef(false);
  const ignoreNextPopRef = useRef(false);

  const viewportRef = useRef<HTMLDivElement>(null);

  const effectiveShuffle =
    shuffleImages !== undefined
      ? shuffleImages
      : Boolean(getDailyScheduleConfig().morningNoteShuffleImages);

  const activeDate = useMemo(() => dateOverride || new Date(), [dateOverride]);

  // Keep ALL stored image slides in deterministic order; failed slides show a fallback card instead of disappearing
  const activeImages = useMemo(
    () => getOrderedMorningImages(rawMetas, effectiveShuffle, activeDate),
    [rawMetas, effectiveShuffle, activeDate]
  );

  const totalSlides = 1 + activeImages.length;

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  // Clamp currentIndex whenever slides change and close lightbox if its image was removed
  useEffect(() => {
    setCurrentIndex((prev) => Math.max(0, Math.min(prev, totalSlides - 1)));
    setLightboxSlide((prev) => {
      if (!prev) return null;
      return rawMetas.some((m) => m.id === prev.id) ? prev : null;
    });
  }, [totalSlides, rawMetas]);

  // Fire onOpened once when mounted (e.g., clears persistent morning notification)
  useEffect(() => {
    onOpenedRef.current?.();
  }, []);

  // Load image metadata list (thumbnails/ids only, NEVER all full blobs) & stay synced
  const refreshMetas = useCallback(async () => {
    try {
      const metas = await getAllMorningImageMetas();
      if (isMountedRef.current) {
        setRawMetas(metas);
      }
    } catch {
      // Preserve text note even if image DB fails
    } finally {
      if (isMountedRef.current) {
        setImagesLoaded(true);
      }
    }
  }, []);

  useEffect(() => {
    refreshMetas();
    window.addEventListener(MORNING_IMAGES_UPDATED_EVENT, refreshMetas);
    return () => {
      window.removeEventListener(MORNING_IMAGES_UPDATED_EVENT, refreshMetas);
    };
  }, [refreshMetas]);

  // Safely revoke queued Blob URLs only when NO mounted <img> is using them
  const flushSafeRevocations = useCallback(() => {
    for (const url of Array.from(pendingRevokeRef.current)) {
      const inUseCount = mountedImgSrcCountRef.current.get(url) || 0;
      const stillInMap = Array.from(objectUrlMapRef.current.values()).includes(url);
      if (inUseCount <= 0 && !stillInMap) {
        pendingRevokeRef.current.delete(url);
        try {
          URL.revokeObjectURL(url);
        } catch { }
      }
    }
  }, []);

  // Track mounted <img> URLs via ref callback so URLs are never revoked while still displayed
  const bindImgRef = useCallback(
    (expectedUrl: string) => (el: HTMLImageElement | null) => {
      if (el) {
        mountedImgSrcCountRef.current.set(
          expectedUrl,
          (mountedImgSrcCountRef.current.get(expectedUrl) || 0) + 1
        );
      } else {
        const cur = mountedImgSrcCountRef.current.get(expectedUrl) || 0;
        if (cur <= 1) {
          mountedImgSrcCountRef.current.delete(expectedUrl);
        } else {
          mountedImgSrcCountRef.current.set(expectedUrl, cur - 1);
        }
        flushSafeRevocations();
      }
    },
    [flushSafeRevocations]
  );

  // Lightly pre-decode neighbor bitmap (max ~3 slides alive) and release stale references
  const predecodeUrlForId = useCallback((id: string, url: string) => {
    if (typeof Image === 'undefined') return;
    const existing = predecodeMapRef.current.get(id);
    if (existing && existing.src === url) return;
    if (existing) {
      try {
        existing.src = '';
      } catch { }
    }
    try {
      const probe = new Image();
      probe.decoding = 'async';
      probe.src = url;
      predecodeMapRef.current.set(id, probe);
      if (typeof probe.decode === 'function') {
        probe.decode().catch(() => { });
      }
    } catch { }
  }, []);

  const releasePredecodeForId = useCallback((id: string) => {
    const probe = predecodeMapRef.current.get(id);
    if (probe) {
      try {
        probe.src = '';
      } catch { }
      predecodeMapRef.current.delete(id);
    }
  }, []);

  const loadSlideBlobUrl = useCallback(
    async (id: string, forceFresh: boolean = false) => {
      if (!isMountedRef.current || !neededIdsRef.current.has(id)) return;
      if (!forceFresh && (objectUrlMapRef.current.has(id) || inFlightIdsRef.current.has(id))) {
        return;
      }

      if (forceFresh) {
        const prevUrl = objectUrlMapRef.current.get(id);
        if (prevUrl) {
          objectUrlMapRef.current.delete(id);
          pendingRevokeRef.current.add(prevUrl);
        }
        releasePredecodeForId(id);
      }

      inFlightIdsRef.current.add(id);
      setSlideStatuses((prev) =>
        prev[id] === 'loaded' && !forceFresh ? prev : { ...prev, [id]: 'loading' }
      );

      try {
        const record = await getMorningImageRecord(id);
        inFlightIdsRef.current.delete(id);

        if (!isMountedRef.current || !neededIdsRef.current.has(id)) {
          flushSafeRevocations();
          return;
        }

        const mime = (record?.blob?.type || '').toLowerCase();
        if (!record || !record.blob || record.blob.size === 0 || (mime && !mime.startsWith('image/'))) {
          setSlideUrls((prev) => {
            if (!prev[id]) return prev;
            const next = { ...prev };
            delete next[id];
            return next;
          });
          setSlideStatuses((prev) => ({ ...prev, [id]: 'error' }));
          return;
        }

        const freshUrl = URL.createObjectURL(record.blob);
        if (!isMountedRef.current || !neededIdsRef.current.has(id)) {
          pendingRevokeRef.current.add(freshUrl);
          flushSafeRevocations();
          return;
        }

        const oldUrl = objectUrlMapRef.current.get(id);
        if (oldUrl && oldUrl !== freshUrl) {
          pendingRevokeRef.current.add(oldUrl);
        }
        objectUrlMapRef.current.set(id, freshUrl);
        predecodeUrlForId(id, freshUrl);
        setSlideUrls((prev) => ({ ...prev, [id]: freshUrl }));
        setSlideStatuses((prev) => ({ ...prev, [id]: 'loading' }));
      } catch {
        inFlightIdsRef.current.delete(id);
        if (isMountedRef.current && neededIdsRef.current.has(id)) {
          setSlideStatuses((prev) => ({ ...prev, [id]: 'error' }));
        }
      }
    },
    [flushSafeRevocations, predecodeUrlForId, releasePredecodeForId]
  );

  // Manage lazy object URLs strictly for active slide and its 2 neighbours
  useEffect(() => {
    const needed = new Set<string>();
    for (let slideIdx = currentIndex - 1; slideIdx <= currentIndex + 1; slideIdx++) {
      if (slideIdx >= 1 && slideIdx <= activeImages.length) {
        const img = activeImages[slideIdx - 1];
        if (img) needed.add(img.id);
      }
    }
    neededIdsRef.current = needed;

    let removedAny = false;
    // Queue URLs outside the 3-slide window for safe post-unmount revocation
    for (const [id, url] of Array.from(objectUrlMapRef.current.entries())) {
      if (!needed.has(id)) {
        objectUrlMapRef.current.delete(id);
        pendingRevokeRef.current.add(url);
        releasePredecodeForId(id);
        retriedIdsRef.current.delete(id);
        removedAny = true;
      }
    }

    if (removedAny) {
      setSlideUrls((prev) => {
        const next: Record<string, string> = {};
        for (const id of needed) {
          if (prev[id]) next[id] = prev[id];
        }
        return next;
      });
      setSlideStatuses((prev) => {
        const next: Record<string, SlideLoadStatus> = {};
        for (const id of needed) {
          if (prev[id]) next[id] = prev[id];
        }
        return next;
      });
    }

    // Load needed slides (current slide first for snappy perceived render, then neighbours)
    const orderedNeeded: string[] = [];
    const currentImg = currentIndex >= 1 ? activeImages[currentIndex - 1] : undefined;
    if (currentImg && needed.has(currentImg.id)) orderedNeeded.push(currentImg.id);
    for (const id of needed) {
      if (!orderedNeeded.includes(id)) orderedNeeded.push(id);
    }

    for (const id of orderedNeeded) {
      if (!objectUrlMapRef.current.has(id) && slideStatuses[id] !== 'error') {
        loadSlideBlobUrl(id, false);
      }
    }
  }, [currentIndex, activeImages, loadSlideBlobUrl, releasePredecodeForId, slideStatuses]);

  // Flush revocations after React commits DOM unmounts of out-of-window slides
  useEffect(() => {
    flushSafeRevocations();
  });

  // Recreate object URLs when returning from background (Android/ColorOS may purge Blob store)
  useEffect(() => {
    const handleResume = () => {
      if (document.visibilityState !== 'visible') return;
      for (const id of Array.from(neededIdsRef.current)) {
        retriedIdsRef.current.delete(id);
        loadSlideBlobUrl(id, true);
      }
    };
    document.addEventListener('visibilitychange', handleResume);
    return () => {
      document.removeEventListener('visibilitychange', handleResume);
    };
  }, [loadSlideBlobUrl]);

  // StrictMode-safe mount / true unmount cleanup of all remaining object URLs
  useEffect(() => {
    isMountedRef.current = true;
    if (unmountCleanupTimerRef.current) {
      clearTimeout(unmountCleanupTimerRef.current);
      unmountCleanupTimerRef.current = null;
    }
    return () => {
      isMountedRef.current = false;
      unmountCleanupTimerRef.current = setTimeout(() => {
        if (isMountedRef.current) return;
        for (const url of objectUrlMapRef.current.values()) {
          try {
            URL.revokeObjectURL(url);
          } catch { }
        }
        for (const url of pendingRevokeRef.current) {
          try {
            URL.revokeObjectURL(url);
          } catch { }
        }
        for (const probe of predecodeMapRef.current.values()) {
          try {
            probe.src = '';
          } catch { }
        }
        objectUrlMapRef.current.clear();
        pendingRevokeRef.current.clear();
        predecodeMapRef.current.clear();
        mountedImgSrcCountRef.current.clear();
      }, 60);
    };
  }, []);

  const openLightbox = useCallback(
    (imgMeta: MorningImageMeta, url: string, slideNum: number) => {
      if (lightboxOpenRef.current) return;
      lightboxOpenRef.current = true;
      try {
        const cur = window.history.state || {};
        window.history.pushState({ ...cur, vocoMorningLightbox: true }, '');
      } catch { }
      setLightboxSlide({
        id: imgMeta.id,
        url,
        label: `${slideNum} / ${totalSlides}`,
        alt: `Morning Note image ${slideNum - 1}`,
      });
    },
    [totalSlides]
  );

  const closeLightboxFromUi = useCallback(() => {
    if (!lightboxOpenRef.current) {
      setLightboxSlide(null);
      return;
    }
    lightboxOpenRef.current = false;
    setLightboxSlide(null);
    if (window.history.state?.vocoMorningLightbox) {
      ignoreNextPopRef.current = true;
      try {
        window.history.back();
      } catch {
        ignoreNextPopRef.current = false;
      }
    }
  }, []);

  // Android Back button closes lightbox if open, otherwise closes the entire Morning Note page
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prevFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const releaseScrollLock = acquireBodyScrollLock();
    requestAnimationFrame(() => {
      try {
        dialogRef.current?.focus({ preventScroll: true });
      } catch { }
    });

    let poppedByBack = false;
    const currentState = window.history.state || {};
    try {
      window.history.pushState({ ...currentState, vocoMorningNote: true }, '');
    } catch { }

    const handlePopState = () => {
      if (ignoreNextPopRef.current) {
        ignoreNextPopRef.current = false;
        return;
      }
      if (lightboxOpenRef.current) {
        lightboxOpenRef.current = false;
        setLightboxSlide(null);
        return;
      }
      poppedByBack = true;
      onCloseRef.current();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxOpenRef.current) {
          closeLightboxFromUi();
        } else {
          onCloseRef.current();
        }
      } else if (e.key === 'ArrowRight' && !lightboxOpenRef.current) {
        setCurrentIndex((prev) => Math.min(totalSlidesRef.current - 1, prev + 1));
      } else if (e.key === 'ArrowLeft' && !lightboxOpenRef.current) {
        setCurrentIndex((prev) => Math.max(0, prev - 1));
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      releaseScrollLock();
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
      if (!poppedByBack && window.history.state?.vocoMorningNote) {
        try {
          window.history.back();
        } catch { }
      }
      try {
        prevFocus?.focus?.();
      } catch { }
    };
  }, [closeLightboxFromUi]);

  // Keep totalSlides accessible to swipe handler without stale closure
  const totalSlidesRef = useRef(totalSlides);
  totalSlidesRef.current = totalSlides;
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;

  // Non-passive touch + mouse swipe gesture handling (matches Android WebView reliably without pointercancel)
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;

    const state = {
      active: false,
      mode: 'none' as 'none' | 'touch' | 'mouse',
      startX: 0,
      startY: 0,
      startTime: 0,
      directionLocked: false,
      isHorizontal: false,
      lastDx: 0,
    };

    const startGesture = (clientX: number, clientY: number, mode: 'touch' | 'mouse', target: EventTarget | null) => {
      if (totalSlidesRef.current <= 1 || lightboxOpenRef.current) return;
      const el = target as HTMLElement | null;
      if (el?.closest('button, a, input, textarea, [data-no-swipe="true"]')) return;
      state.active = true;
      state.mode = mode;
      state.startX = clientX;
      state.startY = clientY;
      state.startTime = Date.now();
      state.directionLocked = false;
      state.isHorizontal = false;
      state.lastDx = 0;
    };

    const moveGesture = (clientX: number, clientY: number, preventDefault?: () => void) => {
      if (!state.active) return;
      const dx = clientX - state.startX;
      const dy = clientY - state.startY;
      const adx = Math.abs(dx);
      const ady = Math.abs(dy);

      if (!state.directionLocked && (adx > SWIPE_LOCK_PX || ady > SWIPE_LOCK_PX)) {
        state.directionLocked = true;
        const angleDeg = (Math.atan2(ady, adx) * 180) / Math.PI;
        state.isHorizontal = angleDeg < SWIPE_MAX_ANGLE_DEG;
        if (state.isHorizontal) {
          setIsDragging(true);
        } else {
          state.active = false;
          return;
        }
      }

      if (!state.directionLocked || !state.isHorizontal) return;
      preventDefault?.();

      // Prevent bouncing into blank space at first or last slide
      const idx = currentIndexRef.current;
      const maxIdx = totalSlidesRef.current - 1;
      let clampedDx = dx;
      if (idx === 0 && dx > 0) clampedDx = 0;
      if (idx >= maxIdx && dx < 0) clampedDx = 0;

      state.lastDx = clampedDx;
      setDragOffsetPx(clampedDx);
    };

    const endGesture = () => {
      if (!state.active) return;
      state.active = false;
      state.mode = 'none';

      const wasHorizontal = state.directionLocked && state.isHorizontal;
      const dx = state.lastDx;
      const elapsed = Date.now() - state.startTime;

      setIsDragging(false);
      setDragOffsetPx(0);

      if (!wasHorizontal) return;

      const width = vp.clientWidth || window.innerWidth || 360;
      const passedDistance = Math.abs(dx) >= width * SWIPE_DISTANCE_RATIO;
      const passedFlick = Math.abs(dx) >= SWIPE_FLICK_MIN_PX && elapsed <= SWIPE_FLICK_MAX_MS;

      if (passedDistance || passedFlick) {
        if (dx < 0 && currentIndexRef.current < totalSlidesRef.current - 1) {
          setCurrentIndex((prev) => Math.min(totalSlidesRef.current - 1, prev + 1));
        } else if (dx > 0 && currentIndexRef.current > 0) {
          setCurrentIndex((prev) => Math.max(0, prev - 1));
        }
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        state.active = false;
        return;
      }
      startGesture(e.touches[0].clientX, e.touches[0].clientY, 'touch', e.target);
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!state.active || state.mode !== 'touch' || e.touches.length !== 1) return;
      moveGesture(e.touches[0].clientX, e.touches[0].clientY, () => e.preventDefault());
    };

    const onTouchEnd = () => {
      if (state.mode === 'touch') endGesture();
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      startGesture(e.clientX, e.clientY, 'mouse', e.target);
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!state.active || state.mode !== 'mouse') return;
      moveGesture(e.clientX, e.clientY);
    };

    const onMouseUp = () => {
      if (state.mode === 'mouse') endGesture();
    };

    vp.addEventListener('touchstart', onTouchStart, { passive: true });
    vp.addEventListener('touchmove', onTouchMove, { passive: false });
    vp.addEventListener('touchend', onTouchEnd, { passive: true });
    vp.addEventListener('touchcancel', onTouchEnd, { passive: true });
    vp.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      vp.removeEventListener('touchstart', onTouchStart);
      vp.removeEventListener('touchmove', onTouchMove);
      vp.removeEventListener('touchend', onTouchEnd);
      vp.removeEventListener('touchcancel', onTouchEnd);
      vp.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  const formattedEnd = formatTime12h(endTime);
  const displayTitle = title && title.trim() ? title.trim() : 'Good morning';

  let displayText: string;
  const trimmedText = text ? text.trim() : '';
  if (trimmedText) {
    displayText = resolveNotePlaceholders(text || '', totalWords, formattedEnd);
  } else {
    displayText = `Voco is on for today! Word reminders are active every ${intervalMinutes} min until ${formattedEnd} (${totalWords} ${totalWords === 1 ? 'word' : 'words'} saved).`;
  }

  const todayFormatted = activeDate.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const todayShort = activeDate.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  const hasImages = activeImages.length > 0;
  const isFirstSlide = currentIndex === 0;
  const isLastSlide = currentIndex === totalSlides - 1;

  const markImageLoaded = useCallback((id: string) => {
    setSlideStatuses((prev) => (prev[id] === 'loaded' ? prev : { ...prev, [id]: 'loaded' }));
  }, []);

  // Retry once from IndexedDB if an image fails to load/decode; otherwise show fallback card
  const handleImageError = useCallback(
    (id: string) => {
      if (!retriedIdsRef.current.has(id)) {
        retriedIdsRef.current.add(id);
        loadSlideBlobUrl(id, true);
        return;
      }
      setSlideStatuses((prev) => ({ ...prev, [id]: 'error' }));
    },
    [loadSlideBlobUrl]
  );

  const handleConfirmRemoveBadImage = useCallback(
    async (id: string) => {
      setRemovingId(id);
      try {
        await deleteMorningImage(id);
        setConfirmRemoveId(null);
        await refreshMetas();
      } catch {
        // Ignore delete failure
      } finally {
        if (isMountedRef.current) {
          setRemovingId(null);
        }
      }
    },
    [refreshMetas]
  );

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={displayTitle}
      data-testid="morning-note-screen"
      className="fixed inset-0 z-50 flex flex-col justify-between overflow-hidden safe-top safe-bottom select-none transition-colors animate-fade-in bg-voco-surface text-voco-primary focus:outline-none"
    >
      {/* ━━ Top Bar (Compact so images get maximum screen height) ━━ */}
      <div className="w-full max-w-xl mx-auto px-4 sm:px-5 pt-3 pb-1.5 flex items-center justify-between shrink-0">
        <div className="flex items-center space-x-2 min-w-0">
          <div className="w-8 h-8 rounded-control border border-voco-border bg-voco-card text-voco-accent flex items-center justify-center shadow-card shrink-0">
            <Sun className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <span className="text-xs font-bold tracking-wider uppercase block truncate text-voco-muted">
              Morning Note
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          data-testid="morning-note-x-btn"
          className="min-w-[44px] min-h-[44px] rounded-control border border-voco-border bg-voco-card text-voco-secondary hover:bg-voco-hover flex items-center justify-center transition-colors cursor-pointer shrink-0"
          aria-label="Close Morning Note"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* ━━ Carousel Viewport (3-slot windowed positioning avoids wide GPU texture limits) ━━ */}
      <div
        ref={viewportRef}
        data-testid="morning-note-carousel"
        className="flex-1 min-h-0 w-full max-w-xl mx-auto overflow-hidden relative"
        style={{ touchAction: hasImages ? 'pan-y' : 'auto' }}
      >
        <div
          data-testid="morning-note-track"
          className="relative h-full w-full"
        >
          {/* ── Slide 1 (index 0): Text Card (only rendered when within 3-slide window) ── */}
          {currentIndex <= 1 && (
            <div
              data-testid="morning-note-slide-0"
              className="absolute inset-0 w-full h-full overflow-y-auto px-4 sm:px-5 py-2 flex flex-col"
              style={{
                transform: `translate3d(calc(${(0 - currentIndex) * 100}% + ${dragOffsetPx}px), 0, 0)`,
                transition:
                  isDragging || prefersReducedMotion
                    ? 'none'
                    : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                willChange: 'transform',
                pointerEvents: currentIndex === 0 ? 'auto' : 'none',
              }}
            >
              <div className="my-auto">
                <div className="rounded-sheet p-5 sm:p-8 border border-voco-border bg-voco-card shadow-elevated space-y-4 transition-all">
                  {/* Date & Badge */}
                  <div className="flex items-center justify-between gap-2 text-xs pb-1.5 border-b border-voco-border-subtle text-voco-muted flex-wrap">
                    <div className="flex items-center space-x-1.5">
                      <Calendar className="w-3.5 h-3.5 shrink-0" />
                      <span data-testid="morning-note-date" className="font-medium">
                        {todayFormatted}
                      </span>
                    </div>
                    <div className="flex items-center space-x-1 text-[11px] font-semibold text-voco-accent">
                      <Sparkles className="w-3 h-3 shrink-0" />
                      <span>Daily Schedule</span>
                    </div>
                  </div>

                  {/* Title */}
                  <h1
                    data-testid="morning-note-title"
                    className="text-2xl sm:text-3xl font-extrabold font-display tracking-tight leading-snug break-words text-voco-primary"
                  >
                    {displayTitle}
                  </h1>

                  {/* Full Note Body */}
                  <div className="pt-0.5">
                    <p
                      data-testid="morning-note-body"
                      className="text-base sm:text-lg leading-relaxed whitespace-pre-wrap select-text font-normal break-words text-voco-secondary"
                    >
                      {displayText}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ── Slides 2..N+1: Image Slides (strictly <= 3 rendered in window) ── */}
          {activeImages.map((img, imgIdx) => {
            const slideIdx = imgIdx + 1;
            const offsetSlots = slideIdx - currentIndex;
            if (Math.abs(offsetSlots) > 1) return null;

            const url = slideUrls[img.id];
            const status: SlideLoadStatus = slideStatuses[img.id] || 'loading';
            const isLoaded = Boolean(url && status === 'loaded');
            const isError = status === 'error';
            const isConfirmingRemove = confirmRemoveId === img.id;

            return (
              <div
                key={img.id}
                data-testid={`morning-note-slide-${slideIdx}`}
                className="absolute inset-0 w-full h-full px-4 sm:px-5 py-1.5 flex flex-col min-h-0"
                style={{
                  transform: `translate3d(calc(${offsetSlots * 100}% + ${dragOffsetPx}px), 0, 0)`,
                  transition:
                    isDragging || prefersReducedMotion
                      ? 'none'
                      : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
                  willChange: 'transform',
                  pointerEvents: offsetSlots === 0 ? 'auto' : 'none',
                }}
              >
                <div className="flex-1 min-h-0 rounded-sheet border border-voco-border bg-voco-card shadow-elevated flex flex-col overflow-hidden">
                  {/* Small Compact Header inside Image Slide */}
                  <div className="px-4 py-2 border-b border-voco-border-subtle flex items-center justify-between gap-2 shrink-0">
                    <span className="text-xs font-bold truncate text-voco-primary">
                      {displayTitle}
                    </span>
                    <span className="text-[11px] font-medium shrink-0 text-voco-muted">
                      {todayShort}
                    </span>
                  </div>

                  {/* Contained Image Area with Visible Loading, Loaded, and Error States */}
                  {isError ? (
                    <div
                      data-testid={`morning-note-error-${slideIdx}`}
                      className="flex-1 min-h-[200px] flex flex-col items-center justify-center p-6 text-center gap-3 bg-voco-surface"
                    >
                      <div className="w-12 h-12 rounded-card border border-voco-border bg-voco-card text-voco-muted flex items-center justify-center">
                        <ImageOff className="w-6 h-6" />
                      </div>
                      <p className="text-sm font-bold leading-snug text-voco-primary">
                        This image could not be loaded
                      </p>

                      {!isConfirmingRemove ? (
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveId(img.id)}
                          data-testid={`morning-note-remove-btn-${slideIdx}`}
                          className="min-h-[44px] px-4 py-2 rounded-control border border-voco-border bg-voco-card text-voco-danger text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove this image</span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveId(null)}
                            disabled={removingId === img.id}
                            data-testid={`morning-note-cancel-remove-${slideIdx}`}
                            className="min-h-[44px] px-3.5 py-2 rounded-control border border-voco-border bg-voco-card text-voco-secondary text-xs font-semibold cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleConfirmRemoveBadImage(img.id)}
                            disabled={removingId === img.id}
                            data-testid={`morning-note-confirm-remove-${slideIdx}`}
                            className="min-h-[44px] px-3.5 py-2 rounded-control text-xs font-bold text-voco-on-accent bg-voco-danger hover:opacity-90 cursor-pointer disabled:opacity-60"
                          >
                            {removingId === img.id ? 'Removing...' : 'Confirm remove'}
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div
                      className="flex-1 min-h-[200px] relative flex items-center justify-center p-2.5 sm:p-3 cursor-pointer bg-voco-surface"
                      onClick={() => {
                        if (url && isLoaded && !isDragging) {
                          openLightbox(img, url, slideIdx + 1);
                        }
                      }}
                      role="button"
                      tabIndex={0}
                      aria-label={`View Morning image ${imgIdx + 1} fullscreen`}
                      onKeyDown={(e) => {
                        if ((e.key === 'Enter' || e.key === ' ') && url && isLoaded) {
                          e.preventDefault();
                          openLightbox(img, url, slideIdx + 1);
                        }
                      }}
                      data-testid={`morning-note-image-tap-${slideIdx}`}
                    >
                      {/* Visible Loading Skeleton (removed completely when loaded) */}
                      {!isLoaded && (
                        <div
                          data-testid={`morning-note-skeleton-${slideIdx}`}
                          className="absolute inset-3 rounded-card border border-voco-border bg-voco-card flex items-center justify-center animate-pulse"
                        >
                          <span className="text-xs font-semibold text-voco-muted">
                            Loading image...
                          </span>
                        </div>
                      )}

                      {url && (
                        <img
                          ref={bindImgRef(url)}
                          src={url}
                          alt={`Morning Note image ${imgIdx + 1}`}
                          draggable={false}
                          onLoad={() => markImageLoaded(img.id)}
                          onError={() => handleImageError(img.id)}
                          data-testid={`morning-note-img-${slideIdx}`}
                          className={`w-full h-full max-w-full max-h-full min-h-[160px] object-contain block select-none transition-opacity duration-150 ${isLoaded ? 'opacity-100' : 'opacity-0'
                            }`}
                        />
                      )}

                      {url && isLoaded && (
                        <span
                          className="absolute bottom-3 right-3 w-8 h-8 rounded-pill flex items-center justify-center bg-voco-scrim text-voco-on-accent pointer-events-none"
                          aria-hidden="true"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ━━ Bottom Bar: Indicators + Buttons ━━ */}
      <div className="w-full max-w-xl mx-auto px-4 sm:px-5 pt-2 pb-4 sm:pb-5 space-y-2 shrink-0">
        {/* Page Dots (<= 8 slides) or Numeric Counter (> 8 slides) */}
        {hasImages && (
          <div className="flex items-center justify-center" data-testid="morning-note-indicators">
            {totalSlides <= 8 ? (
              <div className="flex items-center gap-1.5" role="tablist" aria-label="Slides">
                {Array.from({ length: totalSlides }).map((_, idx) => {
                  const isActive = idx === currentIndex;
                  return (
                    <button
                      key={idx}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-label={`Slide ${idx + 1} of ${totalSlides}`}
                      onClick={() => setCurrentIndex(idx)}
                      className="py-2 px-1 cursor-pointer flex items-center justify-center"
                    >
                      <span
                        className={`block h-2 rounded-pill transition-all ${isActive ? 'bg-voco-accent' : 'bg-voco-border'
                          }`}
                        style={{ width: isActive ? 20 : 8 }}
                      />
                    </button>
                  );
                })}
              </div>
            ) : (
              <span
                data-testid="morning-note-slide-counter"
                className="px-3 py-1 rounded-pill text-xs font-bold border border-voco-border bg-voco-card text-voco-secondary"
              >
                {currentIndex + 1} / {totalSlides}
              </span>
            )}
          </div>
        )}

        {/* Navigation / Close Buttons */}
        {!imagesLoaded || !hasImages ? (
          <button
            type="button"
            onClick={onClose}
            data-testid="morning-note-close-btn"
            className="w-full min-h-[44px] py-3 px-5 rounded-card text-sm font-bold bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent transition-all shadow-elevated active:scale-[0.99] cursor-pointer flex items-center justify-center space-x-2"
          >
            <span>Close</span>
          </button>
        ) : (
          <div className="flex items-center gap-2.5">
            {!isFirstSlide && (
              <button
                type="button"
                onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
                data-testid="morning-note-back-btn"
                className="flex-1 min-h-[44px] py-3 px-4 rounded-card text-sm font-bold border border-voco-border bg-voco-card text-voco-primary transition-all active:scale-[0.99] cursor-pointer flex items-center justify-center gap-1.5"
              >
                <ChevronLeft className="w-4 h-4 shrink-0" />
                <span>Back</span>
              </button>
            )}

            {!isLastSlide ? (
              <button
                type="button"
                onClick={() => setCurrentIndex((prev) => Math.min(totalSlides - 1, prev + 1))}
                data-testid="morning-note-next-btn"
                className="flex-1 min-h-[44px] py-3 px-5 rounded-card text-sm font-bold bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent transition-all shadow-elevated active:scale-[0.99] cursor-pointer flex items-center justify-center gap-1.5"
              >
                <span>Next</span>
                <ChevronRight className="w-4 h-4 shrink-0" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                data-testid="morning-note-done-btn"
                className="flex-1 min-h-[44px] py-3 px-5 rounded-card text-sm font-bold bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent transition-all shadow-elevated active:scale-[0.99] cursor-pointer flex items-center justify-center"
              >
                <span>Done</span>
              </button>
            )}
          </div>
        )}

        {onGoToSettings && isFirstSlide && (
          <button
            type="button"
            onClick={onGoToSettings}
            data-testid="morning-note-edit-btn"
            className="w-full min-h-[44px] py-2 px-4 rounded-control text-xs font-semibold text-voco-muted transition-colors flex items-center justify-center space-x-2 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Go to Settings to edit</span>
          </button>
        )}
      </div>

      {/* Fullscreen Zoom Viewer (Lazy) */}
      {lightboxSlide && (
        <Suspense fallback={null}>
          <MorningImageLightbox
            imageUrl={lightboxSlide.url}
            alt={lightboxSlide.alt}
            slideLabel={lightboxSlide.label}
            onClose={closeLightboxFromUi}
          />
        </Suspense>
      )}
    </div>
  );
};

export default MorningNoteScreen;
