import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { X, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';

export interface MorningImageLightboxProps {
  imageUrl: string;
  alt: string;
  slideLabel?: string;
  onClose: () => void;
}

const MIN_SCALE = 1;
const MAX_SCALE = 4;
const DOUBLE_TAP_SCALE = 2.5;

export const MorningImageLightbox: React.FC<MorningImageLightboxProps> = ({
  imageUrl,
  alt,
  slideLabel,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [translate, setTranslate] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isInteracting, setIsInteracting] = useState(false);

  const scaleRef = useRef(1);
  const translateRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  scaleRef.current = scale;
  translateRef.current = translate;

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const gestureRef = useRef<{
    mode: 'none' | 'pan' | 'pinch';
    startX: number;
    startY: number;
    startTx: number;
    startTy: number;
    pinchStartDist: number;
    pinchStartScale: number;
    lastTapTime: number;
    lastTapX: number;
    lastTapY: number;
    movedDuringTouch: boolean;
  }>({
    mode: 'none',
    startX: 0,
    startY: 0,
    startTx: 0,
    startTy: 0,
    pinchStartDist: 0,
    pinchStartScale: 1,
    lastTapTime: 0,
    lastTapX: 0,
    lastTapY: 0,
    movedDuringTouch: false,
  });

  const clampTranslate = useCallback((tx: number, ty: number, targetScale: number) => {
    if (targetScale <= 1.01) return { x: 0, y: 0 };
    const rect = containerRef.current?.getBoundingClientRect();
    const maxX = rect ? ((targetScale - 1) * rect.width) / 2 : 300;
    const maxY = rect ? ((targetScale - 1) * rect.height) / 2 : 400;
    return {
      x: Math.max(-maxX, Math.min(maxX, tx)),
      y: Math.max(-maxY, Math.min(maxY, ty)),
    };
  }, []);

  const applyTransform = useCallback(
    (nextScale: number, nextTx: number, nextTy: number) => {
      const clampedScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, nextScale));
      const clamped = clampTranslate(nextTx, nextTy, clampedScale);
      setScale(clampedScale);
      setTranslate(clamped);
    },
    [clampTranslate]
  );

  const resetZoom = useCallback(() => {
    setScale(1);
    setTranslate({ x: 0, y: 0 });
  }, []);

  // Reset zoom if image changes
  useEffect(() => {
    resetZoom();
  }, [imageUrl, resetZoom]);

  // Escape key closes lightbox
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const getDistance = (t1: React.Touch, t2: React.Touch) => {
    const dx = t1.clientX - t2.clientX;
    const dy = t1.clientY - t2.clientY;
    return Math.hypot(dx, dy);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const g = gestureRef.current;

    if (e.touches.length === 2) {
      g.mode = 'pinch';
      g.movedDuringTouch = true;
      g.pinchStartDist = getDistance(e.touches[0], e.touches[1]) || 1;
      g.pinchStartScale = scaleRef.current;
      g.startTx = translateRef.current.x;
      g.startTy = translateRef.current.y;
      setIsInteracting(true);
      return;
    }

    if (e.touches.length === 1) {
      g.mode = scaleRef.current > 1.02 ? 'pan' : 'none';
      g.startX = e.touches[0].clientX;
      g.startY = e.touches[0].clientY;
      g.startTx = translateRef.current.x;
      g.startTy = translateRef.current.y;
      g.movedDuringTouch = false;
      if (g.mode === 'pan') {
        setIsInteracting(true);
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const g = gestureRef.current;

    if (g.mode === 'pinch' && e.touches.length >= 2) {
      e.preventDefault();
      const dist = getDistance(e.touches[0], e.touches[1]);
      const nextScale = g.pinchStartScale * (dist / g.pinchStartDist);
      applyTransform(nextScale, g.startTx, g.startTy);
      return;
    }

    if (e.touches.length === 1) {
      const dx = e.touches[0].clientX - g.startX;
      const dy = e.touches[0].clientY - g.startY;
      if (Math.hypot(dx, dy) > 6) {
        g.movedDuringTouch = true;
      }
      if (g.mode === 'pan') {
        e.preventDefault();
        applyTransform(scaleRef.current, g.startTx + dx, g.startTy + dy);
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const g = gestureRef.current;

    if (e.touches.length < 2 && g.mode === 'pinch') {
      g.mode = 'none';
      setIsInteracting(false);
      if (scaleRef.current < 1.05) {
        resetZoom();
      }
      return;
    }

    if (e.touches.length === 0) {
      const wasQuickTap = !g.movedDuringTouch && e.changedTouches.length === 1;
      g.mode = 'none';
      setIsInteracting(false);

      if (wasQuickTap) {
        const touch = e.changedTouches[0];
        const now = Date.now();
        const dt = now - g.lastTapTime;
        const dist = Math.hypot(touch.clientX - g.lastTapX, touch.clientY - g.lastTapY);

        if (dt < 300 && dist < 28) {
          g.lastTapTime = 0;
          toggleZoomAtPoint(touch.clientX, touch.clientY);
        } else {
          g.lastTapTime = now;
          g.lastTapX = touch.clientX;
          g.lastTapY = touch.clientY;
        }
      }
    }
  };

  const toggleZoomAtPoint = (clientX: number, clientY: number) => {
    if (scaleRef.current > 1.1) {
      resetZoom();
      return;
    }
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) {
      applyTransform(DOUBLE_TAP_SCALE, 0, 0);
      return;
    }
    const offsetX = clientX - (rect.left + rect.width / 2);
    const offsetY = clientY - (rect.top + rect.height / 2);
    const factor = DOUBLE_TAP_SCALE - 1;
    applyTransform(DOUBLE_TAP_SCALE, -offsetX * factor, -offsetY * factor);
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    toggleZoomAtPoint(e.clientX, e.clientY);
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Fullscreen image viewer"
      data-testid="morning-image-lightbox"
      className="fixed inset-0 z-[80] flex flex-col bg-black text-white safe-top safe-bottom select-none"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Top Controls Bar */}
      <div className="flex items-center justify-between px-4 py-3 shrink-0 z-10">
        <div className="flex items-center gap-2">
          {slideLabel && (
            <span className="text-xs font-semibold text-white/80 px-2.5 py-1 rounded-pill bg-white/10">
              {slideLabel}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => applyTransform(scale - 0.75, translate.x, translate.y)}
            disabled={scale <= MIN_SCALE}
            aria-label="Zoom out"
            className="min-w-[44px] min-h-[44px] rounded-control bg-white/10 hover:bg-white/20 disabled:opacity-35 flex items-center justify-center cursor-pointer transition-colors"
          >
            <ZoomOut className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => applyTransform(scale + 0.75, translate.x, translate.y)}
            disabled={scale >= MAX_SCALE}
            aria-label="Zoom in"
            className="min-w-[44px] min-h-[44px] rounded-control bg-white/10 hover:bg-white/20 disabled:opacity-35 flex items-center justify-center cursor-pointer transition-colors"
          >
            <ZoomIn className="w-5 h-5" />
          </button>
          {scale > 1.05 && (
            <button
              type="button"
              onClick={resetZoom}
              aria-label="Reset zoom"
              className="min-w-[44px] min-h-[44px] rounded-control bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            data-testid="morning-lightbox-close-btn"
            aria-label="Close fullscreen viewer"
            className="min-w-[44px] min-h-[44px] rounded-control bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Zoomable Image Viewport */}
      <div
        ref={containerRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onDoubleClick={handleDoubleClick}
        className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden p-3"
        style={{ touchAction: 'none' }}
      >
        <img
          src={imageUrl}
          alt={alt}
          draggable={false}
          className="max-w-full max-h-full w-full h-full object-contain pointer-events-none"
          style={{
            transform: `translate3d(${translate.x}px, ${translate.y}px, 0) scale(${scale})`,
            transition:
              isInteracting || prefersReducedMotion
                ? 'none'
                : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
            transformOrigin: 'center center',
          }}
        />
      </div>

      {/* Subtle Bottom Hint */}
      <div className="px-4 pb-4 pt-1 text-center shrink-0">
        <span className="text-[11px] text-white/60">
          {scale > 1.05
            ? 'Drag to pan • Double-tap to reset'
            : 'Pinch or double-tap to zoom'}
        </span>
      </div>
    </div>,
    document.body
  );
};

export default MorningImageLightbox;
