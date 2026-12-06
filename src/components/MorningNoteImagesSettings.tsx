import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ImagePlus,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Shuffle,
  AlertCircle,
  Loader2,
  Undo2,
  X,
  ImageOff,
  ShieldCheck,
} from 'lucide-react';
import type { MorningImageMeta, MorningImageRecord } from '../types';
import {
  getAllMorningImageMetas,
  getMorningImageRecord,
  addMorningImageFiles,
  deleteMorningImage,
  deleteMorningImagesBatch,
  verifyAllStoredMorningImages,
  restoreMorningImage,
  reorderMorningImage,
  MORNING_IMAGES_UPDATED_EVENT,
  type StoredMorningImageHealth,
} from '../db/indexedDb';
import {
  MAX_MORNING_IMAGES,
  formatStorageBytes,
  createThumbnailFromBlob,
} from '../services/morningImages';

interface MorningNoteImagesSettingsProps {
  shuffleImages: boolean;
  onToggleShuffle: (enabled: boolean) => void;
  onStatusChange?: (message: string, isError?: boolean) => void;
}

export const MorningNoteImagesSettings: React.FC<MorningNoteImagesSettingsProps> = ({
  shuffleImages,
  onToggleShuffle,
  onStatusChange,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [images, setImages] = useState<MorningImageMeta[]>([]);
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});
  const thumbUrlsRef = useRef<Record<string, string>>({});

  const [isProcessing, setIsProcessing] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [undoRecord, setUndoRecord] = useState<MorningImageRecord | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [failedThumbIds, setFailedThumbIds] = useState<Set<string>>(() => new Set());
  const retriedThumbIdsRef = useRef<Set<string>>(new Set());

  const [isCheckingImages, setIsCheckingImages] = useState(false);
  const [checkStatusMessage, setCheckStatusMessage] = useState<string | null>(null);
  const [badImagesReport, setBadImagesReport] = useState<StoredMorningImageHealth[]>([]);
  const [confirmCleanBad, setConfirmCleanBad] = useState(false);

  // Sync object URLs strictly to current thumbnail list and revoke stale ones safely
  const syncThumbUrls = useCallback((metas: MorningImageMeta[], forceRecreate: boolean = false) => {
    const nextUrls: Record<string, string> = {};
    const prevUrls = thumbUrlsRef.current;
    const validIds = new Set(metas.map((m) => m.id));
    const toRevoke: string[] = [];

    for (const [id, url] of Object.entries(prevUrls)) {
      if (!validIds.has(id) || forceRecreate) {
        toRevoke.push(url);
      } else {
        nextUrls[id] = url;
      }
    }

    const broken: string[] = [];
    // Create URLs for valid thumbnails only
    for (const meta of metas) {
      if (!nextUrls[meta.id]) {
        const mime = (meta.thumbnailBlob?.type || '').toLowerCase();
        if (meta.thumbnailBlob && meta.thumbnailBlob.size > 0 && (!mime || mime.startsWith('image/'))) {
          try {
            nextUrls[meta.id] = URL.createObjectURL(meta.thumbnailBlob);
          } catch {
            broken.push(meta.id);
          }
        } else {
          broken.push(meta.id);
        }
      }
    }

    thumbUrlsRef.current = nextUrls;
    setThumbUrls(nextUrls);
    setFailedThumbIds((prev) => {
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id) && !forceRecreate) next.add(id);
      }
      for (const id of broken) next.add(id);
      return next;
    });

    if (toRevoke.length > 0) {
      setTimeout(() => {
        for (const url of toRevoke) {
          try {
            URL.revokeObjectURL(url);
          } catch {}
        }
      }, 50);
    }
  }, []);

  const loadImages = useCallback(async () => {
    try {
      const metas = await getAllMorningImageMetas();
      setImages(metas);
      syncThumbUrls(metas, false);
    } catch {
      // Ignore transient read error
    }
  }, [syncThumbUrls]);

  useEffect(() => {
    loadImages();
    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        getAllMorningImageMetas()
          .then((metas) => {
            setImages(metas);
            syncThumbUrls(metas, true);
          })
          .catch(() => {});
      }
    };
    window.addEventListener(MORNING_IMAGES_UPDATED_EVENT, loadImages);
    document.addEventListener('visibilitychange', handleResume);
    return () => {
      window.removeEventListener(MORNING_IMAGES_UPDATED_EVENT, loadImages);
      document.removeEventListener('visibilitychange', handleResume);
      for (const url of Object.values(thumbUrlsRef.current)) {
        try {
          URL.revokeObjectURL(url);
        } catch {}
      }
      thumbUrlsRef.current = {};
      if (undoTimerRef.current) {
        clearTimeout(undoTimerRef.current);
      }
    };
  }, [loadImages, syncThumbUrls]);

  const totalBytes = images.reduce(
    (sum, img) => sum + (img.sizeBytes || 0) + (img.thumbnailBlob?.size || 0),
    0
  );

  const handleOpenPicker = () => {
    setErrorBanner(null);
    if (images.length >= MAX_MORNING_IMAGES) {
      const msg = `Maximum of ${MAX_MORNING_IMAGES} images reached. Delete an image before adding more.`;
      setErrorBanner(msg);
      onStatusChange?.(msg, true);
      return;
    }
    fileInputRef.current?.click();
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const files = Array.from(fileList);
    // Clear input immediately so selecting same files again works
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }

    setErrorBanner(null);
    setIsProcessing(true);
    setProgressText(`Processing 1 of ${files.length}...`);

    try {
      const result = await addMorningImageFiles(files, (current, total) => {
        setProgressText(`Adding image ${current} of ${total}...`);
      });

      await loadImages();

      const notices: string[] = [];
      if (result.limitBlocked) {
        notices.push(
          `Maximum of ${MAX_MORNING_IMAGES} images reached. Delete an image before adding more.`
        );
      } else if (result.skippedForLimitCount > 0) {
        notices.push(
          `Limit is ${MAX_MORNING_IMAGES} images. ${result.skippedForLimitCount} extra ${
            result.skippedForLimitCount === 1 ? 'image was' : 'images were'
          } not added.`
        );
      }

      if (result.failedCount > 0) {
        const shownNames = result.failedNames.slice(0, 5);
        const extraCount = result.failedNames.length - shownNames.length;
        const namesPreview =
          shownNames.length > 0
            ? ` (${shownNames.join(', ')}${extraCount > 0 ? `, +${extraCount} more` : ''})`
            : '';
        const hasHeic = result.failedNames.some((n) => /\.(heic|heif)$/i.test(n));
        notices.push(
          `${result.failedCount} ${
            result.failedCount === 1 ? 'image' : 'images'
          } could not be decoded and ${
            result.failedCount === 1 ? 'was' : 'were'
          } skipped${namesPreview}.${
            hasHeic ? ' Convert HEIC photos to JPG/PNG/WebP if this phone cannot decode HEIC.' : ''
          }`
        );
      }

      if (result.storageFullError) {
        notices.push(result.storageFullError);
      }

      if (notices.length > 0) {
        const fullError = notices.join(' ');
        setErrorBanner(fullError);
        onStatusChange?.(fullError, true);
      } else if (result.added.length > 0) {
        onStatusChange?.(
          `Added ${result.added.length} morning ${result.added.length === 1 ? 'image' : 'images'}.`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to add images.';
      setErrorBanner(msg);
      onStatusChange?.(msg, true);
    } finally {
      setIsProcessing(false);
      setProgressText(null);
    }
  };

  const handleDelete = async (id: string) => {
    setErrorBanner(null);
    try {
      const deleted = await deleteMorningImage(id);
      await loadImages();
      if (deleted) {
        if (undoTimerRef.current) {
          clearTimeout(undoTimerRef.current);
        }
        setUndoRecord(deleted);
        undoTimerRef.current = setTimeout(() => {
          setUndoRecord(null);
        }, 8000);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not delete image.';
      setErrorBanner(msg);
    }
  };

  const handleUndoDelete = async () => {
    if (!undoRecord) return;
    const recordToRestore = undoRecord;
    setUndoRecord(null);
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    try {
      await restoreMorningImage(recordToRestore);
      await loadImages();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not restore image.';
      setErrorBanner(msg);
    }
  };

  const handleReorder = async (id: string, direction: 'left' | 'right') => {
    try {
      const updated = await reorderMorningImage(id, direction);
      setImages(updated);
      syncThumbUrls(updated);
    } catch {
      // Ignore reorder errors
    }
  };

  const handleThumbError = useCallback(async (id: string) => {
    if (!retriedThumbIdsRef.current.has(id)) {
      retriedThumbIdsRef.current.add(id);
      try {
        const rec = await getMorningImageRecord(id);
        if (rec?.blob && rec.blob.size > 0) {
          const regenThumb = await createThumbnailFromBlob(rec.blob);
          const freshUrl = URL.createObjectURL(regenThumb);
          const prev = thumbUrlsRef.current[id];
          thumbUrlsRef.current = { ...thumbUrlsRef.current, [id]: freshUrl };
          setThumbUrls(thumbUrlsRef.current);
          if (prev) {
            setTimeout(() => {
              try {
                URL.revokeObjectURL(prev);
              } catch {}
            }, 50);
          }
          return;
        }
      } catch {
        // Fall through to mark tile unreadable
      }
    }
    setFailedThumbIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const handleCheckImages = async () => {
    setErrorBanner(null);
    setCheckStatusMessage(null);
    setBadImagesReport([]);
    setConfirmCleanBad(false);
    setIsCheckingImages(true);
    try {
      const report = await verifyAllStoredMorningImages((cur, tot) => {
        setProgressText(`Checking image ${cur} of ${tot}...`);
      });
      if (report.badImages.length === 0) {
        setCheckStatusMessage(
          `All ${report.totalChecked} ${report.totalChecked === 1 ? 'image is' : 'images are'} readable.`
        );
      } else {
        setBadImagesReport(report.badImages);
        setFailedThumbIds((prev) => {
          const next = new Set(prev);
          for (const bad of report.badImages) next.add(bad.id);
          return next;
        });
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not check images.');
    } finally {
      setIsCheckingImages(false);
      setProgressText(null);
    }
  };

  const handleConfirmRemoveBadImages = async () => {
    if (badImagesReport.length === 0) return;
    try {
      const removed = await deleteMorningImagesBatch(badImagesReport.map((b) => b.id));
      setBadImagesReport([]);
      setConfirmCleanBad(false);
      setCheckStatusMessage(
        `Removed ${removed} unreadable ${removed === 1 ? 'image' : 'images'}.`
      );
      await loadImages();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not remove bad images.');
    }
  };

  return (
    <div
      className="pt-2.5 border-t space-y-2.5"
      style={{ borderColor: 'var(--voco-border-subtle, var(--voco-border))' }}
      data-testid="morning-note-images-section"
    >
      {/* Header Row: Title + Counter + Storage Used */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <span
            className="text-xs font-bold block"
            style={{ color: 'var(--voco-text-primary)' }}
          >
            Images
          </span>
          <span
            className="text-[10px] block"
            style={{ color: 'var(--voco-text-muted)' }}
          >
            Shown after your morning text
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            data-testid="morning-images-counter"
            className="px-2 py-0.5 rounded-full text-[11px] font-bold border"
            style={{
              backgroundColor: 'var(--voco-bg-surface)',
              borderColor: 'var(--voco-border-subtle, var(--voco-border))',
              color:
                images.length >= MAX_MORNING_IMAGES
                  ? 'var(--voco-accent)'
                  : 'var(--voco-text-secondary)',
            }}
          >
            {images.length} of {MAX_MORNING_IMAGES}
          </span>
          {images.length > 0 && (
            <span
              data-testid="morning-images-storage"
              className="text-[10px] font-medium"
              style={{ color: 'var(--voco-text-muted)' }}
            >
              {formatStorageBytes(totalBytes)}
            </span>
          )}
        </div>
      </div>

      {/* Hidden Multi-Image File Input (uses Android SAF photo picker without extra permissions) */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleFilesSelected}
        className="hidden"
        data-testid="morning-images-file-input"
      />

      {/* Processing Progress Banner */}
      {(isProcessing || isCheckingImages) && (
        <div
          className="px-3 py-2 rounded-xl border text-xs font-medium flex items-center gap-2"
          style={{
            backgroundColor: 'var(--voco-accent-soft)',
            borderColor: 'var(--voco-accent-border)',
            color: 'var(--voco-accent)',
          }}
          data-testid="morning-images-progress"
        >
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
          <span>{progressText || 'Processing images...'}</span>
        </div>
      )}

      {/* Check Images Results & Remove Bad Images Confirmation */}
      {checkStatusMessage && (
        <div
          className="px-3 py-1.5 rounded-control border text-xs font-medium flex items-center justify-between gap-2 bg-voco-success-soft border-voco-success/35 text-voco-success"
          data-testid="morning-images-check-ok"
        >
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>{checkStatusMessage}</span>
          </span>
          <button
            type="button"
            onClick={() => setCheckStatusMessage(null)}
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-control cursor-pointer"
            aria-label="Dismiss check result"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {badImagesReport.length > 0 && (
        <div
          className="p-2.5 rounded-control border text-xs space-y-2 bg-voco-danger-soft border-voco-danger/35 text-voco-danger"
          data-testid="morning-images-bad-report"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="font-bold leading-snug">
                {badImagesReport.length} unreadable{' '}
                {badImagesReport.length === 1 ? 'image' : 'images'} found (
                {badImagesReport.map((b) => `#${b.orderIndex + 1}`).join(', ')})
              </p>
              <p className="text-[11px] opacity-90 mt-0.5">
                Removing them cleans up broken slides without touching words or other images.
              </p>
            </div>
          </div>
          {!confirmCleanBad ? (
            <button
              type="button"
              onClick={() => setConfirmCleanBad(true)}
              data-testid="morning-images-remove-bad-btn"
              className="min-h-[44px] px-3 py-1.5 rounded-control bg-voco-danger hover:opacity-90 text-voco-on-accent font-bold text-xs cursor-pointer"
            >
              Remove bad images
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmCleanBad(false)}
                className="min-h-[44px] px-3 py-1.5 rounded-control border border-voco-danger/40 font-semibold text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmRemoveBadImages}
                data-testid="morning-images-confirm-remove-bad-btn"
                className="min-h-[44px] px-3 py-1.5 rounded-control bg-voco-danger hover:opacity-90 text-voco-on-accent font-bold text-xs cursor-pointer"
              >
                Confirm remove ({badImagesReport.length})
              </button>
            </div>
          )}
        </div>
      )}

      {/* Error / Limit / Decode Failure Banner */}
      {errorBanner && (
        <div
          className="px-3 py-1.5 rounded-control border text-xs flex items-center justify-between gap-2 bg-voco-danger-soft border-voco-danger/35 text-voco-danger"
          data-testid="morning-images-error"
        >
          <div className="flex items-start gap-2 min-w-0 py-1">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-snug">{errorBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-control hover:bg-voco-danger/10 shrink-0 cursor-pointer"
            aria-label="Dismiss message"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Undo Delete Banner */}
      {undoRecord && (
        <div
          className="px-3 py-2 rounded-xl border text-xs flex items-center justify-between gap-2"
          style={{
            backgroundColor: 'var(--voco-bg-surface)',
            borderColor: 'var(--voco-border)',
            color: 'var(--voco-text-primary)',
          }}
          data-testid="morning-images-undo-banner"
        >
          <span className="font-medium truncate">Image removed</span>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleUndoDelete}
              data-testid="morning-images-undo-btn"
              className="px-3 min-h-[44px] rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
              style={{ color: 'var(--voco-accent)' }}
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>Undo</span>
            </button>
            <button
              type="button"
              onClick={() => setUndoRecord(null)}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg cursor-pointer"
              style={{ color: 'var(--voco-text-muted)' }}
              aria-label="Dismiss undo"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 3-Column Thumbnail Grid + Add Images Tile */}
      <div className="grid grid-cols-3 gap-2" data-testid="morning-images-grid">
        {images.map((img, idx) => {
          const url = thumbUrls[img.id];
          const isFirst = idx === 0;
          const isLast = idx === images.length - 1;

          return (
            <div
              key={img.id}
              data-testid={`morning-image-tile-${idx}`}
              className="rounded-2xl border overflow-hidden flex flex-col"
              style={{
                backgroundColor: 'var(--voco-bg-surface)',
                borderColor: 'var(--voco-border)',
              }}
            >
              {/* Square Thumbnail with Visible Error Fallback */}
              <div className="relative aspect-square w-full overflow-hidden">
                {failedThumbIds.has(img.id) ? (
                  <div
                    data-testid={`morning-image-tile-error-${idx}`}
                    className="w-full h-full flex flex-col items-center justify-center p-2 text-center gap-1"
                    style={{
                      backgroundColor: 'var(--voco-bg-card)',
                      color: 'var(--voco-text-muted)',
                    }}
                  >
                    <ImageOff className="w-5 h-5" />
                    <span className="text-[10px] font-bold leading-tight">Unreadable</span>
                  </div>
                ) : url ? (
                  <img
                    src={url}
                    alt={`Morning image ${idx + 1}`}
                    onError={() => handleThumbError(img.id)}
                    className="w-full h-full object-cover block"
                    loading="lazy"
                  />
                ) : (
                  <div
                    className="w-full h-full animate-pulse"
                    style={{ backgroundColor: 'var(--voco-bg-surface-hover)' }}
                  />
                )}

                {/* Order Index Pill */}
                <span
                  className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-black/65 text-white pointer-events-none"
                >
                  {idx + 1}
                </span>

                {/* Delete Button (44x44px hit target) */}
                <button
                  type="button"
                  onClick={() => handleDelete(img.id)}
                  data-testid={`morning-image-delete-${idx}`}
                  aria-label={`Delete image ${idx + 1}`}
                  className="absolute top-0 right-0 min-w-[44px] min-h-[44px] flex items-start justify-end p-1.5 cursor-pointer"
                >
                  <span className="w-7 h-7 rounded-pill bg-voco-scrim text-voco-on-accent flex items-center justify-center shadow-card hover:bg-voco-danger transition-colors">
                    <Trash2 className="w-3.5 h-3.5" />
                  </span>
                </button>
              </div>

              {/* Move Left / Move Right Bar (44px height touch target) */}
              {images.length > 1 && (
                <div
                  className="flex items-center border-t divide-x"
                  style={{
                    borderColor: 'var(--voco-border-subtle, var(--voco-border))',
                    backgroundColor: 'var(--voco-bg-card)',
                  }}
                >
                  <button
                    type="button"
                    disabled={isFirst}
                    onClick={() => handleReorder(img.id, 'left')}
                    data-testid={`morning-image-move-left-${idx}`}
                    aria-label={`Move image ${idx + 1} left`}
                    className="flex-1 min-h-[44px] flex items-center justify-center disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed transition-colors"
                    style={{ color: 'var(--voco-text-secondary)' }}
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={isLast}
                    onClick={() => handleReorder(img.id, 'right')}
                    data-testid={`morning-image-move-right-${idx}`}
                    aria-label={`Move image ${idx + 1} right`}
                    className="flex-1 min-h-[44px] flex items-center justify-center disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed transition-colors"
                    style={{
                      color: 'var(--voco-text-secondary)',
                      borderColor: 'var(--voco-border-subtle, var(--voco-border))',
                    }}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          );
        })}

        {/* Add Images Tile */}
        <button
          type="button"
          onClick={handleOpenPicker}
          disabled={isProcessing}
          data-testid="morning-images-add-btn"
          className={`${
            images.length === 0 ? 'col-span-3 py-4' : 'aspect-square'
          } rounded-2xl border border-dashed flex flex-col items-center justify-center gap-1.5 min-h-[44px] px-2 transition-colors cursor-pointer disabled:opacity-50`}
          style={{
            backgroundColor: 'var(--voco-bg-surface)',
            borderColor:
              images.length >= MAX_MORNING_IMAGES
                ? 'var(--voco-border)'
                : 'var(--voco-accent-border, var(--voco-border))',
            color:
              images.length >= MAX_MORNING_IMAGES
                ? 'var(--voco-text-muted)'
                : 'var(--voco-accent)',
          }}
        >
          <ImagePlus className="w-5 h-5 shrink-0" />
          <span className="text-[11px] font-bold text-center leading-tight">
            {images.length >= MAX_MORNING_IMAGES ? 'Limit reached' : 'Add images'}
          </span>
        </button>
      </div>

      {/* Check stored images action */}
      {images.length > 0 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleCheckImages}
            disabled={isCheckingImages || isProcessing}
            data-testid="morning-images-check-btn"
            className="min-h-[44px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--voco-bg-card)',
              borderColor: 'var(--voco-border)',
              color: 'var(--voco-text-secondary)',
            }}
          >
            <ShieldCheck className="w-3.5 h-3.5" style={{ color: 'var(--voco-accent)' }} />
            <span>Check images</span>
          </button>
        </div>
      )}

      {/* Shuffle Toggle Row */}
      <label
        className="flex items-center justify-between gap-3 pt-1 min-h-[44px] cursor-pointer"
        htmlFor="morning-images-shuffle-toggle"
      >
        <div className="flex items-start gap-2 min-w-0">
          <Shuffle
            className="w-4 h-4 mt-0.5 shrink-0"
            style={{ color: 'var(--voco-accent)' }}
          />
          <div className="min-w-0">
            <span
              className="text-xs font-semibold block"
              style={{ color: 'var(--voco-text-primary)' }}
            >
              Shuffle images each morning
            </span>
            <span
              className="text-[10px] block leading-snug"
              style={{ color: 'var(--voco-text-muted)' }}
            >
              Same order all day; changes tomorrow
            </span>
          </div>
        </div>
        <input
          id="morning-images-shuffle-toggle"
          type="checkbox"
          data-testid="morning-images-shuffle-toggle"
          checked={shuffleImages}
          onChange={(e) => onToggleShuffle(e.target.checked)}
          className="w-4 h-4 rounded shrink-0 cursor-pointer"
          style={{ accentColor: 'var(--voco-accent)' }}
        />
      </label>
    </div>
  );
};
