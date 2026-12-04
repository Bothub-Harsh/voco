import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Download, Upload, FileText, AlertCircle, CheckCircle2, X, Image as ImageIcon } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import {
  exportBackupJson,
  importBackupJson,
  getMorningImagesStorageStats,
  MORNING_IMAGES_UPDATED_EVENT,
} from '../db/indexedDb';
import { formatStorageBytes } from '../services/morningImages';
import { VocoScheduler } from '../services/notifications';
import type { WordSection } from '../types';
import { BulkAddModal } from './BulkAddModal';

interface BackupControlsProps {
  totalWords: number;
  onRefreshWords: () => Promise<unknown>;
  onStatusChange: (message: string, isError?: boolean) => void;
  sections?: WordSection[];
  sectionWordCounts?: Record<string, number>;
  defaultSectionId?: string;
  onCreateSection?: (name: string) => Promise<WordSection>;
}

export const BackupControls: React.FC<BackupControlsProps> = ({
  totalWords,
  onRefreshWords,
  onStatusChange,
  sections = [],
  sectionWordCounts = {},
  defaultSectionId,
  onCreateSection,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [importSummary, setImportSummary] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [includeImages, setIncludeImages] = useState(true);
  const [imageStats, setImageStats] = useState<{ count: number; totalBytes: number }>({
    count: 0,
    totalBytes: 0,
  });

  const refreshImageStats = useCallback(async () => {
    try {
      const stats = await getMorningImagesStorageStats();
      setImageStats({ count: stats.count, totalBytes: stats.totalBytes });
    } catch {
      // Ignore stats error
    }
  }, []);

  useEffect(() => {
    refreshImageStats();
    window.addEventListener(MORNING_IMAGES_UPDATED_EVENT, refreshImageStats);
    return () => {
      window.removeEventListener(MORNING_IMAGES_UPDATED_EVENT, refreshImageStats);
    };
  }, [refreshImageStats]);

  // Base64 JSON expansion is roughly ~1.34x raw compressed blob bytes
  const estimatedJsonImageBytes = Math.round(imageStats.totalBytes * 1.34);

  const handleExport = async () => {
    const exportingImages = includeImages && imageStats.count > 0;
    if (exportingImages) {
      const approxSize = formatStorageBytes(estimatedJsonImageBytes);
      const confirmed = window.confirm(
        `This backup includes ${imageStats.count} Morning Note ${
          imageStats.count === 1 ? 'image' : 'images'
        } (about ${approxSize} added to the backup file). Large files may take a moment to export. Continue?`
      );
      if (!confirmed) return;
    }

    setIsExporting(true);
    setExportSuccess(null);
    setExportError(null);

    try {
      const jsonContent = await exportBackupJson({ includeImages: exportingImages });
      const now = new Date().toISOString().split('T')[0];
      const fileName = `Voco_Backup_${now}.json`;

      if (Capacitor.isNativePlatform()) {
        // ── Android native export via plugin ──
        try {
          const result = await (VocoScheduler as unknown as {
            exportBackup: (opts: { fileName: string; content: string }) => Promise<{
              success: boolean; filePath?: string; message?: string; error?: string;
            }>;
          }).exportBackup({ fileName, content: jsonContent });

          if (result?.success) {
            const msg = result.message || `Saved to Downloads: ${fileName}`;
            setExportSuccess(msg);
            onStatusChange(msg);
          } else {
            throw new Error(result?.error || 'Export failed on device.');
          }
        } catch (nativeErr) {
          const msg = nativeErr instanceof Error ? nativeErr.message : String(nativeErr);
          if (msg.includes('not implemented') || msg.includes('not a function')) {
            _webBlobDownload(jsonContent, fileName);
            const successMsg = `Backup downloaded: ${fileName}`;
            setExportSuccess(successMsg);
            onStatusChange(successMsg);
          } else {
            throw nativeErr;
          }
        }
      } else {
        // ── Web browser export ──
        _webBlobDownload(jsonContent, fileName);
        const successMsg = `Backup exported: ${fileName}`;
        setExportSuccess(successMsg);
        onStatusChange(successMsg);
      }
    } catch (err) {
      const msg = 'Export failed: ' + (err instanceof Error ? err.message : String(err));
      setExportError(msg);
      onStatusChange(msg, true);
    } finally {
      setIsExporting(false);
    }
  };

  function _webBlobDownload(content: string, filename: string) {
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Ask for user confirmation before restoring/merging backup data
    const confirmed = window.confirm(
      'Are you sure you want to import this vocabulary backup? Valid words will be safely merged into your vocabulary without overwriting or losing existing words.'
    );
    if (!confirmed) {
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setImportSummary(null);
    setImportError(null);

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const text = event.target?.result as string;
        const result = await importBackupJson(text);
        await onRefreshWords();

        let summaryMsg = `Successfully imported ${result.importedCount} word${
          result.importedCount === 1 ? '' : 's'
        }.`;
        if (result.sectionsImported && result.sectionsImported > 0) {
          summaryMsg += ` ${result.sectionsImported} section${
            result.sectionsImported === 1 ? '' : 's'
          } imported.`;
        }
        if (result.imagesImported && result.imagesImported > 0) {
          summaryMsg += ` ${result.imagesImported} morning image${
            result.imagesImported === 1 ? '' : 's'
          } imported.`;
        }
        if (result.imagesSkipped && result.imagesSkipped > 0) {
          summaryMsg += ` ${result.imagesSkipped} image${
            result.imagesSkipped === 1 ? '' : 's'
          } skipped${result.imageLimitReached ? ' (limit/duplicate)' : ' (already saved)'}.`;
        }
        if (result.skippedCount > 0) {
          summaryMsg += ` ${result.skippedCount} duplicate${
            result.skippedCount === 1 ? '' : 's'
          } skipped.`;
        }
        if (result.errors.length > 0) {
          summaryMsg += ` ${result.errors.length} invalid item${
            result.errors.length === 1 ? '' : 's'
          } ignored.`;
        }

        await refreshImageStats();
        setImportSummary(summaryMsg);
        onStatusChange(`Imported ${result.importedCount} words locally`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Import failed';
        setImportError(msg);
        onStatusChange('Import failed: ' + msg, true);
      } finally {
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-2.5">
      {/* Include Morning Note Images Option (shown when images exist) */}
      {imageStats.count > 0 && (
        <label
          className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl border cursor-pointer min-h-[44px]"
          style={{
            backgroundColor: 'var(--voco-bg-card)',
            borderColor: 'var(--voco-border-subtle, var(--voco-border))',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <ImageIcon className="w-4 h-4 shrink-0" style={{ color: 'var(--voco-accent)' }} />
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate" style={{ color: 'var(--voco-text-primary)' }}>
                Include Morning Note images
              </p>
              <p className="text-[10px]" style={{ color: 'var(--voco-text-muted)' }}>
                {imageStats.count} {imageStats.count === 1 ? 'image' : 'images'} • ~{formatStorageBytes(estimatedJsonImageBytes)} in backup
              </p>
            </div>
          </div>
          <input
            type="checkbox"
            data-testid="backup-include-images-toggle"
            checked={includeImages}
            onChange={(e) => setIncludeImages(e.target.checked)}
            className="w-4 h-4 rounded shrink-0 cursor-pointer"
            style={{ accentColor: 'var(--voco-accent)' }}
          />
        </label>
      )}

      {/* 3 Visual Actions: Export, Import, Add Text */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={handleExport}
          disabled={(totalWords === 0 && imageStats.count === 0) || isExporting}
          className="flex flex-col items-center justify-center p-3 rounded-2xl border border-slate-300 dark:border-[#3E4452] hover:border-slate-400 dark:hover:border-[#4F5568] bg-white dark:bg-[#1B1D25] hover:bg-slate-50 dark:hover:bg-[#252834] active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed transition-all shadow-xs group"
          title={totalWords === 0 && imageStats.count === 0 ? 'Save a word or image to export' : 'Export vocabulary to JSON'}
        >
          <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-[#6554F5]/15 text-[#6554F5] dark:text-[#8875F5] flex items-center justify-center mb-1.5 group-hover:scale-105 transition-transform">
            <Download className="w-4 h-4" />
          </div>
          <span className="text-xs font-bold text-slate-800 dark:text-[#F1F1F5]">
            {isExporting ? 'Exporting…' : 'Export'}
          </span>
          <span className="text-[10px] text-slate-500 dark:text-[#A5A8B5] mt-0.5">
            Save JSON
          </span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleFileChange}
          className="hidden"
          id="backup-import-input"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex flex-col items-center justify-center p-3 rounded-2xl border border-slate-300 dark:border-[#3E4452] hover:border-slate-400 dark:hover:border-[#4F5568] bg-white dark:bg-[#1B1D25] hover:bg-slate-50 dark:hover:bg-[#252834] active:scale-[0.98] transition-all shadow-xs group"
          title="Import vocabulary from a JSON backup file"
        >
          <div className="w-9 h-9 rounded-xl bg-sky-50 dark:bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center mb-1.5 group-hover:scale-105 transition-transform">
            <Upload className="w-4 h-4" />
          </div>
          <span className="text-xs font-bold text-slate-800 dark:text-[#F1F1F5]">
            Import
          </span>
          <span className="text-[10px] text-slate-500 dark:text-[#A5A8B5] mt-0.5">
            Restore file
          </span>
        </button>

        <button
          type="button"
          onClick={() => setShowBulkModal(true)}
          className="flex flex-col items-center justify-center p-3 rounded-2xl border border-indigo-300 dark:border-[#6554F5]/50 hover:border-[#6554F5] dark:hover:border-[#8875F5] bg-indigo-50/70 dark:bg-[#6554F5]/15 hover:bg-indigo-100/70 dark:hover:bg-[#6554F5]/25 active:scale-[0.98] transition-all shadow-xs group"
          title="Add multiple words by typing or pasting a list"
        >
          <div className="w-9 h-9 rounded-xl bg-indigo-100 dark:bg-[#6554F5]/25 text-[#6554F5] dark:text-[#8875F5] flex items-center justify-center mb-1.5 group-hover:scale-105 transition-transform">
            <FileText className="w-4 h-4" />
          </div>
          <span className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
            Add Text
          </span>
          <span className="text-[10px] text-indigo-600 dark:text-[#8875F5] mt-0.5">
            Bulk words
          </span>
        </button>
      </div>

      {/* Export success banner */}
      {exportSuccess && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/60 rounded-xl text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{exportSuccess}</span>
          </div>
          <button
            type="button"
            onClick={() => setExportSuccess(null)}
            className="text-emerald-600 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-200 p-0.5 rounded"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Export error banner */}
      {exportError && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-800/60 rounded-xl text-xs text-rose-800 dark:text-rose-300 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            <span>{exportError}</span>
          </div>
          <button
            type="button"
            onClick={() => setExportError(null)}
            className="text-rose-600 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-200 p-0.5 rounded"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Import success banner */}
      {importSummary && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/60 rounded-xl text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{importSummary}</span>
          </div>
          <button
            type="button"
            onClick={() => setImportSummary(null)}
            className="text-emerald-600 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-200 p-0.5 rounded"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Import error banner */}
      {importError && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-800/60 rounded-xl text-xs text-rose-800 dark:text-rose-300 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
            <span>{importError}</span>
          </div>
          <button
            type="button"
            onClick={() => setImportError(null)}
            className="text-rose-600 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-200 p-0.5 rounded"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {/* Bulk Add Modal */}
      <BulkAddModal
        isOpen={showBulkModal}
        onClose={() => setShowBulkModal(false)}
        onWordsAdded={onRefreshWords}
        sections={sections}
        sectionWordCounts={sectionWordCounts}
        defaultSectionId={defaultSectionId}
        onCreateSection={onCreateSection}
        totalWordsCount={totalWords}
      />
    </div>
  );
};
