import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  VocabularyWord,
  WordQuizPayload,
  ManualWordPayload,
  WordSection,
  WordSectionMembership,
  MorningImageRecord,
  MorningImageMeta,
  ExportedMorningImage,
} from '../types';
import { BEGINNER_DISTRACTOR_POOL } from '../services/quizGenerator';
import {
  MAX_MORNING_IMAGES,
  processMorningImageFile,
  verifyImageBlobDecodes,
  computeBlobHash,
  blobToBase64,
  base64ToBlob,
  createThumbnailFromBlob,
  type ProcessedMorningImage,
} from '../services/morningImages';

export const ALL_WORDS_SECTION_ID = 'section_all_words';

export const DEFAULT_ALL_WORDS_SECTION: WordSection = {
  id: ALL_WORDS_SECTION_ID,
  name: 'All Words',
  nameLower: 'all words',
  createdAt: 0,
  isDefault: true,
};

export const REMINDER_SECTIONS_STORAGE_KEY = 'voco_reminder_section_ids';

interface MyVocabularyDBSchema extends DBSchema {
  words: {
    key: string;
    value: VocabularyWord;
    indexes: { 'by-word-lower': string };
  };
  sections: {
    key: string;
    value: WordSection;
    indexes: { 'by-name-lower': string };
  };
  word_sections: {
    key: string;
    value: WordSectionMembership;
    indexes: { 'by-word-id': string; 'by-section-id': string };
  };
  morning_images: {
    key: string;
    value: MorningImageRecord;
    indexes: { 'by-order': number };
  };
  morning_image_thumbnails: {
    key: string;
    value: MorningImageMeta;
    indexes: { 'by-order': number };
  };
}

const DB_NAME = 'MyVocabularyDB';
const DB_VERSION = 3;

let dbPromise: Promise<IDBPDatabase<MyVocabularyDBSchema>> | null = null;

export function getDB(): Promise<IDBPDatabase<MyVocabularyDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<MyVocabularyDBSchema>(DB_NAME, DB_VERSION, {
      async upgrade(db, _oldVersion) {
        if (!db.objectStoreNames.contains('words')) {
          const store = db.createObjectStore('words', { keyPath: 'id' });
          store.createIndex('by-word-lower', 'wordLower', { unique: true });
        }
        if (!db.objectStoreNames.contains('sections')) {
          const secStore = db.createObjectStore('sections', { keyPath: 'id' });
          secStore.createIndex('by-name-lower', 'nameLower', { unique: true });
        }
        if (!db.objectStoreNames.contains('word_sections')) {
          const memberStore = db.createObjectStore('word_sections', { keyPath: 'id' });
          memberStore.createIndex('by-word-id', 'wordId', { unique: false });
          memberStore.createIndex('by-section-id', 'sectionId', { unique: false });
        }
        if (!db.objectStoreNames.contains('morning_images')) {
          const imgStore = db.createObjectStore('morning_images', { keyPath: 'id' });
          imgStore.createIndex('by-order', 'orderIndex', { unique: false });
        }
        if (!db.objectStoreNames.contains('morning_image_thumbnails')) {
          const thumbStore = db.createObjectStore('morning_image_thumbnails', { keyPath: 'id' });
          thumbStore.createIndex('by-order', 'orderIndex', { unique: false });
        }
      },
    });
  }
  return dbPromise;
}

/**
 * Closes the database connection if open (useful for tests).
 */
export async function closeDB(): Promise<void> {
  if (dbPromise) {
    const db = await dbPromise;
    db.close();
    dbPromise = null;
  }
}

/**
 * Requests persistent storage from the browser to prevent eviction under disk pressure.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) {
    try {
      return await navigator.storage.persist();
    } catch (err) {
      console.warn('Storage persistence request failed:', err);
    }
  }
  return false;
}

/**
 * Retrieves all saved vocabulary words from IndexedDB, sorted with newest first.
 */
export async function getAllWords(): Promise<VocabularyWord[]> {
  const db = await getDB();
  const words = await db.getAll('words');
  return words.sort((a, b) => b.dateAdded - a.dateAdded);
}

/**
 * Retrieves a single word by its unique ID.
 */
export async function getWordById(id: string): Promise<VocabularyWord | undefined> {
  const db = await getDB();
  return db.get('words', id);
}

/**
 * Retrieves a word by its spelling (case-insensitive).
 */
export async function getWordByName(name: string): Promise<VocabularyWord | undefined> {
  const db = await getDB();
  const tx = db.transaction('words', 'readonly');
  const index = tx.store.index('by-word-lower');
  return index.get(name.trim().toLowerCase());
}

/**
 * Validates a word quiz payload before saving.
 */
export function validateWordPayload(payload: WordQuizPayload): void {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Word data must be an object.');
  }
  if (!payload.word || typeof payload.word !== 'string' || !payload.word.trim()) {
    throw new Error('Word spelling cannot be empty.');
  }
  if (!payload.meaning || typeof payload.meaning !== 'string' || !payload.meaning.trim()) {
    throw new Error('Word meaning cannot be empty.');
  }
  if (!payload.example || typeof payload.example !== 'string' || !payload.example.trim()) {
    throw new Error('Example sentence cannot be empty.');
  }
  if (!Array.isArray(payload.options) || payload.options.length !== 4) {
    throw new Error('Word quiz must have exactly 4 multiple-choice options.');
  }
  for (let i = 0; i < payload.options.length; i++) {
    if (!payload.options[i] || typeof payload.options[i] !== 'string' || !payload.options[i].trim()) {
      throw new Error(`Option ${i + 1} cannot be empty.`);
    }
  }
  const parsedIndex = Number(payload.correctIndex);
  if (!Number.isInteger(parsedIndex) || parsedIndex < 0 || parsedIndex > 3) {
    throw new Error('Correct answer index must be an integer between 0 and 3.');
  }
}

/**
 * Saves a new vocabulary item into IndexedDB.
 * Awaits full transaction completion (tx.done) to ensure data is committed to disk.
 * Prevents accidental duplicate entries (case-insensitive).
 */
export async function saveWord(payload: WordQuizPayload): Promise<VocabularyWord> {
  validateWordPayload(payload);

  const db = await getDB();
  const cleanWord = payload.word.trim();
  const wordLower = cleanWord.toLowerCase();

  // Check for duplicate word (case-insensitive)
  const existing = await getWordByName(wordLower);
  if (existing) {
    throw new Error(`"${cleanWord}" is already in your vocabulary list.`);
  }

  const id = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `word_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

  const newWord: VocabularyWord = {
    id,
    word: cleanWord,
    wordLower,
    meaning: payload.meaning.trim(),
    example: payload.example.trim(),
    hindiMeaning: payload.hindiMeaning?.trim() || undefined,
    hindiExample: payload.hindiExample?.trim() || undefined,
    options: payload.options.map((opt) => opt.trim()) as [string, string, string, string],
    correctIndex: Number(payload.correctIndex),
    dateAdded: Date.now(),
  };

  try {
    const tx = db.transaction('words', 'readwrite');
    await tx.store.put(newWord);
    await tx.done; // Ensure transaction completes
    return newWord;
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'name' in err && err.name === 'QuotaExceededError') {
      throw new Error('Browser storage quota exceeded. Please export a backup and delete unused words.');
    }
    throw new Error(`Failed to write word to IndexedDB: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Saves a manually entered vocabulary word into IndexedDB.
 * Generates initial distinct distractors and randomizes the answer position.
 * Prevents accidental duplicate entries (case-insensitive).
 */
export async function saveManualWord(payload: ManualWordPayload): Promise<VocabularyWord> {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Word data must be an object.');
  }

  const cleanWord = payload.word ? payload.word.trim() : '';
  if (!cleanWord) {
    throw new Error('Word spelling cannot be empty.');
  }

  const cleanMeaning = payload.meaning ? payload.meaning.trim() : '';
  if (!cleanMeaning) {
    throw new Error('Word meaning cannot be empty.');
  }

  const cleanExample = payload.example?.trim() || `Example: "${cleanWord}" is used in everyday conversation.`;

  const db = await getDB();
  const wordLower = cleanWord.toLowerCase();

  // Check duplicate
  const existing = await getWordByName(wordLower);
  if (existing) {
    throw new Error(`"${cleanWord}" is already in your vocabulary list.`);
  }

  // Gather distractors for initial quiz options
  const allWords = await getAllWords();
  const distractors: string[] = [];
  const seenNorm = new Set<string>();
  const norm = (s: string) => s.trim().toLowerCase().replace(/[.,!?;:'"()[\]{}]/g, '');
  seenNorm.add(norm(cleanMeaning));

  // 1. From other saved words
  for (const w of allWords) {
    const wNorm = norm(w.meaning);
    if (!seenNorm.has(wNorm)) {
      seenNorm.add(wNorm);
      distractors.push(w.meaning.trim());
      if (distractors.length >= 3) break;
    }
  }

  // 2. From beginner distractor pool
  if (distractors.length < 3) {
    for (const poolItem of BEGINNER_DISTRACTOR_POOL) {
      const pNorm = norm(poolItem);
      if (!seenNorm.has(pNorm)) {
        seenNorm.add(pNorm);
        distractors.push(poolItem);
        if (distractors.length >= 3) break;
      }
    }
  }

  // Combine and shuffle choices
  const choices = [cleanMeaning, distractors[0], distractors[1], distractors[2]];
  for (let i = choices.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [choices[i], choices[j]] = [choices[j], choices[i]];
  }

  const correctIndex = choices.indexOf(cleanMeaning);

  const id = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `word_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

  const newWord: VocabularyWord = {
    id,
    word: cleanWord,
    wordLower,
    meaning: cleanMeaning,
    example: cleanExample,
    hindiMeaning: payload.hindiMeaning?.trim() || undefined,
    hindiExample: payload.hindiExample?.trim() || undefined,
    options: choices as [string, string, string, string],
    correctIndex,
    dateAdded: Date.now(),
    isCustomMeaning: true,
  };

  try {
    const tx = db.transaction('words', 'readwrite');
    await tx.store.put(newWord);
    await tx.done; // Ensure transaction completes
    return newWord;
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'name' in err && err.name === 'QuotaExceededError') {
      throw new Error('Browser storage quota exceeded. Please export a backup and delete unused words.');
    }
    throw new Error(`Failed to write word to IndexedDB: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Updates an existing word in IndexedDB and awaits transaction completion.
 */
export async function updateWord(updatedWord: VocabularyWord): Promise<VocabularyWord> {
  validateWordPayload(updatedWord);

  const db = await getDB();
  const cleanWord = updatedWord.word.trim();
  const wordLower = cleanWord.toLowerCase();

  // Ensure no other word has the same spelling
  const existing = await getWordByName(wordLower);
  if (existing && existing.id !== updatedWord.id) {
    throw new Error(`Another word with the spelling "${cleanWord}" already exists.`);
  }

  const wordToStore: VocabularyWord = {
    ...updatedWord,
    word: cleanWord,
    wordLower,
    meaning: updatedWord.meaning.trim(),
    example: updatedWord.example.trim(),
    hindiMeaning: updatedWord.hindiMeaning?.trim() || undefined,
    hindiExample: updatedWord.hindiExample?.trim() || undefined,
    options: updatedWord.options.map((opt) => opt.trim()) as [string, string, string, string],
    correctIndex: Number(updatedWord.correctIndex),
  };

  try {
    const tx = db.transaction('words', 'readwrite');
    await tx.store.put(wordToStore);
    await tx.done; // Ensure transaction completes
    return wordToStore;
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'name' in err && err.name === 'QuotaExceededError') {
      throw new Error('Browser storage quota exceeded. Please export a backup and delete unused words.');
    }
    throw new Error(`Failed to update word in IndexedDB: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Deletes a word by its unique ID and cleans up its section memberships.
 */
export async function deleteWord(id: string): Promise<void> {
  const db = await getDB();
  try {
    const tx = db.transaction(['words', 'word_sections'], 'readwrite');
    await tx.objectStore('words').delete(id);
    const memberIndex = tx.objectStore('word_sections').index('by-word-id');
    const memberKeys = await memberIndex.getAllKeys(id);
    for (const key of memberKeys) {
      await tx.objectStore('word_sections').delete(key);
    }
    await tx.done; // Ensure transaction completes
  } catch (err) {
    throw new Error(`Failed to delete word from IndexedDB: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Deletes multiple words in a single atomic IndexedDB transaction and cleans up section memberships.
 */
export async function deleteWords(ids: string[]): Promise<void> {
  if (!ids || ids.length === 0) return;
  const db = await getDB();
  try {
    const tx = db.transaction(['words', 'word_sections'], 'readwrite');
    const wordsStore = tx.objectStore('words');
    const memberStore = tx.objectStore('word_sections');
    const memberIndex = memberStore.index('by-word-id');

    for (const id of ids) {
      await wordsStore.delete(id);
      const memberKeys = await memberIndex.getAllKeys(id);
      for (const key of memberKeys) {
        await memberStore.delete(key);
      }
    }
    await tx.done;
  } catch (err) {
    throw new Error(`Failed to delete words from IndexedDB: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// ─────────────────────────────────────────────────────────────
// ── Word Sections Store & Membership Management ─────────────
// ─────────────────────────────────────────────────────────────

/**
 * Retrieves all sections. Guarantees that "All Words" is always the first section.
 */
export async function getAllSections(): Promise<WordSection[]> {
  const db = await getDB();
  const list = await db.getAll('sections');
  const userSections = list
    .filter((s) => s.id !== ALL_WORDS_SECTION_ID)
    .sort((a, b) => a.createdAt - b.createdAt);
  return [DEFAULT_ALL_WORDS_SECTION, ...userSections];
}

/**
 * Creates a new user section with unique, trimmed case-insensitive name (max 30 chars).
 */
export async function createSection(name: string, color?: string): Promise<WordSection> {
  const trimmed = name ? name.trim() : '';
  if (!trimmed) {
    throw new Error('Section name cannot be empty.');
  }
  if (trimmed.length > 30) {
    throw new Error('Section name cannot exceed 30 characters.');
  }

  const nameLower = trimmed.toLowerCase();
  if (nameLower === 'all words' || nameLower === 'all') {
    throw new Error('"All Words" is a reserved default section name.');
  }

  const db = await getDB();
  const existing = await db.getFromIndex('sections', 'by-name-lower', nameLower);
  if (existing) {
    throw new Error(`A section named "${trimmed}" already exists.`);
  }

  const id = typeof crypto !== 'undefined' && crypto.randomUUID
    ? `sec_${crypto.randomUUID()}`
    : `sec_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

  const newSection: WordSection = {
    id,
    name: trimmed,
    nameLower,
    color,
    createdAt: Date.now(),
    isDefault: false,
  };

  const tx = db.transaction('sections', 'readwrite');
  await tx.store.put(newSection);
  await tx.done;
  return newSection;
}

/**
 * Renames an existing user section.
 */
export async function renameSection(sectionId: string, newName: string): Promise<WordSection> {
  if (sectionId === ALL_WORDS_SECTION_ID) {
    throw new Error('The default "All Words" section cannot be renamed.');
  }

  const trimmed = newName ? newName.trim() : '';
  if (!trimmed) {
    throw new Error('Section name cannot be empty.');
  }
  if (trimmed.length > 30) {
    throw new Error('Section name cannot exceed 30 characters.');
  }

  const nameLower = trimmed.toLowerCase();
  if (nameLower === 'all words' || nameLower === 'all') {
    throw new Error('"All Words" is a reserved default section name.');
  }

  const db = await getDB();
  const existing = await db.get('sections', sectionId);
  if (!existing) {
    throw new Error('Section not found.');
  }

  // Check unique name among other sections
  const duplicate = await db.getFromIndex('sections', 'by-name-lower', nameLower);
  if (duplicate && duplicate.id !== sectionId) {
    throw new Error(`A section named "${trimmed}" already exists.`);
  }

  const updated: WordSection = {
    ...existing,
    name: trimmed,
    nameLower,
  };

  const tx = db.transaction('sections', 'readwrite');
  await tx.store.put(updated);
  await tx.done;
  return updated;
}

export interface MergeSectionResult {
  sourceSection: WordSection;
  targetSection: WordSection;
  wordsMovedCount: number;
  addedWordIds: string[];
  deletedSource: boolean;
  sourceMemberships: WordSectionMembership[];
  previousReminderSelectedIds: string[];
}

export interface DeleteSectionResult {
  deletedSection: WordSection;
  memberships: WordSectionMembership[];
  previousReminderSelectedIds: string[];
}

/**
 * Merges source section into target section.
 * Adds all words from source to target without duplicates.
 * Words and meanings are NEVER deleted or modified.
 * Performed in a single atomic IndexedDB transaction.
 */
export async function mergeSections(
  sourceId: string,
  targetId: string,
  deleteSource: boolean
): Promise<MergeSectionResult> {
  if (sourceId === ALL_WORDS_SECTION_ID || targetId === ALL_WORDS_SECTION_ID) {
    throw new Error('Cannot merge the default "All Words" section.');
  }
  if (sourceId === targetId) {
    throw new Error('Cannot merge a section into itself.');
  }

  const db = await getDB();
  const sourceSec = await db.get('sections', sourceId);
  const targetSec = await db.get('sections', targetId);

  if (!sourceSec) {
    throw new Error('Source section not found.');
  }
  if (!targetSec) {
    throw new Error('Target section not found.');
  }

  const tx = db.transaction(['sections', 'word_sections'], 'readwrite');
  const memberStore = tx.objectStore('word_sections');
  const index = memberStore.index('by-section-id');

  const sourceMemberships: WordSectionMembership[] = await index.getAll(sourceId);
  const targetMemberships: WordSectionMembership[] = await index.getAll(targetId);
  const targetWordIds = new Set(targetMemberships.map((m) => m.wordId));

  const addedWordIds: string[] = [];
  const now = Date.now();

  for (const sm of sourceMemberships) {
    if (!targetWordIds.has(sm.wordId)) {
      const newMembership: WordSectionMembership = {
        id: `${sm.wordId}___${targetId}`,
        wordId: sm.wordId,
        sectionId: targetId,
        createdAt: now,
      };
      await memberStore.put(newMembership);
      addedWordIds.push(sm.wordId);
      targetWordIds.add(sm.wordId);
    }
  }

  if (deleteSource) {
    await tx.objectStore('sections').delete(sourceId);
    const sourceKeys = await index.getAllKeys(sourceId);
    for (const k of sourceKeys) {
      await memberStore.delete(k);
    }
  }

  await tx.done;

  // Reminder selection sync
  const prevReminderIds = getReminderSelectedSectionIds();
  let nextReminderIds = [...prevReminderIds];
  if (prevReminderIds.includes(sourceId)) {
    if (!nextReminderIds.includes(targetId)) {
      nextReminderIds.push(targetId);
    }
    if (deleteSource) {
      nextReminderIds = nextReminderIds.filter((id) => id !== sourceId);
    }
    if (nextReminderIds.length === 0) {
      nextReminderIds = [ALL_WORDS_SECTION_ID];
    }
    setReminderSelectedSectionIds(nextReminderIds);
  }

  return {
    sourceSection: sourceSec,
    targetSection: targetSec,
    wordsMovedCount: addedWordIds.length,
    addedWordIds,
    deletedSource: deleteSource,
    sourceMemberships,
    previousReminderSelectedIds: prevReminderIds,
  };
}

/**
 * Reverts a previous merge operation in one atomic transaction.
 */
export async function undoMergeSections(result: MergeSectionResult): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['sections', 'word_sections'], 'readwrite');
  const memberStore = tx.objectStore('word_sections');

  // 1. Remove words that were newly added to target by this merge
  for (const wordId of result.addedWordIds) {
    await memberStore.delete(`${wordId}___${result.targetSection.id}`);
  }

  // 2. If source section was deleted, restore it and all its memberships
  if (result.deletedSource) {
    await tx.objectStore('sections').put(result.sourceSection);
    for (const sm of result.sourceMemberships) {
      await memberStore.put(sm);
    }
  }

  await tx.done;

  // 3. Restore reminder selected section IDs
  setReminderSelectedSectionIds(result.previousReminderSelectedIds);
}

/**
 * Deletes a section. Never deletes the words themselves.
 * Cleans up memberships and adjusts reminder selection if necessary.
 * Returns metadata needed to undo the deletion.
 */
export async function deleteSection(sectionId: string): Promise<DeleteSectionResult> {
  if (sectionId === ALL_WORDS_SECTION_ID) {
    throw new Error('The default "All Words" section cannot be deleted.');
  }

  const db = await getDB();
  const sec = await db.get('sections', sectionId);
  if (!sec) {
    throw new Error('Section not found.');
  }

  const tx = db.transaction(['sections', 'word_sections'], 'readwrite');
  const memberStore = tx.objectStore('word_sections');
  const index = memberStore.index('by-section-id');

  const memberships: WordSectionMembership[] = await index.getAll(sectionId);
  const keys = await index.getAllKeys(sectionId);

  await tx.objectStore('sections').delete(sectionId);
  for (const k of keys) {
    await memberStore.delete(k);
  }
  await tx.done;

  // Clean from reminder selected sections if present
  const prevReminderIds = getReminderSelectedSectionIds();
  if (prevReminderIds.includes(sectionId)) {
    const filtered = prevReminderIds.filter((id) => id !== sectionId);
    setReminderSelectedSectionIds(filtered.length > 0 ? filtered : [ALL_WORDS_SECTION_ID]);
  }

  return {
    deletedSection: sec,
    memberships,
    previousReminderSelectedIds: prevReminderIds,
  };
}

/**
 * Reverts a section deletion in one atomic transaction.
 */
export async function undoDeleteSection(result: DeleteSectionResult): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['sections', 'word_sections'], 'readwrite');
  await tx.objectStore('sections').put(result.deletedSection);
  const memberStore = tx.objectStore('word_sections');
  for (const m of result.memberships) {
    await memberStore.put(m);
  }
  await tx.done;

  setReminderSelectedSectionIds(result.previousReminderSelectedIds);
}

/**
 * Computes word counts for all sections.
 */
export async function getSectionWordCounts(): Promise<Record<string, number>> {
  const db = await getDB();
  const allWords = await db.getAll('words');
  const totalCount = allWords.length;

  const validWordIds = new Set(allWords.map((w) => w.id));
  const counts: Record<string, number> = {
    [ALL_WORDS_SECTION_ID]: totalCount,
  };

  const memberships = await db.getAll('word_sections');
  for (const m of memberships) {
    if (validWordIds.has(m.wordId)) {
      counts[m.sectionId] = (counts[m.sectionId] || 0) + 1;
    }
  }

  return counts;
}

/**
 * Retrieves words belonging to a specific section, newest first.
 * For "All Words", returns all saved words.
 */
export async function getWordsForSection(sectionId: string): Promise<VocabularyWord[]> {
  const allWords = await getAllWords();
  if (!sectionId || sectionId === ALL_WORDS_SECTION_ID) {
    return allWords;
  }

  const db = await getDB();
  const memberships = await db.getAllFromIndex('word_sections', 'by-section-id', sectionId);
  const targetIds = new Set(memberships.map((m) => m.wordId));

  return allWords.filter((w) => targetIds.has(w.id));
}

/**
 * Gets section IDs for a specific word (always includes ALL_WORDS_SECTION_ID).
 */
export async function getWordSectionIds(wordId: string): Promise<string[]> {
  const db = await getDB();
  const memberships = await db.getAllFromIndex('word_sections', 'by-word-id', wordId);
  const ids = memberships.map((m) => m.sectionId);
  return [ALL_WORDS_SECTION_ID, ...ids];
}

/**
 * Gets a full mapping of wordId -> sectionIds for all words.
 */
export async function getWordSectionMapping(): Promise<Record<string, string[]>> {
  const db = await getDB();
  const memberships = await db.getAll('word_sections');
  const mapping: Record<string, string[]> = {};
  for (const m of memberships) {
    if (!mapping[m.wordId]) {
      mapping[m.wordId] = [ALL_WORDS_SECTION_ID];
    }
    if (!mapping[m.wordId].includes(m.sectionId)) {
      mapping[m.wordId].push(m.sectionId);
    }
  }
  return mapping;
}

/**
 * Links a word to a section.
 */
export async function addWordToSection(wordId: string, sectionId: string): Promise<void> {
  if (!sectionId || sectionId === ALL_WORDS_SECTION_ID) return;
  const db = await getDB();
  const id = `${wordId}___${sectionId}`;
  const membership: WordSectionMembership = {
    id,
    wordId,
    sectionId,
    createdAt: Date.now(),
  };
  const tx = db.transaction('word_sections', 'readwrite');
  await tx.store.put(membership);
  await tx.done;
}

/**
 * Removes a word from a section.
 */
export async function removeWordFromSection(wordId: string, sectionId: string): Promise<void> {
  if (!sectionId || sectionId === ALL_WORDS_SECTION_ID) return;
  const db = await getDB();
  const id = `${wordId}___${sectionId}`;
  const tx = db.transaction('word_sections', 'readwrite');
  await tx.store.delete(id);
  await tx.done;
}

/**
 * Adds multiple words to a section in a single transaction.
 */
export async function addWordsToSection(wordIds: string[], sectionId: string): Promise<void> {
  if (!sectionId || sectionId === ALL_WORDS_SECTION_ID || !wordIds.length) return;
  const db = await getDB();
  const tx = db.transaction('word_sections', 'readwrite');
  for (const wordId of wordIds) {
    const id = `${wordId}___${sectionId}`;
    await tx.store.put({
      id,
      wordId,
      sectionId,
      createdAt: Date.now(),
    });
  }
  await tx.done;
}

/**
 * Removes multiple words from a section in a single transaction.
 */
export async function removeWordsFromSection(wordIds: string[], sectionId: string): Promise<void> {
  if (!sectionId || sectionId === ALL_WORDS_SECTION_ID || !wordIds.length) return;
  const db = await getDB();
  const tx = db.transaction('word_sections', 'readwrite');
  for (const wordId of wordIds) {
    const id = `${wordId}___${sectionId}`;
    await tx.store.delete(id);
  }
  await tx.done;
}

/**
 * Sets the exact list of user sections for a word.
 */
export async function setWordSections(wordId: string, sectionIds: string[]): Promise<void> {
  const db = await getDB();
  const targetIds = new Set(sectionIds.filter((s) => s && s !== ALL_WORDS_SECTION_ID));

  const tx = db.transaction('word_sections', 'readwrite');
  const index = tx.store.index('by-word-id');
  const currentMemberships = await index.getAll(wordId);

  // Remove memberships no longer selected
  for (const m of currentMemberships) {
    if (!targetIds.has(m.sectionId)) {
      await tx.store.delete(m.id);
    } else {
      targetIds.delete(m.sectionId); // already exists
    }
  }

  // Add new memberships
  for (const secId of targetIds) {
    await tx.store.put({
      id: `${wordId}___${secId}`,
      wordId,
      sectionId: secId,
      createdAt: Date.now(),
    });
  }

  await tx.done;
}

// ─────────────────────────────────────────────────────────────
// ── Reminder Section Selection & Word Pool ──────────────────
// ─────────────────────────────────────────────────────────────

export function getReminderSelectedSectionIds(): string[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(REMINDER_SECTIONS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    }
  } catch (ignored) { }
  return [ALL_WORDS_SECTION_ID];
}

export function setReminderSelectedSectionIds(ids: string[]): void {
  try {
    const valid = Array.isArray(ids) && ids.length > 0 ? ids : [ALL_WORDS_SECTION_ID];
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(REMINDER_SECTIONS_STORAGE_KEY, JSON.stringify(valid));
    }
  } catch (ignored) { }
}

/**
 * Computes the deduplicated pool of vocabulary words feeding reminders,
 * based on selected section IDs. If "All Words" is selected, includes all words.
 */
export async function getReminderWordPool(selectedSectionIds?: string[]): Promise<VocabularyWord[]> {
  const sections = selectedSectionIds && selectedSectionIds.length > 0
    ? selectedSectionIds
    : getReminderSelectedSectionIds();

  const allWords = await getAllWords();
  if (sections.includes(ALL_WORDS_SECTION_ID)) {
    return allWords;
  }

  const db = await getDB();
  const wordIdSet = new Set<string>();

  for (const secId of sections) {
    const memberships = await db.getAllFromIndex('word_sections', 'by-section-id', secId);
    for (const m of memberships) {
      wordIdSet.add(m.wordId);
    }
  }

  return allWords.filter((w) => wordIdSet.has(w.id));
}

export interface VocabularySnapshot {
  words: VocabularyWord[];
  sections: WordSection[];
  sectionWordCounts: Record<string, number>;
  wordSectionMap: Record<string, string[]>;
  selectedReminderSectionIds: string[];
  reminderPool: VocabularyWord[];
  needsStarterSeed: boolean;
}

/**
 * Reads words, sections, and memberships in a single Promise.all snapshot and derives
 * counts, mappings, sanitized reminder section IDs, and the active reminder word pool in memory.
 */
export async function getVocabularySnapshot(explicitReminderIds?: string[]): Promise<VocabularySnapshot> {
  const db = await getDB();
  const [rawWords, rawSections, memberships] = await Promise.all([
    db.getAll('words'),
    db.getAll('sections'),
    db.getAll('word_sections'),
  ]);

  const words = rawWords.sort((a, b) => b.dateAdded - a.dateAdded);
  const userSections = rawSections
    .filter((s) => s.id !== ALL_WORDS_SECTION_ID)
    .sort((a, b) => a.createdAt - b.createdAt);
  const sections = [DEFAULT_ALL_WORDS_SECTION, ...userSections];

  const validWordIds = new Set(words.map((w) => w.id));
  const sectionWordCounts: Record<string, number> = {
    [ALL_WORDS_SECTION_ID]: words.length,
  };
  const wordSectionMap: Record<string, string[]> = {};

  for (const m of memberships) {
    if (!validWordIds.has(m.wordId)) continue;
    sectionWordCounts[m.sectionId] = (sectionWordCounts[m.sectionId] || 0) + 1;
    if (!wordSectionMap[m.wordId]) {
      wordSectionMap[m.wordId] = [ALL_WORDS_SECTION_ID];
    }
    if (!wordSectionMap[m.wordId].includes(m.sectionId)) {
      wordSectionMap[m.wordId].push(m.sectionId);
    }
  }

  const rawSelected =
    explicitReminderIds && explicitReminderIds.length > 0
      ? explicitReminderIds
      : getReminderSelectedSectionIds();

  let sanitizedIds: string[];
  if (
    !Array.isArray(rawSelected) ||
    rawSelected.length === 0 ||
    rawSelected.includes(ALL_WORDS_SECTION_ID)
  ) {
    sanitizedIds = [ALL_WORDS_SECTION_ID];
  } else {
    const validCustomIds = new Set(userSections.map((s) => s.id));
    const dedup: string[] = [];
    const seen = new Set<string>();
    for (const id of rawSelected) {
      if (validCustomIds.has(id) && !seen.has(id)) {
        seen.add(id);
        dedup.push(id);
      }
    }
    sanitizedIds = dedup.length > 0 ? dedup : [ALL_WORDS_SECTION_ID];
  }

  if (
    !explicitReminderIds &&
    (sanitizedIds.length !== rawSelected.length ||
      sanitizedIds.some((id, idx) => id !== rawSelected[idx]))
  ) {
    setReminderSelectedSectionIds(sanitizedIds);
  }

  let reminderPool: VocabularyWord[];
  if (sanitizedIds.includes(ALL_WORDS_SECTION_ID)) {
    reminderPool = words;
  } else {
    const selectedSet = new Set(sanitizedIds);
    const poolWordIds = new Set<string>();
    for (const m of memberships) {
      if (selectedSet.has(m.sectionId) && validWordIds.has(m.wordId)) {
        poolWordIds.add(m.wordId);
      }
    }
    reminderPool = words.filter((w) => poolWordIds.has(w.id));
  }

  return {
    words,
    sections,
    sectionWordCounts,
    wordSectionMap,
    selectedReminderSectionIds: sanitizedIds,
    reminderPool,
    needsStarterSeed: words.length === 0,
  };
}

// ─────────────────────────────────────────────────────────────
// ── Morning Note Images Store ───────────────────────────────
// ─────────────────────────────────────────────────────────────

export const MORNING_IMAGES_UPDATED_EVENT = 'voco-morning-images-updated';

function notifyMorningImagesUpdated(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(MORNING_IMAGES_UPDATED_EVENT));
  }
}

/**
 * Returns lightweight image metadata + 240px thumbnails sorted by orderIndex.
 * NEVER reads full-size image Blobs into memory at once.
 */
export async function getAllMorningImageMetas(): Promise<MorningImageMeta[]> {
  const db = await getDB();
  const metas = await db.getAll('morning_image_thumbnails');
  return metas.sort((a, b) => a.orderIndex - b.orderIndex || a.createdAt - b.createdAt);
}

/**
 * Returns total number of stored morning images without loading any Blobs.
 */
export async function getMorningImageCount(): Promise<number> {
  const db = await getDB();
  return db.count('morning_image_thumbnails');
}

/**
 * Computes approximate storage used (bytes) across stored morning images without loading full Blobs.
 */
export async function getMorningImagesStorageStats(): Promise<{
  count: number;
  maxCount: number;
  totalBytes: number;
}> {
  const metas = await getAllMorningImageMetas();
  let totalBytes = 0;
  for (const m of metas) {
    totalBytes += (m.sizeBytes || 0) + (m.thumbnailBlob?.size || 0);
  }
  return {
    count: metas.length,
    maxCount: MAX_MORNING_IMAGES,
    totalBytes,
  };
}

/**
 * Fetches a single full-resolution MorningImageRecord (with full Blob) by ID.
 * Used lazily by the carousel for only the active slide and its 2 neighbours.
 */
export async function getMorningImageRecord(id: string): Promise<MorningImageRecord | undefined> {
  const db = await getDB();
  return db.get('morning_images', id);
}

function toMorningImageMeta(record: MorningImageRecord): MorningImageMeta {
  return {
    id: record.id,
    thumbnailBlob: record.thumbnailBlob,
    orderIndex: record.orderIndex,
    createdAt: record.createdAt,
    width: record.width,
    height: record.height,
    mimeType: record.mimeType,
    sizeBytes: record.sizeBytes,
    contentHash: record.contentHash,
  };
}

/**
 * Stores a pre-processed image record in both morning_images and morning_image_thumbnails.
 */
export async function saveProcessedMorningImage(
  processed: ProcessedMorningImage,
  idOverride?: string
): Promise<MorningImageMeta> {
  const db = await getDB();
  const existingMetas = await getAllMorningImageMetas();
  if (existingMetas.length >= MAX_MORNING_IMAGES) {
    throw new Error(`Maximum of ${MAX_MORNING_IMAGES} images reached.`);
  }

  const maxOrder = existingMetas.reduce((max, item) => Math.max(max, item.orderIndex), -1);
  const id =
    idOverride ||
    (typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `mimg_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`);

  const record: MorningImageRecord = {
    id,
    blob: processed.blob,
    thumbnailBlob: processed.thumbnailBlob,
    orderIndex: maxOrder + 1,
    createdAt: Date.now(),
    width: processed.width,
    height: processed.height,
    mimeType: processed.mimeType,
    sizeBytes: processed.sizeBytes,
    contentHash: processed.contentHash,
  };

  try {
    const tx = db.transaction(['morning_images', 'morning_image_thumbnails'], 'readwrite');
    await tx.objectStore('morning_images').put(record);
    await tx.objectStore('morning_image_thumbnails').put(toMorningImageMeta(record));
    await tx.done;
    notifyMorningImagesUpdated();
    return toMorningImageMeta(record);
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'name' in err && err.name === 'QuotaExceededError') {
      throw new Error('Device storage is full. Please delete some images or free up space.');
    }
    throw err;
  }
}

export interface AddMorningImagesResult {
  added: MorningImageMeta[];
  failedCount: number;
  failedNames: string[];
  skippedForLimitCount: number;
  limitBlocked: boolean;
  storageFullError?: string;
}

/**
 * Processes and stores picked image files sequentially (low memory footprint).
 * Compresses each to <= 1600px WebP/JPEG (~0.8 quality) + 240px thumbnail, enforces MAX_MORNING_IMAGES (30).
 */
export async function addMorningImageFiles(
  files: Array<{ file: Blob; name?: string } | Blob>,
  onProgress?: (current: number, total: number) => void,
  processor: (file: Blob) => Promise<ProcessedMorningImage> = processMorningImageFile
): Promise<AddMorningImagesResult> {
  const existingMetas = await getAllMorningImageMetas();
  const remainingSlots = MAX_MORNING_IMAGES - existingMetas.length;

  if (remainingSlots <= 0) {
    return {
      added: [],
      failedCount: 0,
      failedNames: [],
      skippedForLimitCount: files.length,
      limitBlocked: true,
    };
  }

  const normalized = files.map((entry, idx) =>
    entry instanceof Blob ? { file: entry, name: (entry as File).name || `image_${idx + 1}` } : entry
  );

  const toProcess = normalized.slice(0, remainingSlots);
  const skippedForLimitCount = Math.max(0, normalized.length - toProcess.length);

  const added: MorningImageMeta[] = [];
  const failedNames: string[] = [];
  let storageFullError: string | undefined;

  for (let i = 0; i < toProcess.length; i++) {
    onProgress?.(i + 1, toProcess.length);
    const { file, name } = toProcess[i];
    try {
      const processed = await processor(file);
      // Verify stored Blob and thumbnail BEFORE saving to IndexedDB
      const blobCheck = await verifyImageBlobDecodes(processed.blob, true);
      if (!blobCheck.ok) {
        throw new Error(blobCheck.reason || 'Processed image failed verification.');
      }
      const thumbCheck = await verifyImageBlobDecodes(processed.thumbnailBlob, true);
      if (!thumbCheck.ok) {
        throw new Error(thumbCheck.reason || 'Processed thumbnail failed verification.');
      }
      const savedMeta = await saveProcessedMorningImage(processed);
      added.push(savedMeta);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('storage is full') || msg.includes('QuotaExceeded')) {
        storageFullError = msg;
        break;
      }
      failedNames.push(name || `image_${i + 1}`);
    }
  }

  return {
    added,
    failedCount: failedNames.length,
    failedNames,
    skippedForLimitCount,
    limitBlocked: false,
    storageFullError,
  };
}

/**
 * Deletes a morning image by ID, re-compacts orderIndex, and returns the deleted record for Undo.
 */
export async function deleteMorningImage(id: string): Promise<MorningImageRecord | null> {
  const db = await getDB();
  const existingRecord = await db.get('morning_images', id);
  if (!existingRecord) return null;

  const tx = db.transaction(['morning_images', 'morning_image_thumbnails'], 'readwrite');
  const imgStore = tx.objectStore('morning_images');
  const thumbStore = tx.objectStore('morning_image_thumbnails');

  await imgStore.delete(id);
  await thumbStore.delete(id);

  // Re-compact orderIndex on remaining items without loading all full blobs unnecessarily
  const remainingMetas = (await thumbStore.getAll()).sort(
    (a, b) => a.orderIndex - b.orderIndex || a.createdAt - b.createdAt
  );
  for (let i = 0; i < remainingMetas.length; i++) {
    const meta = remainingMetas[i];
    if (meta.orderIndex !== i) {
      meta.orderIndex = i;
      await thumbStore.put(meta);
      const full = await imgStore.get(meta.id);
      if (full) {
        full.orderIndex = i;
        await imgStore.put(full);
      }
    }
  }

  await tx.done;
  notifyMorningImagesUpdated();
  return existingRecord;
}

export interface StoredMorningImageHealth {
  id: string;
  orderIndex: number;
  reason: string;
}

export interface VerifyMorningImagesResult {
  totalChecked: number;
  healthyCount: number;
  badImages: StoredMorningImageHealth[];
}

/**
 * Sequentially tests every stored Morning Note image record for readable Blob data
 * (non-zero size, valid image MIME, and clean decode) without touching any other data.
 */
export async function verifyAllStoredMorningImages(
  onProgress?: (current: number, total: number) => void
): Promise<VerifyMorningImagesResult> {
  const metas = await getAllMorningImageMetas();
  const badImages: StoredMorningImageHealth[] = [];

  for (let i = 0; i < metas.length; i++) {
    onProgress?.(i + 1, metas.length);
    const meta = metas[i];
    const record = await getMorningImageRecord(meta.id);
    if (!record) {
      badImages.push({
        id: meta.id,
        orderIndex: meta.orderIndex,
        reason: 'Missing image record',
      });
      continue;
    }

    const fullCheck = await verifyImageBlobDecodes(record.blob, true);
    if (!fullCheck.ok) {
      badImages.push({
        id: meta.id,
        orderIndex: meta.orderIndex,
        reason: fullCheck.reason || 'Unreadable image data',
      });
      continue;
    }

    const thumbCheck = await verifyImageBlobDecodes(record.thumbnailBlob, true);
    if (!thumbCheck.ok) {
      badImages.push({
        id: meta.id,
        orderIndex: meta.orderIndex,
        reason: thumbCheck.reason || 'Unreadable thumbnail',
      });
    }
  }

  return {
    totalChecked: metas.length,
    healthyCount: metas.length - badImages.length,
    badImages,
  };
}

/**
 * Deletes multiple bad morning image records by ID and re-compacts orderIndex.
 */
export async function deleteMorningImagesBatch(ids: string[]): Promise<number> {
  const idSet = new Set(ids.filter(Boolean));
  if (idSet.size === 0) return 0;

  const db = await getDB();
  const tx = db.transaction(['morning_images', 'morning_image_thumbnails'], 'readwrite');
  const imgStore = tx.objectStore('morning_images');
  const thumbStore = tx.objectStore('morning_image_thumbnails');

  let deletedCount = 0;
  for (const id of idSet) {
    const exists = await thumbStore.get(id);
    const fullExists = await imgStore.get(id);
    if (exists || fullExists) {
      await imgStore.delete(id);
      await thumbStore.delete(id);
      deletedCount++;
    }
  }

  const remainingMetas = (await thumbStore.getAll()).sort(
    (a, b) => a.orderIndex - b.orderIndex || a.createdAt - b.createdAt
  );
  for (let i = 0; i < remainingMetas.length; i++) {
    const meta = remainingMetas[i];
    if (meta.orderIndex !== i) {
      meta.orderIndex = i;
      await thumbStore.put(meta);
      const full = await imgStore.get(meta.id);
      if (full) {
        full.orderIndex = i;
        await imgStore.put(full);
      }
    }
  }

  await tx.done;
  if (deletedCount > 0) {
    notifyMorningImagesUpdated();
  }
  return deletedCount;
}

/**
 * Restores a previously deleted MorningImageRecord at its original orderIndex (Undo support).
 */
export async function restoreMorningImage(record: MorningImageRecord): Promise<MorningImageMeta> {
  const db = await getDB();
  const existingMetas = await getAllMorningImageMetas();
  if (existingMetas.length >= MAX_MORNING_IMAGES) {
    throw new Error(`Cannot restore image: maximum of ${MAX_MORNING_IMAGES} images reached.`);
  }

  const targetIndex = Math.max(0, Math.min(record.orderIndex, existingMetas.length));
  const tx = db.transaction(['morning_images', 'morning_image_thumbnails'], 'readwrite');
  const imgStore = tx.objectStore('morning_images');
  const thumbStore = tx.objectStore('morning_image_thumbnails');

  // Shift items at or after targetIndex up by 1
  for (let i = existingMetas.length - 1; i >= targetIndex; i--) {
    const meta = existingMetas[i];
    const newOrder = i + 1;
    meta.orderIndex = newOrder;
    await thumbStore.put(meta);
    const full = await imgStore.get(meta.id);
    if (full) {
      full.orderIndex = newOrder;
      await imgStore.put(full);
    }
  }

  const restoredRecord: MorningImageRecord = { ...record, orderIndex: targetIndex };
  await imgStore.put(restoredRecord);
  await thumbStore.put(toMorningImageMeta(restoredRecord));

  await tx.done;
  notifyMorningImagesUpdated();
  return toMorningImageMeta(restoredRecord);
}

/**
 * Swaps a morning image with its left or right neighbour in display order.
 */
export async function reorderMorningImage(
  id: string,
  direction: 'left' | 'right'
): Promise<MorningImageMeta[]> {
  const db = await getDB();
  const metas = await getAllMorningImageMetas();
  const currentIdx = metas.findIndex((m) => m.id === id);
  if (currentIdx === -1) return metas;

  const swapIdx = direction === 'left' ? currentIdx - 1 : currentIdx + 1;
  if (swapIdx < 0 || swapIdx >= metas.length) return metas;

  const updated = [...metas];
  [updated[currentIdx], updated[swapIdx]] = [updated[swapIdx], updated[currentIdx]];

  const tx = db.transaction(['morning_images', 'morning_image_thumbnails'], 'readwrite');
  const imgStore = tx.objectStore('morning_images');
  const thumbStore = tx.objectStore('morning_image_thumbnails');

  for (let i = 0; i < updated.length; i++) {
    const m = { ...updated[i], orderIndex: i };
    updated[i] = m;
    await thumbStore.put(m);
    const full = await imgStore.get(m.id);
    if (full) {
      full.orderIndex = i;
      await imgStore.put(full);
    }
  }

  await tx.done;
  notifyMorningImagesUpdated();
  return updated;
}

/**
 * Deletes all morning images (useful in tests or reset).
 */
export async function clearAllMorningImages(): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['morning_images', 'morning_image_thumbnails'], 'readwrite');
  await tx.objectStore('morning_images').clear();
  await tx.objectStore('morning_image_thumbnails').clear();
  await tx.done;
  notifyMorningImagesUpdated();
}

// ─────────────────────────────────────────────────────────────
// ── Export / Import Backup JSON with Sections & Images ──────
// ─────────────────────────────────────────────────────────────

export interface ExportBackupOptions {
  includeImages?: boolean;
}

/**
 * Exports all saved words, sections, memberships, reminder selection,
 * and optionally Morning Note images to JSON.
 */
export async function exportBackupJson(options: ExportBackupOptions = {}): Promise<string> {
  const includeImages = options.includeImages !== false;
  const words = await getAllWords();
  const db = await getDB();
  const sections = await db.getAll('sections');
  const memberships = await db.getAll('word_sections');
  const reminderSelection = getReminderSelectedSectionIds();

  let exportedImages: ExportedMorningImage[] | undefined;
  if (includeImages) {
    const metas = await getAllMorningImageMetas();
    if (metas.length > 0) {
      exportedImages = [];
      for (const meta of metas) {
        const record = await getMorningImageRecord(meta.id);
        if (!record || !record.blob) continue;
        const dataBase64 = await blobToBase64(record.blob);
        exportedImages.push({
          id: record.id,
          orderIndex: record.orderIndex,
          createdAt: record.createdAt,
          width: record.width,
          height: record.height,
          mimeType: record.mimeType || 'image/webp',
          contentHash: record.contentHash,
          dataBase64,
        });
      }
    }
  }

  const backupData: Record<string, unknown> = {
    appName: 'My Vocabulary',
    version: 2,
    exportedAt: new Date().toISOString(),
    totalWords: words.length,
    words,
    sections: sections.filter((s) => s.id !== ALL_WORDS_SECTION_ID),
    wordSections: memberships,
    memberships,
    reminderSelectedSectionIds: reminderSelection,
    reminderSelection,
  };

  if (exportedImages && exportedImages.length > 0) {
    backupData.morningImages = exportedImages;
  }

  return JSON.stringify(backupData, null, 2);
}

/**
 * Imports words, sections, and optional Morning Note images from a JSON backup string.
 * Safely merges old backups without sections or images without duplicating existing items.
 */
export async function importBackupJson(
  jsonString: string
): Promise<{
  importedCount: number;
  skippedCount: number;
  sectionsImported: number;
  imagesImported: number;
  imagesSkipped: number;
  imageLimitReached: boolean;
  errors: string[];
}> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    throw new Error('The backup file is not valid JSON.');
  }

  let wordsToImport: unknown[] = [];
  let sectionsToImport: unknown[] = [];
  let membershipsToImport: unknown[] = [];
  let reminderSelectionToImport: unknown[] = [];
  let imagesToImport: unknown[] = [];

  if (Array.isArray(parsed)) {
    // Old raw array backup
    wordsToImport = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.words)) {
      wordsToImport = obj.words;
    } else {
      throw new Error('Unrecognized backup format. Expected a list of words.');
    }
    if (Array.isArray(obj.sections)) {
      sectionsToImport = obj.sections;
    }
    if (Array.isArray(obj.wordSections)) {
      membershipsToImport = obj.wordSections;
    } else if (Array.isArray(obj.memberships)) {
      membershipsToImport = obj.memberships;
    }
    if (Array.isArray(obj.reminderSelectedSectionIds)) {
      reminderSelectionToImport = obj.reminderSelectedSectionIds;
    } else if (Array.isArray(obj.reminderSelection)) {
      reminderSelectionToImport = obj.reminderSelection;
    }
    if (Array.isArray(obj.morningImages)) {
      imagesToImport = obj.morningImages;
    }
  } else {
    throw new Error('Unrecognized backup format. Expected a list of words.');
  }

  const db = await getDB();
  let importedCount = 0;
  let skippedCount = 0;
  let sectionsImported = 0;
  let imagesImported = 0;
  let imagesSkipped = 0;
  let imageLimitReached = false;
  const errors: string[] = [];

  // 1. Import Words
  const wordIdMap = new Map<string, string>(); // oldWordId -> finalWordId

  for (let index = 0; index < wordsToImport.length; index++) {
    const raw = wordsToImport[index];
    try {
      if (!raw || typeof raw !== 'object') {
        throw new Error('Item is not an object.');
      }

      const item = raw as Partial<VocabularyWord>;
      validateWordPayload(item as WordQuizPayload);

      const wordLower = item.word!.trim().toLowerCase();
      const existing = await getWordByName(wordLower);
      if (existing) {
        skippedCount++;
        if (item.id) {
          wordIdMap.set(item.id, existing.id);
        }
        continue;
      }

      const id = typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `word_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

      const finalId = item.id || id;
      const newWord: VocabularyWord = {
        id: finalId,
        word: item.word!.trim(),
        wordLower,
        meaning: item.meaning!.trim(),
        example: item.example!.trim(),
        hindiMeaning: item.hindiMeaning?.trim() || undefined,
        hindiExample: item.hindiExample?.trim() || undefined,
        options: item.options!.map((o) => o.trim()) as [string, string, string, string],
        correctIndex: Number(item.correctIndex),
        dateAdded: item.dateAdded || Date.now(),
      };

      const tx = db.transaction('words', 'readwrite');
      await tx.store.put(newWord);
      await tx.done;

      if (item.id) {
        wordIdMap.set(item.id, finalId);
      }
      importedCount++;
    } catch (err) {
      errors.push(`Item ${index + 1}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 2. Import Sections (merged by case-insensitive name)
  const sectionIdMap = new Map<string, string>(); // oldSecId -> currentSecId
  sectionIdMap.set(ALL_WORDS_SECTION_ID, ALL_WORDS_SECTION_ID);

  const existingSections = await getAllSections();
  const nameToExistingSec = new Map<string, WordSection>();
  for (const s of existingSections) {
    nameToExistingSec.set(s.nameLower, s);
  }

  for (const rawSec of sectionsToImport) {
    if (!rawSec || typeof rawSec !== 'object') continue;
    const sec = rawSec as Partial<WordSection>;
    const name = sec.name ? sec.name.trim() : '';
    if (!name) continue;
    const nameLower = name.toLowerCase();
    if (nameLower === 'all words' || nameLower === 'all') {
      if (sec.id) sectionIdMap.set(sec.id, ALL_WORDS_SECTION_ID);
      continue;
    }

    if (nameToExistingSec.has(nameLower)) {
      const match = nameToExistingSec.get(nameLower)!;
      if (sec.id) sectionIdMap.set(sec.id, match.id);
    } else {
      try {
        const created = await createSection(name, sec.color);
        nameToExistingSec.set(nameLower, created);
        if (sec.id) sectionIdMap.set(sec.id, created.id);
        sectionsImported++;
      } catch (err) {
        // Section creation failure shouldn't fail the whole import
      }
    }
  }

  // 3. Import Memberships
  if (membershipsToImport.length > 0) {
    const tx = db.transaction('word_sections', 'readwrite');
    for (const rawM of membershipsToImport) {
      if (!rawM || typeof rawM !== 'object') continue;
      const m = rawM as { wordId?: string; sectionId?: string };
      if (!m.wordId || !m.sectionId) continue;

      const targetWordId = wordIdMap.get(m.wordId) || m.wordId;
      const targetSecId = sectionIdMap.get(m.sectionId) || m.sectionId;

      if (targetSecId === ALL_WORDS_SECTION_ID) continue; // universal

      const linkId = `${targetWordId}___${targetSecId}`;
      await tx.store.put({
        id: linkId,
        wordId: targetWordId,
        sectionId: targetSecId,
        createdAt: Date.now(),
      });
    }
    await tx.done;
  }

  // 4. Update reminderSelection if valid
  if (reminderSelectionToImport.length > 0) {
    const mappedSelection: string[] = [];
    for (const rawId of reminderSelectionToImport) {
      const idStr = String(rawId);
      const mapped = sectionIdMap.get(idStr) || (idStr === ALL_WORDS_SECTION_ID ? ALL_WORDS_SECTION_ID : null);
      if (mapped && !mappedSelection.includes(mapped)) {
        mappedSelection.push(mapped);
      }
    }
    if (mappedSelection.length > 0) {
      setReminderSelectedSectionIds(mappedSelection);
    }
  }

  // 5. Import Morning Note Images (dedup by id or contentHash, cap at MAX_MORNING_IMAGES)
  if (imagesToImport.length > 0) {
    const existingMetas = await getAllMorningImageMetas();
    const existingIds = new Set<string>(existingMetas.map((m) => m.id));
    const existingHashes = new Set<string>(
      existingMetas.map((m) => m.contentHash).filter((h): h is string => Boolean(h))
    );
    let nextOrderIndex = existingMetas.reduce((max, item) => Math.max(max, item.orderIndex), -1) + 1;
    let currentCount = existingMetas.length;

    const sortedIncoming = [...imagesToImport]
      .filter((item): item is ExportedMorningImage => Boolean(item && typeof item === 'object'))
      .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));

    for (let i = 0; i < sortedIncoming.length; i++) {
      const rawImg = sortedIncoming[i];
      if (!rawImg.dataBase64 || typeof rawImg.dataBase64 !== 'string') {
        errors.push(`Image ${i + 1}: missing image data.`);
        continue;
      }

      if (currentCount >= MAX_MORNING_IMAGES) {
        imageLimitReached = true;
        imagesSkipped++;
        continue;
      }

      try {
        const mimeType = typeof rawImg.mimeType === 'string' && rawImg.mimeType ? rawImg.mimeType : 'image/webp';
        const blob = base64ToBlob(rawImg.dataBase64, mimeType);
        if (blob.size === 0) {
          errors.push(`Image ${i + 1}: empty image data.`);
          continue;
        }

        const hash = rawImg.contentHash || (await computeBlobHash(blob));
        const imgId =
          typeof rawImg.id === 'string' && rawImg.id.trim()
            ? rawImg.id.trim()
            : `mimg_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 7)}`;

        if (existingIds.has(imgId) || (hash && existingHashes.has(hash))) {
          imagesSkipped++;
          continue;
        }

        let thumbnailBlob: Blob = blob;
        try {
          thumbnailBlob = await createThumbnailFromBlob(blob);
        } catch {
          // Fallback to full blob if thumbnail creation is unavailable (e.g. Node unit tests)
          thumbnailBlob = blob;
        }

        const record: MorningImageRecord = {
          id: imgId,
          blob,
          thumbnailBlob,
          orderIndex: nextOrderIndex++,
          createdAt: typeof rawImg.createdAt === 'number' ? rawImg.createdAt : Date.now(),
          width: typeof rawImg.width === 'number' && rawImg.width > 0 ? rawImg.width : 100,
          height: typeof rawImg.height === 'number' && rawImg.height > 0 ? rawImg.height : 100,
          mimeType,
          sizeBytes: blob.size,
          contentHash: hash,
        };

        const tx = db.transaction(['morning_images', 'morning_image_thumbnails'], 'readwrite');
        await tx.objectStore('morning_images').put(record);
        await tx.objectStore('morning_image_thumbnails').put(toMorningImageMeta(record));
        await tx.done;

        existingIds.add(imgId);
        if (hash) existingHashes.add(hash);
        imagesImported++;
        currentCount++;
      } catch (err) {
        errors.push(`Image ${i + 1}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (imagesImported > 0) {
      notifyMorningImagesUpdated();
    }
  }

  return {
    importedCount,
    skippedCount,
    sectionsImported,
    imagesImported,
    imagesSkipped,
    imageLimitReached,
    errors,
  };
}

/**
 * Migrates any legacy words found in localStorage into IndexedDB without deleting the original data.
 */
export async function migrateFromLocalStorageIfPresent(): Promise<{ migratedCount: number }> {
  if (typeof localStorage === 'undefined') return { migratedCount: 0 };

  const candidateKeys = ['my_vocabulary_words', 'saved_words', 'my_vocab_words', 'vocab_words'];
  let totalMigrated = 0;

  for (const key of candidateKeys) {
    const rawData = localStorage.getItem(key);
    if (!rawData) continue;

    try {
      const parsed = JSON.parse(rawData);
      const items: unknown[] = Array.isArray(parsed) ? parsed : (parsed?.words && Array.isArray(parsed.words) ? parsed.words : []);

      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const candidate = item as Partial<VocabularyWord>;
        if (!candidate.word || !candidate.meaning || !candidate.example || !Array.isArray(candidate.options) || candidate.options.length !== 4) {
          continue;
        }

        const wordLower = candidate.word.trim().toLowerCase();
        const existing = await getWordByName(wordLower);
        if (!existing) {
          const id = typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : `word_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

          const newWord: VocabularyWord = {
            id: candidate.id || id,
            word: candidate.word.trim(),
            wordLower,
            meaning: candidate.meaning.trim(),
            example: candidate.example.trim(),
            options: candidate.options.map((o) => String(o).trim()) as [string, string, string, string],
            correctIndex: Number(candidate.correctIndex ?? 0),
            dateAdded: candidate.dateAdded || Date.now(),
          };

          const db = await getDB();
          const tx = db.transaction('words', 'readwrite');
          await tx.store.put(newWord);
          await tx.done;
          totalMigrated++;
        }
      }
    } catch {
      // Do not disrupt app if a key has non-JSON content
    }
  }

  return { migratedCount: totalMigrated };
}

/**
 * Optional helper to seed a starter word if the database is brand new.
 */
export async function seedInitialWordIfEmpty(): Promise<VocabularyWord | null> {
  const words = await getAllWords();
  if (words.length === 0) {
    const sample: WordQuizPayload = {
      word: 'Harsh',
      meaning: '**Harsh** means being **unpleasantly rough**, **cruel**, or **very severe** in tone or behavior.',
      example: 'The teacher was harsh with the students.',
      hindiMeaning: 'कठोर / अप्रिय रूप से सख्त।',
      hindiExample: 'शिक्षक छात्रों के प्रति कठोर थे।',
      options: [
        'Kind and caring',
        'unpleasantly rough, cruel, or very severe',
        'Very happy',
        'Tired and sleepy',
      ],
      correctIndex: 1,
    };
    return await saveWord(sample);
  }
  return null;
}
