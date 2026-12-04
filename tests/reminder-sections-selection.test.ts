import { describe, it, expect, beforeEach, afterEach } from 'vitest';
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
  saveWord,
  createSection,
  deleteSection,
  mergeSections,
  addWordsToSection,
  getAllSections,
  getAllWords,
  getWordSectionMapping,
  getReminderSelectedSectionIds,
  setReminderSelectedSectionIds,
  getReminderWordPool,
  closeDB,
  ALL_WORDS_SECTION_ID,
} from '../src/db/indexedDb';
import {
  hasSavedReminderSectionChoice,
  sanitizeReminderSectionIds,
  computeReminderUnionWords,
  formatReminderSectionsSummary,
  formatReminderSectionsSummaryWithCount,
} from '../src/services/reminderSelection';
import { setRemindersActive, isRemindersActive } from '../src/services/notifications';
import type { WordQuizPayload } from '../src/types';

const makePayload = (word: string): WordQuizPayload => ({
  word,
  meaning: `Meaning of ${word}`,
  example: `Example using ${word}.`,
  hindiMeaning: `${word} का अर्थ`,
  hindiExample: `${word} का उदाहरण`,
  options: [`Meaning of ${word}`, 'Distractor 1', 'Distractor 2', 'Distractor 3'],
  correctIndex: 0,
});

async function resetDb() {
  await closeDB();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase('MyVocabularyDB');
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
  localStorage.clear();
}

describe('Reminder section selection, union pool, and fallback rules', () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterEach(async () => {
    await resetDb();
  });

  it('defaults to All Words when no choice was saved yet and detects explicit saves', () => {
    expect(hasSavedReminderSectionChoice()).toBe(false);
    expect(getReminderSelectedSectionIds()).toEqual([ALL_WORDS_SECTION_ID]);

    setReminderSelectedSectionIds(['sec_exam']);
    expect(hasSavedReminderSectionChoice()).toBe(true);
    expect(getReminderSelectedSectionIds()).toEqual(['sec_exam']);
  });

  it('computes deduplicated union across overlapping sections and returns empty array for empty section', async () => {
    const w1 = await saveWord(makePayload('Serene'));
    const w2 = await saveWord(makePayload('Lucid'));
    const w3 = await saveWord(makePayload('Candid'));

    const secA = await createSection('Exam words');
    const secB = await createSection('Office words');
    const secEmpty = await createSection('Empty Section');

    // w2 belongs to BOTH Exam words and Office words
    await addWordsToSection([w1.id, w2.id], secA.id);
    await addWordsToSection([w2.id, w3.id], secB.id);

    const allWords = await getAllWords();
    const mapping = await getWordSectionMapping();

    const poolA = computeReminderUnionWords(allWords, [secA.id], mapping);
    expect(poolA.map((w) => w.word).sort()).toEqual(['Lucid', 'Serene']);

    const poolAB = computeReminderUnionWords(allWords, [secA.id, secB.id], mapping);
    expect(poolAB).toHaveLength(3);
    expect(poolAB.map((w) => w.word).sort()).toEqual(['Candid', 'Lucid', 'Serene']);

    const poolEmpty = computeReminderUnionWords(allWords, [secEmpty.id], mapping);
    expect(poolEmpty).toEqual([]);

    const poolNone = computeReminderUnionWords(allWords, [], mapping);
    expect(poolNone).toEqual([]);
  });

  it('formats concise summaries for All Words, 1, 2, and 3+ custom sections', async () => {
    const sec1 = await createSection('Exam words');
    const sec2 = await createSection('Office words');
    const sec3 = await createSection('Travel words');
    const sections = await getAllSections();

    expect(formatReminderSectionsSummary([ALL_WORDS_SECTION_ID], sections)).toBe('All Words');
    expect(formatReminderSectionsSummary([sec1.id], sections)).toBe('Exam words');
    expect(formatReminderSectionsSummary([sec1.id, sec2.id], sections)).toBe(
      'Exam words, Office words'
    );
    expect(formatReminderSectionsSummary([sec1.id, sec2.id, sec3.id], sections)).toBe(
      'Exam words, Office words + 1 more'
    );
    expect(formatReminderSectionsSummaryWithCount([sec1.id], sections, 1)).toBe(
      'Exam words (1 word)'
    );
    expect(formatReminderSectionsSummaryWithCount([sec1.id, sec2.id], sections, 12)).toBe(
      'Exam words, Office words (12 words)'
    );
  });

  it('sanitizes deleted section IDs and falls back to All Words on delete or merge', async () => {
    const w1 = await saveWord(makePayload('Ephemeral'));
    const w2 = await saveWord(makePayload('Eloquent'));
    const secA = await createSection('Section A');
    const secB = await createSection('Section B');
    await addWordsToSection([w1.id], secA.id);
    await addWordsToSection([w2.id], secB.id);

    setReminderSelectedSectionIds([secA.id]);
    expect(getReminderSelectedSectionIds()).toEqual([secA.id]);

    // Merge Section A into Section B with deleteSource = true -> updates reminder selection to Section B
    await mergeSections(secA.id, secB.id, true);
    expect(getReminderSelectedSectionIds()).toEqual([secB.id]);

    // Deleting remaining selected Section B falls back to All Words
    await deleteSection(secB.id);
    expect(getReminderSelectedSectionIds()).toEqual([ALL_WORDS_SECTION_ID]);
    const fallbackPool = await getReminderWordPool();
    expect(fallbackPool).toHaveLength(2);

    const remainingSections = await getAllSections();
    expect(sanitizeReminderSectionIds(['nonexistent_sec'], remainingSections)).toEqual([
      ALL_WORDS_SECTION_ID,
    ]);
  });

  it('does not clear the saved reminder section selection when stopping reminders', async () => {
    const secA = await createSection('Selected');
    setReminderSelectedSectionIds([secA.id]);
    setRemindersActive(true);
    expect(isRemindersActive()).toBe(true);

    setRemindersActive(false);
    expect(isRemindersActive()).toBe(false);
    expect(getReminderSelectedSectionIds()).toEqual([secA.id]);
  });
});
