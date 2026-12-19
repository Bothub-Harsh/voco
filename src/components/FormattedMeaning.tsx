import React from 'react';

interface FormattedMeaningProps {
  text: string;
  targetWord?: string;
  className?: string;
}

type ParsedChunk =
  | { type: 'plain'; text: string }
  | { type: 'bold'; text: string }
  | { type: 'target'; text: string };

const ESCAPED_MD_REGEX = /\\(\*|_|`)/g;
const TRIPLE_ASTERISK_REGEX = /\*{3,}/g;
const TRIPLE_UNDERSCORE_REGEX = /_{3,}/g;
const STRAY_ASTERISK_REGEX = /\*+/g;
const STRAY_UNDERSCORE_REGEX = /_{2,}/g;
const STRAY_BACKSLASH_REGEX = /\\/g;
const QUIZ_BLANK_REGEX = /(?<!_)____(?!_)/g;
const QUIZ_BLANK_SENTINEL = '\uE000';
const REGEX_ESCAPE_CHARS = /[.*+?^${}()|[\]\\]/g;
const BOLD_SEGMENT_REGEX = /(?:\*\*\s*([\s\S]+?)\s*\*\*|__\s*([\s\S]+?)\s*__)/g;

const MAX_PARSED_CACHE_ENTRIES = 1500;
const parsedMeaningCache = new Map<string, ParsedChunk[]>();

const MAX_TARGET_REGEX_CACHE = 250;
const targetRegexCache = new Map<string, RegExp>();

/**
 * Normalizes text by removing escaped backslashes in front of markdown symbols
 * and cleaning odd formatting returned by various AI models or JSON encoders.
 */
function normalizeMarkdownText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(QUIZ_BLANK_REGEX, QUIZ_BLANK_SENTINEL)
    .replace(ESCAPED_MD_REGEX, '$1')
    .replace(TRIPLE_ASTERISK_REGEX, '**')
    .replace(TRIPLE_UNDERSCORE_REGEX, '__');
}

/**
 * Cleans any leftover stray markdown symbols (like unmatched ** or __) from plain text
 * to guarantee that the user NEVER sees raw syntax characters like ** or __.
 */
function cleanStraySyntax(str: string): string {
  if (!str) return '';
  return str
    .replace(STRAY_ASTERISK_REGEX, '')
    .replace(STRAY_UNDERSCORE_REGEX, '')
    .replace(STRAY_BACKSLASH_REGEX, '')
    .replace(/\uE000/g, '____');
}

function getTargetRegex(trimmedTarget: string): RegExp {
  const key = trimmedTarget.toLowerCase();
  const cached = targetRegexCache.get(key);
  if (cached) return cached;

  const escaped = trimmedTarget.replace(REGEX_ESCAPE_CHARS, '\\$&');
  const compiled = new RegExp(`\\b(${escaped})\\b`, 'gi');
  if (targetRegexCache.size >= MAX_TARGET_REGEX_CACHE) {
    const oldestKey = targetRegexCache.keys().next().value;
    if (oldestKey !== undefined) targetRegexCache.delete(oldestKey);
  }
  targetRegexCache.set(key, compiled);
  return compiled;
}

function appendPlainWithTarget(out: ParsedChunk[], plain: string, trimmedTarget: string): void {
  if (!plain) return;
  if (!trimmedTarget) {
    out.push({ type: 'plain', text: plain });
    return;
  }

  const regex = getTargetRegex(trimmedTarget);
  regex.lastIndex = 0;
  const parts = plain.split(regex);
  if (parts.length <= 1) {
    out.push({ type: 'plain', text: plain });
    return;
  }

  const targetLower = trimmedTarget.toLowerCase();
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    if (part.toLowerCase() === targetLower) {
      out.push({ type: 'target', text: part });
    } else {
      out.push({ type: 'plain', text: part });
    }
  }
}

function parseFormattedMeaning(text: string, trimmedTarget: string): ParsedChunk[] {
  const cacheKey = `${trimmedTarget.toLowerCase()}\u0000${text}`;
  const cached = parsedMeaningCache.get(cacheKey);
  if (cached) return cached;

  const normalized = normalizeMarkdownText(text);
  const chunks: ParsedChunk[] = [];

  BOLD_SEGMENT_REGEX.lastIndex = 0;
  if (!BOLD_SEGMENT_REGEX.test(normalized)) {
    const cleanAll = cleanStraySyntax(normalized);
    appendPlainWithTarget(chunks, cleanAll, trimmedTarget);
  } else {
    BOLD_SEGMENT_REGEX.lastIndex = 0;
    let lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = BOLD_SEGMENT_REGEX.exec(normalized)) !== null) {
      if (match.index > lastIndex) {
        const plainText = cleanStraySyntax(normalized.slice(lastIndex, match.index));
        appendPlainWithTarget(chunks, plainText, trimmedTarget);
      }

      const boldContent = (match[1] || match[2] || '').trim();
      if (boldContent) {
        const cleanBold = cleanStraySyntax(boldContent);
        if (cleanBold) {
          chunks.push({ type: 'bold', text: cleanBold });
        }
      }

      lastIndex = BOLD_SEGMENT_REGEX.lastIndex;
    }

    if (lastIndex < normalized.length) {
      const trailingText = cleanStraySyntax(normalized.slice(lastIndex));
      appendPlainWithTarget(chunks, trailingText, trimmedTarget);
    }
  }

  if (parsedMeaningCache.size >= MAX_PARSED_CACHE_ENTRIES) {
    const oldestKey = parsedMeaningCache.keys().next().value;
    if (oldestKey !== undefined) parsedMeaningCache.delete(oldestKey);
  }
  parsedMeaningCache.set(cacheKey, chunks);
  return chunks;
}

/**
 * Safely renders AI-generated vocabulary meanings and explanations with bold keyword formatting.
 * Memoized and backed by a bounded parse cache so repeated list renders avoid regex work.
 */
const FormattedMeaningInner: React.FC<FormattedMeaningProps> = ({
  text,
  targetWord,
  className = '',
}) => {
  if (!text || typeof text !== 'string') return null;

  const trimmedTarget = targetWord ? targetWord.trim() : '';
  const chunks = parseFormattedMeaning(text, trimmedTarget);

  if (chunks.length === 1 && chunks[0].type === 'plain') {
    return <span className={className}>{chunks[0].text}</span>;
  }

  return (
    <span className={className}>
      {chunks.map((chunk, idx) => {
        if (chunk.type === 'bold' || chunk.type === 'target') {
          return (
            <strong key={idx} className="font-bold text-voco-primary">
              {chunk.text}
            </strong>
          );
        }
        return <React.Fragment key={idx}>{chunk.text}</React.Fragment>;
      })}
    </span>
  );
};

export const FormattedMeaning = React.memo(FormattedMeaningInner);
FormattedMeaning.displayName = 'FormattedMeaning';
