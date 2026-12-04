import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import 'fake-indexeddb/auto';

// Ensure localStorage mock is available in node test environment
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
  MAX_BULK_WORDS,
  getSavedAddWordEntryMode,
  saveAddWordEntryMode,
  isNonEnglishOrInvalidWord,
  parseBulkWordsInput,
} from '../src/services/bulkAdd';
import {
  generateVocabularyBatch,
  BatchProgressStatus,
} from '../src/services/api';
import {
  saveWord,
  getAllWords,
  createSection,
  addWordsToSection,
  getWordsForSection,
  getSectionWordCounts,
  setReminderSelectedSectionIds,
  getReminderWordPool,
  closeDB,
  ALL_WORDS_SECTION_ID,
} from '../src/db/indexedDb';

const SAMPLE_PAYLOAD = (word: string) => ({
  word,
  meaning: `Clear meaning of **${word}**`,
  example: `An example using **${word}** in daily life.`,
  hindiMeaning: `${word} का स्पष्ट अर्थ`,
  hindiExample: `${word} का उदाहरण वाक्य`,
  options: [
    `Correct meaning of ${word}`,
    'Wrong option one',
    'Wrong option two',
    'Wrong option three',
  ] as [string, string, string, string],
  correctIndex: 0,
});

async function resetIndexedDb() {
  await closeDB();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase('MyVocabularyDB');
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

describe('Bulk Add parsing, limits, persistence & validation', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('defaults entry mode to ai and persists ai/manual/bulk', () => {
    expect(getSavedAddWordEntryMode()).toBe('ai');
    saveAddWordEntryMode('bulk');
    expect(getSavedAddWordEntryMode()).toBe('bulk');
    saveAddWordEntryMode('manual');
    expect(getSavedAddWordEntryMode()).toBe('manual');
  });

  it('parses single word cleanly (allows 1 word)', () => {
    const parsed = parseBulkWordsInput('  serene  ');
    expect(parsed.words).toEqual(['serene']);
    expect(parsed.duplicateCount).toBe(0);
    expect(parsed.invalidTokens).toEqual([]);
    expect(parsed.exceedsLimit).toBe(false);
  });

  it('supports lines and commas, ignores blank lines, trims spaces, and dedups case-insensitively', () => {
    const raw = `
      Serene,
        serene
      
      Lucid,   LUCID,  Candid  
      ephemeral
      
    `;
    const parsed = parseBulkWordsInput(raw);
    expect(parsed.words).toEqual(['Serene', 'Lucid', 'Candid', 'ephemeral']);
    expect(parsed.duplicateCount).toBe(2);
    expect(parsed.invalidTokens).toEqual([]);
    expect(parsed.exceedsLimit).toBe(false);
  });

  it('allows exactly 100 words and flags 101+ words cleanly', () => {
    const hundred = Array.from({ length: MAX_BULK_WORDS }, (_, i) => `word${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`);
    const parsed100 = parseBulkWordsInput(hundred.join('\n'));
    expect(parsed100.words.length).toBe(100);
    expect(parsed100.exceedsLimit).toBe(false);

    const hundredOne = [...hundred, 'extraWord'];
    const parsed101 = parseBulkWordsInput(hundredOne.join('\n'));
    expect(parsed101.words.length).toBe(101);
    expect(parsed101.exceedsLimit).toBe(true);
  });

  it('flags non-English (Hindi/Devanagari) and punctuation-only tokens cleanly while keeping valid hyphenated/apostrophe words', () => {
    expect(isNonEnglishOrInvalidWord('नमस्ते')).toBe(true);
    expect(isNonEnglishOrInvalidWord('---')).toBe(true);
    expect(isNonEnglishOrInvalidWord('a')).toBe(true);
    expect(isNonEnglishOrInvalidWord('1234')).toBe(true);
    expect(isNonEnglishOrInvalidWord('well-known')).toBe(false);
    expect(isNonEnglishOrInvalidWord('don’t')).toBe(false);

    const parsed = parseBulkWordsInput('Serene\nनमस्ते\n!!!\nwell-known\nCandid');
    expect(parsed.words).toEqual(['Serene', 'well-known', 'Candid']);
    expect(parsed.invalidTokens).toEqual(['नमस्ते', '!!!']);
  });
});

describe('Bulk batch API behavior (offline, abort/stop, waking, rate-limit, retry)', () => {
  const originalFetch = globalThis.fetch;
  const originalNavigator = globalThis.navigator;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, 'navigator', {
      value: originalNavigator,
      configurable: true,
    });
    vi.restoreAllMocks();
  });

  it('fails fast with NETWORK_FAILURE when navigator.onLine is false', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: { ...originalNavigator, onLine: false },
      configurable: true,
    });
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const result = await generateVocabularyBatch(['serene', 'lucid']);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.successful).toEqual([]);
    expect(result.failed).toHaveLength(2);
    expect(result.failed[0].type).toBe('NETWORK_FAILURE');
    expect(result.failed[0].reason.toLowerCase()).toContain('offline');
  });

  it('stops cleanly when AbortSignal is aborted', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: { ...originalNavigator, onLine: true },
      configurable: true,
    });
    const controller = new AbortController();
    controller.abort();

    const result = await generateVocabularyBatch(['serene', 'lucid'], {
      signal: controller.signal,
    });
    expect(result.aborted).toBe(true);
    expect(result.successful).toEqual([]);
  });

  it('emits waking status on 503 cold start then succeeds on retry', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: { ...originalNavigator, onLine: true },
      configurable: true,
    });

    const statuses: BatchProgressStatus[] = [];
    let callCount = 0;
    globalThis.fetch = vi.fn(async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(JSON.stringify({ error: 'Booting' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({ items: [SAMPLE_PAYLOAD('serene'), SAMPLE_PAYLOAD('lucid')] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const result = await generateVocabularyBatch(['serene', 'lucid'], {
      onStatus: (s) => statuses.push(s),
    });

    expect(callCount).toBe(2);
    expect(statuses).toContain('waking');
    expect(result.successful.map((w) => w.word)).toEqual(['serene', 'lucid']);
    expect(result.failed).toEqual([]);
  });

  it('emits rate_limited status on HTTP 429 then succeeds on retry', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: { ...originalNavigator, onLine: true },
      configurable: true,
    });

    const statuses: BatchProgressStatus[] = [];
    let callCount = 0;
    globalThis.fetch = vi.fn(async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(JSON.stringify({ error: 'Rate limited' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ items: [SAMPLE_PAYLOAD('candid')] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const result = await generateVocabularyBatch(['candid'], {
      onStatus: (s) => statuses.push(s),
    });

    expect(statuses).toContain('rate_limited');
    expect(result.successful).toHaveLength(1);
    expect(result.successful[0].word).toBe('candid');
  });
});

describe('IndexedDB section validation, attaching existing words & reminder pool sync', () => {
  beforeEach(async () => {
    localStorage.clear();
    await resetIndexedDb();
  });

  it('enforces createSection rules (non-empty, <=30 chars, no All Words, case-insensitive unique)', async () => {
    await expect(createSection('   ')).rejects.toThrow();
    await expect(createSection('All Words')).rejects.toThrow();
    await expect(createSection('A'.repeat(31))).rejects.toThrow();

    const travel = await createSection('  Travel  ');
    expect(travel.name).toBe('Travel');
    await expect(createSection('travel')).rejects.toThrow();
  });

  it('attaches both existing and newly saved words to chosen custom sections without duplicating All Words and updates reminder pool', async () => {
    const existing = await saveWord(SAMPLE_PAYLOAD('serene'));
    const travel = await createSection('Travel');
    const exam = await createSection('IELTS');

    const newlySaved = await saveWord(SAMPLE_PAYLOAD('lucid'));
    await addWordsToSection([existing.id, newlySaved.id], travel.id);
    await addWordsToSection([newlySaved.id], exam.id);

    const allWords = await getAllWords();
    expect(allWords.map((w) => w.word).sort()).toEqual(['lucid', 'serene']);

    const counts = await getSectionWordCounts();
    expect(counts[ALL_WORDS_SECTION_ID]).toBe(2);
    expect(counts[travel.id]).toBe(2);
    expect(counts[exam.id]).toBe(1);

    const travelWords = await getWordsForSection(travel.id);
    expect(travelWords.map((w) => w.word).sort()).toEqual(['lucid', 'serene']);

    await setReminderSelectedSectionIds([travel.id]);
    const pool = await getReminderWordPool();
    expect(pool.map((w) => w.word).sort()).toEqual(['lucid', 'serene']);
  });
});
