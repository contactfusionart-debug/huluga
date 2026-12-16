import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp } from 'lucide-react';
import type { ReconciliationResult } from '../../utils/reconciliation';
import { formatCurrency } from '../../utils/formatters';
import { cn } from '../../utils/cn';

export interface BooksHealthBannerProps {
  result: ReconciliationResult;
  currency?: string;
  className?: string;
}

export const BooksHealthBanner: React.FC<BooksHealthBannerProps> = ({
  result,
  currency = '₱',
  className,
}) => {
  const [expanded, setExpanded] = useState(false);

  const hasErrors = result.errorCount > 0;
  const hasWarnings = result.warningCount > 0;
  const hasIssues = hasErrors || hasWarnings;

  return (
    <section
      className={cn(
        'rounded-xl border px-3.5 py-3 sm:px-4',
        hasErrors
          ? 'border-rose-200 bg-rose-50/70 dark:border-rose-900/60 dark:bg-rose-950/30'
          : hasWarnings
            ? 'border-amber-200 bg-amber-50/70 dark:border-amber-900/60 dark:bg-amber-950/30'
            : 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/60 dark:bg-emerald-950/25',
        className
      )}
      data-testid="books-health-banner"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          {hasErrors || hasWarnings ? (
            <AlertTriangle
              className={cn(
                'w-4 h-4 mt-0.5 shrink-0',
                hasErrors ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'
              )}
            />
          ) : (
            <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          )}
          <div className="min-w-0">
            <p
              className={cn(
                'text-sm font-semibold',
                hasErrors
                  ? 'text-rose-900 dark:text-rose-200'
                  : hasWarnings
                    ? 'text-amber-900 dark:text-amber-200'
                    : 'text-emerald-900 dark:text-emerald-200'
              )}
            >
              {hasErrors
                ? `${result.errorCount} bookkeeping ${result.errorCount === 1 ? 'problem needs' : 'problems need'} fixing`
                : hasWarnings
                  ? `Books balance with ${result.warningCount} ${result.warningCount === 1 ? 'item' : 'items'} to review`
                  : 'Books reconcile'}
            </p>
            <p
              className={cn(
                'text-[11px] sm:text-xs mt-0.5',
                hasErrors
                  ? 'text-rose-800/80 dark:text-rose-300/80'
                  : hasWarnings
                    ? 'text-amber-800/80 dark:text-amber-300/80'
                    : 'text-emerald-800/70 dark:text-emerald-300/70'
              )}
            >
              Cash {formatCurrency(result.totals.cashOnHand, currency)} · Capital{' '}
              {formatCurrency(result.totals.paidShareCapital, currency)} · Deployed{' '}
              {formatCurrency(result.totals.activeLoanPrincipal, currency)} · Interest due{' '}
              {formatCurrency(result.totals.unpaidInterest, currency)}
            </p>
          </div>
        </div>
        {hasIssues && (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="shrink-0 inline-flex items-center gap-1 text-[11px] sm:text-xs font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
            aria-expanded={expanded}
          >
            {expanded ? 'Hide' : 'Review'}
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        )}
      </div>

      {expanded && hasIssues && (
        <ul className="mt-2.5 space-y-1.5 border-t border-black/5 dark:border-white/10 pt-2.5">
          {result.issues.map((issue) => (
            <li key={issue.id} className="text-[11px] sm:text-xs leading-relaxed">
              <span
                className={cn(
                  'font-semibold',
                  issue.severity === 'error'
                    ? 'text-rose-800 dark:text-rose-300'
                    : 'text-amber-800 dark:text-amber-300'
                )}
              >
                {issue.title}
              </span>
              {issue.detail ? (
                <span className="text-zinc-600 dark:text-zinc-400"> — {issue.detail}</span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
