import { describe, it, expect } from 'vitest';
import React from 'react';
import type { VocabularyWord } from '../src/types';
import {
  getQuizOptionText,
  doesOptionContainWord,
  generateFreshQuizSession,
} from '../src/services/quizGenerator';
import { FormattedMeaning } from '../src/components/FormattedMeaning';

function renderMeaningChildren(text: string): React.ReactNode[] {
  const fn =
    typeof FormattedMeaning === 'function'
      ? FormattedMeaning
      : (FormattedMeaning as unknown as {
          type: (p: React.ComponentProps<typeof FormattedMeaning>) => React.ReactNode;
        }).type;
  const el = fn({ text }) as React.ReactElement | null;
  if (!el) return [];
  const children = el.props.children;
  return Array.isArray(children) ? children : [children];
}

function makeWord(
  id: string,
  word: string,
  meaning: string,
  extras?: Partial<VocabularyWord>
): VocabularyWord {
  return {
    id,
    word,
    wordLower: word.toLowerCase(),
    meaning,
    example: `Example sentence using ${word} naturally.`,
    hindiMeaning: `हिन्दी अर्थ (${word})`,
    options: [meaning, 'Fallback B', 'Fallback C', 'Fallback D'],
    correctIndex: 0,
    dateAdded: Date.now(),
    ...extras,
  };
}

describe('getQuizOptionText — MCQ Option Sanitizer', () => {
  const cases: Array<{
    name: string;
    word: string;
    meaning: string;
    expected: string;
  }> = [
    {
      name: '1. Prompt example: lowercase lead-in with "means"',
      word: 'Regardless',
      meaning: 'regardless means without caring about other factors or ignoring them.',
      expected: 'Without caring about other factors or ignoring them.',
    },
    {
      name: '2. AI bolded "<Word> means" with bold key phrases preserved',
      word: 'Regardless',
      meaning: '**Regardless** means **without caring** about **other factors** or ignoring them.',
      expected: '**Without caring** about **other factors** or ignoring them.',
    },
    {
      name: '3. Prompt example: "durability means"',
      word: 'durability',
      meaning: 'durability means the ability to withstand wear, pressure, or damage.',
      expected: 'The ability to withstand wear, pressure, or damage.',
    },
    {
      name: '4. Prompt example: "Baritone means"',
      word: 'Baritone',
      meaning: 'Baritone means an adult male singing voice between tenor and bass.',
      expected: 'An adult male singing voice between tenor and bass.',
    },
    {
      name: '5. Plain "<word> is" lead-in',
      word: 'Praise',
      meaning: 'Praise is the expression of warm approval or admiration.',
      expected: 'The expression of warm approval or admiration.',
    },
    {
      name: '6. "To <word> means" lead-in',
      word: 'Praise',
      meaning: 'To praise means expressing warm approval or respect.',
      expected: 'Expressing warm approval or respect.',
    },
    {
      name: '7. "To <word> something means" pattern',
      word: 'Regard',
      meaning: 'To regard something means to look upon it with careful thought.',
      expected: 'To look upon it with careful thought.',
    },
    {
      name: '8. "Being <word> means" lead-in',
      word: 'Resilient',
      meaning: 'Being resilient means able to recover quickly from difficulties.',
      expected: 'Able to recover quickly from difficulties.',
    },
    {
      name: '9. "<word> refers to" lead-in',
      word: 'Acuity',
      meaning: 'Acuity refers to sharpness or keenness of thought.',
      expected: 'Sharpness or keenness of thought.',
    },
    {
      name: '10. "<word> describes" lead-in',
      word: 'Harsh',
      meaning: 'Harsh describes an unpleasantly rough or severe manner.',
      expected: 'An unpleasantly rough or severe manner.',
    },
    {
      name: '11. Colon inside bold lead-in (**Word:**)',
      word: 'Baritone',
      meaning: '**Baritone:** a deep, rich **male voice**.',
      expected: 'A deep, rich **male voice**.',
    },
    {
      name: '12. Bold spanning across lead-in verb into remainder',
      word: 'Regardless',
      meaning: '**Regardless means without caring** about the outcome',
      expected: '**Without caring** about the outcome.',
    },
    {
      name: '13. Bold lead-in including "To"',
      word: 'Praise',
      meaning: '**To praise** means to **express admiration** openly',
      expected: 'To **express admiration** openly.',
    },
    {
      name: '14. Quoted word and em-dash lead-in',
      word: 'Acumen',
      meaning: '"Acumen" — the ability to make **quick, sound judgments**',
      expected: 'The ability to make **quick, sound judgments**.',
    },
    {
      name: '15. Part-of-speech tag + dash separator',
      word: 'Serene',
      meaning: '**Serene** (adj.) - calm, peaceful, and **untroubled**',
      expected: 'Calm, peaceful, and **untroubled**.',
    },
    {
      name: '16. Word repeated mid-sentence and unbolded blank inside bold phrase',
      word: 'Praise',
      meaning: 'Praise means speaking with **warm praise** and admiration for someone.',
      expected: 'Speaking with **warm** ____ and admiration for someone.',
    },
    {
      name: '17. Multiple occurrences including inflections (-s, -ed, -ing)',
      word: 'Praise',
      meaning: 'When she praised him, everyone praises such praising words.',
      expected: 'When she ____ him, everyone ____ such ____ words.',
    },
    {
      name: '18. Double-underscore bold around word becomes plain ____ (not ________)',
      word: 'Praise',
      meaning: 'Showing __warm praise__ and __praise__ daily.',
      expected: 'Showing __warm__ ____ and ____ daily.',
    },
    {
      name: '19. Derivational forms (-ly, -ness) and multiple -y/-le rules',
      word: 'Happy',
      meaning: 'Living happily means spreading true happiness.',
      expected: 'Living ____ means spreading true ____.',
    },
    {
      name: '20. Silent-e -ing/-ed and -es plurals',
      word: 'Create',
      meaning: 'She creates art by creating original designs she created yesterday.',
      expected: 'She ____ art by ____ original designs she ____ yesterday.',
    },
    {
      name: '21. Multi-word phrase with inflected forms (look up)',
      word: 'Look up',
      meaning: 'When you look up words, or looked up facts, while looking up clues',
      expected: 'When you ____ words, or ____ facts, while ____ clues.',
    },
    {
      name: '22. Hyphenated word in text and not falsely stripped on compound adjective',
      word: 'Well-known',
      meaning: 'Famous or well-known to many people',
      expected: 'Famous or ____ to many people.',
    },
    {
      name: '23. Compound hyphenated noun starting with word is masked, not stripped as lead-in',
      word: 'Durability',
      meaning: 'Durability-tested gear built for long trips',
      expected: '____-tested gear built for long trips.',
    },
    {
      name: '24. Substring traps: "art" must NOT mask "party", "artist", "start", "heart"',
      word: 'Art',
      meaning: 'A skill shown at a party by a smart artist in a gallery of art',
      expected: 'A skill shown at a party by a smart artist in a gallery of ____.',
    },
    {
      name: '25. CVC short-stem trap: "car" must NOT mask "caring"/"cared", "ear" must NOT mask "early"',
      word: 'car',
      meaning: 'Caring deeply while driving a fast car early or cars later',
      expected: 'Caring deeply while driving a fast ____ early or ____ later.',
    },
    {
      name: '26. CVC short-stem trap: "ear" must NOT mask "early" or "earth"',
      word: 'Ear',
      meaning: 'Waking up early on earth to listen with an ear',
      expected: 'Waking up early on earth to listen with an ____.',
    },
    {
      name: '27. Substring trap: "regard" must NOT mask "regardless"',
      word: 'Regard',
      meaning: 'Acting regardless without showing any regard for warnings',
      expected: 'Acting regardless without showing any ____ for warnings.',
    },
    {
      name: '28. Possessive apostrophe and bold cleanup',
      word: 'Praise',
      meaning: "Celebrating **praise's** positive effect on morale",
      expected: "Celebrating ____'s positive effect on morale.",
    },
    {
      name: '29. Fallback when meaning is literally only the word',
      word: 'Praise',
      meaning: '**Praise**',
      expected: '____.',
    },
    {
      name: '30. Fallback when stripping lead-in leaves blank-only text',
      word: 'Praise',
      meaning: 'Praise means praise.',
      expected: '____ means ____.',
    },
    {
      name: '31. Hindi sentence untouched (preserves Devanagari danda)',
      word: 'Calm',
      meaning: 'शांत और स्थिर रहना।',
      expected: 'शांत और स्थिर रहना।',
    },
  ];

  for (const tc of cases) {
    it(tc.name, () => {
      const result = getQuizOptionText(tc.meaning, tc.word);
      expect(result).toBe(tc.expected);
      expect(doesOptionContainWord(result, tc.word)).toBe(false);

      // Verify FormattedMeaning renders ____ intact without stray ** / __ and never wraps ____ in <strong>
      const rendered = renderMeaningChildren(result);
      let renderedPlainText = '';
      for (const node of rendered) {
        if (typeof node === 'string') {
          expect(node).not.toContain('**');
          expect(node.replace(/____/g, '')).not.toContain('__');
          renderedPlainText += node;
        } else if (React.isValidElement(node)) {
          const inner = String((node.props as { children?: unknown }).children || '');
          if (node.type === 'strong') {
            expect(inner).not.toContain('____');
          }
          renderedPlainText += inner;
        }
      }
      const expectedRendered = result
        .replace(/____/g, '\uE000')
        .replace(/\*\*|__/g, '')
        .replace(/\uE000/g, '____');
      expect(renderedPlainText).toBe(expectedRendered);
    });
  }
});

describe('generateFreshQuizSession — 30+ Seeded Word Sweep & Distractor Quality', () => {
  const seededEntries: Array<[string, string]> = [
    ['Regardless', '**Regardless** means **without caring** about **other factors** or ignoring them.'],
    ['Durability', 'durability means the ability to **withstand wear**, pressure, or **damage**.'],
    ['Baritone', 'Baritone means an **adult male singing voice** between tenor and bass.'],
    ['Praise', 'To praise someone means to **express warm approval** or admiration.'],
    ['Acuity', 'Acuity refers to **sharpness** or **keenness of thought**.'],
    ['Harsh', '**Harsh** means being **unpleasantly rough**, **cruel**, or very severe.'],
    ['Resilient', 'Being resilient means able to **recover quickly** from difficult situations.'],
    ['Regard', 'To regard something means to **consider** or look upon it carefully.'],
    ['Candid', '**Candid** — **truthful** and **straightforward** in speech.'],
    ['Lucid', '**Lucid:** **clear**, logical, and **easy to understand**.'],
    ['Poised', '**Poised** means **composed**, dignified, and **self-assured**.'],
    ['Benevolent', 'Benevolent is showing **kindness**, **generosity**, and **goodwill**.'],
    ['Diligent', '**Diligent** describes working with **steady care** and **persistent effort**.'],
    ['Calm', 'Calm describes a **peaceful, quiet**, and **untroubled state** of mind.'],
    ['Frugal', '**Frugal** means **careful with money** and avoiding unnecessary waste.'],
    ['Serene', 'Serene is **completely calm** and **free from agitation**.'],
    ['Pragmatic', '**Pragmatic** means **dealing with things sensibly** and practically.'],
    ['Tenacious', 'Tenacious refers to **holding firmly** and **refusing to give up**.'],
    ['Look up', 'To look up means **searching for information** in a reference source.'],
    ['Well-known', 'Well-known means **widely recognized** and **familiar to many people**.'],
    ['Brief', '**Brief** means **short in duration** or using **few words**.'],
    ['Aloof', 'Aloof describes staying **emotionally distant** or **unfriendly** toward others.'],
    ['Brisk', '**Brisk** means **quick, energetic**, and **noticeably lively**.'],
    ['Vague', 'Vague means **unclear**, **imprecise**, or lacking specific detail.'],
    ['Astute', '**Astute** — **sharp-minded** and **clever at judging** situations accurately.'],
    ['Bleak', 'Bleak means **cold, empty**, and **lacking hope** or encouragement.'],
    ['Placid', '**Placid** describes staying **calm**, **peaceful**, and not easily upset.'],
    ['Terse', 'Terse means **using very few words**, sometimes sounding abrupt.'],
    ['Vivid', '**Vivid** means producing **clear, bright**, and **detailed mental images**.'],
    ['Wary', 'Wary is feeling **cautious**, **watchful**, and alert to possible danger.'],
    ['Art', '**Art** means **creative skill**, imagination, or visual expression at a gallery.'],
    ['Care', 'Care refers to **serious attention** and **thoughtful concern** for safety.'],
    ['Carry', '**Carry** describes **lifting and moving** something from one place to another.'],
    ['Gentle', '**Gentle** means acting **mildly**, gently or **softly** without roughness.'],
    ['Tragic', 'Tragic means causing **deep sadness** or **great sorrow**, often tragically.'],
    ['Joyful', '**Joyful** describes feeling **bright happiness** and **warm delight**.'],
  ];

  const seededWords: VocabularyWord[] = seededEntries.map(([word, meaning], idx) =>
    makeWord(`seed-${idx + 1}`, word, meaning)
  );

  it('36-word sweep: zero options leak the quiz word or their own source word, and zero duplicates occur', () => {
    let totalOptionsChecked = 0;

    for (const target of seededWords) {
      const session = generateFreshQuizSession(target, seededWords);

      expect(session.options).toHaveLength(4);
      expect(session.meaning).toBe(target.meaning.trim());
      expect(session.options[session.correctIndex]).toBe(
        getQuizOptionText(target.meaning, target.word)
      );

      // No duplicate options case-insensitively
      const normalizedSet = new Set(
        session.options.map((o) => o.replace(/\*\*|__/g, '').toLowerCase().trim())
      );
      expect(normalizedSet.size).toBe(4);

      for (const opt of session.options) {
        totalOptionsChecked++;
        // Must not contain the target quiz word
        expect(doesOptionContainWord(opt, target.word)).toBe(false);
        // Must start capitalized (or blank) and end with terminal punctuation
        expect(opt).toMatch(/^[A-Z*_"\u201C(]/);
        expect(opt).toMatch(/[.!?।][*_"')\]]*$/);
      }

      // Check each option against the source word that produced it
      for (let i = 0; i < session.options.length; i++) {
        const opt = session.options[i];
        if (i === session.correctIndex) {
          expect(doesOptionContainWord(opt, target.word)).toBe(false);
        } else {
          const matchingSources = seededWords.filter(
            (w) => getQuizOptionText(w.meaning, w.word) === opt
          );
          for (const source of matchingSources) {
            expect(doesOptionContainWord(opt, source.word)).toBe(false);
          }
        }
      }
    }

    expect(totalOptionsChecked).toBe(36 * 4);
  });

  it('eliminates distractors that collapse to identical text after lead-in removal', () => {
    const target = makeWord('t1', 'Acuity', '**Acuity** means sharpness of mind.');
    const dupA = makeWord('d1', 'Fragile', '**Fragile** means easily broken or damaged.');
    const dupB = makeWord('d2', 'Brittle', 'Brittle is easily broken or damaged');
    const unique1 = makeWord('u1', 'Steady', 'Steady means firm, stable, and unchanging.');
    const unique2 = makeWord('u2', 'Swift', 'Swift refers to moving very quickly.');

    for (let trial = 0; trial < 20; trial++) {
      const session = generateFreshQuizSession(target, [target, dupA, dupB, unique1, unique2]);
      const normalized = new Set(
        session.options.map((o) =>
          o.replace(/\*\*|__/g, '').replace(/[.!?]/g, '').toLowerCase().trim()
        )
      );
      expect(normalized.size).toBe(4);
    }
  });

  it('avoids distractors whose sanitized meaning contains the quiz word', () => {
    const target = makeWord('t1', 'Abandon', 'To give up or leave behind completely.');
    const leaking = makeWord('l1', 'Forsake', '**Forsake** means to abandon someone in need.');
    const clean1 = makeWord('c1', 'Revere', 'To feel deep respect and admiration.');
    const clean2 = makeWord('c2', 'Linger', 'To stay longer than expected.');
    const clean3 = makeWord('c3', 'Dwindle', 'To gradually become smaller or weaker.');

    for (let trial = 0; trial < 20; trial++) {
      const session = generateFreshQuizSession(target, [target, leaking, clean1, clean2, clean3]);
      for (const opt of session.options) {
        expect(doesOptionContainWord(opt, 'Abandon')).toBe(false);
      }
      expect(session.options).toContain('To feel deep respect and admiration.');
      expect(session.options).toContain('To stay longer than expected.');
      expect(session.options).toContain('To gradually become smaller or weaker.');
    }
  });

  it('handles a 4-word section cleanly even when one distractor reveals the quiz word or collapses to too little text', () => {
    const target = makeWord('t1', 'Abandon', '**Abandon** means leaving completely without return.');
    const tooShort = makeWord('s1', 'Desert', 'Desert.');
    const leaking = makeWord('l1', 'Forsake', 'Forsake means abandon.');
    const clean = makeWord('c1', 'Uphold', 'Uphold means supporting and defending a rule.');

    const session = generateFreshQuizSession(target, [target, tooShort, leaking, clean]);
    expect(session.options).toHaveLength(4);
    expect(session.options).toContain('Leaving completely without return.');
    expect(session.options).toContain('Supporting and defending a rule.');
    for (const opt of session.options) {
      expect(doesOptionContainWord(opt, 'Abandon')).toBe(false);
      expect(opt).not.toBe('____.');
    }
    expect(new Set(session.options.map((o) => o.toLowerCase())).size).toBe(4);
  });

  it('prevents beginner fallback pool from leaking quiz words like "Kind" or "Brave"', () => {
    const kindWord = makeWord('k1', 'Kind', 'Having a warm, helpful, and friendly nature.');
    for (let trial = 0; trial < 25; trial++) {
      const session = generateFreshQuizSession(kindWord, [kindWord]);
      for (const opt of session.options) {
        expect(doesOptionContainWord(opt, 'Kind')).toBe(false);
      }
    }
  });

  it('preserves full original saved meaning (with bold markers and quiz word) in session.meaning for post-answer feedback', () => {
    const target = makeWord(
      'r1',
      'Regardless',
      '**Regardless** means **without caring** about other factors or ignoring them.',
      { hindiMeaning: 'बिना परवाह किए।' }
    );
    const session = generateFreshQuizSession(target, [target]);
    expect(session.meaning).toBe(
      '**Regardless** means **without caring** about other factors or ignoring them.'
    );
    expect(session.hindiMeaning).toBe('बिना परवाह किए।');
    expect(session.options[session.correctIndex]).toBe(
      '**Without caring** about other factors or ignoring them.'
    );
  });
});
