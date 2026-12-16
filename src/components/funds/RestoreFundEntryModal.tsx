import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, RotateCcw, ShieldCheck } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { formatCurrency, formatDate } from '../../utils/formatters';
import {
  MIN_RESTORE_REASON_LENGTH,
  getCashAfterRestore,
  getRestoreBlockReason,
  validateRestoreReason,
} from '../../utils/fundEntryGuards';
import type { FundEntry } from '../../types';
import { cn } from '../../utils/cn';

export interface RestoreFundEntryModalProps {
  entry: FundEntry | null;
  onClose: () => void;
}

export const RestoreFundEntryModal: React.FC<RestoreFundEntryModalProps> = ({
  entry,
  onClose,
}) => {
  const { fundEntries, voidedShareRequests, restoreFundEntry, settings } = useData();
  const { showToast } = useToast();
  const currency = settings?.currencySymbol || '₱';

  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    setReason('');
    setSubmitError(null);
    setIsSubmitting(false);
  }, [entry]);

  const blockReason = useMemo(
    () => (entry ? getRestoreBlockReason(entry, voidedShareRequests) : null),
    [entry, voidedShareRequests]
  );

  const cashAfter = useMemo(
    () => (entry ? getCashAfterRestore(entry, fundEntries) : 0),
    [entry, fundEntries]
  );
  const cashBefore = useMemo(
    () =>
      Math.round(
        fundEntries.reduce(
          (sum, item) => sum + (item.direction === 'inflow' ? item.amount : -item.amount),
          0
        ) * 100
      ) / 100,
    [fundEntries]
  );

  const reasonError = reason ? validateRestoreReason(reason) : null;
  const canSubmit =
    Boolean(entry) &&
    !blockReason &&
    !reasonError &&
    reason.trim().length >= MIN_RESTORE_REASON_LENGTH &&
    !isSubmitting;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!restoreFundEntry || !entry || !canSubmit) return;

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await restoreFundEntry(entry.id, reason);
      showToast('Ledger entry restored to active books. Both void and restore remain in the audit trail.', 'success');
      onClose();
    } catch (err: any) {
      const message = err?.message || 'Failed to restore ledger entry.';
      setSubmitError(message);
      showToast(message, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(entry)}
      onClose={onClose}
      title="Restore voided ledger entry"
      description="Bring this row back into active balances while keeping the void and restore audit entries."
      size="md"
    >
      {entry && (
        <form onSubmit={handleSubmit} noValidate className="space-y-4" data-testid="restore-entry-form">
          {/* Entry summary */}
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/40 p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                <Badge variant="zinc" size="sm">
                  {entry.type.replace('_', ' ')}
                </Badge>
                <Badge variant="amber" size="sm">
                  Currently Voided
                </Badge>
              </div>
              <span className="font-mono text-xs text-zinc-500 dark:text-zinc-400">
                {formatDate(entry.date)}
              </span>
            </div>
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
              {entry.description}
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {entry.memberName || 'General Fund'}
              {entry.referenceNo ? ` · ${entry.referenceNo}` : ''}
            </p>
            {entry.voidReason && (
              <p className="text-[11px] text-rose-600 dark:text-rose-400">
                Prior void{entry.voidedBy ? ` by ${entry.voidedBy}` : ''}: {entry.voidReason}
              </p>
            )}
            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-xs text-zinc-500 dark:text-zinc-400">Amount</span>
              <span
                className={cn(
                  'font-mono text-sm font-semibold tabular-nums',
                  entry.direction === 'inflow'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                )}
              >
                {entry.direction === 'inflow' ? '+' : '-'}
                {formatCurrency(entry.amount, currency)}
              </span>
            </div>
          </div>

          {blockReason ? (
            <div
              role="alert"
              data-testid="restore-block-reason"
              className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300 space-y-1"
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                This entry cannot be restored
              </div>
              <p>{blockReason}</p>
            </div>
          ) : (
            <>
              <div
                data-testid="restore-impact"
                className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/20 p-3 space-y-1.5 text-xs"
              >
                <div className="flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  Cash on hand if restored
                </div>
                <div className="flex items-center justify-between font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                  <span className="text-zinc-500 dark:text-zinc-400">Now</span>
                  <span>{formatCurrency(cashBefore, currency)}</span>
                </div>
                <div className="flex items-center justify-between font-mono tabular-nums">
                  <span className="text-zinc-500 dark:text-zinc-400">After restore</span>
                  <span
                    className={cn(
                      'font-semibold',
                      cashAfter < 0
                        ? 'text-rose-700 dark:text-rose-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    )}
                  >
                    {formatCurrency(cashAfter, currency)}
                  </span>
                </div>
              </div>

              <ul className="space-y-1.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                <li className="flex items-start gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 mt-0.5 text-emerald-600 shrink-0" aria-hidden="true" />
                  Both the original void event and this restore event stay permanently in the audit trail.
                </li>
                <li className="flex items-start gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 mt-0.5 text-emerald-600 shrink-0" aria-hidden="true" />
                  Balances, statistics and exports will immediately include this entry again.
                </li>
              </ul>

              <div>
                <label
                  htmlFor="restore-entry-reason"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
                >
                  Reason for restoring <span className="text-rose-500">*</span>
                </label>
                <textarea
                  id="restore-entry-reason"
                  rows={2}
                  value={reason}
                  placeholder={`Explain why this entry is being brought back. At least ${MIN_RESTORE_REASON_LENGTH} characters.`}
                  onChange={(event) => {
                    setReason(event.target.value);
                    setSubmitError(null);
                  }}
                  className={cn(
                    'w-full px-3 py-2 text-sm rounded-lg border bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 transition-colors resize-none',
                    reasonError && reason
                      ? 'border-rose-300 dark:border-rose-700 focus:ring-rose-500/20'
                      : 'border-zinc-200 dark:border-zinc-800 focus:ring-emerald-500/20 focus:border-emerald-600'
                  )}
                />
                <p
                  className={cn(
                    'text-[11px] mt-1',
                    reasonError && reason
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-zinc-500 dark:text-zinc-400'
                  )}
                >
                  {reasonError && reason
                    ? reasonError
                    : `${reason.trim().length}/${MIN_RESTORE_REASON_LENGTH} characters minimum`}
                </p>
              </div>
            </>
          )}

          {submitError && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-400">
              {submitError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800">
            <Button type="button" variant="ghost" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            {!blockReason && (
              <Button
                type="submit"
                variant="primary"
                icon={<RotateCcw className="w-4 h-4" />}
                disabled={!canSubmit}
                isLoading={isSubmitting}
                data-testid="submit-restore-entry"
              >
                Restore entry
              </Button>
            )}
          </div>
        </form>
      )}
    </Modal>
  );
};

export default RestoreFundEntryModal;
