import type { ComponentType } from 'react';

export interface SubViewTabItem<T extends string> {
  id: T;
  label: string;
  shortLabel?: string;
  meta?: string;
  Icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;
}

interface SubViewTabsProps<T extends string> {
  ariaLabel: string;
  items: ReadonlyArray<SubViewTabItem<T>>;
  activeId: T;
  onChange: (id: T) => void;
  testId?: string;
}

export function SubViewTabs<T extends string>({
  ariaLabel,
  items,
  activeId,
  onChange,
  testId,
}: SubViewTabsProps<T>) {
  return (
    <div
      data-testid={testId}
      className="mb-4 sm:mb-5 flex items-center justify-between gap-3 animate-view-enter"
    >
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="mobile-snap-row w-full sm:w-auto inline-flex items-center gap-1 p-1 rounded-2xl sm:rounded-xl bg-white/90 dark:bg-[#111827]/95 border border-slate-200/90 dark:border-slate-800 shadow-xs overflow-x-auto no-scrollbar"
      >
        {items.map(({ id, label, shortLabel, meta, Icon }) => {
          const active = activeId === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`subtab-${id}`}
              onClick={() => onChange(id)}
              className={`touch-press relative flex-1 sm:flex-initial min-h-[42px] sm:min-h-[38px] px-3.5 sm:px-4 py-2 rounded-xl sm:rounded-lg text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                active
                  ? 'bg-slate-900 text-white dark:bg-sky-500 dark:text-slate-950 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                  active ? 'scale-105' : 'opacity-80'
                }`}
                aria-hidden="true"
              />
              <span className="sm:hidden">{shortLabel ?? label}</span>
              <span className="hidden sm:inline">{label}</span>
              {meta && (
                <span
                  className={`hidden md:inline text-[11px] font-mono tabular-nums ${
                    active
                      ? 'text-white/75 dark:text-slate-950/75'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  · {meta}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
