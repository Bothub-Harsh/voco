import { describe, it, expect, beforeEach } from 'vitest';
import {
  STYLE_LIST,
  STYLES,
  STYLE_STORAGE_KEY,
  REDUCE_EFFECTS_STORAGE_KEY,
  CLASSIC_STYLE_TOKENS,
  getSavedStyle,
  getCurrentStyle,
  getStyleDefinition,
  getSavedReduceEffects,
  applyReduceEffects,
  isGlassBlurDisabled,
  applyStyle,
  setStyle,
  initStyle,
  type StyleId,
} from '../src/services/style';
import { initTheme, setTheme } from '../src/services/theme';

const store = new Map<string, string>();
const attributes = new Map<string, string>();
const styleProps = new Map<string, string>();
const classListSet = new Set<string>();

function resetDomAndStorage() {
  store.clear();
  attributes.clear();
  styleProps.clear();
  classListSet.clear();

  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, val: string) => {
      store.set(key, String(val));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  } as Storage;

  const mockMeta = {
    attrMap: new Map<string, string>(),
    setAttribute(k: string, v: string) {
      this.attrMap.set(k, v);
    },
    getAttribute(k: string) {
      return this.attrMap.get(k) ?? null;
    },
  };

  (globalThis as unknown as { document: unknown }).document = {
    documentElement: {
      setAttribute: (k: string, v: string) => attributes.set(k, v),
      getAttribute: (k: string) => attributes.get(k) ?? null,
      removeAttribute: (k: string) => attributes.delete(k),
      style: {
        colorScheme: '',
        setProperty: (k: string, v: string) => styleProps.set(k, v),
        getPropertyValue: (k: string) => styleProps.get(k) ?? '',
      },
      classList: {
        add: (cls: string) => classListSet.add(cls),
        remove: (cls: string) => classListSet.delete(cls),
        contains: (cls: string) => classListSet.has(cls),
      },
    },
    querySelector: (selector: string) => {
      if (selector === 'meta[name="theme-color"]') return mockMeta;
      return null;
    },
  };
}

describe('Style Pack System (6 styles + Glass fallback)', () => {
  beforeEach(() => {
    resetDomAndStorage();
  });

  it('registers all 6 expected Style Packs in STYLE_LIST and STYLES with all 16 structural tokens', () => {
    const expectedIds: StyleId[] = [
      'classic',
      'soft-bento',
      'editorial',
      'bold-blocks',
      'glass',
      'playful',
    ];
    expect(STYLE_LIST.map((s) => s.id)).toEqual(expectedIds);

    for (const def of STYLE_LIST) {
      expect(STYLES[def.id]).toEqual(def);
      expect(def.name.trim().length).toBeGreaterThan(0);
      expect(def.subtitle.trim().length).toBeGreaterThan(0);
      const tokenKeys = Object.keys(def.tokens);
      expect(tokenKeys).toHaveLength(16);
      for (const key of tokenKeys) {
        expect(def.tokens[key as keyof typeof CLASSIC_STYLE_TOKENS].trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('defaults to "classic" when voco_style is unset and restores cleanly on initStyle()', () => {
    expect(getSavedStyle()).toBeNull();
    expect(getCurrentStyle()).toBe('classic');

    const resolved = initStyle();
    expect(resolved).toBe('classic');
    expect(attributes.get('data-style')).toBe('classic');
    expect(store.get(STYLE_STORAGE_KEY)).toBe('classic');
  });

  it('falls back safely to "classic" for unknown or corrupted stored values', () => {
    for (const bad of ['bogus', '', 'null', 'undefined', '123']) {
      resetDomAndStorage();
      store.set(STYLE_STORAGE_KEY, bad);

      expect(getSavedStyle()).toBeNull();
      expect(getCurrentStyle()).toBe('classic');
      expect(getStyleDefinition(bad).id).toBe('classic');

      const resolved = initStyle();
      expect(resolved).toBe('classic');
      expect(attributes.get('data-style')).toBe('classic');
      expect(store.get(STYLE_STORAGE_KEY)).toBe('classic');
    }
  });

  it('falls back to "classic" when setStyle receives an unknown ID', () => {
    const resolved = setStyle('non_existent_style');
    expect(resolved).toBe('classic');
    expect(attributes.get('data-style')).toBe('classic');
    expect(store.get(STYLE_STORAGE_KEY)).toBe('classic');
  });

  it('switches across all 6 styles and applies structural CSS variables onto documentElement', () => {
    for (const def of STYLE_LIST) {
      const resolved = setStyle(def.id);
      expect(resolved).toBe(def.id);
      expect(attributes.get('data-style')).toBe(def.id);
      expect(store.get(STYLE_STORAGE_KEY)).toBe(def.id);

      expect(styleProps.get('--voco-radius-card')).toBe(def.tokens.radiusCard);
      expect(styleProps.get('--voco-radius-control')).toBe(def.tokens.radiusControl);
      expect(styleProps.get('--voco-radius-pill')).toBe(def.tokens.radiusPill);
      expect(styleProps.get('--voco-radius-sheet')).toBe(def.tokens.radiusSheet);
      expect(styleProps.get('--voco-border-width')).toBe(def.tokens.borderWidth);
      expect(styleProps.get('--voco-shadow-card')).toBe(def.tokens.shadowCard);
      expect(styleProps.get('--voco-shadow-elevated')).toBe(def.tokens.shadowElevated);
      expect(styleProps.get('--voco-font-display')).toBe(def.tokens.fontDisplay);
      expect(styleProps.get('--voco-font-sans')).toBe(def.tokens.fontSans);
      expect(styleProps.get('--voco-font-hindi')).toBe(def.tokens.fontHindi);
    }
  });

  it('persists Reduce effects toggle and controls Glass fallback attributes', () => {
    expect(getSavedReduceEffects()).toBe(false);
    applyStyle('glass');
    expect(attributes.get('data-reduce-effects')).toBe('false');

    applyReduceEffects(true);
    expect(getSavedReduceEffects()).toBe(true);
    expect(store.get(REDUCE_EFFECTS_STORAGE_KEY)).toBe('true');
    expect(attributes.get('data-reduce-effects')).toBe('true');
    expect(attributes.get('data-glass-fallback')).toBe('true');
    expect(isGlassBlurDisabled(true)).toBe(true);

    applyReduceEffects(false);
    expect(getSavedReduceEffects()).toBe(false);
    expect(attributes.get('data-reduce-effects')).toBe('false');
  });

  it('operates independently from color themes and preserves Glass RGBA derivation', () => {
    initTheme();
    initStyle();

    setTheme('amoled');
    setStyle('glass');
    expect(attributes.get('data-theme')).toBe('amoled');
    expect(classListSet.has('dark')).toBe(true);
    expect(attributes.get('data-style')).toBe('glass');
    expect(styleProps.get('--voco-glass-card')).toContain('rgba(');
    expect(styleProps.get('--voco-glass-card-solid')).toContain('rgba(');

    setTheme('rose');
    expect(attributes.get('data-theme')).toBe('rose');
    expect(classListSet.has('dark')).toBe(false);
    expect(attributes.get('data-style')).toBe('glass');
  });
});
