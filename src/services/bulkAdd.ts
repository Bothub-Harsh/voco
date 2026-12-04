export const MAX_BULK_WORDS = 100;
export const ADD_WORD_ENTRY_MODE_KEY = 'voco_add_word_entry_mode_v1';

export type AddWordEntryMode = 'ai' | 'manual' | 'bulk';

export interface BulkParsedInput {
  words: string[];
  totalNonEmptyTokens: number;
  duplicateCount: number;
  invalidTokens: string[];
  exceedsLimit: boolean;
}

/**
 * Reads the persisted entry mode for the Add Words screen, falling back to 'ai'.
 */
export function getSavedAddWordEntryMode(): AddWordEntryMode {
  try {
    const raw = localStorage.getItem(ADD_WORD_ENTRY_MODE_KEY);
    if (raw === 'ai' || raw === 'manual' || raw === 'bulk') {
      return raw;
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }
  return 'ai';
}

/**
 * Persists the active Add Words entry mode locally.
 */
export function saveAddWordEntryMode(mode: AddWordEntryMode): void {
  try {
    localStorage.setItem(ADD_WORD_ENTRY_MODE_KEY, mode);
  } catch {
    // Ignore storage access errors in restricted environments
  }
}

/**
 * Normalizes typography such as smart apostrophes before validating an English token.
 */
function normalizeToken(raw: string): string {
  return raw
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2013\u2014]/g, '-')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Returns true if the token is empty, too short/long, punctuation-only, or contains non-English characters.
 */
export function isNonEnglishOrInvalidWord(rawToken: string): boolean {
  const token = normalizeToken(rawToken);
  if (token.length < 2 || token.length > 50) {
    return true;
  }
  // Allow ASCII English letters plus internal spaces, hyphens, and apostrophes
  if (/[^a-zA-Z\s'-]/.test(token)) {
    return true;
  }
  // Must contain at least two English letters (rejects "---", "a-", "'s", punctuation-only)
  const letterCount = (token.match(/[a-zA-Z]/g) || []).length;
  if (letterCount < 2) {
    return true;
  }
  // Word must start and end with an English letter
  if (!/^[a-zA-Z].*[a-zA-Z]$/.test(token)) {
    return true;
  }
  return false;
}

/**
 * Parses multi-line or comma-separated bulk word input, trims whitespace,
 * ignores blank lines, deduplicates case-insensitively, and flags invalid/non-English tokens.
 */
export function parseBulkWordsInput(rawText: string): BulkParsedInput {
  const rawTokens = rawText.split(/[\r\n,]+/);
  const words: string[] = [];
  const seenLower = new Set<string>();
  const invalidTokens: string[] = [];
  const seenInvalidLower = new Set<string>();
  let duplicateCount = 0;
  let totalNonEmptyTokens = 0;

  for (const part of rawTokens) {
    const token = normalizeToken(part);
    if (!token) {
      continue;
    }
    totalNonEmptyTokens += 1;

    if (isNonEnglishOrInvalidWord(token)) {
      const lowerInvalid = token.toLowerCase();
      if (!seenInvalidLower.has(lowerInvalid)) {
        seenInvalidLower.add(lowerInvalid);
        invalidTokens.push(token);
      }
      continue;
    }

    const lower = token.toLowerCase();
    if (seenLower.has(lower)) {
      duplicateCount += 1;
      continue;
    }
    seenLower.add(lower);
    words.push(token);
  }

  return {
    words,
    totalNonEmptyTokens,
    duplicateCount,
    invalidTokens,
    exceedsLimit: words.length > MAX_BULK_WORDS,
  };
}
