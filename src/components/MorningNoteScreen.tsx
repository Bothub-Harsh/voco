import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { Sun, Settings, X, Calendar, Sparkles, ChevronLeft, ChevronRight, Maximize2 } from 'lucide-react';
import type { MorningImageMeta } from '../types';
import {
  getAllMorningImageMetas,
  getMorningImageRecord,
  MORNING_IMAGES_UPDATED_EVENT,
} from '../db/indexedDb';
import {
  formatTime12h,
  resolveNotePlaceholders,
  getDailyScheduleConfig,
} from '../services/notifications';
import { getOrderedMorningImages } from '../services/morningImages';
import { MorningImageLightbox } from './MorningImageLightbox';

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
  const [brokenIds, setBrokenIds] = useState<Set<string>>(() => new Set());
  const [currentIndex, setCurrentIndex] = useState(0);
  const [dragOffsetPx, setDragOffsetPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  // Lazy object URLs only for [currentIndex - 1, currentIndex, currentIndex + 1]
  const [slideUrls, setSlideUrls] = useState<Record<string, string>>({});
  const objectUrlMapRef = useRef<Map<string, string>>(new Map());
  const neededIdsRef = useRef<Set<string>>(new Set());
  const [loadedImageIds, setLoadedImageIds] = useState<Set<string>>(() => new Set());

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

  const activeImages = useMemo(() => {
    const valid = rawMetas.filter((m) => !brokenIds.has(m.id));
    return getOrderedMorningImages(valid, effectiveShuffle, activeDate);
  }, [rawMetas, brokenIds, effectiveShuffle, activeDate]);

  const totalSlides = 1 + activeImages.length;

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  // Clamp currentIndex whenever slides change (e.g. an image is deleted or skipped)
  useEffect(() => {
    setCurrentIndex((prev) => Math.max(0, Math.min(prev, totalSlides - 1)));
  }, [totalSlides]);

  // Fire onOpened once when mounted (e.g., clears persistent morning notification)
  useEffect(() => {
    onOpenedRef.current?.();
  }, []);

  // Load image metadata list (thumbnails/ids only, NEVER all full blobs) & stay synced
  const refreshMetas = useCallback(async () => {
    try {
      const metas = await getAllMorningImageMetas();
      setRawMetas(metas);
    } catch {
      // Preserve text note even if image DB fails
    } finally {
      setImagesLoaded(true);
    }
  }, []);

  useEffect(() => {
    refreshMetas();
    window.addEventListener(MORNING_IMAGES_UPDATED_EVENT, refreshMetas);
    return () => {
      window.removeEventListener(MORNING_IMAGES_UPDATED_EVENT, refreshMetas);
    };
  }, [refreshMetas]);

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

    let mapChanged = false;
    // 1. Revoke any URL outside the 3-slide window
    for (const [id, url] of Array.from(objectUrlMapRef.current.entries())) {
      if (!needed.has(id)) {
        try {
          URL.revokeObjectURL(url);
        } catch {}
        objectUrlMapRef.current.delete(id);
        mapChanged = true;
      }
    }

    if (mapChanged) {
      setSlideUrls(Object.fromEntries(objectUrlMapRef.current));
    }

    // 2. Fetch full Blob ONLY for needed IDs not yet loaded
    let cancelled = false;
    for (const id of needed) {
      if (objectUrlMapRef.current.has(id)) continue;

      getMorningImageRecord(id)
        .then((record) => {
          if (cancelled || !neededIdsRef.current.has(id)) {
            return;
          }
          if (!record || !record.blob || record.blob.size === 0) {
            setBrokenIds((prev) => {
              const next = new Set(prev);
              next.add(id);
              return next;
            });
            return;
          }
          if (objectUrlMapRef.current.has(id)) return;
          const url = URL.createObjectURL(record.blob);
          if (!neededIdsRef.current.has(id) || cancelled) {
            try {
              URL.revokeObjectURL(url);
            } catch {}
            return;
          }
          objectUrlMapRef.current.set(id, url);
          setSlideUrls(Object.fromEntries(objectUrlMapRef.current));
        })
        .catch(() => {
          if (!cancelled) {
            setBrokenIds((prev) => {
              const next = new Set(prev);
              next.add(id);
              return next;
            });
          }
        });
    }

    return () => {
      cancelled = true;
    };
  }, [currentIndex, activeImages]);

  // Revoke ALL object URLs on unmount
  useEffect(() => {
    return () => {
      for (const url of objectUrlMapRef.current.values()) {
        try {
          URL.revokeObjectURL(url);
        } catch {}
      }
      objectUrlMapRef.current.clear();
    };
  }, []);

  const openLightbox = useCallback(
    (imgMeta: MorningImageMeta, url: string, slideNum: number) => {
      if (lightboxOpenRef.current) return;
      lightboxOpenRef.current = true;
      try {
        const cur = window.history.state || {};
        window.history.pushState({ ...cur, vocoMorningLightbox: true }, '');
      } catch {}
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
  useEffect(() => {
    let poppedByBack = false;
    const currentState = window.history.state || {};
    try {
      window.history.pushState({ ...currentState, vocoMorningNote: true }, '');
    } catch {}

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
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
      if (!poppedByBack && window.history.state?.vocoMorningNote) {
        try {
          window.history.back();
        } catch {}
      }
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
    setLoadedImageIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const handleImageError = useCallback((id: string) => {
    setBrokenIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={displayTitle}
      data-testid="morning-note-screen"
      className="fixed inset-0 z-50 flex flex-col justify-between overflow-hidden safe-top safe-bottom select-none transition-colors animate-fade-in"
      style={{
        backgroundColor: 'var(--voco-bg-surface, #F8FAFC)',
        color: 'var(--voco-text-primary, #0F172A)',
      }}
    >
      {/* ━━ Top Bar (Compact so images get maximum screen height) ━━ */}
      <div className="w-full max-w-xl mx-auto px-4 sm:px-5 pt-3 pb-1.5 flex items-center justify-between shrink-0">
        <div className="flex items-center space-x-2 min-w-0">
          <div
            className="w-8 h-8 rounded-xl flex items-center justify-center shadow-2xs shrink-0"
            style={{
              backgroundColor: 'var(--voco-bg-card, #FFFFFF)',
              color: 'var(--voco-accent, #6554F5)',
              borderColor: 'var(--voco-border, #E2E8F0)',
              borderWidth: 1,
            }}
          >
            <Sun className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <span
              className="text-xs font-bold tracking-wider uppercase block truncate"
              style={{ color: 'var(--voco-text-muted, #64748B)' }}
            >
              Morning Note
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          data-testid="morning-note-x-btn"
          className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center transition-colors cursor-pointer shrink-0"
          style={{
            backgroundColor: 'var(--voco-bg-card, #FFFFFF)',
            borderColor: 'var(--voco-border, #E2E8F0)',
            borderWidth: 1,
            color: 'var(--voco-text-secondary, #334155)',
          }}
          aria-label="Close Morning Note"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* ━━ Carousel Viewport ━━ */}
      <div
        ref={viewportRef}
        data-testid="morning-note-carousel"
        className="flex-1 min-h-0 w-full max-w-xl mx-auto overflow-hidden relative"
        style={{ touchAction: hasImages ? 'pan-y' : 'auto' }}
      >
        <div
          data-testid="morning-note-track"
          className="flex h-full w-full"
          style={{
            transform: `translate3d(calc(-${currentIndex * 100}% + ${dragOffsetPx}px), 0, 0)`,
            transition:
              isDragging || prefersReducedMotion
                ? 'none'
                : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
            willChange: 'transform',
          }}
        >
          {/* ── Slide 1 (index 0): Existing Text Card ── */}
          <div
            data-testid="morning-note-slide-0"
            className="w-full h-full shrink-0 overflow-y-auto px-4 sm:px-5 py-2 flex flex-col"
          >
            <div className="my-auto">
              <div
                className="rounded-3xl p-5 sm:p-8 border shadow-lg space-y-4 transition-all"
                style={{
                  backgroundColor: 'var(--voco-bg-card, #FFFFFF)',
                  borderColor: 'var(--voco-border, #E2E8F0)',
                }}
              >
                {/* Date & Badge */}
                <div
                  className="flex items-center justify-between gap-2 text-xs pb-1.5 border-b flex-wrap"
                  style={{
                    color: 'var(--voco-text-muted, #64748B)',
                    borderColor: 'var(--voco-border-subtle, #E2E8F0)',
                  }}
                >
                  <div className="flex items-center space-x-1.5">
                    <Calendar className="w-3.5 h-3.5 shrink-0" />
                    <span data-testid="morning-note-date" className="font-medium">
                      {todayFormatted}
                    </span>
                  </div>
                  <div
                    className="flex items-center space-x-1 text-[11px] font-semibold"
                    style={{ color: 'var(--voco-accent, #6554F5)' }}
                  >
                    <Sparkles className="w-3 h-3 shrink-0" />
                    <span>Daily Schedule</span>
                  </div>
                </div>

                {/* Title */}
                <h1
                  data-testid="morning-note-title"
                  className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-snug break-words"
                  style={{ color: 'var(--voco-text-primary, #0F172A)' }}
                >
                  {displayTitle}
                </h1>

                {/* Full Note Body */}
                <div className="pt-0.5">
                  <p
                    data-testid="morning-note-body"
                    className="text-base sm:text-lg leading-relaxed whitespace-pre-wrap select-text font-normal break-words"
                    style={{ color: 'var(--voco-text-secondary, #334155)' }}
                  >
                    {displayText}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* ── Slides 2..N+1: Image Slides (only render active + 2 neighbours) ── */}
          {activeImages.map((img, imgIdx) => {
            const slideIdx = imgIdx + 1;
            const isNear = Math.abs(slideIdx - currentIndex) <= 1;
            const url = isNear ? slideUrls[img.id] : undefined;
            const isReady = Boolean(url && loadedImageIds.has(img.id));

            return (
              <div
                key={img.id}
                data-testid={`morning-note-slide-${slideIdx}`}
                className="w-full h-full shrink-0 px-4 sm:px-5 py-1.5 flex flex-col min-h-0"
              >
                {isNear ? (
                  <div
                    className="flex-1 min-h-0 rounded-3xl border shadow-lg flex flex-col overflow-hidden"
                    style={{
                      backgroundColor: 'var(--voco-bg-card, #FFFFFF)',
                      borderColor: 'var(--voco-border, #E2E8F0)',
                    }}
                  >
                    {/* Small Compact Header inside Image Slide */}
                    <div
                      className="px-4 py-2 border-b flex items-center justify-between gap-2 shrink-0"
                      style={{
                        borderColor: 'var(--voco-border-subtle, #E2E8F0)',
                      }}
                    >
                      <span
                        className="text-xs font-bold truncate"
                        style={{ color: 'var(--voco-text-primary, #0F172A)' }}
                      >
                        {displayTitle}
                      </span>
                      <span
                        className="text-[11px] font-medium shrink-0"
                        style={{ color: 'var(--voco-text-muted, #64748B)' }}
                      >
                        {todayShort}
                      </span>
                    </div>

                    {/* Contained Image Area */}
                    <div
                      className="flex-1 min-h-0 relative flex items-center justify-center p-2.5 sm:p-3 cursor-pointer"
                      style={{ backgroundColor: 'var(--voco-bg-surface, #F1F5F9)' }}
                      onClick={() => {
                        if (url && !isDragging) {
                          openLightbox(img, url, slideIdx + 1);
                        }
                      }}
                      role="button"
                      tabIndex={0}
                      aria-label={`View Morning image ${imgIdx + 1} fullscreen`}
                      onKeyDown={(e) => {
                        if ((e.key === 'Enter' || e.key === ' ') && url) {
                          e.preventDefault();
                          openLightbox(img, url, slideIdx + 1);
                        }
                      }}
                      data-testid={`morning-note-image-tap-${slideIdx}`}
                    >
                      {!isReady && (
                        <div
                          data-testid={`morning-note-skeleton-${slideIdx}`}
                          className="absolute inset-3 rounded-2xl animate-pulse"
                          style={{
                            backgroundColor: 'var(--voco-bg-surface-hover, #E2E8F0)',
                          }}
                        />
                      )}

                      {url && (
                        <img
                          src={url}
                          alt={`Morning Note image ${imgIdx + 1}`}
                          draggable={false}
                          onLoad={() => markImageLoaded(img.id)}
                          onError={() => handleImageError(img.id)}
                          data-testid={`morning-note-img-${slideIdx}`}
                          className={`max-w-full max-h-full w-full h-full object-contain select-none transition-opacity duration-150 ${
                            isReady ? 'opacity-100' : 'opacity-0'
                          }`}
                        />
                      )}

                      {url && isReady && (
                        <span
                          className="absolute bottom-3 right-3 w-8 h-8 rounded-full flex items-center justify-center bg-black/50 text-white pointer-events-none"
                          aria-hidden="true"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </div>
                  </div>
                ) : null}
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
                        className="block h-2 rounded-full transition-all"
                        style={{
                          width: isActive ? 20 : 8,
                          backgroundColor: isActive
                            ? 'var(--voco-accent, #6554F5)'
                            : 'var(--voco-border, #CBD5E1)',
                        }}
                      />
                    </button>
                  );
                })}
              </div>
            ) : (
              <span
                data-testid="morning-note-slide-counter"
                className="px-3 py-1 rounded-full text-xs font-bold border"
                style={{
                  backgroundColor: 'var(--voco-bg-card, #FFFFFF)',
                  borderColor: 'var(--voco-border, #CBD5E1)',
                  color: 'var(--voco-text-secondary, #334155)',
                }}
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
            className="w-full min-h-[44px] py-3 px-5 rounded-2xl text-sm font-bold text-white transition-all shadow-md active:scale-[0.99] cursor-pointer flex items-center justify-center space-x-2"
            style={{ backgroundColor: 'var(--voco-accent, #6554F5)' }}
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
                className="flex-1 min-h-[44px] py-3 px-4 rounded-2xl text-sm font-bold border transition-all active:scale-[0.99] cursor-pointer flex items-center justify-center gap-1.5"
                style={{
                  backgroundColor: 'var(--voco-bg-card, #FFFFFF)',
                  borderColor: 'var(--voco-border, #CBD5E1)',
                  color: 'var(--voco-text-primary, #0F172A)',
                }}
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
                className="flex-1 min-h-[44px] py-3 px-5 rounded-2xl text-sm font-bold text-white transition-all shadow-md active:scale-[0.99] cursor-pointer flex items-center justify-center gap-1.5"
                style={{ backgroundColor: 'var(--voco-accent, #6554F5)' }}
              >
                <span>Next</span>
                <ChevronRight className="w-4 h-4 shrink-0" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                data-testid="morning-note-done-btn"
                className="flex-1 min-h-[44px] py-3 px-5 rounded-2xl text-sm font-bold text-white transition-all shadow-md active:scale-[0.99] cursor-pointer flex items-center justify-center"
                style={{ backgroundColor: 'var(--voco-accent, #6554F5)' }}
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
            className="w-full min-h-[44px] py-2 px-4 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center space-x-2 cursor-pointer"
            style={{ color: 'var(--voco-text-muted, #64748B)' }}
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Go to Settings to edit</span>
          </button>
        )}
      </div>

      {/* Fullscreen Zoom Viewer */}
      {lightboxSlide && (
        <MorningImageLightbox
          imageUrl={lightboxSlide.url}
          alt={lightboxSlide.alt}
          slideLabel={lightboxSlide.label}
          onClose={closeLightboxFromUi}
        />
      )}
    </div>
  );
};
