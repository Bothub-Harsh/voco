import { useEffect, useState } from 'react';

const STORY_COOLDOWN_KEY = 'voco_story_last_completed_timestamp';
const COOLDOWN_DURATION_SECONDS = 300;

type Listener = () => void;
const listeners = new Set<Listener>();

function notify(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {}
  });
}

/**
 * Computes remaining story generation cooldown seconds from localStorage.
 */
export function getStoryCooldownSeconds(): number {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const saved = localStorage.getItem(STORY_COOLDOWN_KEY);
    if (!saved) return 0;
    const lastTime = parseInt(saved, 10);
    if (!Number.isFinite(lastTime)) return 0;
    const elapsedSec = Math.floor((Date.now() - lastTime) / 1000);
    return elapsedSec >= 0 && elapsedSec < COOLDOWN_DURATION_SECONDS
      ? COOLDOWN_DURATION_SECONDS - elapsedSec
      : 0;
  } catch {
    return 0;
  }
}

/**
 * Starts a local story cooldown window (default 300s) and notifies leaf subscribers.
 */
export function startStoryCooldown(seconds = COOLDOWN_DURATION_SECONDS): void {
  try {
    if (typeof localStorage !== 'undefined') {
      const elapsedOffsetMs = (COOLDOWN_DURATION_SECONDS - seconds) * 1000;
      localStorage.setItem(STORY_COOLDOWN_KEY, String(Date.now() - elapsedOffsetMs));
    }
  } catch {}
  notify();
}

/**
 * Aligns local cooldown store when server reports a longer remaining cooldown.
 */
export function syncServerStoryCooldown(serverCooldownSeconds: number): void {
  if (!serverCooldownSeconds || serverCooldownSeconds <= 0) return;
  const current = getStoryCooldownSeconds();
  if (serverCooldownSeconds > current) {
    startStoryCooldown(Math.min(COOLDOWN_DURATION_SECONDS, Math.ceil(serverCooldownSeconds)));
  }
}

export function subscribeStoryCooldown(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Leaf-scoped hook ticking once per second ONLY while cooldown > 0, keeping App/WordList un-rendered.
 */
export function useStoryCooldownSeconds(externalOverride?: number): number {
  const [seconds, setSeconds] = useState<number>(() =>
    typeof externalOverride === 'number' ? externalOverride : getStoryCooldownSeconds()
  );

  const hasActiveCooldown = seconds > 0;

  useEffect(() => {
    if (typeof externalOverride === 'number') {
      setSeconds(externalOverride);
      return;
    }

    const syncNow = () => {
      const next = getStoryCooldownSeconds();
      setSeconds((prev) => (prev === next ? prev : next));
    };
    syncNow();
    const unsub = subscribeStoryCooldown(syncNow);

    if (!hasActiveCooldown) {
      return () => {
        unsub();
      };
    }

    const intervalId = setInterval(syncNow, 1000);

    return () => {
      unsub();
      clearInterval(intervalId);
    };
  }, [externalOverride, hasActiveCooldown]);

  return seconds;
}
