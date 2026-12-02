import { CloudSun, Globe, LineChart, Map as MapIcon } from 'lucide-react';
import type { ActiveTab } from '../types/weather';
import { resolveMobileNavSlot } from '../utils/mobileViewport';

interface MobileBottomNavProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  immersive?: boolean;
}

const PRIMARY_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  Icon: typeof CloudSun;
}> = [
  { id: 'overview', label: 'Aperçu', Icon: CloudSun },
  { id: 'map', label: 'Carte', Icon: MapIcon },
  { id: 'analysis', label: 'Analyses', Icon: LineChart },
  { id: 'planet', label: 'Planète', Icon: Globe },
];

export function MobileBottomNav({
  activeTab,
  onSelectTab,
  immersive = false,
}: MobileBottomNavProps) {
  const activeSlot = resolveMobileNavSlot(activeTab);

  return (
    <nav
      aria-label="Navigation principale mobile"
      data-testid="mobile-bottom-nav"
      className={`md:hidden fixed bottom-0 inset-x-0 z-40 backdrop-blur-xl border-t pb-safe transition-colors duration-200 ${
        immersive
          ? 'bg-[#060B16]/90 border-white/12 text-white'
          : 'bg-white/94 dark:bg-[#080D1A]/94 border-slate-200/85 dark:border-slate-800/85'
      }`}
    >
      <div className="grid grid-cols-4 items-center h-[52px] px-1.5">
        {PRIMARY_ITEMS.map(({ id, label, Icon }) => {
          const active = activeSlot === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              aria-current={active ? 'page' : undefined}
              className={`touch-press relative h-full min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                immersive
                  ? active
                    ? 'text-sky-300 font-semibold'
                    : 'text-slate-400 hover:text-white font-medium'
                  : active
                    ? 'text-sky-700 dark:text-sky-400 font-semibold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 font-medium'
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className={`animate-tab-indicator absolute top-0 inset-x-5 h-0.5 rounded-full ${
                    immersive ? 'bg-sky-400' : 'bg-sky-600 dark:bg-sky-400'
                  }`}
                />
              )}
              <Icon
                className={`w-[20px] h-[20px] shrink-0 transition-transform duration-200 ${
                  active ? '-translate-y-0.5 scale-105' : ''
                }`}
                aria-hidden="true"
              />
              <span className="text-[10.5px] leading-none tracking-tight whitespace-nowrap truncate max-w-[80px]">
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
