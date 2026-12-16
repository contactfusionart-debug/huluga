import { describe, it, expect } from 'vitest';
import { getCashAfterRestore, getRestoreBlockReason, getVoidBlockReason } from './fundEntryGuards';
import {
  canEditLoanTerms,
  getLatestActivePayment,
  getLoanPaymentVoidBlockReason,
  getLoanVoidBlockReason,
  matchRepaymentLedgerRow,
} from './loanGuards';
import { getReactivateBlockReason, getSuspendBlockReason } from './memberGuards';
import {
  getShareRequestCashImpact,
  getShareRequestEditBlockReason,
  getShareRequestVoidBlockReason,
  isShareVoidConfirmationValid,
  validateShareEditReason,
  validateShareVoidReason,
} from './shareRequestGuards';
import type { FundEntry, Loan, LoanPayment, ShareRequest, UserProfile } from '../types';

const member: UserProfile = {
  id: 'user-2',
  username: 'juan',
  fullName: 'Juan Dela Cruz',
  role: 'member',
  joinedDate: '2026-01-05',
  status: 'active',
  committedShares: 2,
};

const entry = (overrides: Partial<FundEntry> = {}): FundEntry => ({
  id: 'entry-1',
  type: 'loan_repayment',
  amount: 500,
  direction: 'inflow',
  memberId: 'user-2',
  recordedBy: 'Treasurer',
  description: 'Payment',
  date: '2026-02-01',
  ...overrides,
});

const loan = (overrides: Partial<Loan> = {}): Loan => ({
  id: 'loan-1',
  borrowerId: 'user-2',
  borrowerName: 'Juan Dela Cruz',
  principalAmount: 5000,
  monthlyInterestRate: 10,
  startDate: '2026-01-01',
  status: 'active',
  principalPaid: 0,
  interestPaid: 0,
  ...overrides,
});

const payment = (overrides: Partial<LoanPayment> = {}): LoanPayment => ({
  id: 'pay-aaaa',
  loanId: 'loan-1',
  borrowerId: 'user-2',
  recordedBy: 'user-1',
  amount: 500,
  interestPortion: 500,
  principalPortion: 0,
  paymentDate: '2026-02-01',
  ...overrides,
});

const request = (overrides: Partial<ShareRequest> = {}): ShareRequest => ({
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

describe('restore safeguards', () => {
  const voided = entry({ type: 'expense', direction: 'outflow', voided: true });

  it('restores only voided rows that stand on their own', () => {
    expect(getRestoreBlockReason(voided)).toBeNull();
    expect(getRestoreBlockReason({ ...voided, voided: false })).toMatch(/not voided/i);
    expect(getRestoreBlockReason({ ...voided, type: 'loan_repayment' })).toMatch(/loan payment/i);
    expect(getRestoreBlockReason({ ...voided, type: 'loan_disbursement' })).not.toBeNull();
    expect(getRestoreBlockReason(voided, [request({ voided: true })])).toMatch(/share request/i);
  });

  it('previews the cash after a restore', () => {
    expect(getCashAfterRestore(voided, [entry({ amount: 2000 })])).toBe(1500);
  });

  it('frees a ledger row once its share request is voided', () => {
    const row = entry({ type: 'contribution' });
    expect(getVoidBlockReason(row, [request()])).toMatch(/Share request history/);
    expect(getVoidBlockReason(row, [request({ voided: true })])).toBeNull();
  });
});

describe('loan safeguards', () => {
  it('locks terms and voiding once a repayment exists', () => {
    expect(canEditLoanTerms(loan())).toBe(true);
    expect(canEditLoanTerms(loan({ interestPaid: 1 }))).toBe(false);
    expect(getLoanVoidBlockReason(loan())).toBeNull();
    expect(getLoanVoidBlockReason(loan({ principalPaid: 1 }))).toMatch(/repayments/i);
    expect(getLoanVoidBlockReason(loan({ voided: true }))).toMatch(/already voided/i);
  });

  it('only lets the payment entered last be undone, even when it is backdated', () => {
    const first = payment({ id: 'pay-1', paymentDate: '2026-03-01', recordedAt: '2026-03-01T01:00:00Z' });
    const backdated = payment({ id: 'pay-2', paymentDate: '2026-02-15', recordedAt: '2026-03-02T01:00:00Z' });
    expect(getLatestActivePayment([backdated, first])?.id).toBe('pay-2');
    expect(getLoanPaymentVoidBlockReason(first, [first, backdated], loan())).toMatch(/newest payment first/i);
    expect(getLoanPaymentVoidBlockReason(backdated, [first, backdated], loan())).toBeNull();
    expect(
      getLoanPaymentVoidBlockReason(first, [first, { ...backdated, voided: true }], loan())
    ).toBeNull();
    expect(getLoanPaymentVoidBlockReason(first, [first], loan({ voided: true }))).toMatch(/locked/i);
  });

  it('refuses to guess between identical ledger rows', () => {
    const twins = [entry({ id: 'a' }), entry({ id: 'b' })];
    expect(matchRepaymentLedgerRow(twins, payment(), loan()).problem).toMatch(/PAY-AAAA/);
    expect(
      matchRepaymentLedgerRow([twins[0], { ...twins[1], referenceNo: 'PAY-AAAA' }], payment(), loan())
        .entry?.id
    ).toBe('b');
    expect(matchRepaymentLedgerRow([twins[0], { ...twins[1], voided: true }], payment(), loan()).entry?.id).toBe('a');
    expect(matchRepaymentLedgerRow([entry({ memberId: 'user-9' })], payment(), loan())).toEqual({
      entry: undefined,
    });
  });
});

describe('share request safeguards', () => {
  it('requires reasons and the typed word', () => {
    expect(validateShareEditReason('abc')).toMatch(/at least/i);
    expect(validateShareEditReason('typo fix')).toBeNull();
    expect(validateShareVoidReason('too short')).toMatch(/at least/i);
    expect(validateShareVoidReason('recorded twice')).toBeNull();
    expect(isShareVoidConfirmationValid(' void ')).toBe(true);
    expect(isShareVoidConfirmationValid('yes')).toBe(false);
  });

  it('voids only requests that can be fully unwound', () => {
    expect(getShareRequestVoidBlockReason(request(), member)).toBeNull();
    expect(getShareRequestVoidBlockReason(request({ status: 'pending', fundEntryId: undefined }))).toBeNull();
    expect(getShareRequestVoidBlockReason(request({ voided: true }))).toMatch(/already voided/i);
    expect(getShareRequestVoidBlockReason(request({ status: 'rejected' }))).toMatch(/nothing to void/i);
    expect(getShareRequestVoidBlockReason(request({ fundEntryId: undefined }))).toMatch(/no linked ledger row/i);
    const committed = request({ requestType: 'committed' });
    expect(getShareRequestVoidBlockReason(committed, member)).toBeNull();
    expect(getShareRequestVoidBlockReason(committed, { ...member, committedShares: 1 })).toMatch(/settled/i);
  });

  it('locks voided requests and reports cash only for approved ones', () => {
    expect(getShareRequestEditBlockReason(request())).toBeNull();
    expect(getShareRequestEditBlockReason(request({ voided: true }))).not.toBeNull();
    expect(getShareRequestCashImpact(request())).toBe(4000);
    expect(getShareRequestCashImpact(request({ status: 'pending' }))).toBe(0);
  });
});

describe('member suspension safeguards', () => {
  const clean = { ...member, committedShares: 0 };
  const context = { currentUserId: 'user-1', loans: [], applications: [], shareRequests: [] };

  it('blocks suspending anyone with open obligations', () => {
    expect(getSuspendBlockReason(clean, context)).toBeNull();
    expect(getSuspendBlockReason(clean, { ...context, currentUserId: 'user-2' })).toMatch(/your own/i);
    expect(getSuspendBlockReason({ ...clean, role: 'treasurer' }, context)).toMatch(/treasurer/i);
    expect(getSuspendBlockReason(member, context)).toMatch(/committed share/i);
    expect(getSuspendBlockReason(clean, { ...context, loans: [loan()] })).toMatch(/active loan/i);
    expect(getSuspendBlockReason(clean, { ...context, loans: [loan({ voided: true })] })).toBeNull();
  });

  it('reactivates only suspended members', () => {
    expect(getReactivateBlockReason(clean)).toMatch(/already active/i);
    expect(getReactivateBlockReason({ ...clean, status: 'suspended' })).toBeNull();
  });
});
