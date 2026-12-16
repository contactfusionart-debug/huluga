import React, { useEffect, useState } from 'react';
import { AlertTriangle, Ban, ShieldCheck } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { getEntryCashImpact } from '../../utils/fundEntryGuards';
import {
  MIN_SHARE_VOID_REASON_LENGTH,
  SHARE_VOID_CONFIRMATION_WORD,
  getShareRequestCashImpact,
  getShareRequestVoidBlockReason,
  isShareVoidConfirmationValid,
  validateShareVoidReason,
} from '../../utils/shareRequestGuards';
import type { ShareRequest } from '../../types';
import { cn } from '../../utils/cn';

export interface VoidShareRequestModalProps {
  request: ShareRequest | null;
  onClose: () => void;
}

const inputClass =
  'w-full px-3 py-2 text-sm rounded-lg border bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 transition-colors border-zinc-200 dark:border-zinc-800 focus:ring-rose-500/20 focus:border-rose-500';
const labelClass = 'block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5';

export const VoidShareRequestModal: React.FC<VoidShareRequestModalProps> = ({
  request,
  onClose,
}) => {
  const { members, fundEntries, voidShareRequest, settings } = useData();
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
  }, [request]);

  const blockReason = request
    ? getShareRequestVoidBlockReason(
        request,
        members.find((member) => member.id === request.memberId)
      )
    : null;
  const wasApproved = request?.status === 'approved';
  const cashBefore =
    Math.round(fundEntries.reduce((sum, entry) => sum + getEntryCashImpact(entry), 0) * 100) / 100;
  const linkedEntry = fundEntries.find((entry) => entry.id === request?.fundEntryId);
  const cashImpact = !request
    ? 0
    : linkedEntry
      ? getEntryCashImpact(linkedEntry)
      : getShareRequestCashImpact(request);
  const cashAfter = Math.round((cashBefore - cashImpact) * 100) / 100;

  const reasonError = reason ? validateShareVoidReason(reason) : null;
  const canSubmit =
    Boolean(request) &&
    !blockReason &&
    !validateShareVoidReason(reason) &&
    isShareVoidConfirmationValid(confirmation) &&
    !isSubmitting;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!request || !voidShareRequest || !canSubmit) return;

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await voidShareRequest(request.id, reason);
      showToast(
        wasApproved
          ? 'Share request voided. Its ledger entry was voided too.'
          : 'Share request voided. No money had been posted.',
        'success'
      );
      onClose();
    } catch (err: any) {
      const message = err?.message || 'Failed to void share request.';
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
      title="Void share request"
      description="Take back a request that was recorded by mistake. The record stays for audit."
      size="md"
    >
      {request && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="space-y-4"
          data-testid="void-share-request-form"
        >
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/40 p-3 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-3">
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                {request.memberName}
              </span>
              <span className="font-mono text-zinc-500">{formatDate(request.requestedDate)}</span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-zinc-500">
                {request.sharesCount} {request.requestType || 'paid'}{' '}
                {request.sharesCount === 1 ? 'share' : 'shares'} · {request.status}
              </span>
              <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatCurrency(request.amount, currency)}
              </span>
            </div>
          </div>

          {blockReason ? (
            <div
              role="alert"
              data-testid="void-share-block-reason"
              className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300"
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                This request cannot be voided
              </div>
              <p className="mt-1">{blockReason}</p>
            </div>
          ) : (
            <>
              {wasApproved ? (
                <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/20 p-3 space-y-1.5 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                    Cash on hand if this is voided
                  </div>
                  <div className="flex items-center justify-between font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                    <span className="text-zinc-500">Now</span>
                    <span>{formatCurrency(cashBefore, currency)}</span>
                  </div>
                  <div className="flex items-center justify-between font-mono tabular-nums">
                    <span className="text-zinc-500">After void</span>
                    <span
                      data-testid="void-share-cash-after"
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
                    <p className="text-rose-700 dark:text-rose-400">
                      Cash on hand would drop below zero. Check the ledger before you continue.
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-zinc-600 dark:text-zinc-400">
                  This request was never approved, so cash on hand does not change.
                </p>
              )}

              {wasApproved && (
                <ul className="space-y-1.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                  <li className="flex items-start gap-1.5">
                    <ShieldCheck
                      className="w-3.5 h-3.5 mt-0.5 text-emerald-600 shrink-0"
                      aria-hidden="true"
                    />
                    The linked ledger row is voided at the same time.
                  </li>
                  {request.requestType === 'committed' && (
                    <li className="flex items-start gap-1.5">
                      <ShieldCheck
                        className="w-3.5 h-3.5 mt-0.5 text-emerald-600 shrink-0"
                        aria-hidden="true"
                      />
                      {request.sharesCount} committed{' '}
                      {request.sharesCount === 1 ? 'share comes' : 'shares come'} off the member’s
                      committed total.
                    </li>
                  )}
                </ul>
              )}

              <div>
                <label htmlFor="void-share-reason" className={labelClass}>
                  Reason for voiding <span className="text-rose-500">*</span>
                </label>
                <textarea
                  id="void-share-reason"
                  rows={2}
                  value={reason}
                  placeholder={`At least ${MIN_SHARE_VOID_REASON_LENGTH} characters.`}
                  onChange={(event) => {
                    setReason(event.target.value);
                    setSubmitError(null);
                  }}
                  className={cn(inputClass, 'resize-none')}
                />
                <p
                  className={cn(
                    'text-[11px] mt-1',
                    reasonError
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-zinc-500 dark:text-zinc-400'
                  )}
                >
                  {reasonError ||
                    `${reason.trim().length}/${MIN_SHARE_VOID_REASON_LENGTH} characters minimum`}
                </p>
              </div>

              <div>
                <label htmlFor="void-share-confirm-input" className={labelClass}>
                  Type <span className="font-mono font-bold">{SHARE_VOID_CONFIRMATION_WORD}</span>{' '}
                  to confirm <span className="text-rose-500">*</span>
                </label>
                <input
                  id="void-share-confirm-input"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                  placeholder={SHARE_VOID_CONFIRMATION_WORD}
                  className={cn(inputClass, 'font-mono uppercase')}
                />
              </div>
            </>
          )}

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
              {blockReason ? 'Close' : 'Keep request'}
            </Button>
            {!blockReason && (
              <Button
                type="submit"
                variant="danger"
                icon={<Ban className="w-4 h-4" />}
                disabled={!canSubmit}
                isLoading={isSubmitting}
                data-testid="submit-void-share-request"
              >
                Void request
              </Button>
            )}
          </div>
        </form>
      )}
    </Modal>
  );
};

export default VoidShareRequestModal;
