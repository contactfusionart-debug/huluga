import React, { useState } from 'react';
import { Check, X, BellRing } from 'lucide-react';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { formatCurrency, formatDate, formatShares } from '../../utils/formatters';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import type { ShareRequest } from '../../types';
import { cn } from '../../utils/cn';

export interface PendingShareRequestsPanelProps {
  className?: string;
  compact?: boolean;
}

export const PendingShareRequestsPanel: React.FC<PendingShareRequestsPanelProps> = ({
  className,
  compact = false,
}) => {
  const { shareRequests = [], settings, reviewShareRequest } = useData();
  const { showToast } = useToast();
  const [processingId, setProcessingId] = useState<string | null>(null);

  const currency = settings.currencySymbol || '₱';
  const pendingRequests = shareRequests.filter((r) => r.status === 'pending');

  if (pendingRequests.length === 0) {
    return null;
  }

  const handleReview = async (req: ShareRequest, action: 'approved' | 'rejected') => {
    if (!reviewShareRequest) return;
    setProcessingId(req.id);
    try {
      await reviewShareRequest(
        req.id,
        action,
        action === 'approved' ? 'Payment verified by treasurer' : 'Payment not verified'
      );
      if (action === 'approved') {
        showToast(
          req.requestType === 'committed'
            ? `Approved ${formatShares(req.sharesCount)} committed & verified ${formatCurrency(req.amount, currency)} advance interest for ${req.memberName}.`
            : `Approved ${formatShares(req.sharesCount)} (${formatCurrency(req.amount, currency)}) for ${req.memberName}.`,
          'success'
        );
      } else {
        showToast(`Rejected share request from ${req.memberName}.`, 'info');
      }
    } catch (err: any) {
      showToast(err?.message || 'Could not update share request.', 'error');
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <section
      aria-label="Pending share payment verifications"
      data-testid="pending-share-requests-panel"
      className={cn(
        'rounded-2xl border border-amber-200 dark:border-amber-900/70 bg-white dark:bg-zinc-900 shadow-subtle overflow-hidden',
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-amber-50/70 dark:bg-amber-950/30 border-b border-amber-200/80 dark:border-amber-900/60">
        <div className="flex items-center gap-2">
          <BellRing className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
            Share Capital Payment Verifications
          </h3>
          <Badge variant="amber" size="sm" dot>
            {pendingRequests.length} pending
          </Badge>
        </div>
        <span className="text-xs text-zinc-600 dark:text-zinc-400">
          Verify member payment before crediting share capital
        </span>
      </div>

      <div className="divide-y divide-zinc-200/75 dark:divide-zinc-800">
        {pendingRequests.map((req) => {
          const isBusy = processingId === req.id;
          return (
            <div
              key={req.id}
              data-testid={`pending-share-request-${req.id}`}
              className={cn(
                'px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm',
                compact ? 'py-3' : 'py-3.5'
              )}
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-zinc-950 dark:text-zinc-100">
                    {req.memberName}
                  </span>
                  {req.requestType === 'committed' ? (
                    <>
                      <Badge variant="amber" size="sm" className="font-mono tabular-nums">
                        Commit +{formatShares(req.sharesCount)}
                      </Badge>
                      <Badge variant="zinc" size="sm">
                        {req.advanceInterestRate ?? settings.defaultMonthlyInterestRate ?? 10}% Adv. Interest
                      </Badge>
                    </>
                  ) : (
                    <Badge variant="emerald" size="sm" className="font-mono tabular-nums">
                      +{formatShares(req.sharesCount)}
                    </Badge>
                  )}
                  <span className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                    @ {formatCurrency(req.perShareValue, currency)}/share
                  </span>
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400">
                  Requested {formatDate(req.requestedDate)}
                  {req.requestType === 'committed'
                    ? ` · Committed value: ${formatCurrency(req.sharesCount * req.perShareValue, currency)}`
                    : ''}
                  {req.referenceNo ? ` · Ref: ${req.referenceNo}` : ''}
                  {req.notes ? ` · ${req.notes}` : ''}
                </div>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                <div className="text-left sm:text-right">
                  <span className="font-mono font-semibold tabular-nums text-zinc-950 dark:text-zinc-50 block">
                    {formatCurrency(req.amount, currency)}
                  </span>
                  {req.requestType === 'committed' && (
                    <span className="text-[11px] text-amber-700 dark:text-amber-400 block">
                      Advance Interest
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleReview(req, 'rejected')}
                    disabled={isBusy}
                    data-testid={`reject-share-request-${req.id}`}
                    icon={<X className="w-3.5 h-3.5" />}
                  >
                    Reject
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => handleReview(req, 'approved')}
                    isLoading={isBusy}
                    data-testid={`approve-share-request-${req.id}`}
                    icon={<Check className="w-3.5 h-3.5" />}
                  >
                    Verify &amp; Approve
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
