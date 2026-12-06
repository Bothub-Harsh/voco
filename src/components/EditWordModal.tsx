import React, { useState } from 'react';
import { Save, AlertCircle } from 'lucide-react';
import type { VocabularyWord } from '../types';
import { BottomSheet } from './BottomSheet';

interface EditWordModalProps {
  word: VocabularyWord;
  onClose: () => void;
  onSave: (updated: VocabularyWord) => Promise<void>;
}

export const EditWordModal: React.FC<EditWordModalProps> = ({
  word,
  onClose,
  onSave,
}) => {
  const [editedWord, setEditedWord] = useState(word.word);
  const [editedMeaning, setEditedMeaning] = useState(word.meaning);
  const [editedExample, setEditedExample] = useState(word.example);
  const [editedHindiMeaning, setEditedHindiMeaning] = useState(word.hindiMeaning || '');
  const [editedHindiExample, setEditedHindiExample] = useState(word.hindiExample || '');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError(null);

    const cleanWord = editedWord.trim();
    const cleanMeaning = editedMeaning.trim();
    const cleanExample = editedExample.trim();
    const cleanHindiMeaning = editedHindiMeaning.trim();
    const cleanHindiExample = editedHindiExample.trim();

    if (!cleanWord) {
      setError('Word cannot be empty.');
      return;
    }
    if (!cleanMeaning) {
      setError('Meaning cannot be empty.');
      return;
    }
    if (!cleanExample) {
      setError('Example sentence cannot be empty.');
      return;
    }

    setIsSaving(true);
    try {
      await onSave({
        ...word,
        word: cleanWord,
        wordLower: cleanWord.toLowerCase(),
        meaning: cleanMeaning,
        example: cleanExample,
        hindiMeaning: cleanHindiMeaning || undefined,
        hindiExample: cleanHindiExample || undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update word in IndexedDB');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <BottomSheet
      isOpen={true}
      onClose={onClose}
      variant="dialog"
      dialogCenteredMobile={true}
      title="Edit Word"
      closeDisabled={isSaving}
      closeOnBackdropClick={!isSaving}
      footer={
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="flex-1 min-h-[44px] py-2.5 px-4 border border-voco-border hover:border-voco-border-strong hover:bg-voco-surface text-voco-secondary text-xs font-semibold rounded-control transition-all shadow-card cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => handleSubmit()}
            disabled={isSaving}
            className="flex-1 min-h-[44px] py-2.5 px-4 bg-voco-accent hover:bg-voco-accent-hover text-voco-on-accent text-xs font-semibold rounded-control transition-all shadow-card flex items-center justify-center space-x-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSaving ? 'Saving...' : 'Save'}</span>
          </button>
        </div>
      }
    >
      {/* Error */}
      {error && (
        <div className="mb-1 p-2.5 bg-voco-danger-soft border border-voco-danger/35 rounded-control text-xs text-voco-danger flex items-start space-x-2">
          <AlertCircle className="w-3.5 h-3.5 text-voco-danger shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="block text-xs font-semibold text-voco-primary mb-1">
            Word
          </label>
          <input
            type="text"
            value={editedWord}
            onChange={(e) => setEditedWord(e.target.value)}
            className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-control border border-voco-border bg-voco-surface text-voco-primary focus:ring-2 focus:ring-voco-accent-border focus:border-voco-accent focus:outline-none transition-all shadow-card"
            required
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-voco-primary mb-1">
            Simple Meaning
          </label>
          <textarea
            rows={2}
            value={editedMeaning}
            onChange={(e) => setEditedMeaning(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm rounded-control border border-voco-border bg-voco-surface text-voco-primary focus:ring-2 focus:ring-voco-accent-border focus:border-voco-accent focus:outline-none transition-all resize-none shadow-card"
            required
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-voco-primary mb-1">
            Example Sentence
          </label>
          <textarea
            rows={2}
            value={editedExample}
            onChange={(e) => setEditedExample(e.target.value)}
            className="w-full px-3.5 py-2.5 text-sm rounded-control border border-voco-border bg-voco-surface text-voco-primary focus:ring-2 focus:ring-voco-accent-border focus:border-voco-accent focus:outline-none transition-all resize-none shadow-card"
            required
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-voco-primary mb-1">
            Hindi Meaning <span className="text-voco-muted font-normal">(Optional)</span>
          </label>
          <textarea
            rows={2}
            value={editedHindiMeaning}
            onChange={(e) => setEditedHindiMeaning(e.target.value)}
            placeholder="e.g. अनिच्छुक — किसी काम को करने का मन न होना।"
            className="w-full px-3.5 py-2.5 text-sm font-hindi rounded-control border border-voco-border bg-voco-surface text-voco-primary placeholder:text-voco-muted focus:ring-2 focus:ring-voco-accent-border focus:border-voco-accent focus:outline-none transition-all resize-none shadow-card"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-voco-primary mb-1">
            Hindi Example <span className="text-voco-muted font-normal">(Optional)</span>
          </label>
          <textarea
            rows={2}
            value={editedHindiExample}
            onChange={(e) => setEditedHindiExample(e.target.value)}
            placeholder="e.g. मेरा कक्षा के सामने बोलने का मन नहीं था।"
            className="w-full px-3.5 py-2.5 text-sm font-hindi rounded-control border border-voco-border bg-voco-surface text-voco-primary placeholder:text-voco-muted focus:ring-2 focus:ring-voco-accent-border focus:border-voco-accent focus:outline-none transition-all resize-none shadow-card"
          />
        </div>
      </form>
    </BottomSheet>
  );
};
