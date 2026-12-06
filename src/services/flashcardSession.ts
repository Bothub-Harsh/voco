import type { VocabularyWord } from '../types';
import { shuffleArray } from './quizGenerator';

export type PracticeMode = 'quiz' | 'flashcards';
export type FlashcardRating = 'got_it' | 'still_learning' | 'skipped';

export const MIN_MCQ_WORDS = 4;

const LAST_MODE_STORAGE_KEY = 'voco_last_practice_mode';
const SHUFFLE_STORAGE_KEY = 'voco_practice_shuffle_words';

/**
 * Safely reads the last chosen practice mode ('quiz' | 'flashcards').
 */
export function getSavedPracticeMode(): PracticeMode {
  try {
    const raw = localStorage.getItem(LAST_MODE_STORAGE_KEY);
    if (raw === 'flashcards' || raw === 'quiz') {
      return raw;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'quiz';
}

/**
 * Persists the last chosen practice mode locally.
 */
export function savePracticeMode(mode: PracticeMode): void {
  try {
    localStorage.setItem(LAST_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage access errors
  }
}

/**
 * Safely reads the "Shuffle words" toggle preference (default ON / true).
 */
export function getSavedPracticeShuffle(): boolean {
  try {
    const raw = localStorage.getItem(SHUFFLE_STORAGE_KEY);
    if (raw === 'false') return false;
    if (raw === 'true') return true;
  } catch {
    // Ignore storage access errors
  }
  return true;
}

/**
 * Persists the "Shuffle words" toggle preference locally.
 */
export function savePracticeShuffle(shuffle: boolean): void {
  try {
    localStorage.setItem(SHUFFLE_STORAGE_KEY, shuffle ? 'true' : 'false');
  } catch {
    // Ignore storage access errors
  }
}

/**
 * Resolves the initial pre-selected mode when opening the mode picker
 * for a section of `wordCount` words. Disables Quiz cleanly if `< MIN_MCQ_WORDS`.
 */
export function resolveInitialPickerMode(
  wordCount: number,
  savedMode: PracticeMode = getSavedPracticeMode()
): PracticeMode {
  if (wordCount < MIN_MCQ_WORDS) {
    return 'flashcards';
  }
  return savedMode;
}

/**
 * Creates a de-duplicated ordered or shuffled pass queue of words.
 * Guarantees no word repeats within a pass.
 */
export function createFlashcardQueue(
  words: VocabularyWord[],
  shuffle: boolean
): VocabularyWord[] {
  const seen = new Set<string>();
  const unique: VocabularyWord[] = [];
  for (const w of words) {
    if (!w || !w.id || seen.has(w.id)) continue;
    seen.add(w.id);
    unique.push(w);
  }
  return shuffle ? shuffleArray(unique) : unique;
}

export interface FlashcardSummary {
  total: number;
  gotItCount: number;
  stillLearningCount: number;
  skippedCount: number;
  gotItWords: VocabularyWord[];
  stillLearningWords: VocabularyWord[];
  skippedWords: VocabularyWord[];
}

/**
 * Computes session-only summary totals from unique cards and their rating map.
 * Unrated cards default to 'skipped'.
 */
export function computeFlashcardSummary(
  sessionWords: VocabularyWord[],
  ratings: Record<string, FlashcardRating | undefined>
): FlashcardSummary {
  const gotItWords: VocabularyWord[] = [];
  const stillLearningWords: VocabularyWord[] = [];
  const skippedWords: VocabularyWord[] = [];

  for (const word of sessionWords) {
    const rating = ratings[word.id];
    if (rating === 'got_it') {
      gotItWords.push(word);
    } else if (rating === 'still_learning') {
      stillLearningWords.push(word);
    } else {
      skippedWords.push(word);
    }
  }

  return {
    total: sessionWords.length,
    gotItCount: gotItWords.length,
    stillLearningCount: stillLearningWords.length,
    skippedCount: skippedWords.length,
    gotItWords,
    stillLearningWords,
    skippedWords,
  };
}

/**
 * Reconciles an open session's queue against the latest saved words array
 * when a word is edited or deleted in another tab/panel while practicing.
 */
export function reconcileFlashcardWords(
  sessionWords: VocabularyWord[],
  latestAllWords: VocabularyWord[]
): VocabularyWord[] {
  const byId = new Map<string, VocabularyWord>();
  for (const w of latestAllWords) {
    if (w && w.id) byId.set(w.id, w);
  }
  const next: VocabularyWord[] = [];
  for (const w of sessionWords) {
    const fresh = byId.get(w.id);
    if (fresh) {
      next.push(fresh);
    }
  }
  return next;
}

/**
 * Strips raw Markdown asterisks from plain text (e.g., card front word titles).
 */
export function stripMarkdownAsterisks(text: string): string {
  if (!text) return '';
  return text.replace(/\*+/g, '').trim();
}
