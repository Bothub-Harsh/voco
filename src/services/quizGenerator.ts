import type { VocabularyWord, ActiveQuizSession } from '../types';

/**
 * Curated pool of general English definitions suitable for basic fallbacks.
 * Preserved for backwards compatibility with tests and basic lookups.
 */
export const BEGINNER_DISTRACTOR_POOL: string[] = [
  'Kind, caring, and helpful to others',
  'Rough, unkind, or very severe',
  'Hardworking and showing care in one\'s work',
  'Calm, peaceful, and untroubled',
  'Very happy, cheerful, and full of joy',
  'Tired, sleepy, and needing rest',
  'Quick, fast, and moving with speed',
  'Quiet, making very little or no sound',
  'Bright, full of shining light',
  'Dark, gloomy, or without any light',
  'Strong, tough, and full of power',
  'Careful, paying close attention to avoid mistakes',
  'Lazy, unwilling to work or use energy',
  'Friendly, pleasant, and easy to talk to',
  'Angry, upset, or showing displeasure',
  'Generous, willing to give and share freely',
  'Selfish, caring only about oneself',
  'Honest, telling the truth without lies',
  'Brave, showing courage in difficult situations',
  'Afraid, fearful, or feeling scared',
  'Simple, plain, and easy to understand',
  'Confused, puzzled, and unable to think clearly',
  'Strange, unusual, or surprising',
  'Polite, having good manners and respect',
  'Rude, not polite and hurting feelings',
  'Neat, clean, and well-organized',
  'Messy, dirty, or untidy',
  'Curious, eager to learn and know things',
  'Proud, feeling deep pleasure from achievement',
  'Patient, able to wait calmly without annoyance',
  'Gentle, mild, and not rough or violent',
  'Dangerous, likely to cause harm or injury',
  'Safe, protected from danger or harm',
  'Clever, quick at learning and understanding',
  'Slow, taking a long time to move or act',
  'Heavy, having great weight and difficult to lift',
  'Light, easy to carry and not heavy',
  'Cold, having a low temperature or feeling chilled',
  'Warm, having a pleasant degree of heat',
  'Clean, free from dirt, marks, or stains',
  'Loud, producing a lot of noise',
  'Soft, pleasant to touch and not hard',
  'Hard, firm and solid, not easily bent',
  'Busy, having a lot of things to do',
  'Free, not under the control of another',
  'Lonely, sad because one has no friends or company',
  'Eager, wanting to do or have something very much',
  'Grateful, feeling or showing thanks',
  'Worried, anxious or unhappy about something',
  'Surprised, feeling wonder because of something unexpected',
];

/**
 * Standard Fisher-Yates array shuffling algorithm.
 */
export function shuffleArray<T>(array: T[]): T[] {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

const OPTION_BLANK = '____';
const BOLD_SEGMENT_PATTERN = /\*\*([\s\S]+?)\*\*|__([\s\S]+?)__/g;
const WORD_CHAR_PATTERN = /[\p{L}\p{N}]/u;
const NON_INFLECTED_STOPWORDS = new Set([
  'a', 'an', 'the', 'of', 'in', 'on', 'at', 'to', 'by', 'for', 'with', 'from', 'and', 'or',
]);

interface CompiledWordMatcher {
  phrasePattern: string;
  wordRegex: RegExp;
  testRegex: RegExp;
  leadInRegex: RegExp;
}

const wordMatcherCache = new Map<string, CompiledWordMatcher>();
const MAX_WORD_MATCHER_CACHE = 500;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Generates clear, conservative English morphological forms (plural/-s/-es/-ies,
 * -ed/-d/-ied, -ing, -ly/-ness) for a single lowercase token while avoiding
 * substring clashes (e.g. CVC "car"/"hat" will not generate "caring"/"hated",
 * and short words < 4 chars skip -ly so "ear" will not match "early").
 */
function getSingleTokenVariants(tokenLower: string): string[] {
  const variants = new Set<string>([tokenLower]);
  if (!/^[a-z]+$/.test(tokenLower) || tokenLower.length < 3) {
    return [tokenLower];
  }

  // Plural / 3rd-person singular (-s / -es / -ies)
  if (/[^aeiou]y$/.test(tokenLower)) {
    variants.add(tokenLower.slice(0, -1) + 'ies');
  } else if (/(?:s|sh|ch|x|z)$/.test(tokenLower)) {
    variants.add(tokenLower + 'es');
  } else if (/[^aeiou]o$/.test(tokenLower)) {
    variants.add(tokenLower + 'es');
    variants.add(tokenLower + 's');
  } else {
    variants.add(tokenLower + 's');
  }

  // 1-syllable CVC (e.g. "car", "hat", "plan", "stop", "scar") doubles final consonant
  // for -ed/-ing instead of appending directly (which would match "caring", "hated", etc.).
  const isOneSyllableCvc = /^[^aeiou]{1,3}[aeiou][bcdfglmnprstvz]$/.test(tokenLower);
  const endsWithVowelE = tokenLower.endsWith('e');

  if (endsWithVowelE) {
    variants.add(tokenLower + 'd');
    if (tokenLower.endsWith('ie')) {
      variants.add(tokenLower.slice(0, -2) + 'ying');
    } else if (/(?:ee|ye|oe)$/.test(tokenLower)) {
      variants.add(tokenLower + 'ing');
    } else {
      variants.add(tokenLower.slice(0, -1) + 'ing');
    }
  } else if (isOneSyllableCvc) {
    const doubled = tokenLower + tokenLower.slice(-1);
    variants.add(doubled + 'ed');
    variants.add(doubled + 'ing');
  } else if (/[^aeiou]y$/.test(tokenLower)) {
    variants.add(tokenLower.slice(0, -1) + 'ied');
    variants.add(tokenLower + 'ing');
  } else {
    variants.add(tokenLower + 'ed');
    variants.add(tokenLower + 'ing');
    // Multi-syllable stressed CVC endings (e.g. "regret" -> "regretted", "begin" -> "beginning")
    if (/[aeiou][bdglmnprstz]$/.test(tokenLower)) {
      const doubled = tokenLower + tokenLower.slice(-1);
      variants.add(doubled + 'ed');
      variants.add(doubled + 'ing');
    }
  }

  // Derivational -ly and -ness (len >= 4 avoids short-stem traps like "ear" -> "early")
  if (tokenLower.length >= 4) {
    variants.add(tokenLower + 'ness');
    if (/[^aeiou]y$/.test(tokenLower)) {
      variants.add(tokenLower.slice(0, -1) + 'ily');
      variants.add(tokenLower.slice(0, -1) + 'iness');
    } else if (/[^aeiou]le$/.test(tokenLower)) {
      variants.add(tokenLower.slice(0, -1) + 'y');
      variants.add(tokenLower + 'ly');
    } else if (tokenLower.endsWith('ic')) {
      variants.add(tokenLower + 'ally');
    } else if (tokenLower.endsWith('ll')) {
      variants.add(tokenLower + 'y');
    } else if (tokenLower.endsWith('ue')) {
      variants.add(tokenLower.slice(0, -1) + 'ly');
    } else {
      variants.add(tokenLower + 'ly');
    }
  }

  return Array.from(variants);
}

function buildPhraseAlternatives(cleanWord: string): string[] {
  const tokens = cleanWord
    .toLowerCase()
    .split(/[\s-]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  if (tokens.length === 0) return [];

  if (tokens.length === 1) {
    const rawVars = getSingleTokenVariants(tokens[0]).sort((a, b) => b.length - a.length);
    return rawVars.map(escapeRegex);
  }

  const sep = '[\\s-]+';
  const phrasePatterns = new Set<string>();

  // Exact sequence with flexible space/hyphen joiner
  phrasePatterns.add(tokens.map(escapeRegex).join(sep));

  // First-token inflections (phrasal verbs like "look up" -> "looks up", "looked up", "looking up")
  if (!NON_INFLECTED_STOPWORDS.has(tokens[0])) {
    const firstAlt = `(?:${getSingleTokenVariants(tokens[0]).sort((a, b) => b.length - a.length).map(escapeRegex).join('|')})`;
    const rest = tokens.slice(1).map(escapeRegex).join(sep);
    phrasePatterns.add(`${firstAlt}${sep}${rest}`);
  }

  // Last-token inflections (noun/adj phrases like "ivory tower" -> "ivory towers")
  const lastIdx = tokens.length - 1;
  if (!NON_INFLECTED_STOPWORDS.has(tokens[lastIdx])) {
    const head = tokens.slice(0, lastIdx).map(escapeRegex).join(sep);
    const lastAlt = `(?:${getSingleTokenVariants(tokens[lastIdx]).sort((a, b) => b.length - a.length).map(escapeRegex).join('|')})`;
    phrasePatterns.add(`${head}${sep}${lastAlt}`);
  }

  return Array.from(phrasePatterns).sort((a, b) => b.length - a.length);
}

function getWordMatcher(word: string): CompiledWordMatcher | null {
  const clean = word.trim();
  if (!clean) return null;

  const cacheKey = clean.toLowerCase();
  const cached = wordMatcherCache.get(cacheKey);
  if (cached) return cached;

  const alts = buildPhraseAlternatives(clean);
  if (alts.length === 0) return null;

  const phrasePattern = alts.join('|');
  const leftBound = `(?<![\\p{L}\\p{N}])(?<!\\p{L}['’])`;
  const rightBound = `(?![\\p{L}\\p{N}])(?!(?:['’](?!s(?![\\p{L}\\p{N}]))\\p{L}))`;
  const wholeWordSource = `${leftBound}(?:${phrasePattern})${rightBound}`;

  const BOLD = `(?:\\*\\*|__)`;
  const OPT_POS = `(?:\\s*\\((?:noun|verb|adj\\.?|adjective|adv\\.?|adverb|n\\.?|v\\.?|phrase|idiom)\\))?`;
  const OPT_OBJECT = `(?:something|someone|somebody|anything|anyone|a\\s+person|a\\s+thing|things|others|it|them)`;
  const LEAD_MODIFIER = `(?:(?:usually|generally|typically|simply|literally|often|essentially)\\s+)`;
  const LEAD_VERB = `(?:means|is(?:\\s+(?:defined\\s+as|used\\s+to\\s+describe))?|refers\\s+to|describes)`;

  const leadInSource =
    `^` +
    `(?:${BOLD}\\s*)?` +
    `(?:["'“‘(\\[\\s]*)` +
    `(?:(?:to|being|a|an|the)\\s+)?` +
    `(?:${BOLD}\\s*)?` +
    `(?:${phrasePattern})` +
    `${rightBound}` +
    `(?:\\s*${BOLD})?` +
    `(?:["'”’)\\]]*)` +
    `${OPT_POS}` +
    `(?:` +
      `(?:\\s+${OPT_OBJECT})?` +
      `\\s+(?:${BOLD}\\s*)?${LEAD_MODIFIER}?${LEAD_VERB}(?:\\s*${BOLD})?(?=$|[\\s,:;—–-])` +
      `|` +
      `\\s*,\\s*(?:${BOLD}\\s*)?meaning(?:\\s*${BOLD})?(?=$|[\\s,:;—–-])` +
      `|` +
      `(?:\\s*[:—–]|\\s+[-])(?:\\s*${BOLD})?(?=\\s|$|\\S)` +
    `)` +
    `[\\s,:;—–-]*`;

  const matcher: CompiledWordMatcher = {
    phrasePattern,
    wordRegex: new RegExp(wholeWordSource, 'giu'),
    testRegex: new RegExp(wholeWordSource, 'iu'),
    leadInRegex: new RegExp(leadInSource, 'iu'),
  };

  if (wordMatcherCache.size >= MAX_WORD_MATCHER_CACHE) {
    const oldest = wordMatcherCache.keys().next().value;
    if (oldest !== undefined) wordMatcherCache.delete(oldest);
  }
  wordMatcherCache.set(cacheKey, matcher);
  return matcher;
}

/**
 * Checks whether `text` contains `word` or its clear inflected/phrase forms as a whole word.
 */
export function doesOptionContainWord(text: string, word: string): boolean {
  if (!text || !word) return false;
  const matcher = getWordMatcher(word);
  if (!matcher) return false;
  const cleaned = text.replace(/\\\*\\\*/g, '**').replace(/\*\*|__/g, '');
  matcher.testRegex.lastIndex = 0;
  return matcher.testRegex.test(cleaned);
}

function countMarkerOccurrences(text: string, marker: '**' | '__'): number {
  let count = 0;
  let pos = 0;
  while ((pos = text.indexOf(marker, pos)) !== -1) {
    count++;
    pos += 2;
  }
  return count;
}

function stripLeadingDefinition(
  text: string,
  matcher: CompiledWordMatcher
): { text: string; stripped: boolean } {
  matcher.leadInRegex.lastIndex = 0;
  const match = matcher.leadInRegex.exec(text);
  if (!match || match.index !== 0) {
    return { text, stripped: false };
  }

  const matchedPrefix = match[0];
  let remainder = text.slice(matchedPrefix.length).replace(/^[\s,:;—–-]+/, '');

  // If the stripped prefix opened ** or __ without closing it, re-open only if closed later
  const starsOpen = countMarkerOccurrences(matchedPrefix, '**') % 2 === 1;
  if (starsOpen && countMarkerOccurrences(remainder, '**') % 2 === 1) {
    remainder = `**${remainder}`;
  }
  const underscoresOpen = countMarkerOccurrences(matchedPrefix, '__') % 2 === 1;
  if (underscoresOpen && countMarkerOccurrences(remainder, '__') % 2 === 1) {
    remainder = `__${remainder}`;
  }

  return { text: remainder, stripped: true };
}

function maskPlainSegment(segment: string, wordRegex: RegExp): string {
  const withoutStrayBold = segment.replace(/\*\*|__/g, '');
  wordRegex.lastIndex = 0;
  return withoutStrayBold.replace(wordRegex, OPTION_BLANK);
}

function unboldSegmentWithBlanks(
  inner: string,
  marker: '**' | '__',
  wordRegex: RegExp
): string {
  wordRegex.lastIndex = 0;
  const masked = inner.replace(wordRegex, OPTION_BLANK);
  if (!masked.includes(OPTION_BLANK)) {
    return `${marker}${masked}${marker}`;
  }

  const parts = masked.split(OPTION_BLANK);
  const rebuiltParts = parts.map((part) => {
    const leading = part.match(/^\s*/)?.[0] ?? '';
    const trailing = part.match(/\s*$/)?.[0] ?? '';
    const core = part.trim();
    if (!core || !WORD_CHAR_PATTERN.test(core) || /^['’]s$/i.test(core)) return part;
    return `${leading}${marker}${core}${marker}${trailing}`;
  });
  return rebuiltParts.join(OPTION_BLANK);
}

function maskWordPreservingBold(text: string, matcher: CompiledWordMatcher): string {
  BOLD_SEGMENT_PATTERN.lastIndex = 0;
  if (!BOLD_SEGMENT_PATTERN.test(text)) {
    return maskPlainSegment(text, matcher.wordRegex);
  }

  BOLD_SEGMENT_PATTERN.lastIndex = 0;
  let lastIndex = 0;
  let out = '';
  let match: RegExpExecArray | null;

  while ((match = BOLD_SEGMENT_PATTERN.exec(text)) !== null) {
    if (match.index > lastIndex) {
      out += maskPlainSegment(text.slice(lastIndex, match.index), matcher.wordRegex);
    }
    if (match[1] !== undefined) {
      out += unboldSegmentWithBlanks(match[1], '**', matcher.wordRegex);
    } else if (match[2] !== undefined) {
      out += unboldSegmentWithBlanks(match[2], '__', matcher.wordRegex);
    }
    lastIndex = BOLD_SEGMENT_PATTERN.lastIndex;
  }

  if (lastIndex < text.length) {
    out += maskPlainSegment(text.slice(lastIndex), matcher.wordRegex);
  }
  return out;
}

function getNonBlankMetrics(text: string): { wordCount: number; charCount: number } {
  const withoutMarkupAndBlanks = text
    .replace(/\*\*/g, '')
    .replace(/__(?!_)/g, '')
    .replace(/____/g, ' ')
    .replace(/[.,!?;:'"()[\]{}—–\-_/\\]/g, ' ')
    .trim();

  if (!withoutMarkupAndBlanks || !WORD_CHAR_PATTERN.test(withoutMarkupAndBlanks)) {
    return { wordCount: 0, charCount: 0 };
  }

  const words = withoutMarkupAndBlanks.split(/\s+/).filter((w) => WORD_CHAR_PATTERN.test(w));
  const charCount = words.join('').length;
  return { wordCount: words.length, charCount };
}

function cleanOptionWhitespace(text: string): string {
  return text
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([.,!?;:])/g, '$1')
    .replace(/^[\s,:;—–-]+/, '')
    .trim();
}

function capitalizeOptionStart(text: string): string {
  let i = 0;
  while (i < text.length) {
    if (text.startsWith(OPTION_BLANK, i)) {
      return text;
    }
    if (text.startsWith('**', i) || text.startsWith('__', i)) {
      i += 2;
      continue;
    }
    if (/[\s"'“‘(\[]/.test(text[i])) {
      i += 1;
      continue;
    }
    if (/[a-z]/.test(text[i])) {
      return text.slice(0, i) + text[i].toUpperCase() + text.slice(i + 1);
    }
    break;
  }
  return text;
}

function ensureTerminalPunctuation(text: string): string {
  const trimmed = text.trimEnd();
  if (!trimmed) return '';

  // Scan back past trailing quotes, closing brackets, and closing ** / __ bold delimiters (not ____)
  let idx = trimmed.length;
  while (idx > 0) {
    const endsBoldStars = idx >= 2 && trimmed.slice(idx - 2, idx) === '**';
    const endsBoldUnderscores =
      idx >= 2 &&
      trimmed.slice(idx - 2, idx) === '__' &&
      trimmed.slice(Math.max(0, idx - 4), idx) !== OPTION_BLANK;
    if (endsBoldStars || endsBoldUnderscores) {
      idx -= 2;
      continue;
    }
    if (
      trimmed[idx - 1] === '"' ||
      trimmed[idx - 1] === "'" ||
      trimmed[idx - 1] === '”' ||
      trimmed[idx - 1] === '’' ||
      trimmed[idx - 1] === ')' ||
      trimmed[idx - 1] === ']'
    ) {
      idx -= 1;
      continue;
    }
    break;
  }

  const lastCoreChar = idx > 0 ? trimmed[idx - 1] : '';
  if (lastCoreChar === '.' || lastCoreChar === '!' || lastCoreChar === '?' || lastCoreChar === '।') {
    return trimmed;
  }

  if (lastCoreChar === ',' || lastCoreChar === ';' || lastCoreChar === ':') {
    return trimmed.slice(0, idx - 1) + '.' + trimmed.slice(idx);
  }

  return `${trimmed}.`;
}

const MAX_OPTION_TEXT_CACHE = 600;
const optionTextCache = new Map<string, string>();

/**
 * Formats and sanitizes a vocabulary definition for MCQ option display so neither
 * `<word> means/is/...` lead-ins nor remaining occurrences of `word` (or close inflections)
 * give away the answer, while preserving `**bold**` markers on other key words.
 */
export function getQuizOptionText(meaning: string, word: string): string {
  if (!meaning || typeof meaning !== 'string') return '';

  const wordKey = word ? word.trim().toLowerCase() : '';
  const cacheKey = `${wordKey}\u0000${meaning}`;
  const cached = optionTextCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const normalizedInput = meaning.trim().replace(/\\\*\\\*/g, '**');
  if (!normalizedInput) return '';

  const matcher = word ? getWordMatcher(word) : null;
  let candidate = normalizedInput;

  if (matcher) {
    const { text: strippedText, stripped } = stripLeadingDefinition(normalizedInput, matcher);
    const maskedAfterStrip = maskWordPreservingBold(strippedText, matcher);
    const cleanedAfterStrip = cleanOptionWhitespace(maskedAfterStrip);

    // If stripping left empty or meaningless blank-only text, fall back to masking the original text
    if (stripped && getNonBlankMetrics(cleanedAfterStrip).wordCount === 0) {
      candidate = cleanOptionWhitespace(maskWordPreservingBold(normalizedInput, matcher));
    } else {
      candidate = cleanedAfterStrip;
    }
  } else {
    candidate = cleanOptionWhitespace(normalizedInput);
  }

  if (!candidate) {
    candidate = OPTION_BLANK;
  }

  const formatted = ensureTerminalPunctuation(capitalizeOptionStart(candidate));
  if (optionTextCache.size >= MAX_OPTION_TEXT_CACHE) {
    const oldest = optionTextCache.keys().next().value;
    if (oldest !== undefined) optionTextCache.delete(oldest);
  }
  optionTextCache.set(cacheKey, formatted);
  return formatted;
}

/**
 * Normalizes option text for duplicate detection (lowercased, bold delimiters & punctuation stripped).
 */
function normalizeText(text: string): string {
  return text
    .replace(/\\\*\\\*/g, '')
    .replace(/\*\*/g, '')
    .replace(/__(?!_)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/[.,!?;:'"()[\]{}—–-]/g, '');
}

/**
 * Word count helper to measure option length.
 */
function getWordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/**
 * Generates a fresh ActiveQuizSession for a saved word where:
 * 1. All 4 options are sanitized with `getQuizOptionText` using each option's own word.
 * 2. Distractors are selected from distinct saved words without duplicates, target-word leaks,
 *    or low-content masks, falling back to BEGINNER_DISTRACTOR_POOL when fewer than 3 usable
 *    saved distractors exist.
 * 3. All 4 options are randomly shuffled and `correctIndex` is tracked accurately.
 * 4. Post-answer `quiz.meaning` preserves the full original saved meaning for feedback.
 */
export function generateFreshQuizSession(
  targetWord: VocabularyWord,
  allSavedWords: VocabularyWord[] = [],
  previousIndex?: number
): ActiveQuizSession {
  const rawCorrectMeaning = (targetWord.meaning || '').trim();
  const correctOption = getQuizOptionText(rawCorrectMeaning, targetWord.word);
  const normalizedCorrect = normalizeText(correctOption);
  const correctWordCount = getWordCount(correctOption);

  const seenMeanings = new Set<string>();
  if (normalizedCorrect) {
    seenMeanings.add(normalizedCorrect);
  }

  // 1. Gather up to 3 distinct, valid, non-revealing sanitized meanings from shuffled saved words
  const naturalCleanCandidates: Array<{ text: string; norm: string }> = [];
  const maskedCleanCandidates: Array<{ text: string; norm: string }> = [];
  const candidateSeen = new Set<string>(seenMeanings);
  const targetWordLower = targetWord.word.trim().toLowerCase();

  for (const otherWord of shuffleArray(allSavedWords)) {
    if (!otherWord || !otherWord.meaning) continue;
    // Exclude the target word itself by ID or spelling
    if (otherWord.id === targetWord.id) continue;
    if (otherWord.word.trim().toLowerCase() === targetWordLower) continue;

    const ownSanitized = getQuizOptionText(otherWord.meaning, otherWord.word);
    if (!ownSanitized) continue;

    // Avoid distractors whose sanitized meaning still reveals the quiz word
    if (doesOptionContainWord(ownSanitized, targetWord.word)) continue;

    const metrics = getNonBlankMetrics(ownSanitized);
    if (metrics.wordCount === 0) continue;

    const norm = normalizeText(ownSanitized);
    if (!norm || candidateSeen.has(norm)) continue;

    if (ownSanitized.includes(OPTION_BLANK)) {
      // Only keep distractors that retain enough meaningful definition text after masking
      if (metrics.wordCount < 3 || metrics.charCount < 12) continue;
      candidateSeen.add(norm);
      maskedCleanCandidates.push({ text: ownSanitized, norm });
    } else {
      candidateSeen.add(norm);
      naturalCleanCandidates.push({ text: ownSanitized, norm });
      if (naturalCleanCandidates.length >= 3) break;
    }
  }

  // 2. Select distractors, preferring clean unmasked definitions first
  const chosenDistractors: string[] = [];
  for (const candidate of naturalCleanCandidates) {
    if (chosenDistractors.length >= 3) break;
    if (!seenMeanings.has(candidate.norm)) {
      seenMeanings.add(candidate.norm);
      chosenDistractors.push(candidate.text);
    }
  }
  for (const candidate of maskedCleanCandidates) {
    if (chosenDistractors.length >= 3) break;
    if (!seenMeanings.has(candidate.norm)) {
      seenMeanings.add(candidate.norm);
      chosenDistractors.push(candidate.text);
    }
  }

  // 3. If fewer than 3 usable saved distractors exist, gracefully fill from fallback pool
  if (chosenDistractors.length < 3) {
    // Sort fallback pool by length closeness to maintain balanced option appearance
    const sortedPool = shuffleArray(BEGINNER_DISTRACTOR_POOL).sort((a, b) => {
      const diffA = Math.abs(getWordCount(a) - correctWordCount);
      const diffB = Math.abs(getWordCount(b) - correctWordCount);
      return diffA - diffB;
    });

    for (const fallbackDef of sortedPool) {
      if (chosenDistractors.length >= 3) break;
      const formattedFallback = getQuizOptionText(fallbackDef, '');
      if (doesOptionContainWord(formattedFallback, targetWord.word)) continue;
      const norm = normalizeText(formattedFallback);
      if (norm && !seenMeanings.has(norm)) {
        seenMeanings.add(norm);
        chosenDistractors.push(formattedFallback);
      }
    }
  }

  // Absolute safety fallback to guarantee exactly 3 distractors
  while (chosenDistractors.length < 3) {
    chosenDistractors.push(`Alternative definition ${chosenDistractors.length + 1}.`);
  }

  // 4. Assemble the four options: 1 correct meaning + 3 saved distractors
  const rawChoices = [
    correctOption,
    chosenDistractors[0],
    chosenDistractors[1],
    chosenDistractors[2],
  ];

  // 5. Randomly shuffle all four options using Fisher-Yates
  let shuffledChoices = shuffleArray(rawChoices) as [string, string, string, string];
  let correctIndex = shuffledChoices.indexOf(correctOption);

  // 6. If previousIndex is provided (e.g. Try Again), avoid repeating the same letter position
  if (previousIndex !== undefined && correctIndex === previousIndex && shuffledChoices.length === 4) {
    const alternativeIndices = [0, 1, 2, 3].filter((i) => i !== previousIndex);
    const targetSwapIndex = alternativeIndices[Math.floor(Math.random() * alternativeIndices.length)];
    const temp = shuffledChoices[correctIndex];
    shuffledChoices[correctIndex] = shuffledChoices[targetSwapIndex];
    shuffledChoices[targetSwapIndex] = temp;
    correctIndex = shuffledChoices.indexOf(correctOption);
  }

  if (correctIndex === -1 || shuffledChoices[correctIndex] !== correctOption) {
    throw new Error('Integrity error: Correct answer position misaligned during quiz generation.');
  }

  return {
    wordId: targetWord.id,
    word: targetWord.word,
    meaning: rawCorrectMeaning,
    example: targetWord.example,
    hindiMeaning: targetWord.hindiMeaning,
    hindiExample: targetWord.hindiExample,
    options: shuffledChoices,
    correctIndex,
  };
}

/**
 * Asynchronously generates a quiz session where distractors are pulled from the user's
 * saved vocabulary entries, turning every quiz into a revision exercise.
 */
export async function generateChallengingQuizSessionAsync(
  targetWord: VocabularyWord,
  allSavedWords: VocabularyWord[] = [],
  previousIndex?: number
): Promise<ActiveQuizSession> {
  return generateFreshQuizSession(targetWord, allSavedWords, previousIndex);
}
