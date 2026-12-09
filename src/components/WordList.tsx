import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Trash2,
  HelpCircle,
  Calendar,
  Sparkles,
  Edit3,
  RotateCw,
  AlertCircle,
  X,
  Search,
  Volume2,
  MoreVertical,
  CheckSquare,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Plus,
  Tag,
  FolderPlus,
  FolderMinus,
  GitMerge,
  RotateCcw,
  ChevronRight,
  ArrowLeft,
  Info,
} from 'lucide-react';
import type { VocabularyWord, WordSection } from '../types';
import {
  ALL_WORDS_SECTION_ID,
  DEFAULT_ALL_WORDS_SECTION,
  type MergeSectionResult,
  type DeleteSectionResult,
} from '../db/indexedDb';
import { EditWordModal } from './EditWordModal';
import { FormattedMeaning } from './FormattedMeaning';
import { BottomSheet } from './BottomSheet';
import { speak, stopSpeech, isTtsAvailable } from '../services/tts';
import { useStyle } from '../services/style';
import { useStoryCooldownSeconds } from '../services/storyCooldown';

const CARD_DATE_FORMATTER = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
});
const formattedDateCache = new Map<number, string>();

function formatCardDate(timestamp: number): string {
  const cached = formattedDateCache.get(timestamp);
  if (cached !== undefined) return cached;
  const formatted = CARD_DATE_FORMATTER.format(timestamp);
  if (formattedDateCache.size >= 2000) {
    const oldest = formattedDateCache.keys().next().value;
    if (oldest !== undefined) formattedDateCache.delete(oldest);
  }
  formattedDateCache.set(timestamp, formatted);
  return formatted;
}

const CreateStoryButton: React.FC<{
  onCreateStory: () => void;
  externalCooldownSeconds?: number;
}> = ({ onCreateStory, externalCooldownSeconds }) => {
  const cooldownSeconds = useStoryCooldownSeconds(externalCooldownSeconds);
  if (cooldownSeconds > 0) {
    return (
      <button
        type="button"
        disabled={true}
        className="w-full min-h-[44px] py-2.5 px-4 bg-voco-surface border border-voco-border text-voco-secondary rounded-card font-bold text-xs sm:text-sm cursor-not-allowed opacity-80 flex items-center justify-center space-x-2"
      >
        <Clock className="w-3.5 h-3.5" />
        <span>
          Create another story in{' '}
          {`${Math.floor(cooldownSeconds / 60)
            .toString()
            .padStart(2, '0')}:${(cooldownSeconds % 60).toString().padStart(2, '0')}`}
        </span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={onCreateStory}
      className="w-full min-h-[44px] py-2.5 px-4 bg-voco-card border-2 border-voco-accent-border hover:border-voco-accent hover:bg-voco-hover text-voco-accent rounded-card font-bold text-xs sm:text-sm transition-colors flex items-center justify-center space-x-2 cursor-pointer"
    >
      <span>📖</span>
      <span>Create Story</span>
    </button>
  );
};

interface WordListProps {
  words: VocabularyWord[];
  onOpenQuiz: (word: VocabularyWord) => void;
  onPracticeAll?: () => void;
  onCreateStory?: () => void;
  storyCooldownSeconds?: number;
  onDeleteWord: (id: string, word: string) => Promise<void>;
  onDeleteBatch?: (ids: string[]) => Promise<void>;
  onUpdateWord: (word: VocabularyWord) => Promise<void>;
  onRefreshWord: (word: VocabularyWord) => Promise<void>;
  refreshingWordId: string | null;
  refreshError: { wordId: string; message: string } | null;
  onClearRefreshError: (wordId: string) => void;
  highlightedWordId?: string | null;
  // Word Sections Props
  sections?: WordSection[];
  activeSectionId?: string;
  onSelectSection?: (id: string) => void;
  sectionWordCounts?: Record<string, number>;
  onCreateSection?: (name: string) => Promise<void>;
  onRenameSection?: (id: string, newName: string) => Promise<void>;
  onDeleteSection?: (id: string) => Promise<DeleteSectionResult>;
  onMergeSections?: (sourceId: string, targetId: string, deleteSource: boolean) => Promise<MergeSectionResult>;
  onUndoMerge?: (mergeResult: MergeSectionResult) => Promise<void>;
  onUndoDelete?: (deleteResult: DeleteSectionResult) => Promise<void>;
  onAddWordsToSection?: (wordIds: string[], sectionId: string) => Promise<void>;
  onRemoveWordsFromSection?: (wordIds: string[], sectionId: string) => Promise<void>;
  onManageWordSections?: (wordId: string, sectionIds: string[]) => Promise<void>;
  wordSectionMap?: Record<string, string[]>;
  onSelectionModeChange?: (active: boolean) => void;
}

export const WordList: React.FC<WordListProps> = ({
  words,
  onOpenQuiz,
  onPracticeAll,
  onCreateStory,
  storyCooldownSeconds,
  onDeleteWord,
  onDeleteBatch,
  onUpdateWord,
  onRefreshWord,
  refreshingWordId,
  refreshError,
  onClearRefreshError,
  highlightedWordId,
  sections = [DEFAULT_ALL_WORDS_SECTION],
  activeSectionId = ALL_WORDS_SECTION_ID,
  onSelectSection,
  sectionWordCounts = {},
  onCreateSection,
  onRenameSection,
  onDeleteSection,
  onMergeSections,
  onUndoMerge,
  onUndoDelete,
  onAddWordsToSection,
  onRemoveWordsFromSection,
  onManageWordSections,
  wordSectionMap = {},
  onSelectionModeChange,
}) => {
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingWord, setEditingWord] = useState<VocabularyWord | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  // Multi-selection state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeletingBatch, setIsDeletingBatch] = useState(false);

  // Section Modals & Popups State
  const [showCreateSectionModal, setShowCreateSectionModal] = useState(false);
  const [newSectionName, setNewSectionName] = useState('');
  const [sectionError, setSectionError] = useState<string | null>(null);
  const [manageSectionsWord, setManageSectionsWord] = useState<VocabularyWord | null>(null);
  const [manageSelectedSectionIds, setManageSelectedSectionIds] = useState<string[]>([]);
  const [showBatchAddModal, setShowBatchAddModal] = useState(false);
  const [batchTargetSectionId, setBatchTargetSectionId] = useState<string>('');

  // ─── Section Action Bottom Sheet State ───
  type SheetMode = 'options' | 'merge_select_target' | 'merge_confirm' | 'rename' | 'delete' | 'all_words_info';
  const [actionSheetSection, setActionSheetSection] = useState<WordSection | null>(null);
  const [sheetMode, setSheetMode] = useState<SheetMode>('options');
  const [mergeTargetSectionId, setMergeTargetSectionId] = useState<string>('');
  const [deleteSourceAfterMerge, setDeleteSourceAfterMerge] = useState<boolean>(false);
  const [renameInputName, setRenameInputName] = useState<string>('');
  const [actionSheetError, setActionSheetError] = useState<string | null>(null);
  const [isSubmittingAction, setIsSubmittingAction] = useState<boolean>(false);

  // ─── Undo Toast State ───
  interface UndoToastState {
    type: 'merge' | 'delete';
    message: string;
    mergeResult?: MergeSectionResult;
    deleteResult?: DeleteSectionResult;
  }
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);
  const undoToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const ttsAvailable = isTtsAvailable();
  const { style: activeStyle } = useStyle();
  const isEditorial = activeStyle === 'editorial';
  const isPlayful = activeStyle === 'playful';

  const userSections = useMemo(
    () => sections.filter((s) => s.id !== ALL_WORDS_SECTION_ID),
    [sections]
  );

  const activeSection = useMemo(
    () => sections.find((s) => s.id === activeSectionId) || DEFAULT_ALL_WORDS_SECTION,
    [sections, activeSectionId]
  );

  // Close Bottom Sheet on Escape key
  const closeActionSheet = useCallback(() => {
    setActionSheetSection(null);
    setSheetMode('options');
    setMergeTargetSectionId('');
    setDeleteSourceAfterMerge(false);
    setActionSheetError(null);
    setIsSubmittingAction(false);
  }, []);

  // Bottom Sheet manages its own Escape, popstate, scroll-lock, and focus restoration.

  // Prune any selected word IDs that no longer exist after external refreshes
  useEffect(() => {
    const validIds = new Set(words.map((w) => w.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
    if (words.length === 0) {
      setIsSelectionMode(false);
    }
  }, [words]);

  const selectionActiveForParent = words.length > 0 && (isSelectionMode || selectedIds.size > 0);
  useEffect(() => {
    onSelectionModeChange?.(selectionActiveForParent);
  }, [selectionActiveForParent, onSelectionModeChange]);

  // Undo Toast Timer Auto-Dismiss
  const showUndoToast = useCallback((toast: UndoToastState) => {
    if (undoToastTimerRef.current) {
      clearTimeout(undoToastTimerRef.current);
    }
    setUndoToast(toast);
    undoToastTimerRef.current = setTimeout(() => {
      setUndoToast(null);
    }, 8000);
  }, []);

  const handleDismissUndoToast = useCallback(() => {
    if (undoToastTimerRef.current) {
      clearTimeout(undoToastTimerRef.current);
      undoToastTimerRef.current = null;
    }
    setUndoToast(null);
  }, []);

  useEffect(() => {
    return () => {
      if (undoToastTimerRef.current) {
        clearTimeout(undoToastTimerRef.current);
      }
    };
  }, []);

  const handlePerformUndo = async () => {
    if (!undoToast) return;
    const currentToast = undoToast;
    handleDismissUndoToast();
    try {
      if (currentToast.type === 'merge' && currentToast.mergeResult && onUndoMerge) {
        await onUndoMerge(currentToast.mergeResult);
      } else if (currentToast.type === 'delete' && currentToast.deleteResult && onUndoDelete) {
        await onUndoDelete(currentToast.deleteResult);
      }
    } catch (err) {
      alert('Could not undo action: ' + (err instanceof Error ? err.message : String(err)));
    }
  };

  // Body scroll lock, Escape, Android back, and focus are managed by BottomSheet.

  const handleSpeak = useCallback(async (word: VocabularyWord) => {
    if (speakingId === word.id) {
      await stopSpeech();
      setSpeakingId(null);
      return;
    }
    setSpeakingId(word.id);
    try {
      await speak(word.word);
    } finally {
      setTimeout(() => setSpeakingId(null), 2500);
    }
  }, [speakingId]);

  // Filter words by active section first
  const sectionWords = useMemo(() => {
    if (!activeSectionId || activeSectionId === ALL_WORDS_SECTION_ID) {
      return words;
    }
    return words.filter((w) => {
      const secIds = wordSectionMap[w.id] || [];
      return secIds.includes(activeSectionId);
    });
  }, [words, activeSectionId, wordSectionMap]);

  // Filter by search query within the selected section
  const filteredWords = useMemo(() => {
    if (!searchQuery.trim()) return sectionWords;
    const q = searchQuery.toLowerCase().trim();
    return sectionWords.filter(
      (w) =>
        w.word.toLowerCase().includes(q) ||
        w.meaning.toLowerCase().includes(q) ||
        (w.hindiMeaning && w.hindiMeaning.toLowerCase().includes(q))
    );
  }, [sectionWords, searchQuery]);

  const handleDeleteClick = async (word: VocabularyWord) => {
    if (window.confirm(`Are you sure you want to delete "${word.word}" from your vocabulary?`)) {
      setDeletingId(word.id);
      try {
        await onDeleteWord(word.id, word.word);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.delete(word.id);
          return next;
        });
      } finally {
        setDeletingId(null);
      }
    }
  };

  // Selection handlers
  const toggleSelect = (id: string) => {
    setIsSelectionMode(true);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSelectAll = () => {
    setIsSelectionMode(true);
    if (selectedIds.size === filteredWords.length && selectedIds.size > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredWords.map((w) => w.id)));
    }
  };

  const handleCancelSelection = () => {
    setSelectedIds(new Set());
    setIsSelectionMode(false);
  };

  const handleDeleteSelectedClick = () => {
    if (selectedIds.size === 0) {
      alert('Please select at least one word to delete.');
      return;
    }
    setShowDeleteConfirm(true);
  };

  const handleConfirmBatchDelete = async () => {
    const idsToDelete = Array.from(selectedIds);
    if (idsToDelete.length === 0) return;

    setIsDeletingBatch(true);
    try {
      if (onDeleteBatch) {
        await onDeleteBatch(idsToDelete);
      } else {
        for (const id of idsToDelete) {
          const wordObj = words.find((w) => w.id === id);
          await onDeleteWord(id, wordObj?.word || '');
        }
      }
      setSelectedIds(new Set());
      setIsSelectionMode(false);
      setShowDeleteConfirm(false);
    } catch (err) {
      alert('Failed to delete selected words: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setIsDeletingBatch(false);
    }
  };

  // ─── Section CRUD Handlers ───
  const handleOpenCreateSection = () => {
    setNewSectionName('');
    setSectionError(null);
    setShowCreateSectionModal(true);
  };

  const handleCreateSectionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newSectionName.trim();
    if (!trimmed) {
      setSectionError('Section name cannot be empty.');
      return;
    }
    if (trimmed.length > 30) {
      setSectionError('Section name cannot exceed 30 characters.');
      return;
    }
    try {
      if (onCreateSection) {
        await onCreateSection(trimmed);
      }
      setShowCreateSectionModal(false);
      setNewSectionName('');
      setSectionError(null);
    } catch (err) {
      setSectionError(err instanceof Error ? err.message : 'Failed to create section.');
    }
  };

  const openSectionActionSheet = (sec: WordSection) => {
    setActionSheetSection(sec);
    setSheetMode('options');
    setMergeTargetSectionId('');
    setDeleteSourceAfterMerge(false);
    setRenameInputName(sec.name);
    setActionSheetError(null);
    setIsSubmittingAction(false);
  };

  const openAllWordsInfoSheet = () => {
    setActionSheetSection(DEFAULT_ALL_WORDS_SECTION);
    setSheetMode('all_words_info');
    setActionSheetError(null);
    setIsSubmittingAction(false);
  };

  const handlePerformRename = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!actionSheetSection) return;
    const trimmed = renameInputName.trim();
    if (!trimmed) {
      setActionSheetError('Section name cannot be empty.');
      return;
    }
    if (trimmed.length > 30) {
      setActionSheetError('Section name cannot exceed 30 characters.');
      return;
    }
    const duplicate = sections.some(
      (s) => s.id !== actionSheetSection.id && s.nameLower === trimmed.toLowerCase()
    );
    if (duplicate) {
      setActionSheetError('A section with this name already exists.');
      return;
    }
    setIsSubmittingAction(true);
    setActionSheetError(null);
    try {
      if (onRenameSection) {
        await onRenameSection(actionSheetSection.id, trimmed);
      }
      closeActionSheet();
    } catch (err) {
      setActionSheetError(err instanceof Error ? err.message : 'Failed to rename section.');
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const handlePerformMerge = async () => {
    if (!actionSheetSection || !mergeTargetSectionId) return;
    setIsSubmittingAction(true);
    setActionSheetError(null);
    try {
      if (onMergeSections) {
        const result = await onMergeSections(
          actionSheetSection.id,
          mergeTargetSectionId,
          deleteSourceAfterMerge
        );
        closeActionSheet();
        showUndoToast({
          type: 'merge',
          message: `Merged ${result.wordsMovedCount} word${result.wordsMovedCount === 1 ? '' : 's'} into "${result.targetSection.name}"`,
          mergeResult: result,
        });
      }
    } catch (err) {
      setActionSheetError(err instanceof Error ? err.message : 'Failed to merge sections.');
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const handlePerformDelete = async () => {
    if (!actionSheetSection) return;
    setIsSubmittingAction(true);
    setActionSheetError(null);
    try {
      if (onDeleteSection) {
        const result = await onDeleteSection(actionSheetSection.id);
        if (activeSectionId === actionSheetSection.id && onSelectSection) {
          onSelectSection(ALL_WORDS_SECTION_ID);
        }
        closeActionSheet();
        showUndoToast({
          type: 'delete',
          message: `Deleted section "${result.deletedSection.name}"`,
          deleteResult: result,
        });
      }
    } catch (err) {
      setActionSheetError(err instanceof Error ? err.message : 'Failed to delete section.');
    } finally {
      setIsSubmittingAction(false);
    }
  };

  // Manage Word Sections Modal
  const handleOpenManageSections = (word: VocabularyWord) => {
    setManageSectionsWord(word);
    const currentSecIds = wordSectionMap[word.id] || [];
    setManageSelectedSectionIds(currentSecIds.filter((id) => id !== ALL_WORDS_SECTION_ID));
  };

  const handleToggleSectionForWord = (secId: string) => {
    setManageSelectedSectionIds((prev) =>
      prev.includes(secId) ? prev.filter((id) => id !== secId) : [...prev, secId]
    );
  };

  const handleSaveWordSections = async () => {
    if (!manageSectionsWord) return;
    try {
      if (onManageWordSections) {
        await onManageWordSections(manageSectionsWord.id, manageSelectedSectionIds);
      }
      setManageSectionsWord(null);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to update sections.');
    }
  };

  // Batch Add to Section
  const handleConfirmBatchAdd = async () => {
    if (!batchTargetSectionId || selectedIds.size === 0) return;
    try {
      if (onAddWordsToSection) {
        await onAddWordsToSection(Array.from(selectedIds), batchTargetSectionId);
      }
      setShowBatchAddModal(false);
      setBatchTargetSectionId('');
      handleCancelSelection();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to add words to section.');
    }
  };

  // Batch Remove from active Section
  const handleBatchRemoveFromCurrentSection = async () => {
    if (activeSectionId === ALL_WORDS_SECTION_ID || selectedIds.size === 0) return;
    const confirmed = window.confirm(
      `Remove ${selectedIds.size} word${selectedIds.size === 1 ? '' : 's'} from "${activeSection.name}"? Words will remain saved in All Words.`
    );
    if (!confirmed) return;

    try {
      if (onRemoveWordsFromSection) {
        await onRemoveWordsFromSection(Array.from(selectedIds), activeSectionId);
      }
      handleCancelSelection();
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to remove words from section.');
    }
  };

  if (words.length === 0) {
    return (
      <div className="animate-fade-in-up">
        <div className="bg-voco-card rounded-card shadow-card border border-voco-border p-10 text-center transition-colors">
          <div className="w-14 h-14 bg-voco-accent-soft text-voco-accent rounded-card flex items-center justify-center mx-auto mb-4 border border-voco-accent-border">
            <Sparkles className="w-7 h-7" />
          </div>
          <h3 className="text-base font-bold text-voco-primary mb-1.5">
            No words saved yet
          </h3>
          <p className="text-sm text-voco-muted max-w-xs mx-auto leading-relaxed">
            Go to the <strong className="text-voco-secondary">Add Words</strong> tab to start building your vocabulary.
          </p>
        </div>
      </div>
    );
  }

  const isSelectionActive = isSelectionMode || selectedIds.size > 0;

  return (
    <div className="space-y-3 relative">
      {/* ━━ Sticky Top Selection Toolbar (pinned at TOP while scrolling) ━━ */}
      {isSelectionActive && (
        <div className="sticky top-0 z-30 bg-voco-page/95 py-2 px-3 rounded-card border border-voco-accent-border shadow-elevated flex items-center justify-between gap-1.5 flex-wrap">
          <div className="flex items-center space-x-1 min-w-0">
            <button
              type="button"
              onClick={handleCancelSelection}
              className="min-w-[44px] min-h-[44px] -my-1.5 -ml-1 flex items-center justify-center rounded-control text-voco-muted hover:text-voco-primary hover:bg-voco-hover transition-colors shrink-0 cursor-pointer"
              title="Cancel selection"
              aria-label="Cancel selection"
            >
              <X className="w-4 h-4" />
            </button>
            <span className="font-bold text-xs text-voco-primary truncate">
              {selectedIds.size} {selectedIds.size === 1 ? 'word' : 'words'}
            </span>
          </div>

          <div className="flex items-center space-x-1.5 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={handleSelectAll}
              className="min-h-[44px] px-2.5 py-1.5 text-xs font-semibold text-voco-accent hover:bg-voco-accent-soft rounded-control transition-colors cursor-pointer"
            >
              {selectedIds.size === filteredWords.length && selectedIds.size > 0 ? 'Deselect All' : 'Select All'}
            </button>

            {/* Add to section button */}
            <button
              type="button"
              onClick={() => {
                if (selectedIds.size === 0) return;
                setBatchTargetSectionId(userSections[0]?.id || '');
                setShowBatchAddModal(true);
              }}
              disabled={selectedIds.size === 0 || userSections.length === 0}
              className="min-h-[44px] inline-flex items-center space-x-1 px-2.5 py-1.5 bg-voco-accent-soft hover:bg-voco-hover text-voco-accent disabled:opacity-40 rounded-control text-xs font-semibold border border-voco-accent-border transition-colors cursor-pointer"
              title={userSections.length === 0 ? 'Create a section first' : 'Add selected words to a section'}
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Add to section</span>
            </button>

            {/* Remove from section button (only when viewing a specific section) */}
            {activeSectionId !== ALL_WORDS_SECTION_ID && (
              <button
                type="button"
                onClick={handleBatchRemoveFromCurrentSection}
                disabled={selectedIds.size === 0}
                className="min-h-[44px] inline-flex items-center space-x-1 px-2.5 py-1.5 bg-voco-warning-soft hover:opacity-90 text-voco-warning disabled:opacity-40 rounded-control text-xs font-semibold border border-voco-warning/30 transition-colors cursor-pointer"
                title="Remove selected words from this section"
              >
                <FolderMinus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Remove</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleDeleteSelectedClick}
              disabled={selectedIds.size === 0}
              className="min-h-[44px] inline-flex items-center space-x-1 px-3 py-1.5 bg-voco-danger hover:opacity-90 disabled:opacity-40 text-voco-on-accent rounded-control text-xs font-semibold shadow-xs transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </div>
        </div>
      )}

      {/* ━━ Section Chips (Horizontally Scrollable) ━━ */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 pt-0.5 no-scrollbar">
        {/* All Words Chip */}
        <button
          type="button"
          onClick={() => onSelectSection && onSelectSection(ALL_WORDS_SECTION_ID)}
          className={`shrink-0 min-h-[44px] inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-pill text-xs font-bold transition-colors border cursor-pointer ${
            activeSectionId === ALL_WORDS_SECTION_ID
              ? 'bg-voco-accent text-voco-on-accent border-voco-accent shadow-xs'
              : 'bg-voco-card text-voco-secondary border-voco-border hover:border-voco-border-strong'
          }`}
        >
          <span>All Words</span>
          <span
            className={`text-[10px] px-1.5 py-0.5 rounded-pill font-semibold ${
              activeSectionId === ALL_WORDS_SECTION_ID
                ? 'bg-voco-on-accent/20 text-voco-on-accent'
                : 'bg-voco-surface text-voco-muted'
            }`}
          >
            {words.length}
          </span>
        </button>

        {/* User Sections Chips */}
        {userSections.map((sec) => {
          const isActive = activeSectionId === sec.id;
          const count = sectionWordCounts[sec.id] || 0;
          return (
            <div
              key={sec.id}
              className={`shrink-0 min-h-[44px] inline-flex items-center rounded-pill text-xs font-bold transition-colors border pl-3 pr-1 ${
                isActive
                  ? 'bg-voco-accent text-voco-on-accent border-voco-accent shadow-xs'
                  : 'bg-voco-card text-voco-secondary border-voco-border hover:border-voco-border-strong'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectSection && onSelectSection(sec.id)}
                className="min-h-[40px] inline-flex items-center space-x-1.5 py-1 cursor-pointer focus:outline-none"
              >
                <span className="truncate max-w-[120px]">{sec.name}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-pill font-semibold ${
                    isActive
                      ? 'bg-voco-on-accent/20 text-voco-on-accent'
                      : 'bg-voco-surface text-voco-muted'
                  }`}
                >
                  {count}
                </span>
              </button>

              {/* Three-Dot Menu Button on Chip */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  openSectionActionSheet(sec);
                }}
                className={`ml-0.5 min-w-[44px] min-h-[44px] -my-1 -mr-0.5 flex items-center justify-center rounded-pill transition-colors cursor-pointer ${
                  isActive
                    ? 'text-voco-on-accent/85 hover:text-voco-on-accent hover:bg-voco-on-accent/20'
                    : 'text-voco-muted hover:text-voco-primary hover:bg-voco-surface active:bg-voco-hover'
                }`}
                title={`Manage "${sec.name}"`}
                aria-label={`Manage "${sec.name}"`}
              >
                <MoreVertical className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}

        {/* Add Section Button */}
        <button
          type="button"
          onClick={handleOpenCreateSection}
          className="shrink-0 min-h-[44px] inline-flex items-center space-x-1 px-3 py-2 rounded-pill text-xs font-semibold bg-voco-accent-soft text-voco-accent border border-dashed border-voco-accent-border hover:bg-voco-hover transition-colors cursor-pointer"
          title="Create a new word section"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Section</span>
        </button>
      </div>

      {/* Section header with count and Three-Dot Menu */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center space-x-2">
          <h2 className="text-sm font-bold text-voco-primary tracking-tight">
            {activeSection.name}
            <span className="ml-2 text-xs font-semibold text-voco-muted bg-voco-surface border border-voco-subtle px-2 py-0.5 rounded-pill">
              {sectionWords.length}
            </span>
          </h2>
          {filteredWords.length !== sectionWords.length && (
            <span className="text-[10px] text-voco-muted font-medium">
              Showing {filteredWords.length} of {sectionWords.length}
            </span>
          )}
        </div>

        {/* Three-Dot Menu Button */}
        <button
          type="button"
          onClick={() => {
            if (activeSection.id === ALL_WORDS_SECTION_ID) {
              openAllWordsInfoSheet();
            } else {
              openSectionActionSheet(activeSection);
            }
          }}
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-control border border-voco-border bg-voco-card text-voco-secondary hover:text-voco-primary hover:bg-voco-hover transition-colors shadow-xs cursor-pointer"
          title={activeSection.id === ALL_WORDS_SECTION_ID ? 'All Words options' : `Manage "${activeSection.name}"`}
          aria-label={activeSection.id === ALL_WORDS_SECTION_ID ? 'All Words options' : `Manage "${activeSection.name}"`}
        >
          <MoreVertical className="w-4 h-4" />
        </button>
      </div>

      {/* Search bar */}
      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-voco-muted pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={`Search ${activeSection.name}...`}
          className="w-full min-h-[44px] pl-10 pr-11 py-2.5 text-sm rounded-control border border-voco-border bg-voco-card hover:border-voco-border-strong focus:outline-none focus:ring-2 focus:ring-voco-accent-ring focus:border-voco-accent transition-colors text-voco-primary placeholder:text-voco-muted shadow-xs"
          autoComplete="off"
          spellCheck="false"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="absolute right-0.5 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-voco-muted hover:text-voco-primary transition-colors cursor-pointer"
            aria-label="Clear search"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* No search results */}
      {filteredWords.length === 0 && searchQuery.trim() && (
        <div className="bg-voco-card rounded-card shadow-card border border-voco-border p-8 text-center transition-colors">
          <Search className="w-8 h-8 text-voco-muted mx-auto mb-2" />
          <p className="text-sm text-voco-secondary font-medium">
            No words matching &ldquo;{searchQuery}&rdquo;
          </p>
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            className="mt-2 min-h-[44px] px-3 text-xs text-voco-accent hover:underline font-semibold cursor-pointer"
          >
            Clear search
          </button>
        </div>
      )}

      {/* Empty section state */}
      {filteredWords.length === 0 && !searchQuery.trim() && (
        <div className="bg-voco-card rounded-card shadow-card border border-voco-border p-8 text-center transition-colors">
          <FolderPlus className="w-8 h-8 text-voco-muted mx-auto mb-2" />
          <h3 className="text-sm font-bold text-voco-primary mb-1">
            No words in &ldquo;{activeSection.name}&rdquo;
          </h3>
          <p className="text-xs text-voco-muted max-w-xs mx-auto leading-relaxed">
            Add words from the Add Words tab or select words from &ldquo;All Words&rdquo; to add them to this section.
          </p>
        </div>
      )}

      {/* ━━ Practice Section Words Button ━━ */}
      {sectionWords.length > 0 && !isSelectionActive && onPracticeAll && (
        <div className="pt-0.5 flex flex-col gap-2">
          <button
            type="button"
            onClick={onPracticeAll}
            data-testid="practice-section-btn"
            className="w-full min-h-[44px] py-2.5 px-4 bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent rounded-card font-bold text-xs sm:text-sm shadow-elevated transition-colors flex items-center justify-center space-x-2 border border-voco-accent-border cursor-pointer"
            style={{
              backgroundImage:
                'linear-gradient(to right, var(--voco-accent), var(--voco-accent-hover))',
            }}
          >
            <Sparkles className="w-4 h-4 text-voco-on-accent/90 animate-pulse" />
            <span>
              Practice {activeSectionId === ALL_WORDS_SECTION_ID ? 'All Words' : activeSection.name} ({sectionWords.length})
            </span>
          </button>
          {onCreateStory && words.length >= 2 && (
            <CreateStoryButton
              onCreateStory={onCreateStory}
              externalCooldownSeconds={storyCooldownSeconds}
            />
          )}
        </div>
      )}

      {/* Word cards */}
      <div
        className={
          isEditorial
            ? 'bg-voco-card border-y border-voco-border divide-y divide-voco-border'
            : 'grid gap-3'
        }
      >
        {filteredWords.map((item) => {
          const dateStr = formatCardDate(item.dateAdded);
          const isRefreshing = refreshingWordId === item.id;
          const isHighlighted = highlightedWordId === item.id;
          const hasError = refreshError && refreshError.wordId === item.id;
          const isSelected = selectedIds.has(item.id);
          const itemSectionIds = wordSectionMap[item.id] || [];
          const itemSections = userSections.filter((s) => itemSectionIds.includes(s.id));

          return (
            <div
              key={item.id}
              onClick={() => {
                if (isSelectionActive) {
                  toggleSelect(item.id);
                }
              }}
              className={
                isEditorial
                  ? `voco-word-card py-4 px-3 sm:px-4 transition-colors relative ${
                      isSelectionActive ? 'cursor-pointer' : ''
                    } ${
                      isSelected || isHighlighted
                        ? 'bg-voco-accent-soft border-l-4 border-l-voco-accent'
                        : ''
                    }`
                  : `voco-word-card bg-voco-card border rounded-card p-voco-card transition-colors shadow-card relative ${
                      isSelectionActive ? 'cursor-pointer' : ''
                    } ${
                      isSelected
                        ? 'border-voco-accent ring-2 ring-voco-accent-ring shadow-elevated'
                        : isHighlighted
                          ? 'border-voco-accent ring-2 ring-voco-accent-ring shadow-elevated'
                          : 'border-voco-border hover:border-voco-border-strong'
                    }`
              }
            >
              {/* Top row: Checkbox + Word + Single Speaker + Badges + Actions */}
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                  {/* Select Checkbox Indicator */}
                  {isSelectionActive && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelect(item.id);
                      }}
                      className="min-w-[44px] min-h-[44px] -my-2 -ml-2 flex items-center justify-center text-voco-muted hover:text-voco-accent transition-colors shrink-0 cursor-pointer"
                      aria-label={isSelected ? `Deselect ${item.word}` : `Select ${item.word}`}
                    >
                      {isSelected ? (
                        <CheckCircle2 className="w-4 h-4 text-voco-accent fill-voco-accent-soft" />
                      ) : (
                        <div className="w-4 h-4 rounded-pill border-2 border-voco-border hover:border-voco-accent transition-colors" />
                      )}
                    </button>
                  )}

                  {/* Word Title */}
                  <h3
                    className={`font-display font-bold text-voco-primary capitalize tracking-tight leading-tight ${
                      isEditorial ? 'text-xl' : isPlayful ? 'text-[19px]' : 'text-lg'
                    }`}
                  >
                    {item.word.replace(/\*+/g, '')}
                  </h3>

                  {/* Exactly ONE speaker icon beside word title */}
                  {ttsAvailable && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSpeak(item);
                      }}
                      className={`min-w-[44px] min-h-[44px] -my-2 -mx-1 flex items-center justify-center rounded-pill transition-colors cursor-pointer ${
                        speakingId === item.id
                          ? 'text-voco-accent bg-voco-accent-soft animate-pulse'
                          : 'text-voco-muted hover:text-voco-accent hover:bg-voco-accent-soft'
                      }`}
                      title={speakingId === item.id ? 'Speaking…' : `Pronounce "${item.word}"`}
                      aria-label={`Pronounce ${item.word}`}
                    >
                      <Volume2 className={isPlayful ? 'w-[18px] h-[18px]' : 'w-4 h-4'} />
                    </button>
                  )}

                  <span className="inline-flex items-center text-[10px] text-voco-muted font-medium">
                    <Calendar className="w-3 h-3 mr-0.5" />
                    {dateStr}
                  </span>
                  {item.isCustomMeaning && (
                    <span
                      className={`text-[9px] font-bold bg-voco-accent-soft text-voco-accent px-1.5 py-0.5 border border-voco-accent-border ${
                        isPlayful ? 'rounded-pill' : 'rounded-control'
                      }`}
                    >
                      MY MEANING
                    </span>
                  )}
                  {isHighlighted && (
                    <span
                      className={`text-[9px] font-bold bg-voco-success-soft text-voco-success px-1.5 py-0.5 border border-voco-success/30 animate-pulse ${
                        isPlayful ? 'rounded-pill' : 'rounded-control'
                      }`}
                    >
                      JUST ADDED
                    </span>
                  )}

                  {/* Section badges for this word */}
                  {itemSections.map((sec) => (
                    <span
                      key={sec.id}
                      className={`text-[9px] font-bold bg-voco-accent-soft text-voco-accent px-1.5 py-0.5 border border-voco-accent-border ${
                        isPlayful ? 'rounded-pill' : 'rounded-control'
                      }`}
                    >
                      {sec.name}
                    </span>
                  ))}
                </div>

                {/* Action buttons: Practice, Manage Sections, Edit, Delete */}
                <div
                  className="flex items-center shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => onOpenQuiz(item)}
                    className="min-h-[44px] -my-2 mr-0.5 inline-flex items-center px-2.5 py-1.5 bg-voco-accent-soft hover:bg-voco-accent text-voco-accent hover:text-voco-on-accent border border-voco-accent-border rounded-control text-[11px] font-semibold transition-colors cursor-pointer"
                    title={`Practice quiz for ${item.word}`}
                  >
                    <HelpCircle className={`${isPlayful ? 'w-4 h-4' : 'w-3.5 h-3.5'} mr-1`} />
                    Practice
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenManageSections(item)}
                    className="min-w-[44px] min-h-[44px] -my-2 -mx-1 flex items-center justify-center text-voco-muted hover:text-voco-accent hover:bg-voco-accent-soft border border-transparent hover:border-voco-border rounded-control transition-colors cursor-pointer"
                    title={`Manage sections for "${item.word}"`}
                    aria-label={`Manage sections for "${item.word}"`}
                  >
                    <Tag className={isPlayful ? 'w-4 h-4' : 'w-3.5 h-3.5'} />
                  </button>

                  <button
                    type="button"
                    onClick={() => setEditingWord(item)}
                    className="min-w-[44px] min-h-[44px] -my-2 -mx-1 flex items-center justify-center text-voco-muted hover:text-voco-accent hover:bg-voco-accent-soft border border-transparent hover:border-voco-border rounded-control transition-colors cursor-pointer"
                    title={`Edit ${item.word}`}
                    aria-label={`Edit ${item.word}`}
                  >
                    <Edit3 className={isPlayful ? 'w-4 h-4' : 'w-3.5 h-3.5'} />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDeleteClick(item)}
                    disabled={deletingId === item.id}
                    className="min-w-[44px] min-h-[44px] -my-2 -mx-1 flex items-center justify-center text-voco-muted hover:text-voco-danger hover:bg-voco-danger-soft border border-transparent hover:border-voco-danger/30 rounded-control transition-colors disabled:opacity-40 cursor-pointer"
                    title={`Delete ${item.word}`}
                    aria-label={`Delete ${item.word}`}
                  >
                    <Trash2 className={isPlayful ? 'w-4 h-4' : 'w-3.5 h-3.5'} />
                  </button>
                </div>
              </div>

              {/* ━━ Bilingual Meanings & Example container (Vertical Stack) ━━ */}
              <div
                className={
                  isEditorial
                    ? 'mt-3 border-l-2 border-voco-accent pl-3 py-0.5 space-y-2.5'
                    : 'mt-3 bg-voco-surface rounded-control p-3.5 sm:p-4 border border-voco-border space-y-3'
                }
                onClick={(e) => {
                  if (isSelectionActive) e.stopPropagation();
                }}
              >
                {/* 1. English Meaning with Selective Bold Keyword Emphasis */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[10px] font-bold text-voco-secondary tracking-wider uppercase">
                      MEANING (ENGLISH)
                    </span>
                    <button
                      type="button"
                      onClick={() => onRefreshWord(item)}
                      disabled={isRefreshing || refreshingWordId !== null}
                      className="min-h-[44px] -my-2 -mr-1 inline-flex items-center space-x-1 text-[10px] font-semibold text-voco-accent hover:text-voco-primary bg-voco-card hover:bg-voco-hover border border-voco-border px-2.5 py-1 rounded-control transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                      title="Generate fresh English & Hindi definitions"
                    >
                      <RotateCw
                        className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`}
                      />
                      <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
                    </button>
                  </div>
                  <p className="text-sm text-voco-primary leading-relaxed">
                    <FormattedMeaning text={item.meaning} />
                  </p>
                </div>

                {/* 2. Hindi Meaning (Vertically below English meaning) */}
                {item.hindiMeaning ? (
                  <div className="pt-2.5 border-t border-voco-subtle">
                    <span className="text-[10px] font-bold text-voco-secondary tracking-wider uppercase block mb-1">
                      अर्थ (HINDI)
                    </span>
                    <p lang="hi" className="text-sm font-hindi text-voco-primary leading-relaxed font-normal">
                      <FormattedMeaning text={item.hindiMeaning} />
                    </p>
                  </div>
                ) : (
                  <div className="pt-2 border-t border-voco-subtle flex items-center justify-between">
                    <span className="text-[10px] font-medium text-voco-muted italic">
                      No Hindi translation yet
                    </span>
                    <button
                      type="button"
                      onClick={() => onRefreshWord(item)}
                      disabled={isRefreshing}
                      className="min-h-[44px] -my-2 px-2 text-[10px] font-semibold text-voco-accent hover:underline cursor-pointer"
                    >
                      Generate Hindi
                    </button>
                  </div>
                )}

                {/* 3. English Example (Strictly English only, in normal italic text) */}
                <div className="pt-2.5 border-t border-voco-subtle">
                  <span className="text-[10px] font-bold text-voco-secondary tracking-wider uppercase block mb-1">
                    EXAMPLE
                  </span>
                  <p className="text-sm text-voco-secondary italic leading-relaxed">
                    &ldquo;<FormattedMeaning text={item.example} />&rdquo;
                  </p>
                </div>
              </div>

              {/* Refresh error */}
              {hasError && (
                <div className="mt-3 p-2.5 bg-voco-danger-soft border border-voco-danger/30 rounded-control text-voco-danger text-xs flex items-start justify-between gap-2">
                  <div className="flex items-start space-x-2">
                    <AlertCircle className="w-3.5 h-3.5 text-voco-danger shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">Refresh failed: </span>
                      <span>{refreshError.message}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onClearRefreshError(item.id)}
                    className="min-w-[44px] min-h-[44px] -my-2 -mr-2 flex items-center justify-center text-voco-danger/80 hover:text-voco-danger rounded-control shrink-0 cursor-pointer"
                    title="Dismiss"
                    aria-label="Dismiss refresh error"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Edit Word Modal */}
      {editingWord && (
        <EditWordModal
          word={editingWord}
          onClose={() => setEditingWord(null)}
          onSave={onUpdateWord}
        />
      )}

      {/* Create Section Modal */}
      <BottomSheet
        isOpen={showCreateSectionModal}
        onClose={() => {
          setShowCreateSectionModal(false);
          setSectionError(null);
        }}
        variant="dialog"
        dialogCenteredMobile
        maxWidthClass="max-w-sm"
        title="New Section"
        subtitle="Organize your vocabulary into custom groups (e.g., Exam Words, Office, Daily Chat)."
        ariaLabel="New Section"
      >
        <form onSubmit={handleCreateSectionSubmit} className="space-y-4">
          <div>
            <input
              type="text"
              value={newSectionName}
              onChange={(e) => {
                setNewSectionName(e.target.value);
                setSectionError(null);
              }}
              placeholder="Section name (max 30 chars)"
              maxLength={30}
              autoFocus
              className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-control border border-voco-border bg-voco-surface text-voco-primary placeholder:text-voco-muted focus:outline-none focus:ring-2 focus:ring-voco-accent-ring focus:border-voco-accent"
            />
            {sectionError && (
              <p className="text-xs text-voco-danger font-semibold mt-1.5">{sectionError}</p>
            )}
          </div>

          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => {
                setShowCreateSectionModal(false);
                setSectionError(null);
              }}
              className="flex-1 min-h-[44px] py-2.5 px-4 border border-voco-border hover:bg-voco-hover text-voco-secondary text-xs font-semibold rounded-control transition-all cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 min-h-[44px] py-2.5 px-4 bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent text-xs font-semibold rounded-control transition-all shadow-xs cursor-pointer"
            >
              Create
            </button>
          </div>
        </form>
      </BottomSheet>

      {/* ━━ Section Actions / Info Bottom Sheet ━━ */}
      <BottomSheet
        isOpen={Boolean(actionSheetSection)}
        onClose={closeActionSheet}
        variant="sheet"
        maxWidthClass="max-w-lg"
        ariaLabel={
          actionSheetSection
            ? sheetMode === 'all_words_info'
              ? 'All Words options'
              : `Manage "${actionSheetSection.name}"`
            : 'Section options'
        }
        headerIcon={
          actionSheetSection && sheetMode !== 'options' && sheetMode !== 'all_words_info' ? (
            <button
              type="button"
              onClick={() =>
                setSheetMode(sheetMode === 'merge_confirm' ? 'merge_select_target' : 'options')
              }
              className="min-w-[44px] min-h-[44px] -ml-2 rounded-pill flex items-center justify-center text-voco-muted hover:text-voco-primary hover:bg-voco-hover cursor-pointer"
              aria-label="Back"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          ) : undefined
        }
        title={
          actionSheetSection
            ? sheetMode === 'options'
              ? (
                <span className="inline-flex items-center space-x-2 max-w-full">
                  <span className="truncate">{actionSheetSection.name}</span>
                  <span className="shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-pill bg-voco-surface text-voco-secondary">
                    {sectionWordCounts[actionSheetSection.id] || 0}{' '}
                    {(sectionWordCounts[actionSheetSection.id] || 0) === 1 ? 'word' : 'words'}
                  </span>
                </span>
              )
              : sheetMode === 'merge_select_target'
                ? `Merge "${actionSheetSection.name}"`
                : sheetMode === 'merge_confirm'
                  ? 'Confirm Merge'
                  : sheetMode === 'rename'
                    ? 'Rename Section'
                    : sheetMode === 'delete'
                      ? <span className="text-voco-danger">Delete Section?</span>
                      : (
                        <span className="inline-flex items-center space-x-2 max-w-full">
                          <span className="truncate">All Words</span>
                          <span className="shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-pill bg-voco-surface text-voco-secondary">
                            {words.length} words
                          </span>
                        </span>
                      )
            : undefined
        }
        subtitle={
          actionSheetSection
            ? sheetMode === 'options'
              ? 'Section settings & actions'
              : sheetMode === 'merge_select_target'
                ? 'Select the target section to receive these words'
                : sheetMode === 'all_words_info'
                  ? 'Default vocabulary collection'
                  : undefined
            : undefined
        }
      >
        {actionSheetSection && (
          <>
            {/* ── MODE: OPTIONS ── */}
            {sheetMode === 'options' && (
              <div className="space-y-1 pt-1">
                {/* Merge Action */}
                {(() => {
                  const otherSections = userSections.filter((s) => s.id !== actionSheetSection.id);
                  const canMerge = otherSections.length > 0;
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        if (canMerge) {
                          setSheetMode('merge_select_target');
                          setActionSheetError(null);
                        }
                      }}
                      disabled={!canMerge}
                      className={`w-full min-h-[52px] px-3.5 py-3 rounded-card flex items-center justify-between text-left transition-colors ${
                        canMerge
                          ? 'hover:bg-voco-hover cursor-pointer active:scale-[0.99]'
                          : 'opacity-50 cursor-not-allowed'
                      }`}
                    >
                      <div className="flex items-center space-x-3.5 min-w-0">
                        <div className="w-10 h-10 rounded-control bg-voco-accent-soft text-voco-accent flex items-center justify-center shrink-0">
                          <GitMerge className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold leading-snug text-voco-primary">
                            Merge into another section...
                          </p>
                          <p className="text-xs text-voco-secondary mt-0.5">
                            {canMerge
                              ? 'Combine words into another section'
                              : 'Requires at least 2 custom sections'}
                          </p>
                        </div>
                      </div>
                      {canMerge && <ChevronRight className="w-4 h-4 text-voco-muted shrink-0" />}
                    </button>
                  );
                })()}

                {/* Rename Action */}
                <button
                  type="button"
                  onClick={() => {
                    setRenameInputName(actionSheetSection.name);
                    setSheetMode('rename');
                    setActionSheetError(null);
                  }}
                  className="w-full min-h-[52px] px-3.5 py-3 rounded-card flex items-center justify-between text-left transition-colors hover:bg-voco-hover cursor-pointer active:scale-[0.99]"
                >
                  <div className="flex items-center space-x-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-control bg-voco-surface text-voco-secondary flex items-center justify-center shrink-0">
                      <Edit3 className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold leading-snug text-voco-primary">
                        Rename Section
                      </p>
                      <p className="text-xs text-voco-secondary mt-0.5">
                        Change section name
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-voco-muted shrink-0" />
                </button>

                {/* Delete Action */}
                <button
                  type="button"
                  onClick={() => {
                    setSheetMode('delete');
                    setActionSheetError(null);
                  }}
                  className="w-full min-h-[52px] px-3.5 py-3 rounded-card flex items-center justify-between text-left transition-colors hover:bg-voco-danger-soft text-voco-danger cursor-pointer active:scale-[0.99]"
                >
                  <div className="flex items-center space-x-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-control bg-voco-danger-soft text-voco-danger flex items-center justify-center shrink-0">
                      <Trash2 className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-voco-danger leading-snug">
                        Delete Section
                      </p>
                      <p className="text-xs text-voco-danger/80 mt-0.5">
                        Words remain safely in All Words
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-voco-danger/70 shrink-0" />
                </button>
              </div>
            )}

            {/* ── MODE: MERGE SELECT TARGET ── */}
            {sheetMode === 'merge_select_target' && (
              <div className="space-y-2 max-h-[50vh] overflow-y-auto pt-1">
                {userSections
                  .filter((s) => s.id !== actionSheetSection.id)
                  .map((sec) => (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => {
                        setMergeTargetSectionId(sec.id);
                        setSheetMode('merge_confirm');
                      }}
                      className="w-full min-h-[50px] px-4 py-3 rounded-card flex items-center justify-between text-left transition-all border border-voco-border hover:border-voco-accent hover:bg-voco-hover cursor-pointer active:scale-[0.99]"
                    >
                      <div className="flex items-center space-x-3 min-w-0">
                        <span className="font-bold text-sm truncate text-voco-primary">
                          {sec.name}
                        </span>
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-pill bg-voco-surface text-voco-secondary shrink-0">
                          {sectionWordCounts[sec.id] || 0} words
                        </span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-voco-muted shrink-0" />
                    </button>
                  ))}
              </div>
            )}

            {/* ── MODE: MERGE CONFIRM ── */}
            {sheetMode === 'merge_confirm' && (() => {
              const targetSec = sections.find((s) => s.id === mergeTargetSectionId);
              const sourceCount = sectionWordCounts[actionSheetSection.id] || 0;
              const targetCount = targetSec ? (sectionWordCounts[targetSec.id] || 0) : 0;

              return (
                <div>
                  {/* Visual Merge Diagram */}
                  <div className="p-4 rounded-card bg-voco-surface border border-voco-border mb-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold text-voco-muted uppercase tracking-wider block">Source</span>
                        <span className="font-bold text-sm text-voco-primary truncate block">
                          {actionSheetSection.name}
                        </span>
                      </div>
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-pill bg-voco-card border border-voco-border text-voco-secondary">
                        {sourceCount} words
                      </span>
                    </div>

                    <div className="flex items-center justify-center">
                      <div className="w-8 h-8 rounded-pill bg-voco-accent-soft text-voco-accent flex items-center justify-center border border-voco-accent-border">
                        <GitMerge className="w-4 h-4" />
                      </div>
                    </div>

                    <div className="flex items-center justify-between">
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold text-voco-accent uppercase tracking-wider block">Target</span>
                        <span className="font-bold text-sm text-voco-primary truncate block">
                          {targetSec?.name || 'Target Section'}
                        </span>
                      </div>
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-pill bg-voco-card border border-voco-border text-voco-secondary">
                        {targetCount} words
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-voco-secondary mb-4 leading-relaxed">
                    All words from &ldquo;<strong className="text-voco-primary">{actionSheetSection.name}</strong>&rdquo; will be added to &ldquo;<strong className="text-voco-primary">{targetSec?.name}</strong>&rdquo;. Words already in the target section will not be duplicated.
                  </p>

                  {/* Toggle: Delete Source After Merging */}
                  <label className="flex items-center justify-between p-3.5 rounded-card border border-voco-border hover:bg-voco-hover cursor-pointer mb-5 transition-colors">
                    <div className="min-w-0 pr-3">
                      <p className="text-xs font-bold text-voco-primary">
                        Delete &ldquo;{actionSheetSection.name}&rdquo; after merge
                      </p>
                      <p className="text-[11px] text-voco-muted mt-0.5">
                        Removes this section once merged. Words stay safe in All Words.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={deleteSourceAfterMerge}
                      onChange={(e) => setDeleteSourceAfterMerge(e.target.checked)}
                      className="w-5 h-5 rounded-control text-voco-accent accent-voco-accent border-voco-border cursor-pointer shrink-0"
                    />
                  </label>

                  {actionSheetError && (
                    <p className="text-xs text-voco-danger font-semibold mb-3">{actionSheetError}</p>
                  )}

                  {/* Action Buttons (min 44px height) */}
                  <div className="flex gap-2.5">
                    <button
                      type="button"
                      onClick={() => setSheetMode('merge_select_target')}
                      className="flex-1 min-h-[44px] py-2.5 px-4 border border-voco-border hover:bg-voco-hover text-voco-secondary text-xs font-bold rounded-control transition-all cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handlePerformMerge}
                      disabled={isSubmittingAction}
                      className="flex-1 min-h-[44px] py-2.5 px-4 bg-voco-accent hover:bg-voco-accent-hover disabled:opacity-50 text-voco-on-accent text-xs font-bold rounded-control transition-all shadow-xs cursor-pointer flex items-center justify-center space-x-1.5"
                    >
                      <GitMerge className="w-4 h-4" />
                      <span>{isSubmittingAction ? 'Merging...' : 'Merge Sections'}</span>
                    </button>
                  </div>
                </div>
              );
            })()}

            {/* ── MODE: RENAME ── */}
            {sheetMode === 'rename' && (
              <form onSubmit={handlePerformRename} className="space-y-4 pt-1">
                <div>
                  <label className="text-xs font-semibold text-voco-secondary block mb-1.5">
                    Section Name
                  </label>
                  <input
                    type="text"
                    value={renameInputName}
                    onChange={(e) => {
                      setRenameInputName(e.target.value);
                      setActionSheetError(null);
                    }}
                    placeholder="New section name"
                    maxLength={30}
                    autoFocus
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-control border border-voco-border bg-voco-surface text-voco-primary placeholder:text-voco-muted focus:outline-none focus:ring-2 focus:ring-voco-accent-ring focus:border-voco-accent"
                  />
                  {actionSheetError && (
                    <p className="text-xs text-voco-danger font-semibold mt-1.5">{actionSheetError}</p>
                  )}
                </div>

                <div className="flex gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setSheetMode('options')}
                    className="flex-1 min-h-[44px] py-2.5 px-4 border border-voco-border hover:bg-voco-hover text-voco-secondary text-xs font-bold rounded-control transition-all cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingAction}
                    className="flex-1 min-h-[44px] py-2.5 px-4 bg-voco-accent hover:bg-voco-accent-hover disabled:opacity-50 text-voco-on-accent text-xs font-bold rounded-control transition-all shadow-xs cursor-pointer flex items-center justify-center"
                  >
                    {isSubmittingAction ? 'Saving...' : 'Save Name'}
                  </button>
                </div>
              </form>
            )}

            {/* ── MODE: DELETE ── */}
            {sheetMode === 'delete' && (
              <div>
                <div className="text-center py-2 space-y-3">
                  <div className="w-12 h-12 rounded-pill bg-voco-danger-soft text-voco-danger flex items-center justify-center mx-auto border border-voco-danger/30">
                    <AlertTriangle className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-semibold text-voco-primary">
                    Delete &ldquo;{actionSheetSection.name}&rdquo;?
                  </p>
                  <p className="text-xs text-voco-secondary max-w-sm mx-auto leading-relaxed">
                    All <strong className="text-voco-primary">{sectionWordCounts[actionSheetSection.id] || 0} words</strong> in this section will stay safe in <strong className="text-voco-primary">All Words</strong>. You can undo this action within 8 seconds.
                  </p>
                </div>

                {actionSheetError && (
                  <p className="text-xs text-voco-danger font-semibold mb-3 text-center">{actionSheetError}</p>
                )}

                <div className="flex gap-2.5 pt-4">
                  <button
                    type="button"
                    onClick={() => setSheetMode('options')}
                    className="flex-1 min-h-[44px] py-2.5 px-4 border border-voco-border hover:bg-voco-hover text-voco-secondary text-xs font-bold rounded-control transition-all cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handlePerformDelete}
                    disabled={isSubmittingAction}
                    className="flex-1 min-h-[44px] py-2.5 px-4 bg-voco-danger hover:opacity-90 disabled:opacity-50 text-voco-on-accent text-xs font-bold rounded-control transition-all shadow-xs cursor-pointer flex items-center justify-center space-x-1.5"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>{isSubmittingAction ? 'Deleting...' : 'Delete Section'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* ── MODE: ALL WORDS INFO ── */}
            {sheetMode === 'all_words_info' && (
              <div>
                {/* Info Callout */}
                <div className="p-3.5 rounded-card bg-voco-accent-soft border border-voco-accent-border flex items-start space-x-3 mb-3">
                  <Info className="w-5 h-5 text-voco-accent shrink-0 mt-0.5" />
                  <p className="text-xs text-voco-primary leading-relaxed">
                    <strong>All Words</strong> is your primary library containing every saved word. It cannot be renamed, merged, or deleted.
                  </p>
                </div>

                {/* Quick Actions */}
                <div className="space-y-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsSelectionMode(true);
                      closeActionSheet();
                    }}
                    className="w-full min-h-[50px] px-3.5 py-3 rounded-card flex items-center space-x-3 text-left transition-colors hover:bg-voco-hover cursor-pointer"
                  >
                    <div className="w-9 h-9 rounded-control bg-voco-surface text-voco-accent flex items-center justify-center shrink-0">
                      <CheckSquare className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-voco-primary">
                        Select Words
                      </p>
                      <p className="text-xs text-voco-muted">
                        Choose words to add to a custom section or delete
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      closeActionSheet();
                      handleOpenCreateSection();
                    }}
                    className="w-full min-h-[50px] px-3.5 py-3 rounded-card flex items-center space-x-3 text-left transition-colors hover:bg-voco-hover cursor-pointer"
                  >
                    <div className="w-9 h-9 rounded-control bg-voco-accent-soft text-voco-accent flex items-center justify-center shrink-0">
                      <Plus className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-voco-primary">
                        Create New Section
                      </p>
                      <p className="text-xs text-voco-muted">
                        Organize your words into custom groups
                      </p>
                    </div>
                  </button>
                </div>

                <div className="pt-4">
                  <button
                    type="button"
                    onClick={closeActionSheet}
                    className="w-full min-h-[44px] py-2.5 px-4 border border-voco-border hover:bg-voco-hover text-voco-secondary text-xs font-bold rounded-control transition-all cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </BottomSheet>

      {/* ━━ Undo Toast (8-Second Auto Dismiss) ━━ */}
      {undoToast &&
        createPortal(
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-20 left-4 right-4 max-w-md mx-auto z-50 animate-fade-in-up"
          >
            <div className="p-3.5 rounded-card shadow-elevated border border-voco-border bg-voco-card text-voco-primary flex items-center justify-between gap-3 transition-colors">
              <div className="flex items-center space-x-2.5 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-voco-success shrink-0" />
                <p className="text-xs font-semibold truncate">
                  {undoToast.message}
                </p>
              </div>

              <div className="flex items-center space-x-1 shrink-0">
                <button
                  type="button"
                  onClick={handlePerformUndo}
                  className="px-3 py-1.5 min-h-[44px] rounded-control font-bold text-xs flex items-center space-x-1.5 transition-colors cursor-pointer bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent shadow-xs"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Undo</span>
                </button>
                <button
                  type="button"
                  onClick={handleDismissUndoToast}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-control text-voco-muted hover:text-voco-primary transition-colors cursor-pointer"
                  aria-label="Dismiss toast"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Manage Word Sections Modal */}
      <BottomSheet
        isOpen={Boolean(manageSectionsWord)}
        onClose={() => setManageSectionsWord(null)}
        variant="dialog"
        dialogCenteredMobile
        maxWidthClass="max-w-sm"
        title={manageSectionsWord ? `Sections for "${manageSectionsWord.word}"` : 'Sections'}
        subtitle="Choose which sections this word belongs to."
        ariaLabel="Manage word sections"
      >
        {manageSectionsWord && (
          <>
            {userSections.length === 0 ? (
              <div className="text-center py-6">
                <Tag className="w-8 h-8 text-voco-muted mx-auto mb-2" />
                <p className="text-xs text-voco-secondary">
                  No custom sections created yet.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setManageSectionsWord(null);
                    setShowCreateSectionModal(true);
                  }}
                  className="mt-3 min-h-[44px] px-3 text-xs font-bold text-voco-accent hover:underline cursor-pointer"
                >
                  + Create a section first
                </button>
              </div>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1 mb-4">
                {userSections.map((sec) => {
                  const isChecked = manageSelectedSectionIds.includes(sec.id);
                  return (
                    <label
                      key={sec.id}
                      className={`flex items-center justify-between min-h-[44px] p-2.5 rounded-control border cursor-pointer transition-all ${
                        isChecked
                          ? 'bg-voco-accent-soft border-voco-accent-border text-voco-primary font-semibold'
                          : 'bg-voco-surface border-voco-border text-voco-secondary'
                      }`}
                    >
                      <span className="text-xs">{sec.name}</span>
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => handleToggleSectionForWord(sec.id)}
                        className="w-4 h-4 rounded text-voco-accent accent-voco-accent"
                      />
                    </label>
                  );
                })}
              </div>
            )}

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setManageSectionsWord(null)}
                className="flex-1 min-h-[44px] py-2.5 px-4 border border-voco-border hover:bg-voco-hover text-voco-secondary text-xs font-semibold rounded-control transition-all cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveWordSections}
                className="flex-1 min-h-[44px] py-2.5 px-4 bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent text-xs font-semibold rounded-control transition-all shadow-xs cursor-pointer"
              >
                Save
              </button>
            </div>
          </>
        )}
      </BottomSheet>

      {/* Batch Add to Section Modal */}
      <BottomSheet
        isOpen={showBatchAddModal}
        onClose={() => setShowBatchAddModal(false)}
        variant="dialog"
        dialogCenteredMobile
        maxWidthClass="max-w-sm"
        title={`Add ${selectedIds.size} Words to Section`}
        subtitle="Select target section:"
        ariaLabel="Add words to section"
      >
        <div className="space-y-2 max-h-60 overflow-y-auto pr-1 mb-4">
          {userSections.map((sec) => (
            <label
              key={sec.id}
              className={`flex items-center justify-between min-h-[44px] p-2.5 rounded-control border cursor-pointer transition-all ${
                batchTargetSectionId === sec.id
                  ? 'bg-voco-accent-soft border-voco-accent-border text-voco-primary font-semibold'
                  : 'bg-voco-surface border-voco-border text-voco-secondary'
              }`}
            >
              <span className="text-xs">{sec.name}</span>
              <input
                type="radio"
                name="batchSection"
                checked={batchTargetSectionId === sec.id}
                onChange={() => setBatchTargetSectionId(sec.id)}
                className="w-4 h-4 text-voco-accent accent-voco-accent"
              />
            </label>
          ))}
        </div>

        <div className="flex gap-2.5">
          <button
            type="button"
            onClick={() => setShowBatchAddModal(false)}
            className="flex-1 min-h-[44px] py-2.5 px-4 border border-voco-border hover:bg-voco-hover text-voco-secondary text-xs font-semibold rounded-control transition-all cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirmBatchAdd}
            disabled={!batchTargetSectionId}
            className="flex-1 min-h-[44px] py-2.5 px-4 bg-voco-accent hover:bg-voco-accent-hover disabled:opacity-40 text-voco-on-accent text-xs font-semibold rounded-control transition-all shadow-xs cursor-pointer"
          >
            Add Words
          </button>
        </div>
      </BottomSheet>

      {/* Delete Selected Confirmation Dialog */}
      <BottomSheet
        isOpen={showDeleteConfirm}
        onClose={() => {
          if (!isDeletingBatch) setShowDeleteConfirm(false);
        }}
        closeDisabled={isDeletingBatch}
        variant="dialog"
        dialogCenteredMobile
        maxWidthClass="max-w-sm"
        showCloseButton={false}
        ariaLabel="Delete Selected Words?"
      >
        <div className="text-center">
          <div className="w-12 h-12 rounded-pill bg-voco-danger-soft text-voco-danger flex items-center justify-center mx-auto mb-3 border border-voco-danger/30">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-voco-primary mb-1.5">
            Delete Selected Words?
          </h3>
          <p className="text-xs text-voco-secondary leading-relaxed mb-5">
            Are you sure you want to delete <strong className="text-voco-primary">{selectedIds.size}</strong> saved {selectedIds.size === 1 ? 'word' : 'words'}? This action cannot be undone.
          </p>
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => setShowDeleteConfirm(false)}
              disabled={isDeletingBatch}
              className="flex-1 min-h-[44px] py-2.5 px-4 border border-voco-border hover:bg-voco-hover text-voco-secondary text-xs font-semibold rounded-control transition-all cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmBatchDelete}
              disabled={isDeletingBatch}
              className="flex-1 min-h-[44px] py-2.5 px-4 bg-voco-danger hover:opacity-90 text-voco-on-accent text-xs font-semibold rounded-control transition-all shadow-xs cursor-pointer disabled:opacity-50"
            >
              {isDeletingBatch ? 'Deleting...' : 'Delete'}
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
};
