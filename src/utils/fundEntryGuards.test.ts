import { describe, it, expect } from 'vitest';
import {
  MIN_EDIT_REASON_LENGTH,
  MIN_VOID_REASON_LENGTH,
  getCashAfterVoid,
  getEntryCashImpact,
  getVoidBlockReason,
  isVoidConfirmationValid,
  validateEditReason,
  validateVoidReason,
} from './fundEntryGuards';
import type { FundEntry, ShareRequest } from '../types';

const entry = (overrides: Partial<FundEntry> = {}): FundEntry => ({
  id: 'entry-1',
  type: 'expense',
  amount: 1000,
  direction: 'outflow',
  recordedBy: 'Treasurer',
  description: 'Printing',
  date: '2026-01-10',
  ...overrides,
});

const shareRequest = (overrides: Partial<ShareRequest> = {}): ShareRequest => ({
  id: 'req-1',
  memberId: 'user-2',
  memberName: 'Juan Dela Cruz',
  sharesCount: 2,
  perShareValue: 2000,
  amount: 4000,
  requestType: 'paid',
  status: 'approved',
  requestedDate: '2026-01-05',
  fundEntryId: 'entry-1',
  ...overrides,
});

describe('fund entry edit safeguards', () => {
  it('requires a meaningful edit reason', () => {
    expect(validateEditReason('')).toMatch(/required/i);
    expect(validateEditReason('   ')).toMatch(/required/i);
    expect(validateEditReason('x'.repeat(MIN_EDIT_REASON_LENGTH - 1))).toMatch(/at least/i);
    expect(validateEditReason('x'.repeat(MIN_EDIT_REASON_LENGTH))).toBeNull();
  });
});

describe('fund entry void safeguards', () => {
  it('requires a fuller reason before deleting money from the books', () => {
    expect(validateVoidReason('')).toMatch(/required/i);
    expect(validateVoidReason('typo')).toMatch(/at least/i);
    expect(validateVoidReason('x'.repeat(MIN_VOID_REASON_LENGTH))).toBeNull();
  });

  it('only accepts the typed confirmation word, case-insensitively', () => {
    expect(isVoidConfirmationValid('')).toBe(false);
    expect(isVoidConfirmationValid('voided')).toBe(false);
    expect(isVoidConfirmationValid('VOID')).toBe(true);
    expect(isVoidConfirmationValid('  void ')).toBe(true);
  });

  it('blocks voiding loan rows because the loan record would desync', () => {
    expect(getVoidBlockReason(entry({ type: 'loan_disbursement' }))).toMatch(/loan/i);
    expect(getVoidBlockReason(entry({ type: 'loan_repayment' }))).toMatch(/loan payment/i);
  });

  it('blocks voiding a row that backs an approved or pending share request', () => {
    expect(getVoidBlockReason(entry(), [shareRequest()])).toMatch(/share request/i);
    expect(
      getVoidBlockReason(entry(), [shareRequest({ status: 'pending' })])
    ).toMatch(/pending share request/i);
  });

  it('allows voiding unlinked expenses, deposits and contributions', () => {
    expect(getVoidBlockReason(entry(), [])).toBeNull();
    expect(getVoidBlockReason(entry({ type: 'deposit', direction: 'inflow' }), [])).toBeNull();
    expect(getVoidBlockReason(entry({ type: 'contribution', direction: 'inflow' }), [])).toBeNull();
    // Rejected/cancelled requests no longer own the row.
    expect(
      getVoidBlockReason(entry(), [shareRequest({ status: 'rejected' })])
    ).toBeNull();
  });

  it('rejects a row that is already voided', () => {
    expect(getVoidBlockReason(entry({ voided: true }))).toMatch(/already voided/i);
  });

  it('never edits the direction sign of the cash impact', () => {
    expect(getEntryCashImpact(entry({ direction: 'inflow', amount: 4000 }))).toBe(4000);
    expect(getEntryCashImpact(entry({ direction: 'outflow', amount: 4000 }))).toBe(-4000);
  });

  it('previews cash on hand after voiding an inflow and an outflow', () => {
    const active = [
      entry({ id: 'a', direction: 'inflow', amount: 10000 }),
      entry({ id: 'b', direction: 'outflow', amount: 3000 }),
    ];
    // 10,000 - 3,000 = 7,000
    expect(getCashAfterVoid(active[0], active)).toBe(-3000);
    expect(getCashAfterVoid(active[1], active)).toBe(10000);
  });
});
