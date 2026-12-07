import React from 'react';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { type ThemeId, getThemeDefinition } from '../../services/theme';
import {
  type StyleId,
  STYLE_LIST,
  getStyleDefinition,
  applyReduceEffects,
  useStyle,
} from '../../services/style';

export interface AppStyleSubPageProps {
  theme: ThemeId;
  appStyle: StyleId;
  onSelectStyle?: (styleId: StyleId) => void;
  onBack: () => void;
}

export const AppStyleSubPage: React.FC<AppStyleSubPageProps> = ({
  theme,
  appStyle,
  onSelectStyle,
  onBack,
}) => {
  const currentTheme = getThemeDefinition(theme);
  const { reduceEffects, glassFallback } = useStyle();
  const currentStyleDef = getStyleDefinition(appStyle);

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Sub-page Header */}
      <div className="flex items-center justify-between pb-1 border-b border-voco-subtle">
        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={onBack}
            className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-control text-voco-secondary hover:bg-voco-hover transition-colors cursor-pointer"
            aria-label="Back to Settings"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h3 className="text-base font-display font-bold text-voco-primary">
            App Style
          </h3>
        </div>
        <span className="inline-flex items-center px-2 py-0.5 rounded-pill text-[10px] font-bold border bg-voco-accent-soft text-voco-accent border-voco-accent-border">
          {currentStyleDef.name}
        </span>
      </div>

      <p className="text-xs text-voco-secondary leading-relaxed">
        Active style: <strong className="text-voco-primary">{currentStyleDef.name}</strong> with{' '}
        <strong className="text-voco-primary">{currentTheme.name}</strong> theme. Tap any pack below to apply instantly.
      </p>

      {/* Registry Style Pack Cards (2 columns >= 340px, 1 column < 340px) */}
      <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-3 pt-1">
        {STYLE_LIST.map((s) => {
          const isSelected = s.id === currentStyleDef.id;
          const isCardEditorial = s.id === 'editorial';
          const isCardBold = s.id === 'bold-blocks';
          const isCardGlass = s.id === 'glass';
          const isCardPlayful = s.id === 'playful';
          const isCardBento = s.id === 'soft-bento';

          return (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelectStyle?.(s.id)}
              data-testid={`style-option-${s.id}`}
              aria-pressed={isSelected}
              className={`min-h-[44px] p-3 text-left transition-all relative flex flex-col justify-between cursor-pointer ${
                isSelected
                  ? 'border-voco-accent ring-2 ring-voco-accent-ring shadow-elevated'
                  : 'border-voco-border hover:border-voco-border-strong shadow-card'
              } bg-voco-card`}
              style={{
                borderRadius: s.tokens.radiusCard,
                borderStyle: 'solid',
                borderWidth: s.tokens.borderWidth === '0px' && isSelected ? '2px' : s.tokens.borderWidth,
                boxShadow: isCardBold ? s.tokens.shadowCard : undefined,
                borderColor: isCardBold ? 'var(--voco-border-strong)' : undefined,
              }}
            >
              {/* Live Mini-App Preview using this Style Pack's own variables */}
              <div
                className="w-full p-2.5 mb-2.5 space-y-2 overflow-hidden"
                style={{
                  backgroundColor: isCardGlass ? 'var(--voco-glass-surface)' : 'var(--voco-bg-surface)',
                  borderRadius: s.tokens.radiusCard,
                  borderStyle: 'solid',
                  borderWidth: s.tokens.borderWidth,
                  borderColor: isCardGlass
                    ? 'var(--voco-glass-border)'
                    : isCardBold
                      ? 'var(--voco-border-strong)'
                      : 'var(--voco-border)',
                  fontFamily: s.tokens.fontSans,
                  backdropFilter: isCardGlass && !glassFallback ? 'blur(10px)' : undefined,
                }}
              >
                {/* Mini Word Card */}
                <div
                  className="p-2 space-y-1"
                  style={{
                    backgroundColor: isCardGlass ? 'var(--voco-glass-card)' : 'var(--voco-bg-card)',
                    borderRadius: isCardEditorial ? '0px' : s.tokens.radiusControl,
                    borderStyle: 'solid',
                    borderWidth: isCardEditorial ? '0px 0px 1px 0px' : s.tokens.borderWidth,
                    borderColor: isCardBold
                      ? 'var(--voco-border-strong)'
                      : isCardGlass
                        ? 'var(--voco-glass-border)'
                        : 'var(--voco-border-subtle)',
                    boxShadow: s.tokens.shadowCard,
                  }}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className="text-xs font-bold text-voco-primary truncate"
                      style={{ fontFamily: s.tokens.fontDisplay }}
                    >
                      Serene
                    </span>
                    <span
                      className="text-[9px] font-bold px-2 py-0.5 text-voco-on-accent shrink-0"
                      style={{
                        backgroundColor: 'var(--voco-accent)',
                        backgroundImage: isCardGlass
                          ? 'linear-gradient(135deg, var(--voco-accent), var(--voco-accent-hover))'
                          : undefined,
                        borderRadius: s.tokens.radiusControl,
                        border: isCardBold ? '1.5px solid var(--voco-border-strong)' : undefined,
                      }}
                    >
                      Add
                    </span>
                  </div>
                  <p className="text-[9px] text-voco-secondary truncate leading-tight">
                    Calm and peaceful.
                  </p>
                </div>

                {/* Mini Bottom Nav Representation */}
                <div
                  className="px-1.5 py-1 flex items-center justify-between gap-1"
                  style={{
                    backgroundColor: isCardGlass
                      ? 'var(--voco-glass-card)'
                      : isCardBold
                        ? 'transparent'
                        : 'var(--voco-bg-card)',
                    borderRadius:
                      isCardBento || isCardPlayful
                        ? '9999px'
                        : isCardGlass
                          ? '16px'
                          : s.tokens.radiusControl,
                    borderStyle: isCardBento || isCardBold ? 'none' : 'solid',
                    borderWidth: isCardBento || isCardBold ? '0px' : '1px',
                    borderColor: isCardGlass ? 'var(--voco-glass-border)' : 'var(--voco-border-subtle)',
                    boxShadow: isCardBento || isCardGlass ? s.tokens.shadowCard : undefined,
                  }}
                >
                  {isCardEditorial ? (
                    <>
                      <span className="flex-1 text-center text-[8px] font-bold text-voco-accent border-b-2 border-voco-accent">
                        ADD
                      </span>
                      <span className="flex-1 text-center text-[8px] text-voco-muted">WORDS</span>
                      <span className="flex-1 text-center text-[8px] text-voco-muted">SET</span>
                    </>
                  ) : isCardBold ? (
                    <>
                      <span
                        className="flex-1 h-3 rounded-[4px] border-[1.5px] border-voco-border-strong"
                        style={{ backgroundColor: 'var(--voco-accent)' }}
                      />
                      <span className="flex-1 h-3 rounded-[4px] border-[1.5px] border-voco-border-strong bg-voco-card" />
                      <span className="flex-1 h-3 rounded-[4px] border-[1.5px] border-voco-border-strong bg-voco-card" />
                    </>
                  ) : isCardPlayful ? (
                    <>
                      <span
                        className="flex-[1.6] h-3 rounded-full"
                        style={{ backgroundColor: 'var(--voco-accent)' }}
                      />
                      <span className="w-3 h-3 rounded-full bg-voco-surface border border-voco-border" />
                      <span className="w-3 h-3 rounded-full bg-voco-surface border border-voco-border" />
                    </>
                  ) : (
                    <>
                      <span
                        className="flex-1 h-2.5"
                        style={{
                          backgroundColor: 'var(--voco-accent)',
                          borderRadius: s.tokens.radiusPill,
                        }}
                      />
                      <span
                        className="flex-1 h-2.5 bg-voco-surface"
                        style={{ borderRadius: s.tokens.radiusPill }}
                      />
                      <span
                        className="flex-1 h-2.5 bg-voco-surface"
                        style={{ borderRadius: s.tokens.radiusPill }}
                      />
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-start justify-between gap-1.5">
                <div className="min-w-0">
                  <h4
                    className="text-xs font-bold text-voco-primary leading-tight"
                    style={{ fontFamily: s.tokens.fontDisplay }}
                  >
                    {s.name}
                  </h4>
                  <p className="text-[10px] text-voco-muted mt-0.5 leading-snug">
                    {s.subtitle}
                  </p>
                </div>

                {isSelected && (
                  <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-pill text-[9px] font-bold bg-voco-accent text-voco-on-accent shrink-0 shadow-2xs">
                    <CheckCircle2 className="w-2.5 h-2.5" />
                    <span>Active</span>
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Reduce Effects Toggle (Glass blur fallback / low-end safeguard) */}
      <div className="p-3.5 rounded-card border border-voco-border bg-voco-card shadow-card flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h4 className="text-xs font-bold text-voco-primary">
            Reduce effects
          </h4>
          <p className="text-[11px] text-voco-muted mt-0.5 leading-snug">
            Uses solid translucent surfaces instead of blur
            {glassFallback && !reduceEffects ? ' (auto fallback active on this device)' : ''}
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={reduceEffects}
          aria-label="Reduce effects"
          data-testid="settings-reduce-effects-switch"
          onClick={() => applyReduceEffects(!reduceEffects)}
          className="min-w-[48px] min-h-[44px] flex items-center justify-end cursor-pointer shrink-0"
        >
          <span
            className={`w-11 h-6 flex items-center rounded-pill p-1 transition-colors ${
              reduceEffects ? 'bg-voco-accent' : 'bg-voco-border-strong'
            }`}
          >
            <span
              className={`bg-voco-on-accent w-4 h-4 rounded-pill shadow-md transform transition-transform ${
                reduceEffects ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </span>
        </button>
      </div>
    </div>
  );
};

export default AppStyleSubPage;
