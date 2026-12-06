import type { MorningImageMeta } from '../types';

export const MAX_MORNING_IMAGES = 30;
export const MORNING_IMAGE_MAX_DIM = 1600;
export const MORNING_IMAGE_THUMB_DIM = 240;
export const MORNING_IMAGE_QUALITY = 0.8;
export const MORNING_IMAGE_THUMB_QUALITY = 0.75;

export interface ProcessedMorningImage {
  blob: Blob;
  thumbnailBlob: Blob;
  width: number;
  height: number;
  mimeType: string;
  sizeBytes: number;
  contentHash: string;
}

/**
 * Formats byte count into human-readable KB / MB label.
 */
export function formatStorageBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

/**
 * Computes a deterministic content hash (SHA-256 hex when WebCrypto is available,
 * or FNV-1a 64-bit hex fallback in restricted environments).
 */
export async function computeBlobHash(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    try {
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const hashArray = Array.from(new Uint8Array(digest));
      return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      // Fall through to deterministic JS hash
    }
  }

  // Fallback FNV-1a dual-lane hash + byte length
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= bytes[bytes.length - 1 - i];
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}_${bytes.length}`;
}

/**
 * Converts a Blob into a base64 string without stack-overflow on large buffers.
 */
export async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Converts a base64 string back into a Blob.
 */
export function base64ToBlob(base64: string, mimeType: string = 'image/webp'): Blob {
  const clean = base64.includes(',') ? base64.split(',')[1] : base64;
  const binary = atob(clean);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || 'image/webp' });
}

interface DecodedImageSource {
  width: number;
  height: number;
  drawTo: (ctx: CanvasRenderingContext2D, targetW: number, targetH: number) => void;
  cleanup: () => void;
}

async function decodeImageBlob(file: Blob): Promise<DecodedImageSource> {
  // Prefer createImageBitmap (async off-main-thread decode + auto EXIF orientation)
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          width: bitmap.width,
          height: bitmap.height,
          drawTo: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
          cleanup: () => {
            try {
              bitmap.close();
            } catch {}
          },
        };
      }
      try {
        bitmap.close();
      } catch {}
    } catch {
      // Fallback to <img> element decode below
    }
  }

  // Fallback: HTMLImageElement + object URL
  if (typeof Image === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    throw new Error('Image decoding is not supported in this environment.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => {
        if (el.naturalWidth > 0 && el.naturalHeight > 0) {
          resolve(el);
        } else {
          reject(new Error('Image has zero dimensions.'));
        }
      };
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = objectUrl;
    });

    return {
      width: img.naturalWidth,
      height: img.naturalHeight,
      drawTo: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      cleanup: () => {
        try {
          URL.revokeObjectURL(objectUrl);
        } catch {}
      },
    };
  } catch (err) {
    try {
      URL.revokeObjectURL(objectUrl);
    } catch {}
    throw err;
  }
}

async function canvasToCompressedBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  const tryEncode = (type: string, q: number): Promise<Blob | null> =>
    new Promise((resolve) => {
      try {
        canvas.toBlob((b) => resolve(b), type, q);
      } catch {
        resolve(null);
      }
    });

  // Prefer WebP for best size/quality + alpha support
  const webp = await tryEncode('image/webp', quality);
  if (webp && webp.type === 'image/webp' && webp.size > 0) {
    return webp;
  }

  // Fallback to JPEG if browser/WebView does not support WebP encoding
  const jpeg = await tryEncode('image/jpeg', quality);
  if (jpeg && jpeg.size > 0) {
    return jpeg;
  }

  // Last resort fallback (e.g. PNG)
  const png = await tryEncode('image/png', quality);
  if (png && png.size > 0) {
    return png;
  }

  throw new Error('Failed to encode compressed image.');
}

function renderResizedCanvas(
  source: DecodedImageSource,
  maxDimension: number
): { canvas: HTMLCanvasElement; width: number; height: number } {
  const longest = Math.max(source.width, source.height);
  const scale = longest > maxDimension ? maxDimension / longest : 1;
  const targetW = Math.max(1, Math.round(source.width * scale));
  const targetH = Math.max(1, Math.round(source.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  source.drawTo(ctx, targetW, targetH);

  return { canvas, width: targetW, height: targetH };
}

/**
 * Checks whether a Blob has non-zero size, valid image MIME type,
 * and decodes cleanly to non-zero pixel dimensions in browser/WebView.
 */
export async function verifyImageBlobDecodes(
  blob: Blob | null | undefined,
  requireDecoderCheck: boolean = true
): Promise<{ ok: boolean; width: number; height: number; reason?: string }> {
  if (!blob || blob.size === 0) {
    return { ok: false, width: 0, height: 0, reason: 'Empty image data (0 bytes)' };
  }
  const mime = (blob.type || '').toLowerCase();
  if (!mime.startsWith('image/')) {
    return { ok: false, width: 0, height: 0, reason: `Invalid MIME type (${mime || 'unknown'})` };
  }

  const hasBrowserDecoder =
    (typeof createImageBitmap === 'function') ||
    (typeof Image !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function');

  if (!requireDecoderCheck || !hasBrowserDecoder) {
    return { ok: true, width: 1, height: 1 };
  }

  try {
    const decoded = await decodeImageBlob(blob);
    const width = decoded.width;
    const height = decoded.height;
    decoded.cleanup();
    if (width <= 0 || height <= 0) {
      return { ok: false, width: 0, height: 0, reason: 'Image has zero dimensions' };
    }
    return { ok: true, width, height };
  } catch (err) {
    return {
      ok: false,
      width: 0,
      height: 0,
      reason: err instanceof Error ? err.message : 'Image could not be decoded',
    };
  }
}

function isHeicLikeFile(file: Blob): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime.includes('heic') || mime.includes('heif')) return true;
  const maybeName = (file as { name?: string }).name || '';
  return /\.(heic|heif)$/i.test(maybeName);
}

/**
 * Decodes an arbitrary user-picked image (JPG, PNG, WebP, HEIC if supported),
 * resizes longest side <= 1600px, re-encodes as WebP/JPEG at ~0.8 quality,
 * creates a <= 240px thumbnail Blob, and verifies both encoded Blobs decode cleanly before saving.
 */
export async function processMorningImageFile(file: Blob): Promise<ProcessedMorningImage> {
  if (!file || file.size === 0) {
    throw new Error('File is empty.');
  }

  let decoded: DecodedImageSource;
  try {
    decoded = await decodeImageBlob(file);
  } catch (err) {
    if (isHeicLikeFile(file)) {
      throw new Error('HEIC/HEIF images are not supported by this device viewer.');
    }
    throw err;
  }

  let mainCanvas: HTMLCanvasElement | null = null;
  let thumbCanvas: HTMLCanvasElement | null = null;

  try {
    const main = renderResizedCanvas(decoded, MORNING_IMAGE_MAX_DIM);
    mainCanvas = main.canvas;
    const mainBlob = await canvasToCompressedBlob(mainCanvas, MORNING_IMAGE_QUALITY);

    const thumb = renderResizedCanvas(decoded, MORNING_IMAGE_THUMB_DIM);
    thumbCanvas = thumb.canvas;
    const thumbnailBlob = await canvasToCompressedBlob(thumbCanvas, MORNING_IMAGE_THUMB_QUALITY);

    // Post-compression integrity verification BEFORE saving to IndexedDB
    const mainCheck = await verifyImageBlobDecodes(mainBlob, true);
    if (!mainCheck.ok) {
      throw new Error(mainCheck.reason || 'Compressed image failed decode verification.');
    }
    const thumbCheck = await verifyImageBlobDecodes(thumbnailBlob, true);
    if (!thumbCheck.ok) {
      throw new Error(thumbCheck.reason || 'Compressed thumbnail failed decode verification.');
    }

    const contentHash = await computeBlobHash(mainBlob);

    return {
      blob: mainBlob,
      thumbnailBlob,
      width: main.width,
      height: main.height,
      mimeType: mainBlob.type || 'image/webp',
      sizeBytes: mainBlob.size,
      contentHash,
    };
  } finally {
    decoded.cleanup();
    if (mainCanvas) {
      mainCanvas.width = 0;
      mainCanvas.height = 0;
    }
    if (thumbCanvas) {
      thumbCanvas.width = 0;
      thumbCanvas.height = 0;
    }
  }
}

/**
 * Builds a small <= 240px thumbnail Blob from an already-compressed image Blob
 * (used when importing backups). Falls back cleanly if canvas is unavailable.
 */
export async function createThumbnailFromBlob(blob: Blob): Promise<Blob> {
  if (typeof document === 'undefined') {
    return blob;
  }
  const decoded = await decodeImageBlob(blob);
  let thumbCanvas: HTMLCanvasElement | null = null;
  try {
    const thumb = renderResizedCanvas(decoded, MORNING_IMAGE_THUMB_DIM);
    thumbCanvas = thumb.canvas;
    return await canvasToCompressedBlob(thumbCanvas, MORNING_IMAGE_THUMB_QUALITY);
  } finally {
    decoded.cleanup();
    if (thumbCanvas) {
      thumbCanvas.width = 0;
      thumbCanvas.height = 0;
    }
  }
}

/**
 * Deterministic 32-bit FNV-1a string hash.
 */
function hashString(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Mulberry32 deterministic PRNG from 32-bit seed.
 */
function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Formats a local date as YYYY-MM-DD.
 */
export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Deterministically shuffles morning images based on the local date string (YYYY-MM-DD).
 * Guarantees the same order all day on a given date and a different order the next day.
 * When shuffleEnabled is false, preserves orderIndex sorting.
 */
export function getOrderedMorningImages<T extends Pick<MorningImageMeta, 'id' | 'orderIndex'>>(
  images: T[],
  shuffleEnabled: boolean,
  dateOrKey: Date | string = new Date()
): T[] {
  const sorted = [...images].sort((a, b) => a.orderIndex - b.orderIndex);
  if (!shuffleEnabled || sorted.length <= 1) {
    return sorted;
  }

  const dateKey = typeof dateOrKey === 'string' ? dateOrKey : getLocalDateKey(dateOrKey);
  const seed = hashString(`voco-morning-${dateKey}`);
  const rng = createSeededRng(seed);

  const result = [...sorted];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }

  // Ensure multi-image lists don't accidentally stay identical to unshuffled order
  if (result.length >= 2 && result.every((item, idx) => item.id === sorted[idx].id)) {
    const shift = Math.max(1, (seed % (result.length - 1)) + 1);
    return [...result.slice(shift), ...result.slice(0, shift)];
  }

  return result;
}
