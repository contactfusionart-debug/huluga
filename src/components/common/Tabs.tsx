import React from 'react';
import { cn } from '../../utils/cn';

export interface TabItem {
  id: string;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  badge?: number;
}

export interface TabsProps {
  tabs: TabItem[];
  activeId: string;
  onChange: (id: string) => void;
  ariaLabel: string;
  className?: string;
}

/**
 * Ledger-rule underline tab bar used to group related sections on one page.
 */
export const Tabs: React.FC<TabsProps> = ({ tabs, activeId, onChange, ariaLabel, className }) => {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'flex w-full sm:w-auto items-center gap-1 border-b border-zinc-200 dark:border-zinc-800 overflow-x-auto',
        className
      )}
    >
      {tabs.map((tab) => {
        const active = tab.id === activeId;
        const Icon = tab.icon;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-selected={active}
            data-testid={`tab-${tab.id}`}
            onClick={() => onChange(tab.id)}
            className={cn(
              'relative flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium transition-colors select-none whitespace-nowrap -mb-px border-b-2',
              active
                ? 'border-emerald-700 text-zinc-950 font-semibold dark:border-emerald-400 dark:text-zinc-50'
                : 'border-transparent text-zinc-500 hover:text-zinc-900 hover:border-zinc-300 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:border-zinc-700'
            )}
          >
            {Icon && (
              <Icon
                className={cn(
                  'w-4 h-4 shrink-0',
                  active ? 'text-emerald-700 dark:text-emerald-400' : 'text-zinc-400'
                )}
                aria-hidden="true"
              />
            )}
            <span>{tab.label}</span>
            {tab.badge !== undefined && tab.badge > 0 && (
              <span className="min-w-[1.25rem] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[11px] font-mono tabular-nums font-semibold leading-none">
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
};
