import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, FolderPlus, Layers, Lock, Plus } from 'lucide-react';
import type { WordSection } from '../types';
import { ALL_WORDS_SECTION_ID } from '../db/indexedDb';
import { BottomSheet } from './BottomSheet';

export const MAX_SECTION_NAME_LENGTH = 30;

interface SectionPickerFieldProps {
  sections: WordSection[];
  sectionWordCounts: Record<string, number>;
  selectedSectionIds: string[];
  onChange: (sectionIds: string[]) => void;
  onCreateSection: (name: string) => Promise<WordSection>;
  totalWordsCount?: number;
  disabled?: boolean;
  label?: string;
}

/**
 * Formats a concise human-readable label for the selected custom sections.
 */
export function formatSelectedSectionsSummary(
  sections: WordSection[],
  selectedSectionIds: string[]
): { chipLabel: string; buttonSuffix: string } {
  const customMap = new Map(
    sections.filter((s) => s.id !== ALL_WORDS_SECTION_ID).map((s) => [s.id, s.name])
  );
  const chosenNames = selectedSectionIds
    .map((id) => customMap.get(id))
    .filter((name): name is string => Boolean(name));

  if (chosenNames.length === 0) {
    return { chipLabel: 'All Words', buttonSuffix: '' };
  }
  if (chosenNames.length === 1) {
    return {
      chipLabel: `All Words + ${chosenNames[0]}`,
      buttonSuffix: ` to ${chosenNames[0]}`,
    };
  }
  return {
    chipLabel: `All Words + ${chosenNames.length} sections`,
    buttonSuffix: ` to ${chosenNames.length} sections`,
  };
}

export const SectionPickerField: React.FC<SectionPickerFieldProps> = ({
  sections,
  sectionWordCounts,
  selectedSectionIds,
  onChange,
  onCreateSection,
  totalWordsCount,
  disabled = false,
  label = 'Add to section',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newSectionName, setNewSectionName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const pendingCreatedIdsRef = useRef<Set<string>>(new Set());

  const customSections = useMemo(
    () => sections.filter((s) => s.id !== ALL_WORDS_SECTION_ID),
    [sections]
  );

  // Prune any selected section ID that no longer exists (e.g., deleted in Saved Words tab)
  useEffect(() => {
    const validIds = new Set(customSections.map((s) => s.id));
    for (const id of validIds) {
      pendingCreatedIdsRef.current.delete(id);
    }
    const pruned = selectedSectionIds.filter(
      (id) => validIds.has(id) || pendingCreatedIdsRef.current.has(id)
    );
    if (pruned.length !== selectedSectionIds.length) {
      onChange(pruned);
    }
  }, [customSections, selectedSectionIds, onChange]);

  const summary = useMemo(
    () => formatSelectedSectionsSummary(sections, selectedSectionIds),
    [sections, selectedSectionIds]
  );

  const allWordsCount =
    totalWordsCount ?? sectionWordCounts[ALL_WORDS_SECTION_ID] ?? undefined;

  const toggleSection = (sectionId: string) => {
    if (selectedSectionIds.includes(sectionId)) {
      onChange(selectedSectionIds.filter((id) => id !== sectionId));
    } else {
      onChange([...selectedSectionIds, sectionId]);
    }
  };

  const handleCreateSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = newSectionName.trim();
    if (!trimmed) {
      setCreateError('Please enter a section name.');
      return;
    }
    if (trimmed.length > MAX_SECTION_NAME_LENGTH) {
      setCreateError(`Section name cannot exceed ${MAX_SECTION_NAME_LENGTH} characters.`);
      return;
    }
    const lower = trimmed.toLowerCase();
    if (lower === 'all words' || lower === 'all') {
      setCreateError('"All Words" is a reserved default section.');
      return;
    }
    if (customSections.some((s) => s.name.trim().toLowerCase() === lower)) {
      setCreateError(`"${trimmed}" already exists.`);
      return;
    }

    setIsCreating(true);
    setCreateError(null);
    try {
      const created = await onCreateSection(trimmed);
      if (created?.id && !selectedSectionIds.includes(created.id)) {
        pendingCreatedIdsRef.current.add(created.id);
        onChange([...selectedSectionIds, created.id]);
      }
      setNewSectionName('');
      setShowCreateForm(false);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Could not create section.');
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-semibold uppercase tracking-wider text-[var(--voco-text-muted)] flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-[var(--voco-accent)]" />
          {label}
        </span>
        {selectedSectionIds.length > 0 && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange([])}
            className="text-[12px] font-medium text-[var(--voco-accent)] hover:underline disabled:opacity-50 px-1 py-0.5"
          >
            Clear selection
          </button>
        )}
      </div>

      <button
        type="button"
        disabled={disabled}
        onClick={() => setIsOpen(true)}
        data-testid="section-picker-trigger"
        className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-[var(--voco-border)] bg-[var(--voco-bg-surface)] hover:bg-[var(--voco-bg-surface-hover)] text-[var(--voco-text-primary)] flex items-center justify-between gap-2.5 text-left transition-colors disabled:opacity-55 disabled:cursor-not-allowed"
      >
        <div className="min-w-0 flex-1 flex items-center gap-2">
          <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--voco-accent-soft)] text-[var(--voco-accent)] border border-[var(--voco-accent-border)] shrink-0">
            All Words
          </span>
          <span className="text-[14px] font-medium truncate text-[var(--voco-text-primary)]">
            {selectedSectionIds.length === 0
              ? customSections.length === 0
                ? 'Only (tap to create section)'
                : 'Optional: pick section'
              : summary.chipLabel.replace(/^All Words \+ /, '+ ')}
          </span>
        </div>
        <ChevronDown className="w-4 h-4 text-[var(--voco-text-muted)] shrink-0" />
      </button>

      <BottomSheet
        isOpen={isOpen}
        onClose={() => {
          setIsOpen(false);
          setCreateError(null);
        }}
        title="Add to Section"
        subtitle="Every saved word is included in All Words. Optionally pick custom sections too."
        zIndexOverlay={80}
        zIndexSheet={90}
        footer={
          <button
            type="button"
            onClick={() => {
              setIsOpen(false);
              setCreateError(null);
            }}
            data-testid="section-picker-done"
            className="w-full min-h-[44px] rounded-xl font-semibold text-[14px] text-white bg-[var(--voco-accent)] hover:bg-[var(--voco-accent-hover)] transition-colors flex items-center justify-center"
          >
            Done
          </button>
        }
      >
        <div className="space-y-2.5">
          {/* Default All Words (always locked ON) */}
          <div className="min-h-[48px] px-3.5 py-2.5 rounded-xl border border-[var(--voco-accent-border)] bg-[var(--voco-accent-soft)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-5 h-5 rounded-md bg-[var(--voco-accent)] text-white flex items-center justify-center shrink-0">
                <Check className="w-3.5 h-3.5" strokeWidth={2.75} />
              </div>
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-[var(--voco-text-primary)] flex items-center gap-1.5">
                  All Words
                  <Lock className="w-3.5 h-3.5 text-[var(--voco-accent)]" />
                </p>
                <p className="text-[12px] text-[var(--voco-text-muted)]">
                  Always included for every saved word
                </p>
              </div>
            </div>
            {typeof allWordsCount === 'number' && (
              <span className="text-[12px] font-semibold px-2 py-0.5 rounded-full bg-[var(--voco-bg-card)] text-[var(--voco-text-secondary)] border border-[var(--voco-border-subtle)] shrink-0">
                {allWordsCount}
              </span>
            )}
          </div>

          {/* Custom sections */}
          {customSections.length > 0 ? (
            <div className="space-y-1.5">
              {customSections.map((sec) => {
                const isSelected = selectedSectionIds.includes(sec.id);
                const count = sectionWordCounts[sec.id] ?? 0;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => toggleSection(sec.id)}
                    data-testid={`section-picker-option-${sec.id}`}
                    className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-left transition-colors ${
                      isSelected
                        ? 'border-[var(--voco-accent)] bg-[var(--voco-accent-soft)]'
                        : 'border-[var(--voco-border-subtle)] bg-[var(--voco-bg-surface)] hover:bg-[var(--voco-bg-surface-hover)]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        aria-checked={isSelected}
                        role="checkbox"
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                          isSelected
                            ? 'bg-[var(--voco-accent)] border-[var(--voco-accent)] text-white'
                            : 'bg-[var(--voco-bg-card)] border-[var(--voco-border)]'
                        }`}
                      >
                        {isSelected && <Check className="w-3.5 h-3.5" strokeWidth={2.75} />}
                      </span>
                      <span className="text-[14px] font-semibold text-[var(--voco-text-primary)] truncate">
                        {sec.name}
                      </span>
                    </div>
                    <span className="text-[12px] font-semibold px-2 py-0.5 rounded-full bg-[var(--voco-bg-card)] text-[var(--voco-text-secondary)] border border-[var(--voco-border-subtle)] shrink-0">
                      {count} {count === 1 ? 'word' : 'words'}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="px-3.5 py-3 rounded-xl border border-dashed border-[var(--voco-border)] bg-[var(--voco-bg-surface)] text-[13px] text-[var(--voco-text-muted)]">
              No custom sections yet. Words will be saved to All Words, or create your first section below.
            </div>
          )}

          {/* Create new section inline */}
          {!showCreateForm ? (
            <button
              type="button"
              onClick={() => {
                setShowCreateForm(true);
                setCreateError(null);
              }}
              data-testid="section-picker-create-toggle"
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border border-dashed border-[var(--voco-accent-border)] bg-[var(--voco-bg-card)] hover:bg-[var(--voco-accent-soft)] text-[var(--voco-accent)] font-semibold text-[14px] flex items-center justify-center gap-2 transition-colors"
            >
              <FolderPlus className="w-4 h-4" />
              + Create new section
            </button>
          ) : (
            <form
              onSubmit={handleCreateSubmit}
              className="p-3 rounded-xl border border-[var(--voco-accent-border)] bg-[var(--voco-bg-surface)] space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="inline-create-section-input"
                  className="text-[12px] font-semibold text-[var(--voco-text-secondary)]"
                >
                  New Section Name
                </label>
                <span className="text-[11px] text-[var(--voco-text-muted)]">
                  {newSectionName.trim().length}/{MAX_SECTION_NAME_LENGTH}
                </span>
              </div>
              <input
                id="inline-create-section-input"
                type="text"
                maxLength={MAX_SECTION_NAME_LENGTH}
                value={newSectionName}
                onChange={(e) => {
                  setNewSectionName(e.target.value);
                  if (createError) setCreateError(null);
                }}
                placeholder="e.g., IELTS Prep, Travel"
                disabled={isCreating}
                autoFocus
                data-testid="section-picker-create-input"
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[var(--voco-border)] bg-[var(--voco-bg-card)] text-[14px] text-[var(--voco-text-primary)] placeholder-[var(--voco-text-muted)] focus:outline-none focus:border-[var(--voco-accent)]"
              />
              {createError && (
                <p className="text-[12px] font-medium text-rose-500">{createError}</p>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isCreating}
                  onClick={() => {
                    setShowCreateForm(false);
                    setNewSectionName('');
                    setCreateError(null);
                  }}
                  className="flex-1 min-h-[44px] px-3 rounded-lg border border-[var(--voco-border)] bg-[var(--voco-bg-card)] text-[var(--voco-text-secondary)] text-[13px] font-semibold hover:bg-[var(--voco-bg-surface-hover)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreating || !newSectionName.trim()}
                  data-testid="section-picker-create-submit"
                  className="flex-1 min-h-[44px] px-3 rounded-lg bg-[var(--voco-accent)] hover:bg-[var(--voco-accent-hover)] text-white text-[13px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Plus className="w-4 h-4" />
                  {isCreating ? 'Creating...' : 'Create & Select'}
                </button>
              </div>
            </form>
          )}
        </div>
      </BottomSheet>
    </div>
  );
};

export default SectionPickerField;
