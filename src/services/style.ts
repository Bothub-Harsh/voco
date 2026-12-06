import { useEffect, useState } from 'react';

export type StyleId =
  | 'classic'
  | 'soft-bento'
  | 'editorial'
  | 'bold-blocks'
  | 'glass'
  | 'playful';

export interface StyleTokens {
  radiusCard: string;
  radiusControl: string;
  radiusPill: string;
  radiusSheet: string;
  borderWidth: string;
  shadowCard: string;
  shadowElevated: string;
  fontDisplay: string;
  fontSans: string;
  fontHindi: string;
  spaceCard: string;
  spaceGap: string;
  animFast: string;
  animBase: string;
  animEase: string;
  pressScale: string;
}

export interface StyleDefinition {
  id: StyleId;
  name: string;
  subtitle: string;
  tokens: StyleTokens;
}

const FONT_INTER_STACK =
  "'Inter', ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
const FONT_HINDI_STACK =
  "'Noto Sans Devanagari', 'Inter', ui-sans-serif, system-ui, -apple-system, sans-serif";

export const CLASSIC_STYLE_TOKENS: StyleTokens = {
  radiusCard: '1rem',
  radiusControl: '0.75rem',
  radiusPill: '9999px',
  radiusSheet: '1.25rem',
  borderWidth: '1px',
  shadowCard: '0 1px 3px 0 rgba(0, 0, 0, 0.04), 0 1px 2px -1px rgba(0, 0, 0, 0.03)',
  shadowElevated: '0 8px 24px -4px rgba(0, 0, 0, 0.08), 0 4px 8px -2px rgba(0, 0, 0, 0.04)',
  fontDisplay: FONT_INTER_STACK,
  fontSans: FONT_INTER_STACK,
  fontHindi: FONT_HINDI_STACK,
  spaceCard: '1.25rem',
  spaceGap: '1rem',
  animFast: '150ms',
  animBase: '220ms',
  animEase: 'cubic-bezier(0.22, 1, 0.36, 1)',
  pressScale: '0.98',
};

export const SOFT_BENTO_STYLE_TOKENS: StyleTokens = {
  radiusCard: '28px',
  radiusControl: '18px',
  radiusPill: '9999px',
  radiusSheet: '28px',
  borderWidth: '0px',
  shadowCard:
    '0 2px 10px -2px rgba(15, 23, 42, 0.06), 0 8px 24px -6px rgba(15, 23, 42, 0.05), 0 0 0 1px rgba(128, 128, 148, 0.09)',
  shadowElevated:
    '0 12px 32px -6px rgba(15, 23, 42, 0.12), 0 4px 12px -2px rgba(15, 23, 42, 0.06), 0 0 0 1px rgba(128, 128, 148, 0.12)',
  fontDisplay: "'Outfit', " + FONT_INTER_STACK,
  fontSans: "'Outfit', " + FONT_INTER_STACK,
  fontHindi: FONT_HINDI_STACK,
  spaceCard: '1.375rem',
  spaceGap: '1.125rem',
  animFast: '180ms',
  animBase: '220ms',
  animEase: 'cubic-bezier(0.22, 1, 0.36, 1)',
  pressScale: '0.98',
};

export const EDITORIAL_STYLE_TOKENS: StyleTokens = {
  radiusCard: '4px',
  radiusControl: '4px',
  radiusPill: '4px',
  radiusSheet: '4px',
  borderWidth: '1px',
  shadowCard: 'none',
  shadowElevated: 'none',
  fontDisplay: "'Playfair Display', Georgia, 'Times New Roman', serif",
  fontSans: FONT_INTER_STACK,
  fontHindi: FONT_HINDI_STACK,
  spaceCard: '1.125rem',
  spaceGap: '0.875rem',
  animFast: '200ms',
  animBase: '260ms',
  animEase: 'cubic-bezier(0.25, 0.1, 0.25, 1)',
  pressScale: '0.99',
};

export const BOLD_BLOCKS_STYLE_TOKENS: StyleTokens = {
  radiusCard: '8px',
  radiusControl: '8px',
  radiusPill: '8px',
  radiusSheet: '8px',
  borderWidth: '2.5px',
  shadowCard: '4px 4px 0 0 var(--voco-border-strong)',
  shadowElevated: '4px 4px 0 0 var(--voco-border-strong)',
  fontDisplay: "'Space Grotesk', " + FONT_INTER_STACK,
  fontSans: "'Space Grotesk', " + FONT_INTER_STACK,
  fontHindi: FONT_HINDI_STACK,
  spaceCard: '1.25rem',
  spaceGap: '1rem',
  animFast: '120ms',
  animBase: '120ms',
  animEase: 'cubic-bezier(0.2, 0, 0, 1)',
  pressScale: '1',
};

export const GLASS_STYLE_TOKENS: StyleTokens = {
  radiusCard: '24px',
  radiusControl: '16px',
  radiusPill: '9999px',
  radiusSheet: '24px',
  borderWidth: '1px',
  shadowCard: '0 8px 32px -8px rgba(15, 23, 42, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.35)',
  shadowElevated: '0 16px 40px -10px rgba(15, 23, 42, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.4)',
  fontDisplay: "'DM Sans', " + FONT_INTER_STACK,
  fontSans: "'DM Sans', " + FONT_INTER_STACK,
  fontHindi: FONT_HINDI_STACK,
  spaceCard: '1.25rem',
  spaceGap: '1rem',
  animFast: '220ms',
  animBase: '300ms',
  animEase: 'cubic-bezier(0.22, 1.12, 0.36, 1)',
  pressScale: '0.98',
};

export const PLAYFUL_STYLE_TOKENS: StyleTokens = {
  radiusCard: '22px',
  radiusControl: '9999px',
  radiusPill: '9999px',
  radiusSheet: '26px',
  borderWidth: '1.5px',
  shadowCard: '0 4px 14px -4px rgba(15, 23, 42, 0.08)',
  shadowElevated: '0 10px 26px -6px rgba(15, 23, 42, 0.14)',
  fontDisplay: "'Nunito', " + FONT_INTER_STACK,
  fontSans: "'Nunito', " + FONT_INTER_STACK,
  fontHindi: FONT_HINDI_STACK,
  spaceCard: '1.25rem',
  spaceGap: '1rem',
  animFast: '200ms',
  animBase: '260ms',
  animEase: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
  pressScale: '0.96',
};

export const STYLES: Record<StyleId, StyleDefinition> = {
  classic: {
    id: 'classic',
    name: 'Classic',
    subtitle: 'Soft rounded cards and crisp 1px borders',
    tokens: CLASSIC_STYLE_TOKENS,
  },
  'soft-bento': {
    id: 'soft-bento',
    name: 'Soft Bento',
    subtitle: 'Borderless rounded tiles with soft layered shadows',
    tokens: SOFT_BENTO_STYLE_TOKENS,
  },
  editorial: {
    id: 'editorial',
    name: 'Editorial',
    subtitle: 'Minimal 4px hairlines with classic serif headlines',
    tokens: EDITORIAL_STYLE_TOKENS,
  },
  'bold-blocks': {
    id: 'bold-blocks',
    name: 'Bold Blocks',
    subtitle: 'Chunky borders, offset shadows and crisp geometry',
    tokens: BOLD_BLOCKS_STYLE_TOKENS,
  },
  glass: {
    id: 'glass',
    name: 'Glass',
    subtitle: 'Frosted translucent panels with smooth floating blur',
    tokens: GLASS_STYLE_TOKENS,
  },
  playful: {
    id: 'playful',
    name: 'Playful',
    subtitle: 'Bubbly rounded shapes with bouncy friendly feel',
    tokens: PLAYFUL_STYLE_TOKENS,
  },
};

/**
 * Registry list used by Settings -> App Style selector.
 */
export const STYLE_LIST: StyleDefinition[] = [
  STYLES.classic,
  STYLES['soft-bento'],
  STYLES.editorial,
  STYLES['bold-blocks'],
  STYLES.glass,
  STYLES.playful,
];

export const STYLE_STORAGE_KEY = 'voco_style';
export const REDUCE_EFFECTS_STORAGE_KEY = 'voco_reduce_effects';

type StyleListener = () => void;
const styleListeners = new Set<StyleListener>();

function notifyStyleListeners(): void {
  styleListeners.forEach((fn) => {
    try {
      fn();
    } catch {}
  });
}

export function subscribeStyle(listener: StyleListener): () => void {
  styleListeners.add(listener);
  return () => {
    styleListeners.delete(listener);
  };
}

export function supportsBackdropFilter(): boolean {
  try {
    if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
      return (
        CSS.supports('backdrop-filter', 'blur(1px)') ||
        CSS.supports('-webkit-backdrop-filter', 'blur(1px)')
      );
    }
  } catch {}
  return true;
}

export function isLowEndDevice(): boolean {
  try {
    if (typeof navigator !== 'undefined') {
      const nav = navigator as Navigator & { deviceMemory?: number };
      if (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 2) {
        return true;
      }
      if (typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 2) {
        return true;
      }
    }
  } catch {}
  return false;
}

export function getSavedReduceEffects(): boolean {
  try {
    return localStorage.getItem(REDUCE_EFFECTS_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function isGlassBlurDisabled(reduceEffects = getSavedReduceEffects()): boolean {
  return reduceEffects || !supportsBackdropFilter() || isLowEndDevice();
}

export function applyReduceEffects(reduceEffects: boolean): boolean {
  const normalized = Boolean(reduceEffects);
  try {
    localStorage.setItem(REDUCE_EFFECTS_STORAGE_KEY, normalized ? 'true' : 'false');
  } catch {}

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.setAttribute('data-reduce-effects', normalized ? 'true' : 'false');
    root.setAttribute(
      'data-glass-fallback',
      isGlassBlurDisabled(normalized) ? 'true' : 'false'
    );
  }
  notifyStyleListeners();
  return normalized;
}

export function getSavedStyle(): StyleId | null {
  try {
    const saved = localStorage.getItem(STYLE_STORAGE_KEY);
    if (saved && saved in STYLES) {
      return saved as StyleId;
    }
  } catch {
    // Ignore storage read errors in restricted environments
  }
  return null;
}

export function getCurrentStyle(): StyleId {
  return getSavedStyle() ?? 'classic';
}

export function getStyleDefinition(styleId?: StyleId | string): StyleDefinition {
  if (styleId && styleId in STYLES) {
    return STYLES[styleId as StyleId];
  }
  return STYLES.classic;
}

export function applyStyle(styleId: StyleId | string): StyleId {
  const style = getStyleDefinition(styleId);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.setAttribute('data-style', style.id);

    const reduceEffects = getSavedReduceEffects();
    root.setAttribute('data-reduce-effects', reduceEffects ? 'true' : 'false');
    root.setAttribute(
      'data-glass-fallback',
      isGlassBlurDisabled(reduceEffects) ? 'true' : 'false'
    );

    const t = style.tokens;
    root.style.setProperty('--voco-radius-card', t.radiusCard);
    root.style.setProperty('--voco-radius-control', t.radiusControl);
    root.style.setProperty('--voco-radius-pill', t.radiusPill);
    root.style.setProperty('--voco-radius-sheet', t.radiusSheet);
    root.style.setProperty('--voco-border-width', t.borderWidth);
    root.style.setProperty('--voco-shadow-card', t.shadowCard);
    root.style.setProperty('--voco-shadow-elevated', t.shadowElevated);
    root.style.setProperty('--voco-font-display', t.fontDisplay);
    root.style.setProperty('--voco-font-sans', t.fontSans);
    root.style.setProperty('--voco-font-hindi', t.fontHindi);
    root.style.setProperty('--voco-space-card', t.spaceCard);
    root.style.setProperty('--voco-space-gap', t.spaceGap);
    root.style.setProperty('--voco-anim-fast', t.animFast);
    root.style.setProperty('--voco-anim-base', t.animBase);
    root.style.setProperty('--voco-anim-ease', t.animEase);
    root.style.setProperty('--voco-press-scale', t.pressScale);
  }

  try {
    localStorage.setItem(STYLE_STORAGE_KEY, style.id);
  } catch {
    // Ignore storage write errors
  }

  notifyStyleListeners();
  return style.id;
}

export function setStyle(styleId: StyleId | string): StyleId {
  return applyStyle(styleId);
}

export function initStyle(): StyleId {
  const current = getCurrentStyle();
  return applyStyle(current);
}

export function useStyle(): {
  style: StyleId;
  styleDef: StyleDefinition;
  reduceEffects: boolean;
  glassFallback: boolean;
} {
  const [state, setState] = useState(() => {
    const style = getCurrentStyle();
    const reduceEffects = getSavedReduceEffects();
    return {
      style,
      reduceEffects,
      glassFallback: isGlassBlurDisabled(reduceEffects),
    };
  });

  useEffect(() => {
    return subscribeStyle(() => {
      const style = getCurrentStyle();
      const reduceEffects = getSavedReduceEffects();
      setState({
        style,
        reduceEffects,
        glassFallback: isGlassBlurDisabled(reduceEffects),
      });
    });
  }, []);

  return {
    style: state.style,
    styleDef: getStyleDefinition(state.style),
    reduceEffects: state.reduceEffects,
    glassFallback: state.glassFallback,
  };
}
