import type { FundEntry, FundEntryAuditEvent, ShareRequest } from '../types';

/** A correction must always explain itself, but briefly. */
export const MIN_EDIT_REASON_LENGTH = 5;
/** Deleting money from the books needs a fuller explanation. */
export const MIN_VOID_REASON_LENGTH = 10;
/** Typed confirmation word for the void (delete) action. */
export const VOID_CONFIRMATION_WORD = 'VOID';
/** Bringing a voided row back is a correction too, so it explains itself. */
export const MIN_RESTORE_REASON_LENGTH = 5;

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

export function validateRestoreReason(reason: string): string | null {
  const trimmed = reason.trim();
  if (!trimmed) return 'A restore reason is required.';
  if (trimmed.length < MIN_RESTORE_REASON_LENGTH) {
    return `Restore reason must be at least ${MIN_RESTORE_REASON_LENGTH} characters.`;
  }
  return null;
}

/**
 * Returns why a row may NOT be restored, or null when it can come back.
 *
 * Only a voided row can be restored. Loan rows and share request rows are voided
 * together with their own record, so bringing back the ledger half alone would
 * desync the books.
 */
export function getRestoreBlockReason(
  entry: FundEntry,
  voidedShareRequests: ShareRequest[] = []
): string | null {
  if (!entry.voided) {
    return 'This entry is not voided, so there is nothing to restore.';
  }
  if (entry.type === 'loan_disbursement') {
    return 'This row was voided together with its loan. Restoring it alone would take cash out with no loan behind it. Record the loan again instead.';
  }
  if (entry.type === 'loan_repayment') {
    return 'This row was voided together with its loan payment. Restoring it alone would add cash the loan does not show. Record the payment again instead.';
  }
  const linkedRequest = voidedShareRequests.find(
    (request) => request.voided && request.fundEntryId === entry.id
  );
  if (linkedRequest) {
    return `This row was voided together with ${linkedRequest.memberName}'s share request. Record the shares again instead.`;
  }
  return null;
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
    return 'This row records a loan disbursement. Voiding it would leave the loan active with no cash out — void the loan from the Loans page instead.';
  }

  if (entry.type === 'loan_repayment') {
    return 'This row is tied to a recorded loan payment. Voiding it would desync the loan balance — void the payment from the payment ledger of that loan instead.';
  }

  const linkedRequest = shareRequests.find(
    (request) =>
      !request.voided &&
      request.fundEntryId === entry.id &&
      (request.status === 'approved' || request.status === 'pending')
  );
  if (linkedRequest) {
    return `This row backs ${linkedRequest.memberName}'s ${linkedRequest.status} share request. Void the request from Share request history instead.`;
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

/** Cash on hand if this voided row were restored to the books. */
export function getCashAfterRestore(entry: FundEntry, activeEntries: FundEntry[]): number {
  const cash = activeEntries.reduce((sum, item) => sum + getEntryCashImpact(item), 0);
  return Math.round((cash + getEntryCashImpact(entry)) * 100) / 100;
}

/**
 * Normalizes the append-only audit trail for a ledger row, seeding legacy
 * edit/void metadata if the row was modified before `auditTrail` existed.
 */
export function getEntryAuditTrail(entry: FundEntry): FundEntryAuditEvent[] {
  if (Array.isArray(entry.auditTrail) && entry.auditTrail.length > 0) {
    return entry.auditTrail;
  }
  const seeded: FundEntryAuditEvent[] = [];
  if (entry.editedAt && entry.editReason) {
    seeded.push({
      action: 'edit',
      at: entry.editedAt,
      by: entry.editedBy || 'Treasurer',
      reason: entry.editReason,
    });
  }
  if (entry.voidedAt && entry.voidReason) {
    seeded.push({
      action: 'void',
      at: entry.voidedAt,
      by: entry.voidedBy || 'Treasurer',
      reason: entry.voidReason,
    });
  }
  seeded.sort((a, b) => a.at.localeCompare(b.at));
  return seeded;
}

/** Appends a new audit event without mutating prior history. */
export function appendFundEntryAuditEvent(
  entry: FundEntry,
  event: FundEntryAuditEvent
): FundEntryAuditEvent[] {
  return [...getEntryAuditTrail(entry), event];
}
