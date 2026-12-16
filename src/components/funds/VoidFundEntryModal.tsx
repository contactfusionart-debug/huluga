import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Ban, ShieldCheck } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { formatCurrency, formatDate } from '../../utils/formatters';
import {
  MIN_VOID_REASON_LENGTH,
  VOID_CONFIRMATION_WORD,
  getCashAfterVoid,
  getVoidBlockReason,
  isVoidConfirmationValid,
  validateVoidReason,
} from '../../utils/fundEntryGuards';
import type { FundEntry } from '../../types';
import { cn } from '../../utils/cn';

export interface VoidFundEntryModalProps {
  entry: FundEntry | null;
  onClose: () => void;
}

export const VoidFundEntryModal: React.FC<VoidFundEntryModalProps> = ({
  entry,
  onClose,
}) => {
  const { fundEntries, shareRequests = [], voidFundEntry, settings } = useData();
  const { showToast } = useToast();
  const currency = settings?.currencySymbol || '₱';

  const [reason, setReason] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    setReason('');
    setConfirmation('');
    setSubmitError(null);
    setIsSubmitting(false);
  }, [entry]);

  const blockReason = useMemo(
    () => (entry ? getVoidBlockReason(entry, shareRequests) : null),
    [entry, shareRequests]
  );

  const cashAfter = useMemo(
    () => (entry ? getCashAfterVoid(entry, fundEntries) : 0),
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

  const reasonError = reason ? validateVoidReason(reason) : null;
  const canSubmit =
    Boolean(entry) &&
    !blockReason &&
    !reasonError &&
    reason.trim().length >= MIN_VOID_REASON_LENGTH &&
    isVoidConfirmationValid(confirmation) &&
    !isSubmitting;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!entry || !canSubmit) return;

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await voidFundEntry(entry.id, reason);
      showToast('Ledger entry voided. It stays visible under “Show voided”.', 'success');
      onClose();
    } catch (err: any) {
      const message = err?.message || 'Failed to void ledger entry.';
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
      title="Void ledger entry"
      description="Delete from the balances, never from the record."
      size="md"
    >
      {entry && (
        <form onSubmit={handleSubmit} noValidate className="space-y-4" data-testid="void-entry-form">
          {/* Entry summary */}
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/40 p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <Badge variant="zinc" size="sm">
                {entry.type.replace('_', ' ')}
              </Badge>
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
              data-testid="void-block-reason"
              className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300 space-y-1"
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                This entry cannot be voided here
              </div>
              <p>{blockReason}</p>
            </div>
          ) : (
            <>
              {/* Cash impact preview */}
              <div
                data-testid="void-impact"
                className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/20 p-3 space-y-1.5 text-xs"
              >
                <div className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                  Cash on hand if voided
                </div>
                <div className="flex items-center justify-between font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                  <span className="text-zinc-500 dark:text-zinc-400">Now</span>
                  <span>{formatCurrency(cashBefore, currency)}</span>
                </div>
                <div className="flex items-center justify-between font-mono tabular-nums">
                  <span className="text-zinc-500 dark:text-zinc-400">After void</span>
                  <span
                    className={cn(
                      'font-semibold',
                      cashAfter < 0
                        ? 'text-rose-700 dark:text-rose-400'
                        : 'text-zinc-900 dark:text-zinc-100'
                    )}
                  >
                    {formatCurrency(cashAfter, currency)}
                  </span>
                </div>
                {cashAfter < 0 && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400">
                    This would push cash below zero. Double-check before continuing.
                  </p>
                )}
              </div>

              {entry.type === 'contribution' && (entry.sharesCount ?? 0) > 0 && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400">
                  This row credited {entry.sharesCount} shares. Voiding removes the cash and the
                  share capital together — review the member's share balance afterwards.
                </p>
              )}

              <ul className="space-y-1.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                <li className="flex items-start gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 mt-0.5 text-emerald-600 shrink-0" aria-hidden="true" />
                  The row is marked voided and kept for audit — nothing is erased.
                </li>
                <li className="flex items-start gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 mt-0.5 text-emerald-600 shrink-0" aria-hidden="true" />
                  Every balance, statistic, member total and export stops counting it immediately.
                </li>
                <li className="flex items-start gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 mt-0.5 text-emerald-600 shrink-0" aria-hidden="true" />
                  Your name, the time and the reason below are recorded on the row.
                </li>
              </ul>

              <div>
                <label
                  htmlFor="void-entry-reason"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
                >
                  Reason for voiding <span className="text-rose-500">*</span>
                </label>
                <textarea
                  id="void-entry-reason"
                  rows={2}
                  value={reason}
                  placeholder={`Explain what is wrong. At least ${MIN_VOID_REASON_LENGTH} characters.`}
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
                    : `${reason.trim().length}/${MIN_VOID_REASON_LENGTH} characters minimum`}
                </p>
              </div>

              <div>
                <label
                  htmlFor="void-entry-confirm-input"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
                >
                  Type <span className="font-mono font-bold">{VOID_CONFIRMATION_WORD}</span> to confirm{' '}
                  <span className="text-rose-500">*</span>
                </label>
                <input
                  id="void-entry-confirm-input"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                  placeholder={VOID_CONFIRMATION_WORD}
                  className="w-full px-3 py-2 text-sm font-mono uppercase rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition-colors"
                />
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
              {blockReason ? 'Close' : 'Keep entry'}
            </Button>
            {!blockReason && (
              <Button
                type="submit"
                variant="danger"
                icon={<Ban className="w-4 h-4" />}
                disabled={!canSubmit}
                isLoading={isSubmitting}
                data-testid="submit-void-entry"
              >
                Void entry
              </Button>
            )}
          </div>
        </form>
      )}
    </Modal>
  );
};

export default VoidFundEntryModal;
