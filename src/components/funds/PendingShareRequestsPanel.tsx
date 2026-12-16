import React, { useState } from 'react';
import { Check, X, BellRing, AlertTriangle, ShieldCheck } from 'lucide-react';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { formatCurrency, formatDate, formatShares, toISODateString } from '../../utils/formatters';
import { validatePaymentDate } from '../../utils/shareEntry';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { PaymentDateField } from '../common/PaymentDateField';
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
  const [pendingConfirm, setPendingConfirm] = useState<{
    req: ShareRequest;
    action: 'approved' | 'rejected';
  } | null>(null);

  const [paymentDate, setPaymentDate] = useState(() => toISODateString(new Date()));

  const currency = settings.currencySymbol || '₱';
  const pendingRequests = shareRequests.filter((r) => r.status === 'pending');

  if (pendingRequests.length === 0) {
    return null;
  }

  const handleConfirmReview = async () => {
    if (!pendingConfirm || !reviewShareRequest) return;
    const { req, action } = pendingConfirm;
    setProcessingId(req.id);
    try {
      await reviewShareRequest(
        req.id,
        action,
        action === 'approved' ? 'Payment verified by treasurer' : 'Payment not verified',
        action === 'approved' ? paymentDate : undefined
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
      setPendingConfirm(null);
    } catch (err: any) {
      showToast(err?.message || 'Could not update share request.', 'error');
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <>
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
                    onClick={() => setPendingConfirm({ req, action: 'rejected' })}
                    disabled={isBusy}
                    data-testid={`reject-share-request-${req.id}`}
                    icon={<X className="w-3.5 h-3.5" />}
                  >
                    Reject
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      setPaymentDate(toISODateString(new Date()));
                      setPendingConfirm({ req, action: 'approved' });
                    }}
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

    <Modal
      isOpen={Boolean(pendingConfirm)}
      onClose={() => {
        if (!processingId) setPendingConfirm(null);
      }}
      title={
        pendingConfirm?.action === 'approved'
          ? pendingConfirm.req.requestType === 'committed'
            ? 'Confirm Committed Share Approval'
            : 'Confirm Share Capital Approval'
          : 'Confirm Share Request Rejection'
      }
      description="Final confirmation required to prevent accidental approval."
      size="sm"
      footer={
        pendingConfirm ? (
          <div className="flex items-center justify-end gap-2 w-full">
            <Button
              variant="outline"
              size="sm"
              disabled={Boolean(processingId)}
              onClick={() => setPendingConfirm(null)}
              data-testid="cancel-share-review-confirm-btn"
            >
              Go Back
            </Button>
            <Button
              variant={pendingConfirm.action === 'approved' ? 'primary' : 'danger'}
              size="sm"
              isLoading={processingId === pendingConfirm.req.id}
              disabled={
                pendingConfirm.action === 'approved' && Boolean(validatePaymentDate(paymentDate))
              }
              onClick={handleConfirmReview}
              data-testid="confirm-share-review-btn"
              icon={
                pendingConfirm.action === 'approved' ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <X className="w-3.5 h-3.5" />
                )
              }
            >
              {pendingConfirm.action === 'approved' ? 'Confirm Approval' : 'Confirm Rejection'}
            </Button>
          </div>
        ) : undefined
      }
    >
      {pendingConfirm && (
        <div className="space-y-4" data-testid="share-review-confirm-modal">
          <div
            className={cn(
              'flex items-start gap-2.5 p-3 rounded-xl border text-xs',
              pendingConfirm.action === 'approved'
                ? 'bg-amber-50/80 border-amber-200 text-amber-900 dark:bg-amber-950/40 dark:border-amber-800/80 dark:text-amber-200'
                : 'bg-rose-50/80 border-rose-200 text-rose-900 dark:bg-rose-950/40 dark:border-rose-800/80 dark:text-rose-200'
            )}
          >
            {pendingConfirm.action === 'approved' ? (
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            )}
            <span>
              {pendingConfirm.action === 'approved'
                ? pendingConfirm.req.requestType === 'committed'
                  ? `Only confirm if you have verified receipt of the ${formatCurrency(pendingConfirm.req.amount, currency)} advance interest. This will activate ${formatShares(pendingConfirm.req.sharesCount)} as Committed Share Capital (Not Cash On Hand) and record the advance interest deposit.`
                  : `Only confirm if you have verified receipt of ${formatCurrency(pendingConfirm.req.amount, currency)} from ${pendingConfirm.req.memberName}. This will immediately credit paid-up share capital and record a treasury inflow.`
                : `This request from ${pendingConfirm.req.memberName} will be marked rejected. No shares will be credited and no funds will be recorded.`}
            </span>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-3.5 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Member</span>
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                {pendingConfirm.req.memberName}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Type</span>
              <span className="font-medium text-zinc-900 dark:text-zinc-100">
                {pendingConfirm.req.requestType === 'committed'
                  ? `Committed Shares (${pendingConfirm.req.advanceInterestRate ?? settings.defaultMonthlyInterestRate ?? 10}% Adv. Interest)`
                  : 'Paid Share Capital'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Shares</span>
              <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                +{formatShares(pendingConfirm.req.sharesCount)} ({formatCurrency(pendingConfirm.req.sharesCount * pendingConfirm.req.perShareValue, currency)})
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-200/80 dark:border-zinc-700/70">
              <span className="text-zinc-600 dark:text-zinc-300 font-medium">
                {pendingConfirm.req.requestType === 'committed' ? 'Advance Interest Paid' : 'Cash Amount to Verify'}
              </span>
              <span className="font-mono text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatCurrency(pendingConfirm.req.amount, currency)}
              </span>
            </div>
            {pendingConfirm.req.referenceNo && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500 dark:text-zinc-400">Payment Ref</span>
                <span className="font-mono text-zinc-800 dark:text-zinc-200">
                  {pendingConfirm.req.referenceNo}
                </span>
              </div>
            )}
          </div>

          {pendingConfirm.action === 'approved' && (
            <PaymentDateField
              id="share-review-date"
              label="Date paid"
              value={paymentDate}
              onChange={setPaymentDate}
              error={validatePaymentDate(paymentDate)}
              hint={
                pendingConfirm.req.requestType === 'committed'
                  ? 'Monthly interest is counted from this day.'
                  : undefined
              }
            />
          )}
        </div>
      )}
    </Modal>
    </>
  );
};
