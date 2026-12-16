import type { FundEntry, ShareRequest } from '../types';

/** A correction must always explain itself, but briefly. */
export const MIN_EDIT_REASON_LENGTH = 5;
/** Deleting money from the books needs a fuller explanation. */
export const MIN_VOID_REASON_LENGTH = 10;
/** Typed confirmation word for the void (delete) action. */
export const VOID_CONFIRMATION_WORD = 'VOID';

export function validateEditReason(reason: string): string | null {
  const trimmed = reason.trim();
  if (!trimmed) return 'An edit reason is required.';
  if (trimmed.length < MIN_EDIT_REASON_LENGTH) {
    return `Edit reason must be at least ${MIN_EDIT_REASON_LENGTH} characters.`;
  }
  return null;
}

export function validateVoidReason(reason: string): string | null {
  const trimmed = reason.trim();
  if (!trimmed) return 'A void reason is required.';
  if (trimmed.length < MIN_VOID_REASON_LENGTH) {
    return `Void reason must be at least ${MIN_VOID_REASON_LENGTH} characters.`;
  }
  return null;
}

export function isVoidConfirmationValid(input: string): boolean {
  return input.trim().toUpperCase() === VOID_CONFIRMATION_WORD;
}

/**
 * Returns why an entry may NOT be voided, or null when it is safe to void.
 *
 * Loan rows mirror a live loan record and approved share requests own their
 * contribution row; voiding either from the ledger alone would desync the
 * books. Those must be corrected in their own workflow first.
 */
export function getVoidBlockReason(
  entry: FundEntry,
  shareRequests: ShareRequest[] = []
): string | null {
  if (entry.voided) {
    return 'This entry is already voided.';
  }

  if (entry.type === 'loan_disbursement') {
    return 'This row records a loan disbursement. Voiding it would leave the loan active with no cash out — reverse the loan from the Loans workspace instead.';
  }

  if (entry.type === 'loan_repayment') {
    return 'This row is tied to a recorded loan payment. Voiding it would desync the loan balance — correct the payment from the loan record instead.';
  }

  const linkedRequest = shareRequests.find(
    (request) =>
      request.fundEntryId === entry.id &&
      (request.status === 'approved' || request.status === 'pending')
  );
  if (linkedRequest) {
    return `This row backs ${linkedRequest.memberName}'s ${linkedRequest.status} share request. Settle or cancel that request first.`;
  }

  return null;
}

/** Cash effect of the entry today (inflow adds, outflow subtracts). */
export function getEntryCashImpact(entry: FundEntry): number {
  return entry.direction === 'inflow' ? entry.amount : -entry.amount;
}

/**
 * Cash on hand if this entry were voided. Voiding an inflow removes cash,
 * voiding an outflow returns cash.
 */
export function getCashAfterVoid(entry: FundEntry, activeEntries: FundEntry[]): number {
  const cash = activeEntries.reduce((sum, item) => sum + getEntryCashImpact(item), 0);
  return Math.round((cash - getEntryCashImpact(entry)) * 100) / 100;
}
