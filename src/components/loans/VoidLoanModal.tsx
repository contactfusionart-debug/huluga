import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Ban, ShieldCheck } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { formatCurrency, formatDate } from '../../utils/formatters';
import {
  LOAN_VOID_CONFIRMATION_WORD,
  MIN_LOAN_VOID_REASON_LENGTH,
  getLoanVoidBlockReason,
  isLoanVoidConfirmationValid,
  matchDisbursementLedgerRow,
  validateLoanVoidReason,
} from '../../utils/loanGuards';
import type { Loan } from '../../types';
import { cn } from '../../utils/cn';

export interface VoidLoanModalProps {
  loan: Loan | null;
  onClose: () => void;
}

export const VoidLoanModal: React.FC<VoidLoanModalProps> = ({ loan, onClose }) => {
  const { fundEntries, voidLoan, settings } = useData();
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
  }, [loan]);

  const blockReason = useMemo(
    () =>
      loan
        ? getLoanVoidBlockReason(loan) ||
          matchDisbursementLedgerRow(fundEntries, loan).problem ||
          null
        : null,
    [loan, fundEntries]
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
  const cashAfter = useMemo(
    () =>
      loan
        ? Math.round((cashBefore + (loan.principalAmount || 0)) * 100) / 100
        : cashBefore,
    [cashBefore, loan]
  );

  const reasonError = reason ? validateLoanVoidReason(reason) : null;
  const canSubmit =
    Boolean(loan) &&
    !blockReason &&
    !reasonError &&
    reason.trim().length >= MIN_LOAN_VOID_REASON_LENGTH &&
    isLoanVoidConfirmationValid(confirmation) &&
    !isSubmitting;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!loan || !voidLoan || !canSubmit) return;

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await voidLoan(loan.id, reason);
      showToast('Loan voided. Its disbursement ledger entry was also voided.', 'success');
      onClose();
    } catch (err: any) {
      const message = err?.message || 'Failed to void loan.';
      setSubmitError(message);
      showToast(message, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(loan)}
      onClose={onClose}
      title="Void loan contract"
      description="Soft-delete an erroneous loan and reverse its disbursement entry."
      size="md"
    >
      {loan && (
        <form onSubmit={handleSubmit} noValidate className="space-y-4" data-testid="void-loan-form">
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/40 p-3 space-y-1 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                {loan.borrowerName}
              </span>
              <span className="font-mono text-zinc-500">{formatDate(loan.startDate)}</span>
            </div>
            <div className="flex items-center justify-between font-mono">
              <span className="text-zinc-500">{loan.id}</span>
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                {formatCurrency(loan.principalAmount, currency)}
              </span>
            </div>
          </div>

          {blockReason ? (
            <div
              role="alert"
              data-testid="void-loan-block-reason"
              className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300 space-y-1"
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                This loan cannot be voided yet
              </div>
              <p>{blockReason}</p>
            </div>
          ) : (
            <>
              <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/20 p-3 space-y-1.5 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                  Cash on hand if loan is voided
                </div>
                <div className="flex items-center justify-between font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                  <span className="text-zinc-500">Now</span>
                  <span>{formatCurrency(cashBefore, currency)}</span>
                </div>
                <div className="flex items-center justify-between font-mono tabular-nums">
                  <span className="text-zinc-500">After void (disbursement reversed)</span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    {formatCurrency(cashAfter, currency)}
                  </span>
                </div>
              </div>

              <ul className="space-y-1.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                <li className="flex items-start gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 mt-0.5 text-emerald-600 shrink-0" aria-hidden="true" />
                  The loan stays in the audit record behind “Show voided” — nothing is erased.
                </li>
                <li className="flex items-start gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 mt-0.5 text-emerald-600 shrink-0" aria-hidden="true" />
                  Its matching disbursement row in the Fund Ledger is automatically voided too.
                </li>
              </ul>

              <div>
                <label
                  htmlFor="void-loan-reason"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
                >
                  Reason for voiding <span className="text-rose-500">*</span>
                </label>
                <textarea
                  id="void-loan-reason"
                  rows={2}
                  value={reason}
                  placeholder={`At least ${MIN_LOAN_VOID_REASON_LENGTH} characters.`}
                  onChange={(e) => {
                    setReason(e.target.value);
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
                    : `${reason.trim().length}/${MIN_LOAN_VOID_REASON_LENGTH} characters minimum`}
                </p>
              </div>

              <div>
                <label
                  htmlFor="void-loan-confirm-input"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
                >
                  Type <span className="font-mono font-bold">{LOAN_VOID_CONFIRMATION_WORD}</span> to confirm{' '}
                  <span className="text-rose-500">*</span>
                </label>
                <input
                  id="void-loan-confirm-input"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={confirmation}
                  onChange={(e) => setConfirmation(e.target.value)}
                  placeholder={LOAN_VOID_CONFIRMATION_WORD}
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
              {blockReason ? 'Close' : 'Keep loan'}
            </Button>
            {!blockReason && (
              <Button
                type="submit"
                variant="danger"
                icon={<Ban className="w-4 h-4" />}
                disabled={!canSubmit}
                isLoading={isSubmitting}
                data-testid="submit-void-loan"
              >
                Void loan
              </Button>
            )}
          </div>
        </form>
      )}
    </Modal>
  );
};

export default VoidLoanModal;
