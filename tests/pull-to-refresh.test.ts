import { describe, it, expect, beforeEach } from 'vitest';
import { computePullOffset, classifyPullGesture } from '../src/hooks/usePullToRefresh';
import { acquireBodyScrollLock, isBodyScrollLocked } from '../src/utils/scrollLock';
import { ALL_WORDS_SECTION_ID } from '../src/db/indexedDb';
import { sanitizeReminderSectionIds } from '../src/services/reminderSelection';
import type { WordSection } from '../src/types';

describe('Pull-to-Refresh gesture math & overlay guard helpers', () => {
  beforeEach(() => {
    (globalThis as unknown as { document: unknown }).document = {
      body: { style: { overflow: '' } },
    };
  });

  it('applies 0.5x resistance and caps at maxPull (120px)', () => {
    expect(computePullOffset(0)).toBe(0);
    expect(computePullOffset(-25)).toBe(0);
    expect(computePullOffset(80)).toBe(40);
    expect(computePullOffset(140)).toBe(70); // exact threshold at 140px finger travel
    expect(computePullOffset(300)).toBe(120); // clamped at maxPull
  });

  it('stays undecided inside the 8px touch slop window', () => {
    expect(classifyPullGesture(0, 0)).toBe('undecided');
    expect(classifyPullGesture(6, 7)).toBe('undecided');
    expect(classifyPullGesture(-8, 8)).toBe('undecided');
  });

  it('rejects horizontal swipes, shallow diagonals, and upward scroll gestures', () => {
    // Pure horizontal tab swipe
    expect(classifyPullGesture(-40, 5)).toBe('reject');
    expect(classifyPullGesture(45, 10)).toBe('reject');
    // Borderline 28-deg diagonal (should stay pager / ignore pull)
    expect(classifyPullGesture(40, 20)).toBe('reject');
    // Upward scroll (negative dy)
    expect(classifyPullGesture(0, -25)).toBe('reject');
  });

  it('locks downward vertical pull gestures cleanly beyond 50 deg', () => {
    expect(classifyPullGesture(0, 12)).toBe('pull');
    expect(classifyPullGesture(6, 20)).toBe('pull');
    expect(classifyPullGesture(-10, 45)).toBe('pull');
  });

  it('tracks body scroll lock count accurately for overlay blocking', () => {
    expect(isBodyScrollLocked()).toBe(false);
    const releaseA = acquireBodyScrollLock();
    expect(isBodyScrollLocked()).toBe(true);
    const releaseB = acquireBodyScrollLock();
    expect(isBodyScrollLocked()).toBe(true);

    releaseA();
    expect(isBodyScrollLocked()).toBe(true);
    releaseB();
    expect(isBodyScrollLocked()).toBe(false);
    // Double release is safe
    releaseB();
    expect(isBodyScrollLocked()).toBe(false);
  });

  it('falls back to All Words when a previously selected section is deleted externally', () => {
    const sections: WordSection[] = [
      { id: ALL_WORDS_SECTION_ID, name: 'All Words', nameLower: 'all words', createdAt: 1, isDefault: true },
      { id: 'sec-b', name: 'Office', nameLower: 'office', createdAt: 2 },
    ];
    expect(sanitizeReminderSectionIds(['sec-deleted'], sections)).toEqual([ALL_WORDS_SECTION_ID]);
    expect(sanitizeReminderSectionIds(['sec-deleted', 'sec-b'], sections)).toEqual(['sec-b']);
  });

  it('retains full pull travel even when Android coalesces touchmove into one large frame delta', () => {
    // startY=190, lockDistance=8 -> pullOriginY = 198. A single jump to y=497 yields rawPullDelta=299 -> clamped to 120 >= 70 threshold.
    const startY = 190;
    const lockOrigin = startY + 8;
    const rawDelta = 497 - lockOrigin;
    expect(computePullOffset(rawDelta)).toBe(120);
    // Gradual crossing at dy=9 yields smooth 0.5px onset with zero jump
    expect(computePullOffset(startY + 9 - lockOrigin)).toBe(0.5);
  });
});
