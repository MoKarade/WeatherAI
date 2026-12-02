import type { ActiveTab } from '../types/weather';

interface TopBarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  onToggleAi: () => void;
  aiOpen: boolean;
  immersive?: boolean;
}

const NAV_ITEMS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'overview', label: 'Aperçu' },
  { id: 'map', label: 'Carte' },
  { id: 'analysis', label: 'Analyses' },
  { id: 'planet', label: 'Planète' },
];

export function TopBar({
  activeTab,
  onSelectTab,
  onToggleAi,
  aiOpen,
  immersive = false,
}: TopBarProps) {
  return (
    <header
      className={`sticky top-0 z-30 backdrop-blur-md border-b transition-colors duration-200 ${
        immersive
          ? 'bg-slate-950/28 border-white/12 text-white'
          : 'bg-white/90 dark:bg-[#080D1A]/90 border-slate-200/80 dark:border-slate-800/80'
      }`}
    >
      <div className="max-w-[1360px] mx-auto px-3.5 sm:px-6 h-11 md:h-14 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Brand wordmark — single text element */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onSelectTab('overview');
          }}
          className={`text-base sm:text-lg font-bold tracking-tight whitespace-nowrap shrink-0 font-[var(--font-display)] transition-opacity hover:opacity-85 ${
            immersive ? 'text-white drop-shadow-xs' : 'text-slate-900 dark:text-slate-100'
          }`}
        >
          MétéoScope
        </a>

        {/* Zone 2: 4 unified single-line text navigation links (desktop/tablet) */}
        <nav aria-label="Navigation principale" className="hidden md:flex items-center gap-8">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative py-4 text-sm font-medium transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded-sm ${
                  immersive
                    ? active
                      ? 'text-white'
                      : 'text-white/70 hover:text-white'
                    : active
                      ? 'text-slate-950 dark:text-white'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className={`animate-tab-indicator absolute inset-x-0 bottom-0 h-0.5 rounded-full ${
                      immersive ? 'bg-white' : 'bg-sky-600 dark:bg-sky-400'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onToggleAi}
            aria-expanded={aiOpen}
            className={`touch-press min-h-[34px] sm:min-h-[36px] px-3 sm:px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-sky-600 ${
              immersive
                ? aiOpen
                  ? 'bg-white text-slate-950'
                  : 'bg-white/15 hover:bg-white/25 text-white border border-white/20 backdrop-blur-sm'
                : aiOpen
                  ? 'bg-slate-900 text-white dark:bg-sky-500 dark:text-slate-950'
                  : 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500'
            }`}
          >
            Assistant IA
          </button>
        </div>
      </div>
    </header>
  );
}
