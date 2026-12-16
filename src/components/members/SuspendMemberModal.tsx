import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ShieldCheck, UserCheck, UserX } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import {
  MIN_REACTIVATE_REASON_LENGTH,
  MIN_SUSPEND_REASON_LENGTH,
  SUSPEND_CONFIRMATION_WORD,
  getReactivateBlockReason,
  getSuspendBlockReason,
  isSuspendConfirmationValid,
  validateReactivateReason,
  validateSuspendReason,
} from '../../utils/memberGuards';
import type { UserProfile } from '../../types';
import { cn } from '../../utils/cn';

export interface SuspendMemberModalProps {
  member: UserProfile | null;
  onClose: () => void;
}

export const SuspendMemberModal: React.FC<SuspendMemberModalProps> = ({
  member,
  onClose,
}) => {
  const { currentUser } = useAuth();
  const { loans, applications, shareRequests = [], suspendMember, reactivateMember } = useData();
  const { showToast } = useToast();

  const [reason, setReason] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const isSuspended = member?.status === 'suspended';

  useEffect(() => {
    setReason('');
    setConfirmation('');
    setSubmitError(null);
    setIsSubmitting(false);
  }, [member]);

  const blockReason = useMemo(() => {
    if (!member) return null;
    if (isSuspended) {
      return getReactivateBlockReason(member);
    }
    return getSuspendBlockReason(member, {
      currentUserId: currentUser?.id,
      loans,
      applications,
      shareRequests,
    });
  }, [member, isSuspended, currentUser?.id, loans, applications, shareRequests]);

  const minLength = isSuspended ? MIN_REACTIVATE_REASON_LENGTH : MIN_SUSPEND_REASON_LENGTH;
  const reasonError = reason
    ? isSuspended
      ? validateReactivateReason(reason)
      : validateSuspendReason(reason)
    : null;

  const canSubmit =
    Boolean(member) &&
    !blockReason &&
    !reasonError &&
    reason.trim().length >= minLength &&
    (isSuspended || isSuspendConfirmationValid(confirmation)) &&
    !isSubmitting;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!suspendMember || !reactivateMember || !member || !canSubmit) return;

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      if (isSuspended) {
        await reactivateMember(member.id, reason);
        showToast(`${member.fullName} has been reactivated.`, 'success');
      } else {
        await suspendMember(member.id, reason);
        showToast(`${member.fullName} has been suspended. Historical records stay intact.`, 'success');
      }
      onClose();
    } catch (err: any) {
      const message = err?.message || 'Failed to update member status.';
      setSubmitError(message);
      showToast(message, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(member)}
      onClose={onClose}
      title={isSuspended ? 'Reactivate member account' : 'Suspend member account'}
      description={
        isSuspended
          ? 'Restore active status for this member with a recorded reason.'
          : 'Soft-delete from active operations without erasing capital, loans, or audit history.'
      }
      size="md"
    >
      {member && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="space-y-4"
          data-testid="suspend-member-form"
        >
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/40 p-3 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {member.fullName}
              </p>
              <p className="text-xs font-mono text-zinc-500 dark:text-zinc-400">
                @{member.username} · {member.role}
              </p>
            </div>
            <Badge variant={isSuspended ? 'rose' : 'emerald'} size="sm" dot>
              {isSuspended ? 'Suspended' : 'Active'}
            </Badge>
          </div>

          {blockReason ? (
            <div
              role="alert"
              data-testid="suspend-block-reason"
              className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300 space-y-1"
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                Cannot {isSuspended ? 'reactivate' : 'suspend'} this member
              </div>
              <p>{blockReason}</p>
            </div>
          ) : (
            <>
              <ul className="space-y-1.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                <li className="flex items-start gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 mt-0.5 text-emerald-600 shrink-0" aria-hidden="true" />
                  {isSuspended
                    ? 'The prior suspension reason and audit details stay on the record.'
                    : 'Contributions, loan history, and ledger rows are never erased.'}
                </li>
                <li className="flex items-start gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 mt-0.5 text-emerald-600 shrink-0" aria-hidden="true" />
                  {isSuspended
                    ? 'The member regains normal borrowing and share-request eligibility.'
                    : 'Suspended members cannot sign in or receive new loans until reactivated.'}
                </li>
              </ul>

              <div>
                <label
                  htmlFor="suspend-member-reason"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
                >
                  {isSuspended ? 'Reason for reactivating' : 'Reason for suspending'}{' '}
                  <span className="text-rose-500">*</span>
                </label>
                <textarea
                  id="suspend-member-reason"
                  rows={2}
                  value={reason}
                  placeholder={`At least ${minLength} characters.`}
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
                    : `${reason.trim().length}/${minLength} characters minimum`}
                </p>
              </div>

              {!isSuspended && (
                <div>
                  <label
                    htmlFor="suspend-member-confirm-input"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
                  >
                    Type <span className="font-mono font-bold">{SUSPEND_CONFIRMATION_WORD}</span> to confirm{' '}
                    <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="suspend-member-confirm-input"
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    value={confirmation}
                    onChange={(e) => setConfirmation(e.target.value)}
                    placeholder={SUSPEND_CONFIRMATION_WORD}
                    className="w-full px-3 py-2 text-sm font-mono uppercase rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition-colors"
                  />
                </div>
              )}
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
                variant={isSuspended ? 'primary' : 'danger'}
                icon={isSuspended ? <UserCheck className="w-4 h-4" /> : <UserX className="w-4 h-4" />}
                disabled={!canSubmit}
                isLoading={isSubmitting}
                data-testid="submit-suspend-member"
              >
                {isSuspended ? 'Reactivate member' : 'Suspend member'}
              </Button>
            )}
          </div>
        </form>
      )}
    </Modal>
  );
};

export default SuspendMemberModal;
