import React, { useEffect, useState } from 'react';
import { Lock, Pencil } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { formatCurrency } from '../../utils/formatters';
import {
  MIN_SHARE_EDIT_REASON_LENGTH,
  validateShareEditReason,
} from '../../utils/shareRequestGuards';
import type { ShareRequest } from '../../types';
import { cn } from '../../utils/cn';

export interface EditShareRequestModalProps {
  request: ShareRequest | null;
  onClose: () => void;
}

const inputClass =
  'w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-colors';
const labelClass = 'block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5';

export const EditShareRequestModal: React.FC<EditShareRequestModalProps> = ({
  request,
  onClose,
}) => {
  const { updateShareRequest, settings } = useData();
  const { showToast } = useToast();
  const currency = settings?.currencySymbol || '₱';

  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!request) return;
    setReferenceNo(request.referenceNo || '');
    setNotes(request.notes || '');
    setReason('');
    setReasonError(null);
    setSubmitError(null);
    setIsSubmitting(false);
  }, [request]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!request || !updateShareRequest || isSubmitting) return;

    const nextReasonError = validateShareEditReason(reason);
    setReasonError(nextReasonError);
    if (nextReasonError) return;

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await updateShareRequest(request.id, { referenceNo, notes, reason });
      showToast('Share request corrected. Shares and amount unchanged.', 'success');
      onClose();
    } catch (err: any) {
      const message = err?.message || 'Failed to edit share request.';
      setSubmitError(message);
      showToast(message, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(request)}
      onClose={onClose}
      title="Edit share request"
      description="Correct the reference or notes. Shares and amount can never be edited."
      size="md"
    >
      {request && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="space-y-4"
          data-testid="edit-share-request-form"
        >
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/40 p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              Locked shares and amount
            </div>
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-zinc-600 dark:text-zinc-400">
                {request.memberName} · {request.sharesCount} {request.requestType || 'paid'}{' '}
                {request.sharesCount === 1 ? 'share' : 'shares'}
              </span>
              <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatCurrency(request.amount, currency)}
              </span>
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              To change shares or amount, void this request and record the correct one.
            </p>
          </div>

          <div>
            <label htmlFor="edit-share-reference" className={labelClass}>
              Reference / Receipt #
            </label>
            <input
              id="edit-share-reference"
              type="text"
              value={referenceNo}
              placeholder="e.g. GCash Ref #, OR-1029"
              onChange={(event) => setReferenceNo(event.target.value)}
              className={cn(inputClass, 'font-mono')}
            />
            {request.fundEntryId && (
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                The ledger row keeps its own reference. Correct that one in the Transaction Ledger.
              </p>
            )}
          </div>

          <div>
            <label htmlFor="edit-share-notes" className={labelClass}>
              Notes
            </label>
            <textarea
              id="edit-share-notes"
              rows={2}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              className={cn(inputClass, 'resize-none')}
            />
          </div>

          <div>
            <label htmlFor="edit-share-reason" className={labelClass}>
              Why is this being corrected? <span className="text-rose-500">*</span>
            </label>
            <textarea
              id="edit-share-reason"
              rows={2}
              value={reason}
              placeholder={`e.g. Wrong receipt number typed. At least ${MIN_SHARE_EDIT_REASON_LENGTH} characters.`}
              onChange={(event) => {
                setReason(event.target.value);
                setReasonError(null);
              }}
              aria-invalid={Boolean(reasonError)}
              className={cn(
                inputClass,
                'resize-none',
                reasonError && 'border-rose-300 dark:border-rose-700'
              )}
            />
            {reasonError && (
              <p className="text-xs text-rose-600 dark:text-rose-400 mt-1">{reasonError}</p>
            )}
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
              Saved with your name and the time, shown beside the request.
            </p>
          </div>

          {submitError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-400"
            >
              {submitError}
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
              data-testid="submit-edit-share-request"
            >
              Save correction
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
};

export default EditShareRequestModal;
