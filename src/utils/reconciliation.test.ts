import { describe, it, expect } from 'vitest';
import type { AppSettings, DividendSummary, FundEntry, Loan, UserProfile } from '../types';
import { reconcileBooks } from './reconciliation';

const settings: AppSettings = {
  organizationName: 'Huluga Community Fund',
  currencySymbol: '₱',
  defaultMonthlyInterestRate: 5,
  shareValue: 5000,
  cycleYear: 2026,
};

function entry(partial: Partial<FundEntry>): FundEntry {
  return {
    id: Math.random().toString(36).slice(2),
    type: 'contribution',
    amount: 5000,
    direction: 'inflow',
    recordedBy: 'treasurer',
    description: 'Share capital',
    date: '2026-01-15',
    ...partial,
  };
}

function loan(partial: Partial<Loan>): Loan {
  return {
    id: Math.random().toString(36).slice(2),
    borrowerId: 'm1',
    borrowerName: 'Juan Dela Cruz',
    principalAmount: 20000,
    monthlyInterestRate: 10,
    startDate: '2026-10-15',
    status: 'active',
    principalPaid: 0,
    interestPaid: 0,
    ...partial,
  };
}

function member(partial: Partial<UserProfile>): UserProfile {
  return {
    id: 'm1',
    username: 'juan',
    fullName: 'Juan Dela Cruz',
    role: 'member',
    joinedDate: '2026-01-15',
    status: 'active',
    ...partial,
  };
}

function dividend(partial: Partial<DividendSummary>): DividendSummary {
  return {
    cycleYear: 2026,
    cycleStart: '2025-12-16',
    cycleEnd: '2026-12-15',
    isPayoutOpen: false,
    loanInterestRevenue: 5000,
    shareInterestRevenue: 0,
    lostPoints: 0,
    grossInterestRevenue: 5000,
    treasurerFeePercent: 10,
    treasurerFeeAmount: 500,
    customFeesBreakdown: [],
    totalFees: 500,
    netDistributableRevenue: 4500,
    totalShares: 20,
    totalPoints: 240,
    monthsCounted: 12,
    dividendPerShare: 225,
    memberRows: [],
    ...partial,
  };
}

describe('reconcileBooks', () => {
  it('passes a healthy set of books and reports the totals', () => {
    const result = reconcileBooks({
      fundEntries: [
        entry({ amount: 30000, sharesCount: 6 }),
        entry({ amount: 20000, sharesCount: 4 }),
        entry({
          type: 'loan_disbursement',
          direction: 'outflow',
          amount: 30000,
          memberName: 'Juan Dela Cruz',
        }),
        entry({
          type: 'loan_repayment',
          amount: 2000,
          referenceNo: 'PAY-0001',
          interestPortion: 2000,
          principalPortion: 0,
        }),
      ],
      loans: [loan({ interestPaid: 2000 })],
      members: [member({ committedShares: 6, committedCapital: 30000 })],
      shareRequests: [],
      settings,
    });

    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.totals.cashOnHand).toBe(22000);
    expect(result.totals.paidShareCapital).toBe(50000);
    expect(result.totals.paidShares).toBe(10);
    expect(result.totals.loanInterestCollected).toBe(2000);
  });

  it('flags a negative cash position', () => {
    const result = reconcileBooks({
      fundEntries: [entry({ type: 'expense', direction: 'outflow', amount: 500, description: 'Printing' })],
      loans: [],
      members: [],
      settings,
    });

    expect(result.ok).toBe(false);
    expect(result.issues.map((i) => i.id)).toContain('cash-negative');
  });

  it('flags non-positive ledger amounts', () => {
    const result = reconcileBooks({
      fundEntries: [entry({ amount: -100 }), entry({ amount: 0 })],
      loans: [],
      members: [],
      settings,
    });

    expect(result.issues.map((i) => i.id)).toContain('ledger-invalid-amount');
  });

  it('flags the same reference number posted twice', () => {
    const result = reconcileBooks({
      fundEntries: [
        entry({ amount: 5000, referenceNo: 'PAY-9' }),
        entry({ amount: 5000, referenceNo: 'pay-9' }),
        entry({ amount: 5000, referenceNo: 'PAY-9', type: 'deposit' }),
      ],
      loans: [],
      members: [],
      settings,
    });

    const issue = result.issues.find((i) => i.id === 'ledger-duplicate-reference');
    expect(issue?.severity).toBe('warning');
    expect(result.ok).toBe(true);
  });

  it('flags a loan with more principal paid than borrowed', () => {
    const result = reconcileBooks({
      fundEntries: [entry({ amount: 5000 })],
      loans: [loan({ principalPaid: 21000 })],
      members: [],
      settings,
    });

    expect(result.issues.map((i) => i.id)).toContain('loan-overpaid-principal');
    expect(result.ok).toBe(false);
  });

  it('flags interest paid above interest accrued', () => {
    // 20,000 at 10%/mo started today: exactly one cycle accrued = 2,000.
    const today = new Date();
    const startDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-01`;
    const result = reconcileBooks({
      fundEntries: [entry({ amount: 5000 })],
      loans: [loan({ startDate, interestPaid: 9999 })],
      members: [],
      settings,
    });

    expect(result.issues.some((i) => i.id.startsWith('loan-overpaid-interest'))).toBe(true);
  });

  it('warns when a contribution does not match the share value', () => {
    const result = reconcileBooks({
      fundEntries: [entry({ amount: 6000, sharesCount: 1 })],
      loans: [],
      members: [],
      settings,
    });

    const issue = result.issues.find((i) => i.id === 'contribution-share-mismatch');
    expect(issue?.severity).toBe('warning');
  });

  it('warns when a member commitment is inconsistent', () => {
    const result = reconcileBooks({
      fundEntries: [entry({ amount: 5000 })],
      loans: [],
      members: [member({ committedShares: 4, committedCapital: 15000 })],
      settings,
    });

    expect(result.issues.map((i) => i.id)).toContain('member-commitment-mismatch');
  });

  it('accepts a committed share request whose amount is the advance interest', () => {
    const result = reconcileBooks({
      fundEntries: [entry({ amount: 5000 })],
      loans: [],
      members: [member({ committedShares: 4, committedCapital: 20000 })],
      shareRequests: [
        {
          id: 'sr-committed',
          memberId: 'm1',
          memberName: 'Juan Dela Cruz',
          sharesCount: 4,
          perShareValue: 5000,
          amount: 2000,
          requestType: 'committed',
          advanceInterestRate: 10,
          advanceInterestAmount: 2000,
          status: 'pending',
          requestedDate: '2026-12-15',
        },
      ],
      settings,
    });

    expect(result.issues.map((i) => i.id)).not.toContain('share-request-invalid');
    expect(result.ok).toBe(true);
  });

  it('warns when a committed request advance interest is miscalculated', () => {
    const result = reconcileBooks({
      fundEntries: [entry({ amount: 5000 })],
      loans: [],
      members: [member({ committedShares: 4, committedCapital: 20000 })],
      shareRequests: [
        {
          id: 'sr-committed-bad',
          memberId: 'm1',
          memberName: 'Juan Dela Cruz',
          sharesCount: 4,
          perShareValue: 5000,
          amount: 500,
          requestType: 'committed',
          advanceInterestRate: 10,
          advanceInterestAmount: 500,
          status: 'pending',
          requestedDate: '2026-12-15',
        },
      ],
      settings,
    });

    const issue = result.issues.find((i) => i.id === 'share-request-invalid');
    expect(issue?.severity).toBe('warning');
    expect(issue?.detail).toContain('advance');
  });

  it('warns when a paid share request does not match shares × price', () => {
    const result = reconcileBooks({
      fundEntries: [entry({ amount: 5000 })],
      loans: [],
      members: [],
      shareRequests: [
        {
          id: 'sr-paid',
          memberId: 'm1',
          memberName: 'Juan Dela Cruz',
          sharesCount: 2,
          perShareValue: 5000,
          amount: 4000,
          requestType: 'paid',
          status: 'pending',
          requestedDate: '2026-12-15',
        },
      ],
      settings,
    });

    expect(result.issues.map((i) => i.id)).toContain('share-request-invalid');
  });

  it('errors when member dividends do not add up to the distributable amount', () => {
    const row = (amount: number) => ({
      memberId: `m-${amount}`,
      memberName: 'Member',
      username: 'm',
      capitalContributed: 5000,
      shares: 1,
      ownershipPercent: 50,
      dividendEarned: amount,
      totalYearEndReturn: amount,
      paidShares: 1,
      committedShares: 0,
      points: 120,
      lostPoints: 0,
      dividendPercent: 50,
      shareInterestOverdue: 0,
      loanDeduction: 0,
      loanToDeduct: 0,
      netPayout: amount,
      paidOut: 0,
      remainingPayout: amount,
    });

    const result = reconcileBooks({
      fundEntries: [entry({ amount: 5000 })],
      loans: [],
      members: [],
      settings,
      dividendSummary: dividend({ memberRows: [row(2000), row(2400)] }),
    });

    expect(result.issues.map((i) => i.id)).toContain('dividend-allocation');
    expect(result.ok).toBe(false);
  });

  it('accepts dividends that add up exactly', () => {
    const row = (amount: number) => ({
      memberId: `m-${amount}`,
      memberName: 'Member',
      username: 'm',
      capitalContributed: 5000,
      shares: 1,
      ownershipPercent: 50,
      dividendEarned: amount,
      totalYearEndReturn: amount,
      paidShares: 1,
      committedShares: 0,
      points: 120,
      lostPoints: 0,
      dividendPercent: 50,
      shareInterestOverdue: 0,
      loanDeduction: 0,
      loanToDeduct: 0,
      netPayout: amount,
      paidOut: 0,
      remainingPayout: amount,
    });

    const result = reconcileBooks({
      fundEntries: [entry({ amount: 5000 })],
      loans: [],
      members: [],
      settings,
      dividendSummary: dividend({ memberRows: [row(2250), row(2250)] }),
    });

    expect(result.issues.map((i) => i.id)).not.toContain('dividend-allocation');
  });

  it('warns when a commitment on the profile does not match the ledger', () => {
    const advance = entry({ memberId: 'm1',
      type: 'deposit',
      amount: 2000,
      category: 'share_interest_advance',
      sharesCount: 4,
      description: 'Advance interest for committed shares (4 shares @ 10%)',
    });
    const run = (committedShares: number) =>
      reconcileBooks({
        fundEntries: [advance],
        loans: [],
        members: [member({ committedShares, committedCapital: committedShares * 5000 })],
        settings,
      }).issues.map((i) => i.id);

    expect(run(4)).not.toContain('commitment-ledger-gap');
    expect(run(2)).toContain('commitment-ledger-gap');
  });

  it('allows every member to share the same dividend payout reference', () => {
    const pay = (memberId: string) =>
      entry({ type: 'adjustment', direction: 'outflow', amount: 100, memberId, referenceNo: 'DIV-PAY-2026' });
    const result = reconcileBooks({
      fundEntries: [entry({ amount: 5000 }), pay('m1'), pay('m2')],
      loans: [],
      members: [],
      settings,
    });
    expect(result.issues.some((i) => /reference/i.test(i.title))).toBe(false);
  });
});
