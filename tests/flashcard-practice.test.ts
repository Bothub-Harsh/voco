import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import {
  MIN_MCQ_WORDS,
  computeFlashcardSummary,
  createFlashcardQueue,
  getSavedPracticeMode,
  getSavedPracticeShuffle,
  reconcileFlashcardWords,
  resolveInitialPickerMode,
  savePracticeMode,
  savePracticeShuffle,
  stripMarkdownAsterisks,
  type FlashcardRating,
} from '../src/services/flashcardSession';
import { FormattedMeaning } from '../src/components/FormattedMeaning';
import type { VocabularyWord } from '../src/types';

function makeWord(i: number, overrides: Partial<VocabularyWord> = {}): VocabularyWord {
  return {
    id: `w-${i}`,
    word: `Word${i}`,
    wordLower: `word${i}`,
    meaning: `A **clear** meaning of Word${i} with extra detail`,
    example: `She used Word${i} in daily conversation.`,
    hindiMeaning: `अर्थ ${i} **महत्वपूर्ण**`,
    options: [`A clear meaning of Word${i}`, 'Distractor 1', 'Distractor 2', 'Distractor 3'],
    correctIndex: 0,
    dateAdded: 1700000000000 + i,
    ...overrides,
  };
}

describe('Flashcard Practice Mode & Session Helpers', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    globalThis.localStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, val);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => store.clear(),
      get length() {
        return store.size;
      },
      key: () => null,
    } as Storage;
  });

  it('persists last used practice mode and defaults to quiz cleanly', () => {
    expect(getSavedPracticeMode()).toBe('quiz');
    savePracticeMode('flashcards');
    expect(getSavedPracticeMode()).toBe('flashcards');
    savePracticeMode('quiz');
    expect(getSavedPracticeMode()).toBe('quiz');
  });

  it('defaults Shuffle words toggle to true (ON) and persists false/true', () => {
    expect(getSavedPracticeShuffle()).toBe(true);
    savePracticeShuffle(false);
    expect(getSavedPracticeShuffle()).toBe(false);
    savePracticeShuffle(true);
    expect(getSavedPracticeShuffle()).toBe(true);
  });

  it('disables Quiz when fewer than 4 words and forces Flashcards initial pick', () => {
    savePracticeMode('quiz');
    expect(MIN_MCQ_WORDS).toBe(4);
    expect(resolveInitialPickerMode(0, 'quiz')).toBe('flashcards');
    expect(resolveInitialPickerMode(1, 'quiz')).toBe('flashcards');
    expect(resolveInitialPickerMode(3, 'quiz')).toBe('flashcards');
    expect(resolveInitialPickerMode(4, 'quiz')).toBe('quiz');
    expect(resolveInitialPickerMode(98, 'flashcards')).toBe('flashcards');
  });

  it('creates unique queue with no repeats within a pass (ordered or shuffled) up to 229+ words', () => {
    const bigList = Array.from({ length: 229 }, (_, i) => makeWord(i + 1));
    const withDupes = [...bigList, bigList[0], bigList[50]];

    const ordered = createFlashcardQueue(withDupes, false);
    expect(ordered).toHaveLength(229);
    expect(ordered[0].id).toBe('w-1');
    expect(ordered[228].id).toBe('w-229');

    const shuffled = createFlashcardQueue(withDupes, true);
    expect(shuffled).toHaveLength(229);
    expect(new Set(shuffled.map((w) => w.id)).size).toBe(229);
  });

  it('computes accurate session-only summary totals (Got it / Still learning / Skipped) without double counting', () => {
    const words = [makeWord(1), makeWord(2), makeWord(3), makeWord(4)];
    const ratings: Record<string, FlashcardRating | undefined> = {
      'w-1': 'got_it',
      'w-2': 'still_learning',
      'w-3': 'skipped',
      // w-4 left unrated (defaults to skipped)
    };
    const summary = computeFlashcardSummary(words, ratings);
    expect(summary.total).toBe(4);
    expect(summary.gotItCount).toBe(1);
    expect(summary.stillLearningCount).toBe(1);
    expect(summary.skippedCount).toBe(2);
    expect(summary.stillLearningWords.map((w) => w.id)).toEqual(['w-2']);

    // Changing rating via Back updates existing slot cleanly (no double count)
    ratings['w-2'] = 'got_it';
    const updated = computeFlashcardSummary(words, ratings);
    expect(updated.gotItCount).toBe(2);
    expect(updated.stillLearningCount).toBe(0);
    expect(updated.skippedCount).toBe(2);
  });

  it('reconciles live word edits and deletes in an open flashcard pass without crashing', () => {
    const initial = [makeWord(1), makeWord(2), makeWord(3)];
    const latestFromDb = [
      makeWord(1, { meaning: 'Edited meaning here' }),
      // w-2 deleted in another tab
      makeWord(3),
    ];
    const reconciled = reconcileFlashcardWords(initial, latestFromDb);
    expect(reconciled).toHaveLength(2);
    expect(reconciled[0].meaning).toBe('Edited meaning here');
    expect(reconciled[1].id).toBe('w-3');
  });

  it('renders bold keywords cleanly and strips stray single or double asterisks', () => {
    expect(stripMarkdownAsterisks('**Serene**')).toBe('Serene');
    expect(stripMarkdownAsterisks('*Calm*')).toBe('Calm');

    const fmFn =
      typeof FormattedMeaning === 'function'
        ? FormattedMeaning
        : (FormattedMeaning as unknown as { type: (p: React.ComponentProps<typeof FormattedMeaning>) => React.ReactNode }).type;
    const el = fmFn({
      text: 'Shows *quiet* and **gentle** Serene care *today.',
      targetWord: 'Serene',
    }) as React.ReactElement;
    const flatText = JSON.stringify(el);
    expect(flatText).not.toContain('*');
    expect(flatText).toContain('gentle');
    expect(flatText).toContain('Serene');
  });
});
