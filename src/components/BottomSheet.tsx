import React, { useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { acquireBodyScrollLock } from '../utils/scrollLock';

export interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  headerIcon?: React.ReactNode;
  children: React.ReactNode;
  showCloseButton?: boolean;
  closeButtonAriaLabel?: string;
  closeDisabled?: boolean;
  closeOnBackdropClick?: boolean;
  closeOnEscape?: boolean;
  showDragHandle?: boolean;
  variant?: 'sheet' | 'dialog';
  dialogCenteredMobile?: boolean;
  footer?: React.ReactNode;
  ariaLabel?: string;
  rootTestId?: string;
  maxWidthClass?: string; // default 'max-w-md'
  bodyClassName?: string;
  zIndexOverlay?: number; // default 60
  zIndexSheet?: number;   // default 70
}

/**
 * Universal, portal-rendered Bottom Sheet and Centered Dialog for mobile and tablet.
 *
 * Guaranteed properties:
 * 1. Portaled into document.body so parent transforms/scroll/clips NEVER misplace it.
 * 2. Solid opaque background following theme + style variables with safe fallbacks.
 * 3. Smooth transition with reduced-motion accessibility support.
 * 4. Android back button integration via popstate and Escape key.
 * 5. Body scroll lock and focus management while open.
 * 6. Responsive max-height with internal smooth scrolling.
 * 7. Safe-area bottom padding for edge-to-edge mobile screens.
 */
export const BottomSheet: React.FC<BottomSheetProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  headerIcon,
  children,
  showCloseButton = true,
  closeButtonAriaLabel = 'Close',
  closeDisabled = false,
  closeOnBackdropClick = true,
  closeOnEscape = true,
  showDragHandle = true,
  variant = 'sheet',
  dialogCenteredMobile = false,
  footer,
  ariaLabel,
  rootTestId,
  maxWidthClass = 'max-w-md',
  bodyClassName,
  zIndexOverlay = 60,
  zIndexSheet = 70,
}) => {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const closeOnEscapeRef = useRef(closeOnEscape);
  closeOnEscapeRef.current = closeOnEscape;
  const closeDisabledRef = useRef(closeDisabled);
  closeDisabledRef.current = closeDisabled;
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  // Lock body scroll, manage focus, and register back-button + Escape listeners
  useEffect(() => {
    if (!isOpen) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const releaseScrollLock = acquireBodyScrollLock();

    // Focus dialog container cleanly without causing viewport jump
    requestAnimationFrame(() => {
      try {
        panelRef.current?.focus({ preventScroll: true });
      } catch {}
    });

    let poppedByBack = false;

    const closeTopHandler = () => {
      if (!closeDisabledRef.current) {
        onCloseRef.current();
      }
    };
    const w = window as unknown as {
      __vocoSheetCloseStack?: Array<() => void>;
      __vocoCloseTopSheet?: () => boolean;
    };
    if (!Array.isArray(w.__vocoSheetCloseStack)) {
      w.__vocoSheetCloseStack = [];
    }
    w.__vocoSheetCloseStack.push(closeTopHandler);
    w.__vocoCloseTopSheet = () => {
      const stack = w.__vocoSheetCloseStack;
      if (stack && stack.length > 0) {
        const top = stack[stack.length - 1];
        top();
        return true;
      }
      return false;
    };

    const currentState = window.history.state || {};
    try {
      window.history.pushState({ ...currentState, vocoBottomSheet: true }, '');
    } catch {
      // History push might fail in isolated test environments
    }

    const isTopSheet = () => {
      const stack = w.__vocoSheetCloseStack;
      return !stack || stack.length === 0 || stack[stack.length - 1] === closeTopHandler;
    };

    const handlePopState = () => {
      if (!isTopSheet()) return;
      poppedByBack = true;
      if (!closeDisabledRef.current) {
        onCloseRef.current();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isTopSheet() && closeOnEscapeRef.current && !closeDisabledRef.current) {
        onCloseRef.current();
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      releaseScrollLock();
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
      if (w.__vocoSheetCloseStack) {
        const idx = w.__vocoSheetCloseStack.lastIndexOf(closeTopHandler);
        if (idx !== -1) w.__vocoSheetCloseStack.splice(idx, 1);
      }
      if (!poppedByBack && window.history.state?.vocoBottomSheet) {
        setTimeout(() => {
          if (window.history.state?.vocoBottomSheet) {
            try {
              window.history.back();
            } catch {}
          }
        }, 0);
      }
      try {
        previousFocusRef.current?.focus?.();
      } catch {}
    };
  }, [isOpen]);

  const handleBackdropClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      if (closeOnBackdropClick && !closeDisabled) {
        onClose();
      }
    },
    [onClose, closeOnBackdropClick, closeDisabled]
  );

  const handleContentClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
  }, []);

  if (!isOpen) return null;
  if (typeof document === 'undefined') return null;

  const isDialog = variant === 'dialog';
  const showHandle = !isDialog && showDragHandle;

  const content = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={typeof title === 'string' ? title : ariaLabel || 'Bottom Sheet'}
      data-testid={rootTestId}
      className="voco-bottom-sheet-root"
    >
      {/* ── Dim Overlay / Backdrop ── */}
      <div
        className="fixed inset-0 backdrop-blur-xs transition-opacity animate-sheet-backdrop bg-voco-scrim"
        style={{ zIndex: zIndexOverlay }}
        onClick={handleBackdropClick}
      />

      {/* ── Sheet or Centered Dialog Container ── */}
      <div
        className={
          isDialog
            ? `fixed inset-0 flex ${
                dialogCenteredMobile ? 'items-center p-4' : 'items-end sm:items-center p-0 sm:p-4'
              } justify-center pointer-events-none`
            : 'fixed inset-x-0 bottom-0 flex justify-center pointer-events-none'
        }
        style={{ zIndex: zIndexSheet }}
      >
        <div
          ref={panelRef}
          tabIndex={-1}
          className={
            isDialog
              ? `w-full ${maxWidthClass} ${
                  dialogCenteredMobile
                    ? 'rounded-card border'
                    : 'rounded-t-sheet sm:rounded-card border'
                } border-voco-border bg-voco-card shadow-elevated pointer-events-auto flex flex-col overflow-hidden transition-transform animate-scale-in focus:outline-none`
              : `w-full ${maxWidthClass} rounded-t-sheet shadow-elevated border-t border-x border-voco-border bg-voco-card pointer-events-auto flex flex-col transition-transform animate-sheet-slide-up focus:outline-none`
          }
          style={{
            maxHeight: isDialog ? 'min(90dvh, 90vh)' : 'min(85dvh, 85vh)',
          }}
          onClick={handleContentClick}
        >
          {/* Drag Handle Bar */}
          {showHandle && (
            <div className="pt-3 pb-1 flex justify-center shrink-0">
              <div className="w-10 h-1.5 rounded-pill bg-voco-border shadow-2xs" />
            </div>
          )}

          {/* Header Row */}
          {(title || showCloseButton) && (
            <div
              className={`px-5 ${
                isDialog ? 'py-4' : 'pt-1.5 pb-3'
              } flex items-center justify-between gap-3 border-b border-voco-border-subtle shrink-0`}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                {headerIcon && <div className="shrink-0">{headerIcon}</div>}
                <div className="min-w-0 flex-1">
                  {typeof title === 'string' ? (
                    <h3 className="text-sm sm:text-base font-bold font-display text-voco-primary truncate leading-tight">
                      {title}
                    </h3>
                  ) : (
                    title
                  )}
                  {subtitle && (
                    <p className="text-xs text-voco-muted mt-0.5 leading-snug">
                      {subtitle}
                    </p>
                  )}
                </div>
              </div>

              {showCloseButton && (
                <button
                  type="button"
                  disabled={closeDisabled}
                  onClick={onClose}
                  className="min-w-[44px] min-h-[44px] -mr-2 rounded-control text-voco-muted hover:text-voco-primary hover:bg-voco-surface disabled:opacity-40 transition-colors cursor-pointer flex items-center justify-center shrink-0"
                  aria-label={closeButtonAriaLabel}
                >
                  <X className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>
              )}
            </div>
          )}

          {/* Internal Scrollable Body */}
          <div
            className={
              bodyClassName ||
              `px-5 py-4 overflow-y-auto overscroll-contain flex-1 text-xs space-y-3`
            }
          >
            {children}
          </div>

          {/* Optional Footer with Safe-Bottom Padding */}
          {footer && (
            <div
              className="p-4 pt-2 border-t border-voco-border-subtle bg-voco-card shrink-0"
              style={{
                paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 1rem))',
              }}
            >
              {footer}
            </div>
          )}

          {/* Default Safe-Bottom Spacer if no footer */}
          {!footer && (
            <div
              style={{
                height: isDialog
                  ? 'max(0.25rem, env(safe-area-inset-bottom, 0px))'
                  : 'max(1rem, env(safe-area-inset-bottom, 1rem))',
              }}
            />
          )}
        </div>
      </div>
    </div>
  );

  return createPortal(content, document.body);
};
