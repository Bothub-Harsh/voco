let lockCount = 0;
let savedOverflow = '';

/**
 * Ref-counted body scroll lock so stacked or rapid-transitioning modals/sheets
 * never overwrite each other's saved overflow value or leave body stuck hidden.
 */
export function acquireBodyScrollLock(): () => void {
  if (typeof document === 'undefined') {
    return () => {};
  }
  if (lockCount === 0) {
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  lockCount += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0) {
      document.body.style.overflow = savedOverflow;
    }
  };
}

/**
 * Returns true whenever any modal, bottom sheet, or fullscreen overlay holds a body scroll lock.
 */
export function isBodyScrollLocked(): boolean {
  return lockCount > 0;
}
