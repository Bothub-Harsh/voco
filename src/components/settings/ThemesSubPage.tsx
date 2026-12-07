import React from 'react';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { type ThemeId, THEME_LIST, getThemeDefinition } from '../../services/theme';

export interface ThemesSubPageProps {
  theme: ThemeId;
  onSelectTheme: (themeId: ThemeId) => void;
  onBack: () => void;
}

export const ThemesSubPage: React.FC<ThemesSubPageProps> = ({
  theme,
  onSelectTheme,
  onBack,
}) => {
  const currentTheme = getThemeDefinition(theme);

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
            App Themes
          </h3>
        </div>
        <span className="inline-flex items-center px-2 py-0.5 rounded-pill text-[10px] font-bold border bg-voco-accent-soft text-voco-accent border-voco-accent-border">
          {currentTheme.name}
        </span>
      </div>

      {/* 8 Themes 2-column grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
        {THEME_LIST.map((t) => {
          const isSelected = t.id === theme;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onSelectTheme(t.id)}
              aria-pressed={isSelected}
              className={`min-h-[44px] p-3.5 rounded-card border text-left transition-all relative flex flex-col justify-between group cursor-pointer ${
                isSelected ? 'shadow-elevated ring-2' : 'hover:shadow-card'
              }`}
              style={{
                backgroundColor: t.colors.bgCard,
                borderColor: isSelected ? t.colors.accent : t.colors.border,
                boxShadow: isSelected ? `0 0 0 2px ${t.colors.accent}40` : undefined,
              }}
            >
              <div className="flex items-center justify-between mb-2.5">
                <div
                  className="flex items-center space-x-1.5 p-1 rounded-control border"
                  style={{
                    backgroundColor: t.colors.bgSurface,
                    borderColor: t.colors.borderSubtle,
                  }}
                >
                  {t.previewColors.map((hex, idx) => (
                    <span
                      key={idx}
                      className="w-4 h-4 rounded-pill border border-black/15 shadow-2xs shrink-0"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>

                {isSelected ? (
                  <span
                    className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-pill text-[10px] font-bold shadow-2xs"
                    style={{
                      backgroundColor: t.colors.accent,
                      color: t.colors.onAccent,
                    }}
                  >
                    <CheckCircle2 className="w-3 h-3" style={{ color: t.colors.onAccent }} />
                    <span>Active</span>
                  </span>
                ) : (
                  <span
                    className="text-[10px] font-medium px-2 py-0.5 rounded-pill border opacity-70 group-hover:opacity-100 transition-opacity"
                    style={{
                      color: t.colors.textMuted,
                      borderColor: t.colors.borderSubtle,
                    }}
                  >
                    {t.isDark ? 'Dark' : 'Light'}
                  </span>
                )}
              </div>

              <div>
                <h4
                  className="text-xs font-bold leading-tight"
                  style={{ color: t.colors.textPrimary }}
                >
                  {t.name}
                </h4>
                <p
                  className="text-[10px] mt-0.5 line-clamp-1 leading-snug"
                  style={{ color: t.colors.textMuted }}
                >
                  {t.subtitle}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default ThemesSubPage;
