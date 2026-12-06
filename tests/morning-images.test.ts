import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { describe, it, expect, beforeEach } from 'vitest';
import {
  saveWord,
  getAllWords,
  createSection,
  getAllSections,
  addWordToSection,
  getWordsForSection,
  getAllMorningImageMetas,
  getMorningImageCount,
  getMorningImagesStorageStats,
  getMorningImageRecord,
  addMorningImageFiles,
  deleteMorningImage,
  deleteMorningImagesBatch,
  verifyAllStoredMorningImages,
  restoreMorningImage,
  reorderMorningImage,
  clearAllMorningImages,
  exportBackupJson,
  importBackupJson,
  closeDB,
} from '../src/db/indexedDb';
import {
  MAX_MORNING_IMAGES,
  getOrderedMorningImages,
  formatStorageBytes,
  computeBlobHash,
  verifyImageBlobDecodes,
  type ProcessedMorningImage,
} from '../src/services/morningImages';
import {
  DEFAULT_DAILY_SCHEDULE,
  getDailyScheduleConfig,
  saveDailySchedule,
} from '../src/services/notifications';

function makeMockProcessor(seedPrefix: string = 'img') {
  let seq = 0;
  return async (file: Blob): Promise<ProcessedMorningImage> => {
    const text = await file.text();
    if (text.startsWith('CORRUPT')) {
      throw new Error('Could not decode image file.');
    }
    seq++;
    const payload = new Uint8Array(file.size > 0 ? Math.min(file.size, 256) : 64);
    for (let i = 0; i < payload.length; i++) {
      payload[i] = (seq * 17 + i) & 0xff;
    }
    const blob = new Blob([`${seedPrefix}:${text}:${seq}:`, payload], { type: 'image/webp' });
    const thumbnailBlob = new Blob([`thumb:${seq}`], { type: 'image/webp' });
    const contentHash = await computeBlobHash(blob);
    return {
      blob,
      thumbnailBlob,
      width: 1200,
      height: 800,
      mimeType: 'image/webp',
      sizeBytes: blob.size,
      contentHash,
    };
  };
}

describe('Morning Note Images Storage, Shuffle, Limits & Backup', () => {
  const cleanupDB = async () => {
    await closeDB();
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase('MyVocabularyDB');
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    });
    if (typeof localStorage !== 'undefined') {
      localStorage.clear();
    }
  };

  beforeEach(async () => {
    if (typeof globalThis.localStorage === 'undefined') {
      const store = new Map<string, string>();
      globalThis.localStorage = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, String(v)),
        removeItem: (k: string) => store.delete(k),
        clear: () => store.clear(),
        key: (i: number) => Array.from(store.keys())[i] ?? null,
        length: 0,
      } as Storage;
    }
    await cleanupDB();
  });

  it('1. Safely upgrades v2 DB with existing words & sections intact', async () => {
    // Create a legacy v2 DB directly before app opens v3
    const v2Db = await openDB('MyVocabularyDB', 2, {
      upgrade(db) {
        const wStore = db.createObjectStore('words', { keyPath: 'id' });
        wStore.createIndex('by-word-lower', 'wordLower', { unique: true });
        const sStore = db.createObjectStore('sections', { keyPath: 'id' });
        sStore.createIndex('by-name-lower', 'nameLower', { unique: true });
        const wsStore = db.createObjectStore('word_sections', { keyPath: 'id' });
        wsStore.createIndex('by-word-id', 'wordId', { unique: false });
        wsStore.createIndex('by-section-id', 'sectionId', { unique: false });
      },
    });
    await v2Db.put('words', {
      id: 'w1',
      word: 'Resilient',
      wordLower: 'resilient',
      meaning: 'Able to recover quickly.',
      example: 'She was resilient.',
      options: ['Weak', 'Able to recover quickly.', 'Slow', 'Loud'],
      correctIndex: 1,
      dateAdded: 1000,
    });
    await v2Db.put('sections', {
      id: 's1',
      name: 'Core',
      nameLower: 'core',
      createdAt: 1000,
    });
    await v2Db.put('word_sections', {
      id: 'w1___s1',
      wordId: 'w1',
      sectionId: 's1',
      createdAt: 1000,
    });
    v2Db.close();

    // Now open through v3 app functions
    const words = await getAllWords();
    expect(words).toHaveLength(1);
    expect(words[0].word).toBe('Resilient');

    const sections = await getAllSections();
    expect(sections.map((s) => s.name)).toContain('Core');

    const secWords = await getWordsForSection('s1');
    expect(secWords).toHaveLength(1);
    expect(secWords[0].id).toBe('w1');

    // New morning images store works immediately
    expect(await getMorningImageCount()).toBe(0);
  });

  it('2. Adds up to MAX_MORNING_IMAGES (30), blocks 31st, and skips corrupt files', async () => {
    const proc = makeMockProcessor('batch');

    // Add 1 valid + 1 corrupt
    const firstBatch = await addMorningImageFiles(
      [
        { file: new Blob(['valid-1'], { type: 'image/jpeg' }), name: 'ok.jpg' },
        { file: new Blob(['CORRUPT-DATA'], { type: 'image/heic' }), name: 'bad.heic' },
      ],
      undefined,
      proc
    );
    expect(firstBatch.added).toHaveLength(1);
    expect(firstBatch.failedCount).toBe(1);
    expect(firstBatch.failedNames).toEqual(['bad.heic']);

    // Add 29 more -> hits 30
    const nextFiles = Array.from({ length: 32 }, (_, i) => ({
      file: new Blob([`photo-${i}`], { type: 'image/jpeg' }),
      name: `photo_${i}.jpg`,
    }));
    const secondBatch = await addMorningImageFiles(nextFiles, undefined, proc);
    expect(secondBatch.added).toHaveLength(29);
    expect(secondBatch.skippedForLimitCount).toBe(3);
    expect(secondBatch.limitBlocked).toBe(false);
    expect(await getMorningImageCount()).toBe(MAX_MORNING_IMAGES);

    // Try adding 31st -> blocked immediately
    const blocked = await addMorningImageFiles(
      [{ file: new Blob(['extra-31'], { type: 'image/png' }), name: '31.png' }],
      undefined,
      proc
    );
    expect(blocked.limitBlocked).toBe(true);
    expect(blocked.added).toHaveLength(0);
    expect(await getMorningImageCount()).toBe(30);

    const stats = await getMorningImagesStorageStats();
    expect(stats.count).toBe(30);
    expect(stats.maxCount).toBe(30);
    expect(stats.totalBytes).toBeGreaterThan(0);
    expect(formatStorageBytes(stats.totalBytes)).toMatch(/B|KB|MB/);
    expect(formatStorageBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });

  it('3. Reorders left/right, deletes with compaction, and restores on Undo', async () => {
    const proc = makeMockProcessor('order');
    await addMorningImageFiles(
      [
        { file: new Blob(['A'], { type: 'image/jpeg' }), name: 'a.jpg' },
        { file: new Blob(['B'], { type: 'image/jpeg' }), name: 'b.jpg' },
        { file: new Blob(['C'], { type: 'image/jpeg' }), name: 'c.jpg' },
      ],
      undefined,
      proc
    );

    let metas = await getAllMorningImageMetas();
    const [idA, idB, idC] = metas.map((m) => m.id);
    expect(metas.map((m) => m.orderIndex)).toEqual([0, 1, 2]);

    // Move B left -> [B, A, C]
    metas = await reorderMorningImage(idB, 'left');
    expect(metas.map((m) => m.id)).toEqual([idB, idA, idC]);
    expect(metas.map((m) => m.orderIndex)).toEqual([0, 1, 2]);

    // Delete A (index 1) -> [B, C] compacted to [0, 1]
    const deleted = await deleteMorningImage(idA);
    expect(deleted).not.toBeNull();
    expect(deleted?.id).toBe(idA);
    expect(deleted?.blob).toBeDefined();

    metas = await getAllMorningImageMetas();
    expect(metas.map((m) => m.id)).toEqual([idB, idC]);
    expect(metas.map((m) => m.orderIndex)).toEqual([0, 1]);
    expect(await getMorningImageRecord(idA)).toBeUndefined();

    // Undo restores A back to index 1 -> [B, A, C]
    await restoreMorningImage(deleted!);
    metas = await getAllMorningImageMetas();
    expect(metas.map((m) => m.id)).toEqual([idB, idA, idC]);
    expect(metas.map((m) => m.orderIndex)).toEqual([0, 1, 2]);
    expect(await getMorningImageRecord(idA)).toBeDefined();
  });

  it('4. Shuffles deterministically by date and preserves order when OFF', () => {
    const sample = Array.from({ length: 8 }, (_, i) => ({
      id: `img_${i}`,
      orderIndex: i,
    }));

    // Shuffle OFF preserves exact orderIndex order
    expect(getOrderedMorningImages(sample, false, '2026-12-03').map((x) => x.id)).toEqual(
      sample.map((x) => x.id)
    );

    // Shuffle ON produces identical order within the same day
    const day1RunA = getOrderedMorningImages(sample, true, '2026-12-03').map((x) => x.id);
    const day1RunB = getOrderedMorningImages(sample, true, '2026-12-03').map((x) => x.id);
    expect(day1RunA).toEqual(day1RunB);
    expect(day1RunA).not.toEqual(sample.map((x) => x.id));

    // Tomorrow produces a different order
    const day2 = getOrderedMorningImages(sample, true, '2026-12-04').map((x) => x.id);
    expect(day2).not.toEqual(day1RunA);
  });

  it('5. Exports and imports images without duplication and stays compatible with legacy backups', async () => {
    await saveWord({
      word: 'Lucid',
      meaning: 'Expressed clearly; easy to understand.',
      example: 'A lucid explanation.',
      options: ['Confusing', 'Expressed clearly', 'Dark', 'Brief'],
      correctIndex: 1,
    });
    const sec = await createSection('Morning Set');
    const [word] = await getAllWords();
    await addWordToSection(word.id, sec.id);

    const proc = makeMockProcessor('backup');
    await addMorningImageFiles(
      [
        { file: new Blob(['first-pic'], { type: 'image/webp' }), name: '1.webp' },
        { file: new Blob(['second-pic'], { type: 'image/png' }), name: '2.png' },
      ],
      undefined,
      proc
    );

    // Export WITHOUT images
    const wordsOnlyJson = await exportBackupJson({ includeImages: false });
    const parsedWordsOnly = JSON.parse(wordsOnlyJson);
    expect(parsedWordsOnly.version).toBe(2);
    expect(parsedWordsOnly.morningImages).toBeUndefined();

    // Export WITH images
    const fullBackupJson = await exportBackupJson({ includeImages: true });
    const parsedFull = JSON.parse(fullBackupJson);
    expect(parsedFull.version).toBe(2);
    expect(parsedFull.morningImages).toHaveLength(2);

    // Import into clean state
    await cleanupDB();
    const resClean = await importBackupJson(fullBackupJson);
    expect(resClean.importedCount).toBe(1);
    expect(resClean.sectionsImported).toBe(1);
    expect(resClean.imagesImported).toBe(2);
    expect(resClean.imagesSkipped).toBe(0);
    expect(await getMorningImageCount()).toBe(2);

    // Re-importing exact same backup deduplicates by id
    const resDup = await importBackupJson(fullBackupJson);
    expect(resDup.imagesImported).toBe(0);
    expect(resDup.imagesSkipped).toBe(2);
    expect(await getMorningImageCount()).toBe(2);

    // Re-importing with changed IDs still deduplicates by contentHash
    const renamedIdsBackup = JSON.parse(fullBackupJson);
    renamedIdsBackup.morningImages = renamedIdsBackup.morningImages.map(
      (img: { id: string }, idx: number) => ({ ...img, id: `new_id_${idx}` })
    );
    const resHashDup = await importBackupJson(JSON.stringify(renamedIdsBackup));
    expect(resHashDup.imagesImported).toBe(0);
    expect(resHashDup.imagesSkipped).toBe(2);

    // Legacy backup without morningImages imports cleanly while keeping existing images
    const legacyBackup = JSON.stringify({
      version: 1,
      words: [
        {
          word: 'Serene',
          meaning: 'Calm and peaceful.',
          example: 'The sea was serene.',
          options: ['Calm and peaceful.', 'Noisy', 'Rough', 'Cold'],
          correctIndex: 0,
        },
      ],
    });
    const resLegacy = await importBackupJson(legacyBackup);
    expect(resLegacy.importedCount).toBe(1);
    expect(resLegacy.imagesImported).toBe(0);
    expect(await getMorningImageCount()).toBe(2);
  });

  it('6. Persists morningNoteShuffleImages in DailyScheduleConfig (default false)', async () => {
    expect(getDailyScheduleConfig().morningNoteShuffleImages).toBe(false);
    await saveDailySchedule({
      ...DEFAULT_DAILY_SCHEDULE,
      morningNoteShuffleImages: true,
    });
    expect(getDailyScheduleConfig().morningNoteShuffleImages).toBe(true);
  });

  it('7. Clear all morning images leaves 0 records', async () => {
    await addMorningImageFiles(
      [{ file: new Blob(['solo'], { type: 'image/jpeg' }), name: 'solo.jpg' }],
      undefined,
      makeMockProcessor('clear')
    );
    expect(await getMorningImageCount()).toBe(1);
    await clearAllMorningImages();
    expect(await getMorningImageCount()).toBe(0);
  });

  it('8. verifyImageBlobDecodes rejects 0-byte or non-image MIME blobs before saving', async () => {
    const empty = await verifyImageBlobDecodes(new Blob([], { type: 'image/webp' }), false);
    expect(empty.ok).toBe(false);

    const wrongMime = await verifyImageBlobDecodes(new Blob(['hello'], { type: 'text/plain' }), false);
    expect(wrongMime.ok).toBe(false);

    const valid = await verifyImageBlobDecodes(new Blob(['webpdata'], { type: 'image/webp' }), false);
    expect(valid.ok).toBe(true);

    // Rejects invalid processed output when adding files
    const badAdd = await addMorningImageFiles(
      [{ file: new Blob(['x'], { type: 'image/jpeg' }), name: 'broken.jpg' }],
      undefined,
      async () => ({
        blob: new Blob([], { type: 'image/webp' }),
        thumbnailBlob: new Blob(['t'], { type: 'image/webp' }),
        width: 100,
        height: 100,
        mimeType: 'image/webp',
        sizeBytes: 0,
        contentHash: 'bad',
      })
    );
    expect(badAdd.added).toHaveLength(0);
    expect(badAdd.failedCount).toBe(1);
    expect(badAdd.failedNames).toEqual(['broken.jpg']);
  });

  it('9. verifyAllStoredMorningImages identifies bad records and deleteMorningImagesBatch removes only confirmed IDs', async () => {
    await addMorningImageFiles(
      [
        { file: new Blob(['good-1'], { type: 'image/jpeg' }), name: 'g1.jpg' },
        { file: new Blob(['good-2'], { type: 'image/png' }), name: 'g2.png' },
        { file: new Blob(['good-3'], { type: 'image/webp' }), name: 'g3.webp' },
      ],
      undefined,
      makeMockProcessor('health')
    );

    const metasBefore = await getAllMorningImageMetas();
    expect(metasBefore).toHaveLength(3);

    // Corrupt record #2 directly in IndexedDB
    const rawDb = await openDB('MyVocabularyDB', 3);
    const badRec = await rawDb.get('morning_images', metasBefore[1].id);
    badRec.blob = new Blob([], { type: 'image/webp' });
    badRec.sizeBytes = 0;
    await rawDb.put('morning_images', badRec);
    rawDb.close();

    const report = await verifyAllStoredMorningImages();
    expect(report.totalChecked).toBe(3);
    expect(report.healthyCount).toBe(2);
    expect(report.badImages).toHaveLength(1);
    expect(report.badImages[0].id).toBe(metasBefore[1].id);

    // Nothing auto-deleted before confirmation
    expect(await getMorningImageCount()).toBe(3);

    const removed = await deleteMorningImagesBatch(report.badImages.map((b) => b.id));
    expect(removed).toBe(1);
    const metasAfter = await getAllMorningImageMetas();
    expect(metasAfter).toHaveLength(2);
    expect(metasAfter.map((m) => m.orderIndex)).toEqual([0, 1]);
  });
});
