import React, { forwardRef } from 'react';
import { ArrowUpRight, ArrowDownRight, Minus } from 'lucide-react';
import { cn } from '../../utils/cn';
import { Badge } from './Badge';

export interface StatCardProps extends React.HTMLAttributes<HTMLDivElement> {
  title: string;
  value: string | number;
  change?: string;
  changeType?: 'positive' | 'negative' | 'neutral';
  icon?: React.ReactNode;
  subtitle?: string;
  badge?: string;
}

export const StatCard = forwardRef<HTMLDivElement, StatCardProps>(
  (
    {
      title,
      value,
      change,
      changeType = 'neutral',
      icon,
      subtitle,
      badge,
      className,
      ...props
    },
    ref
  ) => {
    return (
      <div
        ref={ref}
        className={cn(
          'relative rounded-lg border border-zinc-200/95 bg-paper p-4 sm:p-5 shadow-subtle dark:border-zinc-800 dark:bg-zinc-900 transition-colors',
          changeType === 'positive' && 'border-t-2 border-t-emerald-600/80 dark:border-t-emerald-500/70',
          changeType === 'negative' && 'border-t-2 border-t-rose-600/80 dark:border-t-rose-500/70',
          className
        )}
        {...props}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {icon && (
              <span
                className="inline-flex items-center justify-center text-zinc-500 dark:text-zinc-400 shrink-0 select-none"
                aria-hidden="true"
              >
                {icon}
              </span>
            )}
            <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-zinc-500 dark:text-zinc-400 select-none leading-tight truncate">
              {title}
            </span>
          </div>
          {badge && (
            <Badge size="sm" variant="amber" className="shrink-0">
              {badge}
            </Badge>
          )}
        </div>

        <div className="mt-3">
          <div className="text-xl sm:text-2xl font-semibold font-mono tabular-nums tracking-[-0.02em] text-zinc-900 dark:text-zinc-50 truncate">
            {value}
          </div>

          {(change || subtitle) && (
            <div className="mt-2 pt-2 border-t border-zinc-200/70 dark:border-zinc-800/80 flex flex-wrap items-center gap-2 text-xs">
              {change && (
                <span
                  className={cn(
                    'inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-mono font-medium tabular-nums border select-none',
                    changeType === 'positive' &&
                      'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
                    changeType === 'negative' &&
                      'bg-rose-50 text-rose-700 border-rose-200/80 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60',
                    changeType === 'neutral' &&
                      'bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700'
                  )}
                >
                  {changeType === 'positive' && <ArrowUpRight className="w-3 h-3 shrink-0" aria-hidden="true" />}
                  {changeType === 'negative' && <ArrowDownRight className="w-3 h-3 shrink-0" aria-hidden="true" />}
                  {changeType === 'neutral' && <Minus className="w-3 h-3 shrink-0" aria-hidden="true" />}
                  <span>{change}</span>
                </span>
              )}
              {subtitle && (
                <span className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 leading-snug">
                  {subtitle}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }
);

StatCard.displayName = 'StatCard';
