import { Capacitor } from '@capacitor/core';
import type { BackendStatus, WordQuizPayload, BulkWordFailure, GenerationErrorType } from '../types';

/**
 * Production cloud backend hosting the Groq AI proxy.
 */
export const PRODUCTION_BACKEND_URL = 'https://voco-backend.onrender.com';

/**
 * Request timeout constant for word generation (between 30–45s).
 */
export const REQUEST_TIMEOUT_MS = 40000;

/**
 * Custom error class to classify errors separately:
 * - RATE_LIMIT (429)
 * - SERVER_ERROR (5xx)
 * - NETWORK_FAILURE (timeout / dropped connection)
 * - MALFORMED_JSON (invalid JSON syntax)
 * - MISSING_FIELDS (schema validation failure)
 */
export class GenerationError extends Error {
  type: GenerationErrorType;
  word?: string;

  constructor(type: GenerationErrorType, message: string, word?: string) {
    super(message);
    this.name = 'GenerationError';
    this.type = type;
    this.word = word;
  }
}

/**
 * Checks whether an error is caused by lost internet connectivity,
 * network drop, or request timeout.
 */
export function isNetworkOrOfflineError(err: unknown): boolean {
  if (typeof window !== 'undefined' && typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  if (!err) return false;
  if (err instanceof GenerationError && err.type === 'NETWORK_FAILURE') {
    return true;
  }
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('no internet') ||
    msg.includes('network') ||
    msg.includes('fetch') ||
    msg.includes('timeout') ||
    msg.includes('failed to fetch') ||
    msg.includes('aborterror') ||
    msg.includes('econnrefused')
  );
}

/**
 * Classifies an unknown error into one of the 5 required categories.
 */
export function classifyError(err: unknown, word?: string): BulkWordFailure {
  if (err instanceof GenerationError) {
    return {
      word: word || err.word || 'Unknown',
      type: err.type,
      reason: err.message,
    };
  }

  const rawMessage = err instanceof Error ? err.message : String(err || '');
  const isAbort =
    (err && typeof err === 'object' && 'name' in err && err.name === 'AbortError') ||
    rawMessage.includes('timeout') ||
    rawMessage.includes('abort');

  if (rawMessage.includes('429') || rawMessage.toLowerCase().includes('rate limit')) {
    return {
      word: word || 'Unknown',
      type: 'RATE_LIMIT',
      reason: 'Rate limit (429): AI service limit reached. Retry in a moment.',
    };
  }

  if (rawMessage.includes('500') || rawMessage.includes('502') || rawMessage.includes('503') || rawMessage.includes('504')) {
    return {
      word: word || 'Unknown',
      type: 'SERVER_ERROR',
      reason: 'Server error (5xx): AI proxy or backend temporarily unavailable.',
    };
  }

  if (rawMessage.includes('JSON') || rawMessage.includes('SyntaxError') || rawMessage.includes('parse')) {
    return {
      word: word || 'Unknown',
      type: 'MALFORMED_JSON',
      reason: 'Malformed JSON: AI returned unparseable text format.',
    };
  }

  if (
    (typeof window !== 'undefined' && typeof navigator !== 'undefined' && navigator.onLine === false) ||
    isAbort ||
    rawMessage.includes('fetch') ||
    rawMessage.includes('network') ||
    rawMessage.includes('Failed to fetch') ||
    rawMessage.includes('No internet connection')
  ) {
    return {
      word: word || 'Unknown',
      type: 'NETWORK_FAILURE',
      reason: 'No internet connection. Please check your network.',
    };
  }

  return {
    word: word || 'Unknown',
    type: 'MISSING_FIELDS',
    reason: `Missing fields: ${rawMessage.slice(0, 50)}`,
  };
}

/**
 * Determines the correct API Base URL depending on environment:
 * 1. Vite environment variable (VITE_API_URL or VITE_API_BASE_URL) if explicitly set.
 * 2. Capacitor Android / iOS native app: points directly to PRODUCTION_BACKEND_URL.
 * 3. Web in production (non-localhost): points directly to PRODUCTION_BACKEND_URL.
 * 4. Local development in browser (localhost): uses relative path or proxy.
 */
export function getApiBaseUrl(): string {
  // 1. Explicit Vite env variable
  const envUrl = import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL;
  if (envUrl && typeof envUrl === 'string' && envUrl.trim()) {
    return envUrl.trim().replace(/\/$/, '');
  }

  // 2. Native Capacitor App (Android / iOS): must call cloud backend
  if (Capacitor.isNativePlatform()) {
    return PRODUCTION_BACKEND_URL;
  }

  // 3. Web environment
  if (typeof window !== 'undefined') {
    const hostname = window.location.hostname;
    // Local development web server
    if (hostname === 'localhost' || hostname === '127.0.0.1') {
      return '';
    }
    // Deployed web frontend (e.g. voco-vbpc.onrender.com) calls production backend
    return PRODUCTION_BACKEND_URL;
  }

  return PRODUCTION_BACKEND_URL;
}

/**
 * Validates a word input before sending to backend.
 */
export function validateInputWord(word: string): string {
  const cleanWord = word.trim();
  if (!cleanWord) {
    throw new Error('Please enter an English word.');
  }
  if (cleanWord.length < 2) {
    throw new Error('Word is too short. Please enter at least 2 letters.');
  }
  if (cleanWord.length > 50) {
    throw new Error('Word is too long. Please enter a single word or short phrase.');
  }
  if (!/[a-zA-Z]/.test(cleanWord)) {
    throw new Error('Please enter a word containing alphabetical characters.');
  }
  return cleanWord;
}

/**
 * Validates incoming AI payload to ensure no malformed JSON fragments or placeholders.
 */
export function validateAiQuizResponse(data: unknown): WordQuizPayload {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid response structure received from server.');
  }

  const raw = data as Record<string, unknown>;

  if (typeof raw.word !== 'string' || raw.word.trim().length < 2) {
    throw new Error('Server returned an invalid or missing word.');
  }
  if (typeof raw.meaning !== 'string' || raw.meaning.trim().length < 5) {
    throw new Error('Server returned an incomplete definition.');
  }
  if (typeof raw.example !== 'string' || raw.example.trim().length < 6) {
    throw new Error('Server returned an incomplete example sentence.');
  }
  if (!Array.isArray(raw.options) || raw.options.length !== 4) {
    throw new Error('Server must provide exactly 4 quiz options.');
  }

  for (let i = 0; i < raw.options.length; i++) {
    const opt = raw.options[i];
    if (typeof opt !== 'string' || opt.trim().length < 2) {
      throw new Error(`Quiz option ${i + 1} is empty or incomplete.`);
    }
  }

  const idx = Number(raw.correctIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx > 3) {
    throw new Error('Server returned an invalid correct answer index.');
  }

  return {
    word: raw.word.trim(),
    meaning: raw.meaning.trim(),
    example: raw.example.trim(),
    hindiMeaning: typeof raw.hindiMeaning === 'string' && raw.hindiMeaning.trim() ? raw.hindiMeaning.trim() : undefined,
    hindiExample: typeof raw.hindiExample === 'string' && raw.hindiExample.trim() ? raw.hindiExample.trim() : undefined,
    options: raw.options.map((o) => String(o).trim()) as [string, string, string, string],
    correctIndex: idx,
  };
}

let inFlightStatusCheck: Promise<BackendStatus> | null = null;

/**
 * Checks backend health and Groq API key configuration status with graceful cold-start handling.
 *
 * Cold-start handling strategy for Render free-tier:
 * 1. Immediate offline check: Returns unavailable if navigator.onLine is false.
 * 2. Rapid tap debounce: Deduplicates concurrent checks into a single in-flight promise.
 * 3. Progressive state updates: Emits 'checking' -> 'waking' (if cold start detected) -> 'connected'/'unavailable'.
 * 4. Attempt 1 uses a fast 12s timeout. If warm, it returns in ~200-500ms.
 * 5. If Attempt 1 times out or receives 502/503/504 gateway statuses (indicating a sleeping container),
 *    the app transitions to 'waking' ("Backend is waking up...") instead of showing a false error.
 * 6. Attempt 2 uses a longer 40s timeout after a 3s delay to give Render time to spin up.
 * 7. Attempt 3 (final attempt) uses a 25s timeout.
 * 8. Exits immediately on success or permanent client error (4xx); limits total retries to 3;
 *    never enters an infinite loop; completely non-blocking for local features.
 */
export interface CheckBackendStatusOptions {
  /** When true, performs at most one /api/status call without multi-attempt retry loop. */
  singleAttempt?: boolean;
  /** Override request timeout in milliseconds (used when singleAttempt is true). */
  timeoutMs?: number;
}

export async function checkBackendStatus(
  onStateChange?: (status: BackendStatus) => void,
  options?: CheckBackendStatusOptions
): Promise<BackendStatus> {
  if (inFlightStatusCheck) {
    return inFlightStatusCheck;
  }
  inFlightStatusCheck = (async () => {
    try {
      return await executeCheckBackendStatus(onStateChange, options);
    } finally {
      inFlightStatusCheck = null;
    }
  })();
  return inFlightStatusCheck;
}

async function executeCheckBackendStatus(
  onStateChange?: (status: BackendStatus) => void,
  options?: CheckBackendStatusOptions
): Promise<BackendStatus> {
  const checkStartTime = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
  const singleAttempt = Boolean(options?.singleAttempt);

  // Check if browser/device is offline
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const offlineStatus: BackendStatus = {
      configured: false,
      model: 'unknown',
      message: 'No internet connection. Please check your network.',
      reachable: false,
      state: 'unavailable',
      lastCheckedAt: Date.now(),
    };
    onStateChange?.(offlineStatus);
    return offlineStatus;
  }

  // Initial checking state
  const checkingStatus: BackendStatus = {
    configured: false,
    model: 'unknown',
    message: 'Checking connection...',
    reachable: false,
    state: 'checking',
    lastCheckedAt: Date.now(),
  };
  onStateChange?.(checkingStatus);

  const base = getApiBaseUrl();
  const maxAttempts = singleAttempt ? 1 : 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    // Attempt 1: 12s timeout (fast check for warm server).
    // Attempt 2: 40s timeout (allows container cold start to complete).
    // Attempt 3: 25s timeout (final grace attempt).
    const timeoutMs =
      singleAttempt && typeof options?.timeoutMs === 'number' && options.timeoutMs > 0
        ? options.timeoutMs
        : attempt === 1
          ? 12000
          : attempt === 2
            ? 40000
            : 25000;

    if (attempt > 1) {
      // Notify caller that backend is waking up
      const wakingStatus: BackendStatus = {
        configured: false,
        model: 'unknown',
        message: 'Backend is waking up...',
        reachable: false,
        state: 'waking',
        lastCheckedAt: Date.now(),
      };
      onStateChange?.(wakingStatus);

      // Sensible pause between attempts to allow boot
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(`${base}/api/status`, {
        method: 'GET',
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      // Render returns 502/503/504 while reverse proxy waits for container to start
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        if (attempt < maxAttempts) {
          continue;
        }
        if (singleAttempt) {
          const wakingStatus: BackendStatus = {
            configured: false,
            model: 'unknown',
            message: 'Backend is waking up...',
            reachable: false,
            state: 'waking',
            lastCheckedAt: Date.now(),
          };
          onStateChange?.(wakingStatus);
          return wakingStatus;
        }
      }

      if (!res.ok) {
        // Client errors (4xx) mean server is reached but route is invalid
        const unavailableStatus: BackendStatus = {
          configured: false,
          model: 'unknown',
          message: 'Backend unavailable. Please try again.',
          reachable: false,
          state: 'unavailable',
          lastCheckedAt: Date.now(),
        };
        onStateChange?.(unavailableStatus);
        return unavailableStatus;
      }

      const data = await res.json();
      const isConfigured = Boolean(data?.configured);
      const elapsedMs = Math.round(
        (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()) - checkStartTime
      );

      // If server is reachable but AI key is missing, flag as AI service problem
      if (!isConfigured) {
        const aiProblemStatus: BackendStatus = {
          configured: false,
          model: data?.model || 'unknown',
          message: 'AI service problem: Groq API key is not configured on the backend server.',
          reachable: true,
          state: 'ai_problem',
          responseTimeMs: elapsedMs,
          serverStartTime: data?.startTime,
          uptimeSeconds: data?.uptimeSeconds,
          lastPingAt: data?.lastSelfPingAt,
          lastCheckedAt: Date.now(),
          keepAlive: data?.keepAlive,
        };
        onStateChange?.(aiProblemStatus);
        return aiProblemStatus;
      }

      const connectedStatus: BackendStatus = {
        configured: isConfigured,
        model: data?.model || 'unknown',
        message: 'Backend connected.',
        reachable: true,
        state: 'connected',
        responseTimeMs: elapsedMs,
        serverStartTime: data?.startTime,
        serverTime: data?.serverTime,
        uptimeSeconds: data?.uptimeSeconds,
        lastPingAt: data?.lastSelfPingAt,
        lastCheckedAt: Date.now(),
        keepAlive: data?.keepAlive,
      };
      onStateChange?.(connectedStatus);
      return connectedStatus;
    } catch (err) {
      clearTimeout(timeoutId);

      // If device went offline during the check
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        const offlineStatus: BackendStatus = {
          configured: false,
          model: 'unknown',
          message: 'No internet connection. Please check your network.',
          reachable: false,
          state: 'unavailable',
          lastCheckedAt: Date.now(),
        };
        onStateChange?.(offlineStatus);
        return offlineStatus;
      }

      const isAborted = err instanceof Error && err.name === 'AbortError';
      if (singleAttempt && isAborted) {
        const wakingStatus: BackendStatus = {
          configured: false,
          model: 'unknown',
          message: 'Backend is waking up...',
          reachable: false,
          state: 'waking',
          lastCheckedAt: Date.now(),
        };
        onStateChange?.(wakingStatus);
        return wakingStatus;
      }

      // If timeout or network failure, continue to next attempt if available
      if (attempt < maxAttempts) {
        continue;
      }
    }
  }

  // All retries exhausted
  const finalUnavailable: BackendStatus = {
    configured: false,
    model: 'unknown',
    message: 'Backend unavailable. Please try again.',
    reachable: false,
    state: 'unavailable',
    lastCheckedAt: Date.now(),
  };
  onStateChange?.(finalUnavailable);
  return finalUnavailable;
}

export type BatchProgressStatus = 'generating' | 'waking' | 'rate_limited' | 'retrying';

export interface GenerateVocabularyOptions {
  signal?: AbortSignal;
  onStatus?: (status: BatchProgressStatus) => void;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function combineAbortSignals(timeoutMs: number, externalSignal?: AbortSignal): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timeoutId);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

/**
 * Calls backend Groq proxy to generate word definition and quiz options.
 * Includes a 40-second timeout, error classification, and 3 retries with exponential backoff.
 */
export async function generateVocabularyFromAI(
  word: string,
  options?: GenerateVocabularyOptions
): Promise<WordQuizPayload> {
  const cleanWord = validateInputWord(word);
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new GenerationError(
      'NETWORK_FAILURE',
      'Offline: No internet connection. Please check your network.',
      cleanWord
    );
  }
  const base = getApiBaseUrl();

  const maxAttempts = 3;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (options?.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const timeoutMs = attempt === 1 ? REQUEST_TIMEOUT_MS : 30000;
    const { signal, cleanup } = combineAbortSignals(timeoutMs, options?.signal);

    try {
      const response = await fetch(`${base}/api/vocabulary/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ word: cleanWord }),
        signal,
      });
      cleanup();

      const rawText = await response.text();
      let data: Record<string, unknown> | null = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        throw new GenerationError('MALFORMED_JSON', 'Malformed JSON: AI returned unparseable text format.', cleanWord);
      }

      if (response.ok) {
        try {
          return validateAiQuizResponse(data);
        } catch (valErr) {
          throw new GenerationError(
            'MISSING_FIELDS',
            `Missing fields: ${valErr instanceof Error ? valErr.message : String(valErr)}`,
            cleanWord
          );
        }
      }

      if (response.status === 429) {
        if (attempt < maxAttempts) {
          options?.onStatus?.('rate_limited');
          await sleepWithAbort(2500 * attempt, options?.signal);
          continue;
        }
        throw new GenerationError('RATE_LIMIT', 'Rate limit (429): Groq API limit reached.', cleanWord);
      }

      if (response.status === 502 || response.status === 503 || response.status === 504) {
        if (attempt < maxAttempts) {
          options?.onStatus?.('waking');
          await sleepWithAbort(3000 * attempt, options?.signal);
          continue;
        }
        throw new GenerationError('SERVER_ERROR', `Server is still waking up (${response.status}). Please retry in a moment.`, cleanWord);
      }

      if (response.status >= 500) {
        if (attempt < maxAttempts) {
          options?.onStatus?.('retrying');
          await sleepWithAbort(1500 * attempt, options?.signal);
          continue;
        }
        throw new GenerationError('SERVER_ERROR', `Server error (${response.status}): Backend temporarily busy.`, cleanWord);
      }

      const message = String(data?.error || `Request failed with HTTP ${response.status}`);
      throw new GenerationError('MISSING_FIELDS', message, cleanWord);
    } catch (err) {
      cleanup();
      if (options?.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new GenerationError('NETWORK_FAILURE', 'Offline: No internet connection. Please check your network.', cleanWord);
      }
      lastError = err;

      // Don't retry if it's already a validated bad request / client error
      if (err instanceof GenerationError && err.type === 'MISSING_FIELDS') {
        throw err;
      }

      if (attempt < maxAttempts) {
        if (err && typeof err === 'object' && 'name' in err && err.name === 'AbortError') {
          options?.onStatus?.('waking');
        } else {
          options?.onStatus?.('retrying');
        }
        await sleepWithAbort(2000 * attempt, options?.signal);
      }
    }
  }

  const classified = classifyError(lastError, cleanWord);
  throw new GenerationError(classified.type, classified.reason, cleanWord);
}

/**
 * Generates vocabulary definitions for a small batch of up to 3 words.
 * Enforces a timeout, up to 3 retries with exponential backoff, cold-start waking handling,
 * cancellation support, and separate error classification.
 * If the batch endpoint returns 404 (e.g. older backend deployment), automatically falls back
 * to generating the 3 words individually.
 */
export async function generateVocabularyBatch(
  words: string[],
  options?: GenerateVocabularyOptions
): Promise<{ successful: WordQuizPayload[]; failed: BulkWordFailure[]; aborted?: boolean }> {
  if (!words || words.length === 0) {
    return { successful: [], failed: [] };
  }

  const targetWords = words.slice(0, 3); // Strictly up to 3 words

  if (options?.signal?.aborted) {
    return { successful: [], failed: [], aborted: true };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      successful: [],
      failed: targetWords.map((w) => ({
        word: w,
        type: 'NETWORK_FAILURE',
        reason: 'Offline: No internet connection. Please check your network.',
      })),
    };
  }

  const base = getApiBaseUrl();
  const maxAttempts = 3;
  let lastBatchFailure: BulkWordFailure | null = null;
  let shouldFallbackToSingle = false;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (options?.signal?.aborted) {
      return { successful: [], failed: [], aborted: true };
    }
    const timeoutMs = attempt === 1 ? REQUEST_TIMEOUT_MS : 25000;
    const { signal, cleanup } = combineAbortSignals(timeoutMs, options?.signal);

    try {
      const response = await fetch(`${base}/api/vocabulary/generate-batch`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ words: targetWords }),
        signal,
      });
      cleanup();

      // If the backend has not yet implemented or deployed the batch route, fallback to 1-by-1
      if (response.status === 404) {
        shouldFallbackToSingle = true;
        break;
      }

      const rawText = await response.text();
      let data: { items?: unknown[] } | null = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        throw new GenerationError('MALFORMED_JSON', 'Malformed JSON: AI returned unparseable text format.');
      }

      if (response.ok && data?.items && Array.isArray(data.items)) {
        const successful: WordQuizPayload[] = [];
        const failed: BulkWordFailure[] = [];

        for (const rawItem of data.items) {
          try {
            const valid = validateAiQuizResponse(rawItem);
            successful.push(valid);
          } catch (valErr) {
            const rawWord = typeof rawItem === 'object' && rawItem && 'word' in rawItem ? String((rawItem as Record<string, unknown>).word) : 'Unknown';
            failed.push({
              word: rawWord,
              type: 'MISSING_FIELDS',
              reason: `Missing response fields: ${valErr instanceof Error ? valErr.message : 'Incomplete definition'}`,
            });
          }
        }

        // Identify any word from targetWords that wasn't included in the output
        const returnedWordsLower = new Set(successful.map((s) => s.word.toLowerCase()));
        for (const w of targetWords) {
          if (!returnedWordsLower.has(w.toLowerCase()) && !failed.some((f) => f.word.toLowerCase() === w.toLowerCase())) {
            failed.push({
              word: w,
              type: 'MISSING_FIELDS',
              reason: 'Missing response fields: Word was omitted in AI response.',
            });
          }
        }

        return { successful, failed };
      }

      if (response.status === 429) {
        if (attempt < maxAttempts) {
          options?.onStatus?.('rate_limited');
          await sleepWithAbort(2500 * attempt, options?.signal);
          continue;
        }
        lastBatchFailure = {
          word: targetWords[0],
          type: 'RATE_LIMIT',
          reason: 'Rate limit (429): Groq API limit reached. Retry in a moment.',
        };
        break;
      }

      if (response.status === 502 || response.status === 503 || response.status === 504) {
        if (attempt < maxAttempts) {
          options?.onStatus?.('waking');
          await sleepWithAbort(3500 * attempt, options?.signal);
          continue;
        }
        lastBatchFailure = {
          word: targetWords[0],
          type: 'SERVER_ERROR',
          reason: `Server is waking up (${response.status}). Please retry in a moment.`,
        };
        break;
      }

      if (response.status >= 500) {
        if (attempt < maxAttempts) {
          options?.onStatus?.('retrying');
          await sleepWithAbort(1500 * attempt, options?.signal);
          continue;
        }
        lastBatchFailure = {
          word: targetWords[0],
          type: 'SERVER_ERROR',
          reason: `Server error (${response.status}): Backend temporarily busy.`,
        };
        break;
      }

      lastBatchFailure = {
        word: targetWords[0],
        type: 'MISSING_FIELDS',
        reason: `Batch request failed with HTTP ${response.status}`,
      };
      break;
    } catch (err) {
      cleanup();
      if (options?.signal?.aborted) {
        return { successful: [], failed: [], aborted: true };
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return {
          successful: [],
          failed: targetWords.map((w) => ({
            word: w,
            type: 'NETWORK_FAILURE',
            reason: 'Offline: No internet connection. Please check your network.',
          })),
        };
      }
      lastBatchFailure = classifyError(err, targetWords[0]);
      if (attempt < maxAttempts) {
        if (err && typeof err === 'object' && 'name' in err && err.name === 'AbortError') {
          options?.onStatus?.('waking');
        } else {
          options?.onStatus?.('retrying');
        }
        try {
          await sleepWithAbort(2000 * attempt, options?.signal);
        } catch {
          return { successful: [], failed: [], aborted: true };
        }
      }
    }
  }

  // If offline or rate-limited or 5xx/waking exhausted on batch endpoint, fail fast cleanly rather than multiplying timeouts 3x more!
  if (!shouldFallbackToSingle && lastBatchFailure) {
    return {
      successful: [],
      failed: targetWords.map((w) => ({
        word: w,
        type: lastBatchFailure!.type,
        reason: lastBatchFailure!.reason,
      })),
    };
  }

  // Fallback (when /generate-batch returned 404): Process the 3 words individually with sequential safety
  const successful: WordQuizPayload[] = [];
  const failed: BulkWordFailure[] = [];

  for (const word of targetWords) {
    if (options?.signal?.aborted) {
      return { successful, failed, aborted: true };
    }
    try {
      const generated = await generateVocabularyFromAI(word, options);
      successful.push(generated);
    } catch (singleErr) {
      if (options?.signal?.aborted) {
        return { successful, failed, aborted: true };
      }
      failed.push(classifyError(singleErr, word));
    }
  }

  return { successful, failed };
}

/**
 * Calls backend Groq proxy to refresh an existing word's definition and example sentence
 * with alternative wording.
 */
export async function refreshVocabularyFromAI(
  word: string,
  currentMeaning?: string,
  currentExample?: string
): Promise<WordQuizPayload> {
  const cleanWord = validateInputWord(word);
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('No internet connection. Please check your network.');
  }
  const base = getApiBaseUrl();

  let response: Response;
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    response = await fetch(`${base}/api/vocabulary/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        word: cleanWord,
        currentMeaning,
        currentExample,
        isRefresh: true,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    // Fallback to /api/vocabulary/generate with isRefresh flag if /api/vocabulary/refresh is not available
    if (response.status === 404) {
      const fallbackCtrl = new AbortController();
      const fallbackTimeout = setTimeout(() => fallbackCtrl.abort(), REQUEST_TIMEOUT_MS);
      response = await fetch(`${base}/api/vocabulary/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          word: cleanWord,
          currentMeaning,
          currentExample,
          isRefresh: true,
        }),
        signal: fallbackCtrl.signal,
      });
      clearTimeout(fallbackTimeout);
    }
  } catch (err) {
    if (isNetworkOrOfflineError(err)) {
      throw new Error('No internet connection. Please check your network.');
    }
    throw new Error('No internet connection. Please check your network.');
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    if (response.status === 503) {
      throw new Error(
        'Groq AI key is not configured on the Render backend server. Please set GROQ_API_KEY in Render dashboard environment variables.'
      );
    }
    if (response.status === 401) {
      throw new Error(
        'Invalid Groq API key configured on the backend server. Please check GROQ_API_KEY in Render dashboard.'
      );
    }
    if (response.status === 429) {
      throw new Error(
        'Groq AI rate limit reached. Please wait a few moments and click Retry.'
      );
    }
    const message = data?.error || `Request failed with HTTP ${response.status}`;
    const details = data?.details ? ` (${data.details})` : '';
    throw new Error(`${message}${details}`);
  }

  return validateAiQuizResponse(data);
}

/**
 * Calls backend Groq proxy to generate intelligent, balanced distractors for a quiz question.
 * Returns null if backend is unreachable or unconfigured (caller falls back to smart local engine).
 */
export async function generateQuizDistractorsFromAI(
  word: string,
  meaning: string
): Promise<{ options: [string, string, string, string]; correctIndex: number } | null> {
  const base = getApiBaseUrl();
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    const res = await fetch(`${base}/api/quiz/generate-distractors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ word: word.trim(), meaning: meaning.trim() }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!res.ok) return null;
    const data = await res.json();
    if (
      data &&
      Array.isArray(data.options) &&
      data.options.length === 4 &&
      Number.isInteger(data.correctIndex) &&
      data.correctIndex >= 0 &&
      data.correctIndex <= 3
    ) {
      return {
        options: data.options.map((o: unknown) => String(o).trim()) as [string, string, string, string],
        correctIndex: data.correctIndex,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Checks remaining story generation cooldown from the backend in seconds.
 */
export async function checkStoryCooldown(): Promise<number> {
  try {
    const base = getApiBaseUrl();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(`${base}/api/story/cooldown`, { signal: controller.signal });
    clearTimeout(timeout);
    if (!res.ok) return 0;
    const data = await res.json();
    return typeof data.cooldownSeconds === 'number' ? data.cooldownSeconds : 0;
  } catch {
    return 0;
  }
}

export interface ValidationRecord {
  word: string;
  status: 'used' | 'missing';
  sentence?: string | null;
  expectedMeaning?: string;
}

export interface StoryGenerationResult {
  title: string;
  story: string;
  wordsUsed: { word: string; meaning: string; hindiMeaning?: string }[];
  wordsUsedCount: number;
  totalWords: number;
  validationSummary?: {
    totalChecked: number;
    successfullyUsed: number;
    missing: string[];
    records: ValidationRecord[];
  } | null;
}

/**
 * Calls backend Groq proxy with real-time SSE progress streaming.
 * Multi-stage generation supports 5 to 150+ vocabulary words without context or token overflow.
 */
export async function generateStoryFromAIStream(
  words: { word: string; meaning: string; hindiMeaning?: string }[],
  onProgress: (percent: number, status: string) => void
): Promise<StoryGenerationResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('No internet connection. Please check your network.');
  }
  if (!words || words.length === 0) {
    throw new Error('No vocabulary words to generate a story from.');
  }

  const base = getApiBaseUrl();
  const controller = new AbortController();
  // Allow up to 3 minutes for large 100+ word stories
  const timeoutId = setTimeout(() => controller.abort(), 180000);

  try {
    onProgress(3, 'Connecting to story engine...');

    const response = await fetch(`${base}/api/story/generate-stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ words }),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      const errData = await response.json().catch(() => null);
      if (response.status === 429) {
        throw new Error(errData?.error || 'Cooldown active: Please wait before generating another story.');
      }
      throw new Error(errData?.error || `Story generation failed with HTTP ${response.status}`);
    }

    if (!response.body) {
      throw new Error('No stream response from server. Falling back...');
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalResult: StoryGenerationResult | null = null;
    let streamError: string | null = null;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data: ')) continue;
        const jsonStr = trimmed.slice(6).trim();
        if (!jsonStr) continue;

        try {
          const event = JSON.parse(jsonStr);
          if (event.type === 'progress') {
            if (typeof event.percent === 'number' && typeof event.status === 'string') {
              onProgress(Math.min(99, Math.max(0, event.percent)), event.status);
            }
          } else if (event.type === 'complete') {
            finalResult = {
              title: event.title || 'Vocabulary Adventure',
              story: event.story || '',
              wordsUsed: Array.isArray(event.wordsUsed) ? event.wordsUsed : words,
              wordsUsedCount: typeof event.wordsUsedCount === 'number' ? event.wordsUsedCount : words.length,
              totalWords: typeof event.totalWords === 'number' ? event.totalWords : words.length,
              validationSummary: event.validationSummary ?? null,
            };
          } else if (event.type === 'error') {
            streamError = event.message || 'Error occurred during story generation.';
          }
        } catch {
          // Ignore invalid parse chunks
        }
      }
    }

    if (streamError) {
      throw new Error(streamError);
    }

    if (!finalResult || !finalResult.story) {
      throw new Error('Server completed generation without producing a story.');
    }

    return finalResult;
  } catch (err) {
    clearTimeout(timeoutId);
    if (isNetworkOrOfflineError(err)) {
      throw new Error('No internet connection. Please check your network.');
    }
    throw err;
  }
}

/**
 * Calls the backend Groq proxy to generate a connected story using all saved vocabulary words.
 * Returns { title, story, wordsUsed, wordsUsedCount, totalWords, validationSummary }.
 */
export async function generateStoryFromAI(
  words: { word: string; meaning: string; hindiMeaning?: string }[]
): Promise<StoryGenerationResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('No internet connection. Please check your network.');
  }
  if (!words || words.length === 0) {
    throw new Error('No vocabulary words to generate a story from.');
  }

  const base = getApiBaseUrl();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 90000);

  let response: Response;
  try {
    response = await fetch(`${base}/api/story/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ words }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
  } catch (err) {
    clearTimeout(timeoutId);
    if (isNetworkOrOfflineError(err)) {
      throw new Error('No internet connection. Please check your network.');
    }
    throw new Error('No internet connection. Please check your network.');
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    if (response.status === 429) {
      throw new Error(data?.error || 'AI rate limit reached. Please wait a moment and try again.');
    }
    const message = data?.error || `Story generation failed with HTTP ${response.status}`;
    throw new Error(message);
  }

  if (!data || typeof data.title !== 'string' || typeof data.story !== 'string') {
    throw new Error('AI returned an unexpected response. Please try again.');
  }

  return {
    title: data.title,
    story: data.story,
    wordsUsed: Array.isArray(data.wordsUsed) ? data.wordsUsed : words,
    wordsUsedCount: typeof data.wordsUsedCount === 'number' ? data.wordsUsedCount : (data.wordsUsed?.length || words.length),
    totalWords: typeof data.totalWords === 'number' ? data.totalWords : words.length,
    validationSummary: data.validationSummary ?? null,
  };
}
