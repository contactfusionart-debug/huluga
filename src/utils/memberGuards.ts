import type { Loan, LoanApplication, ShareRequest, UserProfile } from '../types';
import { calculateLoanSummary } from '../services/interestEngine';

export const MIN_MEMBER_EDIT_REASON_LENGTH = 5;
export const MIN_SUSPEND_REASON_LENGTH = 10;
export const MIN_REACTIVATE_REASON_LENGTH = 5;
export const SUSPEND_CONFIRMATION_WORD = 'SUSPEND';

export function validateMemberEditReason(reason: string): string | null {
  const trimmed = reason.trim();
  if (!trimmed) return 'An edit reason is required.';
  if (trimmed.length < MIN_MEMBER_EDIT_REASON_LENGTH) {
    return `Edit reason must be at least ${MIN_MEMBER_EDIT_REASON_LENGTH} characters.`;
  }
  return null;
}

export function validateSuspendReason(reason: string): string | null {
  const trimmed = reason.trim();
  if (!trimmed) return 'A suspension reason is required.';
  if (trimmed.length < MIN_SUSPEND_REASON_LENGTH) {
    return `Suspension reason must be at least ${MIN_SUSPEND_REASON_LENGTH} characters.`;
  }
  return null;
}

export function validateReactivateReason(reason: string): string | null {
  const trimmed = reason.trim();
  if (!trimmed) return 'A reactivation reason is required.';
  if (trimmed.length < MIN_REACTIVATE_REASON_LENGTH) {
    return `Reactivation reason must be at least ${MIN_REACTIVATE_REASON_LENGTH} characters.`;
  }
  return null;
}

export function isSuspendConfirmationValid(input: string): boolean {
  return input.trim().toUpperCase() === SUSPEND_CONFIRMATION_WORD;
}

function matchesMemberNameOrId(
  recordId: string | undefined,
  recordName: string | undefined,
  member: UserProfile
): boolean {
  if (recordId && recordId === member.id) return true;
  if (recordName && member.fullName) {
    return recordName.trim().toLowerCase() === member.fullName.trim().toLowerCase();
  }
  return false;
}

/**
 * Returns why a member may NOT be suspended (soft-deleted), or null when safe.
 */
export function getSuspendBlockReason(
  member: UserProfile,
  context: {
    currentUserId?: string;
    loans: Loan[];
    applications: LoanApplication[];
    shareRequests?: ShareRequest[];
  }
): string | null {
  if (member.status === 'suspended') {
    return 'This member is already suspended.';
  }

  if (context.currentUserId && member.id === context.currentUserId) {
    return 'You cannot suspend your own account.';
  }

  if (member.role === 'treasurer') {
    return 'Cannot suspend the active treasurer. Transfer stewardship to another member first.';
  }

  const activeLoans = context.loans.filter((loan) => {
    if (loan.voided) return false;
    if (!matchesMemberNameOrId(loan.borrowerId, loan.borrowerName, member)) return false;
    const summary = calculateLoanSummary(loan);
    return loan.status !== 'paid' && !summary.isFullyPaid;
  });
  if (activeLoans.length > 0) {
    return `${member.fullName} still has ${activeLoans.length} active loan${activeLoans.length === 1 ? '' : 's'}. Settle or void the loan first.`;
  }

  const activeCoMakerLoans = context.loans.filter(
    (loan) => !loan.voided && loan.status !== 'paid' && loan.coMakerId === member.id
  );
  const pendingCoMakerApps = context.applications.filter(
    (app) => app.status === 'pending' && app.coMakerId === member.id
  );
  if (activeCoMakerLoans.length > 0 || pendingCoMakerApps.length > 0) {
    return `${member.fullName} is still an active co-maker on another loan or pending application.`;
  }

  if ((member.committedShares ?? 0) > 0) {
    return `${member.fullName} still has ${member.committedShares} unpaid committed share(s). Settle them first.`;
  }

  const pendingShareRequests = (context.shareRequests ?? []).filter(
    (req) =>
      req.status === 'pending' &&
      matchesMemberNameOrId(req.memberId, req.memberName, member)
  );
  if (pendingShareRequests.length > 0) {
    return `${member.fullName} has ${pendingShareRequests.length} pending share request(s). Approve or reject them first.`;
  }

  const pendingApps = context.applications.filter(
    (app) =>
      (app.status === 'pending' || app.status === 'approved') &&
      matchesMemberNameOrId(app.borrowerId, app.borrowerName, member)
  );
  if (pendingApps.length > 0) {
    return `${member.fullName} has an open loan application (${pendingApps[0].status}). Resolve it first.`;
  }

  return null;
}

export function getReactivateBlockReason(member: UserProfile): string | null {
  if (member.status !== 'suspended') {
    return 'This member is already active.';
  }
  return null;
}
