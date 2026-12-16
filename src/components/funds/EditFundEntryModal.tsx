import React, { useEffect, useState } from 'react';
import { Lock, Pencil } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { formatCurrency } from '../../utils/formatters';
import {
  MIN_EDIT_REASON_LENGTH,
  validateEditReason,
} from '../../utils/fundEntryGuards';
import type { FundEntry } from '../../types';
import { cn } from '../../utils/cn';

export interface EditFundEntryModalProps {
  entry: FundEntry | null;
  onClose: () => void;
}

const inputClass =
  'w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-colors';

export const EditFundEntryModal: React.FC<EditFundEntryModalProps> = ({
  entry,
  onClose,
}) => {
  const { updateFundEntry, settings } = useData();
  const { showToast } = useToast();
  const currency = settings?.currencySymbol || '₱';

  const [description, setDescription] = useState('');
  const [date, setDate] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!entry) return;
    setDescription(entry.description);
    setDate(entry.date);
    setReferenceNo(entry.referenceNo || '');
    setReason('');
    setErrors({});
    setIsSubmitting(false);
  }, [entry]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!entry || isSubmitting) return;

    const nextErrors: Record<string, string> = {};
    if (!description.trim()) nextErrors.description = 'Description is required.';
    if (!date) nextErrors.date = 'Date is required.';
    const reasonError = validateEditReason(reason);
    if (reasonError) nextErrors.reason = reasonError;

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setIsSubmitting(true);
    try {
      await updateFundEntry(entry.id, {
        description,
        date,
        referenceNo,
        editReason: reason,
      });
      showToast('Ledger entry corrected. Amount unchanged; edit recorded.', 'success');
      onClose();
    } catch (err: any) {
      const message = err?.message || 'Failed to edit ledger entry.';
      setErrors({ submit: message });
      showToast(message, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(entry)}
      onClose={onClose}
      title="Edit ledger entry"
      description="Correct the wording, date or reference. Posted money can never be edited."
      size="md"
    >
      {entry && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="space-y-4"
          data-testid="edit-entry-form"
        >
          {/* Locked money summary */}
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/40 p-3 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                Locked money fields
              </div>
              <Badge variant="zinc" size="sm">
                {entry.type.replace('_', ' ')}
              </Badge>
            </div>
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-zinc-600 dark:text-zinc-400">
                {entry.memberName || 'General Fund'}
              </span>
              <span
                className={cn(
                  'font-mono font-semibold tabular-nums',
                  entry.direction === 'inflow'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-700 dark:text-rose-400'
                )}
              >
                {entry.direction === 'inflow' ? '+' : '-'}
                {formatCurrency(entry.amount, currency)}
              </span>
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              To change an amount, void this row and record the correct one.
            </p>
          </div>

          <div>
            <label
              htmlFor="edit-entry-description"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
            >
              Description <span className="text-rose-500">*</span>
            </label>
            <input
              id="edit-entry-description"
              type="text"
              value={description}
              onChange={(event) => {
                setDescription(event.target.value);
                setErrors((prev) => {
                  const next = { ...prev };
                  delete next.description;
                  return next;
                });
              }}
              className={cn(
                inputClass,
                errors.description && 'border-rose-300 dark:border-rose-700'
              )}
            />
            {errors.description && (
              <p className="text-xs text-rose-600 dark:text-rose-400 mt-1">
                {errors.description}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="edit-entry-date"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
              >
                Date <span className="text-rose-500">*</span>
              </label>
              <input
                id="edit-entry-date"
                type="date"
                value={date}
                onChange={(event) => {
                  setDate(event.target.value);
                  setErrors((prev) => {
                    const next = { ...prev };
                    delete next.date;
                    return next;
                  });
                }}
                className={cn(inputClass, 'font-mono')}
              />
              {errors.date && (
                <p className="text-xs text-rose-600 dark:text-rose-400 mt-1">{errors.date}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="edit-entry-reference"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
              >
                Reference / Receipt #
              </label>
              <input
                id="edit-entry-reference"
                type="text"
                value={referenceNo}
                placeholder="e.g. GCash Ref #, OR-1029"
                onChange={(event) => setReferenceNo(event.target.value)}
                className={cn(inputClass, 'font-mono')}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="edit-entry-reason"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
            >
              Why is this being corrected? <span className="text-rose-500">*</span>
            </label>
            <textarea
              id="edit-entry-reason"
              rows={2}
              value={reason}
              placeholder={`e.g. Wrong receipt number typed. At least ${MIN_EDIT_REASON_LENGTH} characters.`}
              onChange={(event) => {
                setReason(event.target.value);
                setErrors((prev) => {
                  const next = { ...prev };
                  delete next.reason;
                  return next;
                });
              }}
              className={cn(
                inputClass,
                'resize-none',
                errors.reason && 'border-rose-300 dark:border-rose-700'
              )}
            />
            {errors.reason && (
              <p className="text-xs text-rose-600 dark:text-rose-400 mt-1">{errors.reason}</p>
            )}
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
              Saved with your name and the time, shown beside the row.
            </p>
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
              data-testid="submit-edit-entry"
            >
              Save correction
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
};

export default EditFundEntryModal;
