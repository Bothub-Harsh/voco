import { describe, it, expect, beforeEach } from 'vitest';

if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, String(value)),
    removeItem: (key: string) => store.delete(key),
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    length: 0,
  } as Storage;
}

import {
  DEFAULT_BACKLOG_PAUSE_LIMIT,
  BACKLOG_PAUSE_OPTIONS,
  computeStrictCountsSummary,
  getSavedBacklogPauseLimit,
  setBacklogPauseLimit,
} from '../src/services/notifications';

describe('Strict Mode Counts & Backlog Pause Calculations', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('defaults backlog pause limit to 20 and includes 10, 20, 40, and Off (0)', () => {
    expect(DEFAULT_BACKLOG_PAUSE_LIMIT).toBe(20);
    expect([...BACKLOG_PAUSE_OPTIONS]).toEqual([10, 20, 40, 0]);
    expect(getSavedBacklogPauseLimit()).toBe(20);
  });

  it('persists backlog pause setting changes cleanly', async () => {
    await setBacklogPauseLimit(10);
    expect(getSavedBacklogPauseLimit()).toBe(10);

    await setBacklogPauseLimit(0);
    expect(getSavedBacklogPauseLimit()).toBe(0);

    await setBacklogPauseLimit(40);
    expect(getSavedBacklogPauseLimit()).toBe(40);
  });

  it('formats 40, 41, 70, and 0 pending counts accurately without waiting when overflow is 0', () => {
    const c40 = computeStrictCountsSummary(40, 40, 0, true);
    expect(c40.totalUnsolved).toBe(40);
    expect(c40.visibleCount).toBe(40);
    expect(c40.waitingCount).toBe(0);
    expect(c40.summaryLine).toBe('40 unsolved - 40 shown');
    expect(c40.isBacklogPaused).toBe(false);

    const c41 = computeStrictCountsSummary(41, 40, 0, true);
    expect(c41.waitingCount).toBe(1);
    expect(c41.summaryLine).toBe('41 unsolved - 40 shown, 1 waiting');

    const c70 = computeStrictCountsSummary(70, 40, 20, true);
    expect(c70.totalUnsolved).toBe(70);
    expect(c70.visibleCount).toBe(40);
    expect(c70.waitingCount).toBe(30);
    expect(c70.summaryLine).toBe('70 unsolved - 40 shown, 30 waiting');
    expect(c70.isBacklogPaused).toBe(true);
    expect(c70.wordsToSolveToResume).toBe(51);
    expect(c70.pausedLine).toBe('Paused - finish 51 words to resume');

    const c0 = computeStrictCountsSummary(0, 0, 20, true);
    expect(c0.summaryLine).toBe('0 unsolved - 0 shown');
    expect(c0.isBacklogPaused).toBe(false);
    expect(c0.pausedLine).toBe('');
  });

  it('enforces backlog pause at total >= N and resumes strictly below N', () => {
    // Below N=20 -> active (19 unsolved -> 0 to solve)
    const below = computeStrictCountsSummary(19, 19, 20, true);
    expect(below.isBacklogPaused).toBe(false);
    expect(below.wordsToSolveToResume).toBe(0);

    // At N=20 -> paused (need 1 solved to reach 19)
    const atLimit = computeStrictCountsSummary(20, 20, 20, true);
    expect(atLimit.isBacklogPaused).toBe(true);
    expect(atLimit.wordsToSolveToResume).toBe(1);
    expect(atLimit.pausedLine).toBe('Paused - finish 1 word to resume');

    // Non-strict mode never reports backlog paused even above threshold
    const nonStrict = computeStrictCountsSummary(30, 30, 20, false);
    expect(nonStrict.isBacklogPaused).toBe(false);

    // Off (0) never pauses
    const pauseOff = computeStrictCountsSummary(70, 40, 0, true);
    expect(pauseOff.isBacklogPaused).toBe(false);
  });
});
