import type { VocabularyWord, WordSection } from '../types';
import {
  ALL_WORDS_SECTION_ID,
  REMINDER_SECTIONS_STORAGE_KEY,
} from '../db/indexedDb';

/**
 * Returns true if the user has explicitly persisted a reminder section choice in localStorage.
 */
export function hasSavedReminderSectionChoice(): boolean {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(REMINDER_SECTIONS_STORAGE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length > 0;
    }
  } catch {
    // Ignore storage access failures
  }
  return false;
}

/**
 * Removes any section IDs that no longer exist in `sections`,
 * falling back to `[ALL_WORDS_SECTION_ID]` when nothing valid remains.
 */
export function sanitizeReminderSectionIds(
  selectedIds: string[],
  sections: WordSection[]
): string[] {
  if (!Array.isArray(selectedIds) || selectedIds.length === 0) {
    return [ALL_WORDS_SECTION_ID];
  }
  if (selectedIds.includes(ALL_WORDS_SECTION_ID)) {
    return [ALL_WORDS_SECTION_ID];
  }
  const existingCustomIds = new Set(
    sections.filter((s) => s.id !== ALL_WORDS_SECTION_ID).map((s) => s.id)
  );
  // Deduplicate while keeping order
  const valid: string[] = [];
  const seen = new Set<string>();
  for (const id of selectedIds) {
    if (existingCustomIds.has(id) && !seen.has(id)) {
      seen.add(id);
      valid.push(id);
    }
  }
  return valid.length > 0 ? valid : [ALL_WORDS_SECTION_ID];
}

/**
 * Computes the deduplicated union of vocabulary words for a given set of section IDs.
 */
export function computeReminderUnionWords(
  allWords: VocabularyWord[],
  selectedIds: string[],
  wordSectionMap: Record<string, string[]>
): VocabularyWord[] {
  if (!Array.isArray(selectedIds) || selectedIds.length === 0) {
    return [];
  }
  if (selectedIds.includes(ALL_WORDS_SECTION_ID)) {
    // Guarantee uniqueness by id even if caller passes duplicates
    const seen = new Set<string>();
    return allWords.filter((w) => {
      if (seen.has(w.id)) return false;
      seen.add(w.id);
      return true;
    });
  }

  const chosenSet = new Set(selectedIds);
  const seenWordIds = new Set<string>();
  const union: VocabularyWord[] = [];

  for (const word of allWords) {
    if (seenWordIds.has(word.id)) continue;
    const memberSections = wordSectionMap[word.id] || [];
    if (memberSections.some((secId) => chosenSet.has(secId))) {
      seenWordIds.add(word.id);
      union.push(word);
    }
  }
  return union;
}

/**
 * Formats a concise human-readable summary of the active reminder section selection
 * (e.g., "All Words", "Exam words", "Exam words, Office words", "Exam words, Office words + 1 more").
 */
export function formatReminderSectionsSummary(
  selectedIds: string[],
  sections: WordSection[]
): string {
  const sanitized = sanitizeReminderSectionIds(selectedIds, sections);
  if (sanitized.includes(ALL_WORDS_SECTION_ID)) {
    return 'All Words';
  }
  const nameById = new Map(
    sections.filter((s) => s.id !== ALL_WORDS_SECTION_ID).map((s) => [s.id, s.name])
  );
  const names = sanitized
    .map((id) => nameById.get(id))
    .filter((name): name is string => Boolean(name));

  if (names.length === 0) {
    return 'All Words';
  }
  if (names.length <= 2) {
    return names.join(', ');
  }
  return `${names[0]}, ${names[1]} + ${names.length - 2} more`;
}

/**
 * Formats selection summary with current pool word count.
 */
export function formatReminderSectionsSummaryWithCount(
  selectedIds: string[],
  sections: WordSection[],
  poolCount: number
): string {
  const label = formatReminderSectionsSummary(selectedIds, sections);
  return `${label} (${poolCount} ${poolCount === 1 ? 'word' : 'words'})`;
}
