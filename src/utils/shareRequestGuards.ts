import type { ShareRequest, UserProfile } from '../types';

export const MIN_SHARE_EDIT_REASON_LENGTH = 5;
export const MIN_SHARE_VOID_REASON_LENGTH = 10;
export const SHARE_VOID_CONFIRMATION_WORD = 'VOID';

export function validateShareEditReason(reason: string): string | null {
  const trimmed = reason.trim();
  if (!trimmed) return 'An edit reason is required.';
  if (trimmed.length < MIN_SHARE_EDIT_REASON_LENGTH) {
    return `Edit reason must be at least ${MIN_SHARE_EDIT_REASON_LENGTH} characters.`;
  }
  return null;
}

export function validateShareVoidReason(reason: string): string | null {
  const trimmed = reason.trim();
  if (!trimmed) return 'A void reason is required.';
  if (trimmed.length < MIN_SHARE_VOID_REASON_LENGTH) {
    return `Void reason must be at least ${MIN_SHARE_VOID_REASON_LENGTH} characters.`;
  }
  return null;
}

export function isShareVoidConfirmationValid(input: string): boolean {
  return input.trim().toUpperCase() === SHARE_VOID_CONFIRMATION_WORD;
}

export function getShareRequestEditBlockReason(request: ShareRequest): string | null {
  return request.voided ? 'Voided share requests cannot be edited.' : null;
}

/**
 * Returns why a share request may NOT be voided, or null when it is safe.
 * `member` is the profile that holds the committed shares the request added.
 */
export function getShareRequestVoidBlockReason(
  request: ShareRequest,
  member?: UserProfile
): string | null {
  if (request.voided) {
    return 'This share request is already voided.';
  }
  if (request.status !== 'pending' && request.status !== 'approved') {
    return `This request was ${request.status}, so it never touched the books. There is nothing to void.`;
  }
  if (request.status === 'approved') {
    if (!request.fundEntryId) {
      return 'This approved request has no linked ledger row, so it cannot be voided safely.';
    }
    if (
      request.requestType === 'committed' &&
      (member?.committedShares ?? 0) + 0.001 < request.sharesCount
    ) {
      return `${request.memberName} already settled some of these committed shares, so the request can no longer be voided. Correct the settlement in the ledger first.`;
    }
  }
  return null;
}

/** Cash that leaves the books when the request is voided. Pending requests never posted any. */
export function getShareRequestCashImpact(request: ShareRequest): number {
  return request.status === 'approved' ? request.amount : 0;
}
