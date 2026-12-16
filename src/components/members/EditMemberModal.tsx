import React, { useEffect, useState } from 'react';
import { Lock, Pencil } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import {
  MIN_MEMBER_EDIT_REASON_LENGTH,
  validateMemberEditReason,
} from '../../utils/memberGuards';
import type { UserProfile } from '../../types';
import { cn } from '../../utils/cn';

export interface EditMemberModalProps {
  member: UserProfile | null;
  onClose: () => void;
}

const inputClass =
  'w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-colors';

export const EditMemberModal: React.FC<EditMemberModalProps> = ({
  member,
  onClose,
}) => {
  const { updateMemberProfile } = useData();
  const { showToast } = useToast();

  const [fullName, setFullName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [address, setAddress] = useState('');
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!member) return;
    setFullName(member.fullName || '');
    setPhoneNumber(member.phoneNumber || '');
    setAddress(member.address || '');
    setReason('');
    setErrors({});
    setIsSubmitting(false);
  }, [member]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!updateMemberProfile || !member || isSubmitting) return;

    const nextErrors: Record<string, string> = {};
    if (!fullName.trim()) {
      nextErrors.fullName = 'Full name is required.';
    }
    const reasonError = validateMemberEditReason(reason);
    if (reasonError) {
      nextErrors.reason = reasonError;
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const parts = fullName.trim().split(/\s+/);
    const firstName = parts[0] || '';
    const lastName = parts.length > 1 ? parts.slice(1).join(' ') : '';

    setIsSubmitting(true);
    try {
      await updateMemberProfile(member.id, {
        fullName: fullName.trim(),
        firstName: firstName || undefined,
        lastName: lastName || undefined,
        phoneNumber: phoneNumber.trim() || undefined,
        address: address.trim() || undefined,
        reason,
      });
      showToast(`Updated profile for ${fullName.trim()}.`, 'success');
      onClose();
    } catch (err: any) {
      const message = err?.message || 'Failed to update member profile.';
      setErrors({ submit: message });
      showToast(message, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(member)}
      onClose={onClose}
      title="Edit member profile"
      description="Update contact details or display name. Username, role and balances stay locked."
      size="md"
    >
      {member && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className="space-y-4"
          data-testid="edit-member-form"
        >
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/40 p-3 space-y-1 text-xs">
            <div className="flex items-center gap-1.5 text-zinc-500 dark:text-zinc-400">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              Locked identity fields
            </div>
            <div className="flex items-center justify-between font-mono text-zinc-700 dark:text-zinc-300">
              <span>@{member.username}</span>
              <span>ID: {member.id}</span>
            </div>
          </div>

          <div>
            <label
              htmlFor="edit-member-fullname"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
            >
              Full Name <span className="text-rose-500">*</span>
            </label>
            <input
              id="edit-member-fullname"
              type="text"
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                setErrors((prev) => ({ ...prev, fullName: '', submit: '' }));
              }}
              className={cn(inputClass, errors.fullName && 'border-rose-300 dark:border-rose-700')}
            />
            {errors.fullName && (
              <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">{errors.fullName}</p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="edit-member-phone"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
              >
                Phone Number
              </label>
              <input
                id="edit-member-phone"
                type="text"
                value={phoneNumber}
                placeholder="+63 917 000 0000"
                onChange={(e) => setPhoneNumber(e.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label
                htmlFor="edit-member-address"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
              >
                Address
              </label>
              <input
                id="edit-member-address"
                type="text"
                value={address}
                placeholder="Barangay / City"
                onChange={(e) => setAddress(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="edit-member-reason"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5"
            >
              Reason for update <span className="text-rose-500">*</span>
            </label>
            <input
              id="edit-member-reason"
              type="text"
              value={reason}
              placeholder={`e.g. Updated mobile number (min ${MIN_MEMBER_EDIT_REASON_LENGTH} chars)`}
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
              data-testid="submit-edit-member"
            >
              Save changes
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
};

export default EditMemberModal;
