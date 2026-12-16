import React, { useEffect, useState } from 'react';
import { Lock, Pencil } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { formatCurrency } from '../../utils/formatters';
import {
  MIN_LOAN_EDIT_REASON_LENGTH,
  canEditLoanTerms,
  validateLoanEditReason,
} from '../../utils/loanGuards';
import type { Loan } from '../../types';
import { cn } from '../../utils/cn';

export interface EditLoanModalProps {
  loan: Loan | null;
  onClose: () => void;
}

const inputClass =
  'w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-colors';

export const EditLoanModal: React.FC<EditLoanModalProps> = ({ loan, onClose }) => {
  const { updateLoan, settings } = useData();
  const { showToast } = useToast();
  const currency = settings?.currencySymbol || '₱';

  const [notes, setNotes] = useState('');
  const [rate, setRate] = useState('');
  const [startDate, setStartDate] = useState('');
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!loan) return;
    setNotes(loan.notes || '');
    setRate(String(loan.monthlyInterestRate));
    setStartDate(loan.startDate);
    setReason('');
    setErrors({});
    setIsSubmitting(false);
  }, [loan]);

  const termsEditable = loan ? canEditLoanTerms(loan) : false;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!loan || !updateLoan || isSubmitting) return;

    const nextErrors: Record<string, string> = {};
    if (termsEditable) {
      const parsedRate = Number(rate);
      if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
        nextErrors.rate = 'Monthly interest rate must be greater than 0.';
      }
      if (!startDate) {
        nextErrors.startDate = 'Start date is required.';
      }
    }
    const reasonError = validateLoanEditReason(reason);
    if (reasonError) {
      nextErrors.reason = reasonError;
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setIsSubmitting(true);
    try {
      await updateLoan(loan.id, {
        notes,
        monthlyInterestRate: termsEditable ? Number(rate) : undefined,
        startDate: termsEditable ? startDate : undefined,
        reason,
      });
      showToast('Loan record updated. Principal remains locked.', 'success');
      onClose();
    } catch (err: any) {
      const message = err?.message || 'Failed to update loan.';
      setErrors({ submit: message });
      showToast(message, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(loan)}
      onClose={onClose}
      title="Edit loan record"
      description="Correct loan notes, or adjust rate/start date before any payment is recorded."
      size="md"
    >
      {loan && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="space-y-4"
          data-testid="edit-loan-form"
        >
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/40 p-3 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              Locked principal
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-zinc-900 dark:text-zinc-100">
                {loan.borrowerName} ({loan.id})
              </span>
              <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatCurrency(loan.principalAmount, currency)}
              </span>
            </div>
            {!termsEditable && (
              <p className="text-[11px] text-amber-700 dark:text-amber-400">
                Rate and start date are locked because repayments have already been recorded.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="edit-loan-rate"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
              >
                Monthly Interest Rate (%)
              </label>
              <input
                id="edit-loan-rate"
                type="number"
                step="0.1"
                value={rate}
                disabled={!termsEditable}
                onChange={(e) => {
                  setRate(e.target.value);
                  setErrors((prev) => ({ ...prev, rate: '', submit: '' }));
                }}
                className={cn(
                  inputClass,
                  'font-mono tabular-nums',
                  !termsEditable && 'opacity-60 cursor-not-allowed bg-zinc-100 dark:bg-zinc-800',
                  errors.rate && 'border-rose-300 dark:border-rose-700'
                )}
              />
              {errors.rate && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">{errors.rate}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="edit-loan-start-date"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
              >
                Start Date
              </label>
              <input
                id="edit-loan-start-date"
                type="date"
                value={startDate}
                disabled={!termsEditable}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setErrors((prev) => ({ ...prev, startDate: '', submit: '' }));
                }}
                className={cn(
                  inputClass,
                  'font-mono',
                  !termsEditable && 'opacity-60 cursor-not-allowed bg-zinc-100 dark:bg-zinc-800',
                  errors.startDate && 'border-rose-300 dark:border-rose-700'
                )}
              />
              {errors.startDate && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">
                  {errors.startDate}
                </p>
              )}
            </div>
          </div>

          <div>
            <label
              htmlFor="edit-loan-notes"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
            >
              Purpose / Notes
            </label>
            <textarea
              id="edit-loan-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={cn(inputClass, 'resize-none')}
            />
          </div>

          <div>
            <label
              htmlFor="edit-loan-reason"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
            >
              Reason for correction <span className="text-rose-500">*</span>
            </label>
            <input
              id="edit-loan-reason"
              type="text"
              value={reason}
              placeholder={`Explain what is being fixed (min ${MIN_LOAN_EDIT_REASON_LENGTH} chars)`}
              onChange={(e) => {
                setReason(e.target.value);
                setErrors((prev) => ({ ...prev, reason: '', submit: '' }));
              }}
              className={cn(inputClass, errors.reason && 'border-rose-300 dark:border-rose-700')}
            />
            {errors.reason && (
              <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">{errors.reason}</p>
            )}
          </div>

          {errors.submit && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-400">
              {errors.submit}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800">
            <Button type="button" variant="ghost" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              icon={<Pencil className="w-4 h-4" />}
              isLoading={isSubmitting}
              data-testid="submit-edit-loan"
            >
              Save changes
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
};

export default EditLoanModal;
