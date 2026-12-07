import React from 'react';
import { PlusCircle, BookMarked, Settings, type LucideIcon } from 'lucide-react';
import { useStyle } from '../services/style';

export type TabId = 'add' | 'saved' | 'settings';

interface TabDef {
  id: TabId;
  label: string;
  icon: LucideIcon;
}

const tabs: TabDef[] = [
  { id: 'add', label: 'Add Words', icon: PlusCircle },
  { id: 'saved', label: 'Saved Words', icon: BookMarked },
  { id: 'settings', label: 'Settings', icon: Settings },
];

interface BottomNavProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  savedWordsCount: number;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onTabChange,
  savedWordsCount,
}) => {
  const { style } = useStyle();
  const badgeText = savedWordsCount > 99 ? '99+' : String(savedWordsCount);

  // ── Variant: Soft Bento & Glass floating docks ──
  if (style === 'soft-bento' || style === 'glass') {
    const isGlass = style === 'glass';
    return (
      <nav
        className="fixed left-3 right-3 z-[35] pointer-events-none"
        style={{
          bottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))',
          paddingLeft: 'env(safe-area-inset-left, 0px)',
          paddingRight: 'env(safe-area-inset-right, 0px)',
        }}
      >
        <div
          className={`pointer-events-auto max-w-md mx-auto bg-voco-card shadow-elevated px-2 py-1.5 flex items-stretch gap-1 transition-colors ${
            isGlass ? 'voco-glass-nav rounded-[24px] border border-voco-border' : 'rounded-pill'
          }`}
        >
          {tabs.map(({ id, label, icon: Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onTabChange(id)}
                className={`flex-1 min-h-[48px] flex flex-col items-center justify-center py-1 px-2 gap-0.5 rounded-pill transition-[color,background-color,transform] active:scale-95 cursor-pointer ${
                  isActive
                    ? 'bg-voco-accent-soft text-voco-accent'
                    : 'text-voco-muted hover:text-voco-secondary'
                }`}
                aria-label={label}
                aria-current={isActive ? 'page' : undefined}
              >
                <div className="relative flex items-center justify-center">
                  <Icon
                    className={`w-5 h-5 transition-colors ${
                      isActive ? 'text-voco-accent' : 'text-voco-muted'
                    }`}
                    strokeWidth={isActive ? 2.3 : 1.8}
                  />
                  {id === 'saved' && savedWordsCount > 0 && (
                    <span
                      className={`absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 flex items-center justify-center text-[9px] font-bold rounded-pill ${
                        isActive
                          ? 'bg-voco-accent text-voco-on-accent'
                          : 'bg-voco-border-strong text-voco-on-accent'
                      }`}
                    >
                      {badgeText}
                    </span>
                  )}
                </div>
                <span
                  className={`text-[10px] font-semibold leading-tight truncate max-w-full transition-colors ${
                    isActive ? 'text-voco-accent' : 'text-voco-muted'
                  }`}
                >
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    );
  }

  // ── Variant: Editorial (text-only tabs with underline indicator) ──
  if (style === 'editorial') {
    return (
      <nav className="shrink-0 w-full z-30 bg-voco-card border-t border-voco-border transition-colors safe-bottom">
        <div className="max-w-2xl mx-auto flex items-stretch px-2">
          {tabs.map(({ id, label }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onTabChange(id)}
                className={`flex-1 min-h-[48px] flex flex-col items-center justify-center relative px-1.5 py-2 transition-colors cursor-pointer ${
                  isActive
                    ? 'text-voco-accent'
                    : 'text-voco-muted hover:text-voco-primary'
                }`}
                aria-label={label}
                aria-current={isActive ? 'page' : undefined}
              >
                <span className="inline-flex items-center justify-center gap-1.5 max-w-full">
                  <span
                    className={`text-xs tracking-wide uppercase truncate ${
                      isActive ? 'font-bold' : 'font-medium'
                    }`}
                  >
                    {label}
                  </span>
                  {id === 'saved' && savedWordsCount > 0 && (
                    <span
                      className={`min-w-[18px] h-4 px-1 flex items-center justify-center text-[9px] font-bold rounded-control ${
                        isActive
                          ? 'bg-voco-accent text-voco-on-accent'
                          : 'bg-voco-surface text-voco-secondary border border-voco-border'
                      }`}
                    >
                      {badgeText}
                    </span>
                  )}
                </span>
                <span
                  aria-hidden="true"
                  className={`absolute bottom-0 left-3 right-3 h-[2px] transition-opacity ${
                    isActive ? 'bg-voco-accent opacity-100' : 'opacity-0'
                  }`}
                />
              </button>
            );
          })}
        </div>
      </nav>
    );
  }

  // ── Variant: Bold Blocks (3 square-ish offset blocks, active filled with accent) ──
  if (style === 'bold-blocks') {
    return (
      <nav className="shrink-0 w-full z-30 bg-voco-page border-t-[2.5px] border-voco-border-strong transition-colors safe-bottom">
        <div className="max-w-2xl mx-auto grid grid-cols-3 gap-2 px-3 py-2">
          {tabs.map(({ id, label, icon: Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onTabChange(id)}
                className={`min-h-[48px] px-1.5 py-1.5 rounded-control border-[2.5px] border-voco-border-strong flex flex-col items-center justify-center gap-0.5 transition-[color,background-color,box-shadow,transform] cursor-pointer ${
                  isActive
                    ? 'bg-voco-accent text-voco-on-accent shadow-[2px_2px_0_0_var(--voco-border-strong)]'
                    : 'bg-voco-card text-voco-primary shadow-[3px_3px_0_0_var(--voco-border-strong)] hover:bg-voco-surface'
                }`}
                aria-label={label}
                aria-current={isActive ? 'page' : undefined}
              >
                <div className="relative flex items-center justify-center">
                  <Icon
                    className={`w-4 h-4 ${isActive ? 'text-voco-on-accent' : 'text-voco-primary'}`}
                    strokeWidth={2.4}
                  />
                  {id === 'saved' && savedWordsCount > 0 && (
                    <span
                      className={`absolute -top-1.5 -right-3 min-w-[16px] h-4 px-1 flex items-center justify-center text-[9px] font-bold rounded-[4px] border border-voco-border-strong ${
                        isActive
                          ? 'bg-voco-card text-voco-primary'
                          : 'bg-voco-accent text-voco-on-accent'
                      }`}
                    >
                      {badgeText}
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-bold uppercase tracking-tight leading-tight truncate max-w-full">
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    );
  }

  // ── Variant: Playful (bubble tabs; active expands horizontally with label) ──
  if (style === 'playful') {
    return (
      <nav className="shrink-0 w-full z-30 bg-voco-card border-t border-voco-border transition-colors safe-bottom shadow-card">
        <div className="max-w-2xl mx-auto flex items-center gap-2 px-3 py-2">
          {tabs.map(({ id, label, icon: Icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onTabChange(id)}
                style={{ transitionTimingFunction: 'var(--voco-anim-ease)' }}
                className={`min-h-[46px] flex items-center justify-center gap-2 rounded-pill border transition-[color,background-color,border-color,flex-grow] duration-200 cursor-pointer ${
                  isActive
                    ? 'flex-[1.75] px-3.5 py-2 bg-voco-accent-soft border-voco-accent-border text-voco-accent shadow-xs'
                    : 'flex-1 px-2 py-2 bg-voco-surface border-transparent text-voco-muted hover:text-voco-secondary'
                }`}
                aria-label={label}
                aria-current={isActive ? 'page' : undefined}
              >
                <div className="relative flex items-center justify-center shrink-0">
                  <Icon
                    className={`w-[22px] h-[22px] transition-transform ${
                      isActive ? 'text-voco-accent scale-105' : 'text-voco-muted'
                    }`}
                    strokeWidth={isActive ? 2.4 : 2}
                  />
                  {id === 'saved' && savedWordsCount > 0 && (
                    <span
                      className={`absolute -top-1.5 -right-2 min-w-[17px] h-[17px] px-1 flex items-center justify-center text-[9px] font-extrabold rounded-pill ${
                        isActive
                          ? 'bg-voco-accent text-voco-on-accent'
                          : 'bg-voco-border-strong text-voco-on-accent'
                      }`}
                    >
                      {badgeText}
                    </span>
                  )}
                </div>
                {isActive && (
                  <span className="text-xs font-extrabold whitespace-nowrap truncate text-voco-accent">
                    {label}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    );
  }

  // ── Variant: Classic (default unchanged) ──
  return (
    <nav className="shrink-0 w-full z-30 bg-voco-card border-t border-voco-border transition-colors safe-bottom shadow-card">
      <div className="max-w-2xl mx-auto flex items-stretch">
        {tabs.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onTabChange(id)}
              className={`flex-1 flex flex-col items-center justify-center py-1.5 pt-2 gap-0.5 transition-[color,transform] active:scale-95 cursor-pointer ${
                isActive ? 'text-voco-accent' : 'text-voco-muted hover:text-voco-secondary'
              }`}
              aria-label={label}
              aria-current={isActive ? 'page' : undefined}
            >
              <div
                className={`relative px-4 py-1 rounded-card transition-colors duration-200 ${
                  isActive ? 'bg-voco-accent-soft border border-voco-accent-border' : ''
                }`}
              >
                <Icon
                  className={`w-5 h-5 transition-colors ${
                    isActive ? 'text-voco-accent' : 'text-voco-muted'
                  }`}
                  strokeWidth={isActive ? 2.3 : 1.8}
                />
                {/* Badge for saved words count */}
                {id === 'saved' && savedWordsCount > 0 && (
                  <span
                    className={`absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 flex items-center justify-center text-[9px] font-bold rounded-pill ${
                      isActive
                        ? 'bg-voco-accent text-voco-on-accent'
                        : 'bg-voco-border-strong text-voco-on-accent'
                    }`}
                  >
                    {badgeText}
                  </span>
                )}
              </div>
              <span
                className={`text-[10px] font-semibold leading-tight transition-colors ${
                  isActive ? 'text-voco-accent' : 'text-voco-muted'
                }`}
              >
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
