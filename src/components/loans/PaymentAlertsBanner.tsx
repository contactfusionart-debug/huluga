import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, BellRing, Clock, ArrowRight, Copy, Check } from 'lucide-react';
import { Badge } from '../common/Badge';
import { formatCurrency, formatDate } from '../../utils/formatters';
import type { PaymentAlert } from '../../utils/paymentAlerts';
import { cn } from '../../utils/cn';

export interface PaymentAlertsBannerProps {
  alerts: PaymentAlert[];
  mode: 'member' | 'treasurer';
  currency?: string;
  organizationName?: string;
  className?: string;
}

export const PaymentAlertsBanner: React.FC<PaymentAlertsBannerProps> = ({
  alerts,
  mode,
  currency = '₱',
  organizationName = 'Huluga Community Fund',
  className,
}) => {
  const [copiedLoanId, setCopiedLoanId] = useState<string | null>(null);

  if (alerts.length === 0) return null;

  const overdueCount = alerts.filter((a) => a.severity === 'overdue').length;
  const hasOverdue = overdueCount > 0;

  const handleCopyReminder = async (alert: PaymentAlert) => {
    const isOverdue = alert.severity === 'overdue';
    const isToday = alert.severity === 'due_today';
    const timingText = isOverdue
      ? `currently overdue (${alert.title.toLowerCase()})`
      : isToday
        ? `due today (${formatDate(alert.nextDueDate)})`
        : `due on ${formatDate(alert.nextDueDate)}`;

    const reminderText = `Hi ${alert.borrowerName}, friendly reminder from ${organizationName}: your monthly loan interest of ${formatCurrency(alert.amountDue, currency)} is ${timingText}. Remaining principal: ${formatCurrency(alert.remainingPrincipal, currency)}. Please settle with the Treasurer and share your payment reference number. Thank you!`;

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(reminderText);
      } else {
        const ta = document.createElement('textarea');
        ta.value = reminderText;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedLoanId(alert.loanId);
      window.setTimeout(() => {
        setCopiedLoanId((prev) => (prev === alert.loanId ? null : prev));
      }, 2500);
    } catch {
      // Ignore clipboard permission failures silently
    }
  };

  return (
    <div
      data-testid="payment-alerts-banner"
      className={cn(
        'rounded-lg border overflow-hidden bg-white dark:bg-zinc-900',
        hasOverdue
          ? 'border-rose-200 dark:border-rose-900/70'
          : 'border-amber-200 dark:border-amber-900/70',
        className
      )}
    >
      <div
        className={cn(
          'flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b',
          hasOverdue
            ? 'bg-rose-50/70 border-rose-200/80 dark:bg-rose-950/30 dark:border-rose-900/60'
            : 'bg-amber-50/70 border-amber-200/80 dark:bg-amber-950/30 dark:border-amber-900/60'
        )}
      >
        <div className="flex items-center gap-2">
          {hasOverdue ? (
            <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          ) : (
            <BellRing className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          )}
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            {mode === 'treasurer'
              ? 'Payment Alerts & Collection Reminders'
              : 'Loan Payment Reminders'}
          </h3>
          <Badge variant={hasOverdue ? 'rose' : 'amber'} size="sm">
            {alerts.length} {alerts.length === 1 ? 'alert' : 'alerts'}
          </Badge>
        </div>

        {mode === 'treasurer' && (
          <Link
            to="/loans"
            className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
          >
            Record Payments <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        )}
      </div>

      <div className="divide-y divide-zinc-200/75 dark:divide-zinc-800">
        {alerts.slice(0, 5).map((alert) => {
          const isOverdue = alert.severity === 'overdue';
          const isToday = alert.severity === 'due_today';

          return (
            <div
              key={alert.loanId}
              className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  {mode === 'treasurer' && (
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                      {alert.borrowerName}
                    </span>
                  )}
                  <Badge
                    variant={isOverdue ? 'rose' : 'amber'}
                    size="sm"
                    dot
                  >
                    {alert.title}
                  </Badge>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {isOverdue
                      ? 'Settle with Treasurer'
                      : isToday
                        ? `Due ${formatDate(alert.nextDueDate)}`
                        : `Next due ${formatDate(alert.nextDueDate)}`}
                  </span>
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Remaining Principal: {formatCurrency(alert.remainingPrincipal, currency)} ·{' '}
                  {alert.message}
                </p>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                <div className="text-left sm:text-right">
                  <div
                    className={cn(
                      'font-mono tabular-nums font-semibold',
                      isOverdue
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-700 dark:text-amber-400'
                    )}
                  >
                    {formatCurrency(alert.amountDue, currency)}
                  </div>
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {isOverdue ? 'Unpaid Interest' : 'Monthly Interest'}
                  </div>
                </div>

                {mode === 'treasurer' && (
                  <button
                    type="button"
                    onClick={() => handleCopyReminder(alert)}
                    data-testid={`copy-reminder-${alert.loanId}`}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer shrink-0',
                      copiedLoanId === alert.loanId
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                    )}
                    title="Copy polite payment reminder for Messenger or SMS"
                  >
                    {copiedLoanId === alert.loanId ? (
                      <>
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Copy Reminder</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
