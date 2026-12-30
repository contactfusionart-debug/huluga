import { describe, it, expect } from 'vitest';
import {
  calculateDividendSummary as computeDividends,
  type CalculateDividendInput,
} from './dividendEngine';
import type { UserProfile, FundEntry, Loan, AppSettings } from '../types';

// These cases all describe the 2026 cycle (December 16, 2025 to December 15, 2026).
const calculateDividendSummary = (input: CalculateDividendInput) =>
  computeDividends({ cycleYear: 2026, asOf: '2026-12-31', ...input });

describe('dividendEngine - 1-Year Cycle Dividend & Fee Distribution', () => {
  const members: UserProfile[] = [
    {
      id: 'user-1',
      username: 'maria',
      fullName: 'Maria Santos',
      role: 'treasurer',
      joinedDate: '2026-01-01',
      status: 'active',
    },
    {
      id: 'user-2',
      username: 'juan',
      fullName: 'Juan Dela Cruz',
      role: 'member',
      joinedDate: '2026-01-05',
      status: 'active',
    },
  ];

  const fundEntries: FundEntry[] = [
    {
      id: 'f-1',
      type: 'contribution',
      amount: 6000,
      sharesCount: 3,
      direction: 'inflow',
      memberId: 'user-1',
      memberName: 'Maria Santos',
      recordedBy: 'user-1',
      description: '3 shares',
      date: '2026-01-01',
    },
    {
      id: 'f-2',
      type: 'contribution',
      amount: 2000,
      sharesCount: 1,
      direction: 'inflow',
      memberId: 'user-2',
      memberName: 'Juan Dela Cruz',
      recordedBy: 'user-1',
      description: '1 share',
      date: '2026-01-05',
    },
  ];

  const loans: Loan[] = [
    {
      id: 'loan-1',
      borrowerId: 'user-2',
      borrowerName: 'Juan Dela Cruz',
      principalAmount: 10000,
      monthlyInterestRate: 5.0,
      startDate: '2026-01-15',
      status: 'active',
      principalPaid: 0,
      interestPaid: 2000,
    },
  ];

  it('distributes net interest revenue proportionally by share count after deducting treasurer handling fee', () => {
    const settings: AppSettings = {
      organizationName: 'Huluga',
      currencySymbol: '₱',
      defaultMonthlyInterestRate: 5.0,
      shareValue: 2000,
      cycleYear: 2026,
      treasurerFeePercent: 10, // 10% of 2000 = 200
      customDividendFees: [],
    };

    const summary = calculateDividendSummary({ members, fundEntries, loans, settings });

    expect(summary.grossInterestRevenue).toBe(2000);
    expect(summary.treasurerFeeAmount).toBe(200);
    expect(summary.totalFees).toBe(200);
    expect(summary.netDistributableRevenue).toBe(1800);
    expect(summary.totalShares).toBe(4); // 3 + 1
    expect(summary.dividendPerShare).toBe(450); // 1800 / 4

    const maria = summary.memberRows.find((r) => r.memberId === 'user-1')!;
    const juan = summary.memberRows.find((r) => r.memberId === 'user-2')!;

    expect(maria.shares).toBe(3);
    expect(maria.ownershipPercent).toBe(75);
    expect(maria.dividendEarned).toBe(1350); // 3 * 450
    expect(maria.totalYearEndReturn).toBe(7350); // 6000 + 1350

    expect(juan.shares).toBe(1);
    expect(juan.ownershipPercent).toBe(25);
    expect(juan.dividendEarned).toBe(450); // 1 * 450
    expect(juan.totalYearEndReturn).toBe(2450); // 2000 + 450
  });

  it('deducts custom fixed and percentage fees before dividing among shareholders', () => {
    const settings: AppSettings = {
      organizationName: 'Huluga',
      currencySymbol: '₱',
      defaultMonthlyInterestRate: 5.0,
      shareValue: 2000,
      cycleYear: 2026,
      treasurerFeePercent: 10, // 200
      customDividendFees: [
        { id: 'fee-1', name: 'Bank Transfer & GCash Fees', type: 'fixed', value: 150 },
        { id: 'fee-2', name: 'Year-End Assembly Reserve', type: 'percent', value: 5 }, // 5% of 2000 = 100
      ],
    };

    const summary = calculateDividendSummary({ members, fundEntries, loans, settings });

    expect(summary.treasurerFeeAmount).toBe(200);
    expect(summary.customFeesBreakdown).toHaveLength(2);
    expect(summary.customFeesBreakdown[0].calculatedAmount).toBe(150);
    expect(summary.customFeesBreakdown[1].calculatedAmount).toBe(100);
    expect(summary.totalFees).toBe(450); // 200 + 150 + 100
    expect(summary.netDistributableRevenue).toBe(1550); // 2000 - 450
    expect(summary.dividendPerShare).toBe(387.5); // 1550 / 4
  });

  it('clamps net distributable revenue at 0 if fees exceed gross interest revenue', () => {
    const settings: AppSettings = {
      organizationName: 'Huluga',
      currencySymbol: '₱',
      defaultMonthlyInterestRate: 5.0,
      shareValue: 2000,
      cycleYear: 2026,
      treasurerFeePercent: 10,
      customDividendFees: [{ id: 'fee-1', name: 'Large Expense', type: 'fixed', value: 5000 }],
    };

    const summary = calculateDividendSummary({ members, fundEntries, loans, settings });

    expect(summary.netDistributableRevenue).toBe(0);
    expect(summary.dividendPerShare).toBe(0);
    expect(summary.memberRows[0].dividendEarned).toBe(0);
  });

  it('handles zero shares safely without division by zero', () => {
    const settings: AppSettings = {
      organizationName: 'Huluga',
      currencySymbol: '₱',
      defaultMonthlyInterestRate: 5.0,
      shareValue: 2000,
      cycleYear: 2026,
      treasurerFeePercent: 10,
      customDividendFees: [],
    };

    const summary = calculateDividendSummary({
      members,
      fundEntries: [],
      loans,
      settings,
    });

    expect(summary.totalShares).toBe(0);
    expect(summary.dividendPerShare).toBe(0);
  });

  it('tracks unpaid loan debt per member for year-end deduction', () => {
    const settings: AppSettings = {
      organizationName: 'Huluga',
      currencySymbol: '₱',
      defaultMonthlyInterestRate: 5.0,
      shareValue: 2000,
      cycleYear: 2026,
      treasurerFeePercent: 10,
      customDividendFees: [],
    };

    const summary = calculateDividendSummary({ members, fundEntries, loans, settings });
    const juan = summary.memberRows.find((r) => r.memberId === 'user-2')!;
    const maria = summary.memberRows.find((r) => r.memberId === 'user-1')!;

    // loan-1 belongs to user-2 (Juan) and is active; Maria has no active loans
    expect(juan.unpaidDebtBalance).toBeGreaterThan(0);
    expect(maria.unpaidDebtBalance).toBe(0);
  });

  it('subtracts already-applied year-end debt deduction offsets from co-maker dividend and borrower return', () => {
    const settings: AppSettings = {
      organizationName: 'Huluga',
      currencySymbol: '₱',
      defaultMonthlyInterestRate: 5.0,
      shareValue: 2000,
      cycleYear: 2026,
      treasurerFeePercent: 10,
      customDividendFees: [],
    };

    const entriesWithDeduction: FundEntry[] = [
      ...fundEntries,
      {
        id: 'f-ded-1',
        type: 'adjustment',
        amount: 500,
        direction: 'outflow',
        memberId: 'user-1',
        memberName: 'Maria Santos',
        recordedBy: 'user-1',
        description: 'Co-maker profit share offset',
        date: '2026-12-31',
        referenceNo: 'DIV-DED-2026-COMAKER',
      },
      {
        id: 'f-ded-2',
        type: 'adjustment',
        amount: 450,
        direction: 'outflow',
        memberId: 'user-2',
        memberName: 'Juan Dela Cruz',
        recordedBy: 'user-1',
        description: 'Borrower year-end share offset',
        date: '2026-12-31',
        referenceNo: 'DIV-DED-2026-BORROWER',
      },
    ];

    const summary = calculateDividendSummary({
      members,
      fundEntries: entriesWithDeduction,
      loans,
      settings,
    });

    const maria = summary.memberRows.find((r) => r.memberId === 'user-1')!;
    const juan = summary.memberRows.find((r) => r.memberId === 'user-2')!;

    // Maria's dividend was 1350; after 500 COMAKER offset, remaining dividend is 850
    expect(maria.dividendEarned).toBe(850);
    expect(maria.totalYearEndReturn).toBe(6850); // 6000 + 850

    // Juan's totalYearEndReturn was 2450; after 450 BORROWER offset, remaining is 2000
    expect(juan.totalYearEndReturn).toBe(2000);
  });

  it('includes committed share advance and monthly interest deposits in gross interest revenue', () => {
    const settings: AppSettings = {
      organizationName: 'Huluga',
      currencySymbol: '₱',
      defaultMonthlyInterestRate: 10.0,
      shareValue: 5000,
      cycleYear: 2026,
      treasurerFeePercent: 10,
      customDividendFees: [],
    };

    const entriesWithShareInterest: FundEntry[] = [
      ...fundEntries,
      {
        id: 'f-share-int-1',
        type: 'deposit',
        amount: 2000,
        direction: 'inflow',
        memberId: 'user-2',
        memberName: 'Juan Dela Cruz',
        recordedBy: 'user-1',
        description: 'Monthly share interest (4 committed shares)',
        date: '2026-12-15',
      },
    ];

    const summary = calculateDividendSummary({
      members,
      fundEntries: entriesWithShareInterest,
      loans: [], // Zero loan interest, ₱2,000 committed share interest
      settings,
    });

    expect(summary.loanInterestRevenue).toBe(0);
    expect(summary.shareInterestRevenue).toBe(2000);
    expect(summary.grossInterestRevenue).toBe(2000);
    expect(summary.treasurerFeeAmount).toBe(200);
    expect(summary.netDistributableRevenue).toBe(1800);
    expect(summary.dividendPerShare).toBe(450); // 1800 / 4 paid shares
  });

  it('reads cooperative-wide loan interest from the fund ledger when the loans list is member-scoped', () => {
    const settings: AppSettings = {
      organizationName: 'Huluga',
      currencySymbol: '₱',
      defaultMonthlyInterestRate: 10.0,
      shareValue: 2000,
      cycleYear: 2026,
      treasurerFeePercent: 10,
      customDividendFees: [],
    };

    const ledgerEntries: FundEntry[] = [
      ...fundEntries,
      {
        id: 'f-repay-1',
        type: 'loan_repayment',
        amount: 2000,
        direction: 'inflow',
        memberId: 'user-2',
        memberName: 'Juan Dela Cruz',
        recordedBy: 'user-1',
        description: 'Loan repayment: Juan Dela Cruz (Principal: ₱0.00, Interest: ₱2,000.00)',
        date: '2026-11-15',
      },
      {
        id: 'f-repay-2',
        type: 'loan_repayment',
        amount: 11000,
        direction: 'inflow',
        memberId: 'user-1',
        memberName: 'Maria Santos',
        recordedBy: 'user-1',
        description: 'Loan repayment from Maria Santos (Principal ₱10,000 + Interest ₱1,000)',
        date: '2026-11-10',
      },
    ];

    // Member-scoped view: only Juan's loan (₱2,000 interest) is visible, but the ledger
    // shows ₱3,000 of cooperative loan interest, which must be used instead.
    const memberScopedLoans = loans;

    const summary = calculateDividendSummary({
      members,
      fundEntries: ledgerEntries,
      loans: memberScopedLoans,
      settings,
    });

    expect(summary.loanInterestRevenue).toBe(3000);
    expect(summary.grossInterestRevenue).toBe(3000);
    expect(summary.netDistributableRevenue).toBe(2700); // 3000 - 10% fee
    expect(summary.dividendPerShare).toBe(675); // 2700 / 4 shares
  });
});

describe('dividendEngine - allocation integrity', () => {
  const settings: AppSettings = {
    organizationName: 'Huluga',
    currencySymbol: '₱',
    defaultMonthlyInterestRate: 10,
    shareValue: 5000,
    cycleYear: 2026,
    treasurerFeePercent: 0,
    customDividendFees: [],
  };

  function memberAt(id: string, name: string, shares: number): { member: UserProfile; entry: FundEntry } {
    const member: UserProfile = {
      id,
      username: id,
      fullName: name,
      role: 'member',
      joinedDate: '2026-01-01',
      status: 'active',
    };
    const entry: FundEntry = {
      id: `contrib-${id}`,
      type: 'contribution',
      amount: shares * 5000,
      sharesCount: shares,
      direction: 'inflow',
      memberId: id,
      memberName: name,
      recordedBy: 'treasurer',
      description: `${shares} shares`,
      date: '2026-01-01',
    };
    return { member, entry };
  }

  it('member dividends add back to the distributable amount when it does not divide evenly', () => {
    // ₱1,000 net across 3 equal shares = 333.333... each: old per-row rounding lost a centavo.
    const built = [
      memberAt('a', 'Ana Reyes', 1),
      memberAt('b', 'Ben Cruz', 1),
      memberAt('c', 'Cara Lim', 1),
    ];

    const summary = calculateDividendSummary({
      members: built.map((b) => b.member),
      fundEntries: [
        ...built.map((b) => b.entry),
        {
          id: 'repay-1',
          type: 'loan_repayment',
          amount: 1000,
          direction: 'inflow',
          recordedBy: 'treasurer',
          description: 'Loan repayment: Ana Reyes (Principal: ₱0, Interest: ₱1,000)',
          date: '2026-11-01',
        },
      ],
      loans: [],
      settings,
    });

    const allocated = summary.memberRows.reduce((sum, row) => sum + row.dividendEarned, 0);
    expect(summary.netDistributableRevenue).toBe(1000);
    expect(Math.round(allocated * 100)).toBe(100000);
    expect(summary.memberRows.map((r) => r.dividendEarned).sort()).toEqual([333.33, 333.33, 333.34]);
  });

  it('matches the live cooperative numbers (₱4,500 over 20 shares)', () => {
    const built = [
      memberAt('juan', 'Juan Dela Cruz', 6),
      memberAt('marco', 'Marco Diaz', 4),
      memberAt('ana', 'Ana Reyes', 4),
      memberAt('liza', 'Liza Tan', 4),
      memberAt('carlo', 'Carlo Uy', 1),
      memberAt('rosa', 'Rosa Lim', 1),
    ];

    const summary = calculateDividendSummary({
      members: built.map((b) => b.member),
      fundEntries: [
        ...built.map((b) => b.entry),
        {
          id: 'repay-1',
          type: 'loan_repayment',
          amount: 5000,
          direction: 'inflow',
          recordedBy: 'treasurer',
          description: 'Loan repayment: Juan Dela Cruz (Principal: ₱0, Interest: ₱5,000)',
          date: '2026-11-01',
        },
      ],
      loans: [],
      settings: { ...settings, treasurerFeePercent: 10 },
    });

    expect(summary.netDistributableRevenue).toBe(4500);
    expect(summary.dividendPerShare).toBe(225);
    expect(summary.memberRows.find((r) => r.memberId === 'juan')?.dividendEarned).toBe(1350);
    expect(summary.memberRows.reduce((sum, r) => sum + r.dividendEarned, 0)).toBe(4500);
  });

  it('prefers the structured interest_portion column over parsing the description', () => {
    const built = [memberAt('a', 'Ana Reyes', 1)];

    const summary = calculateDividendSummary({
      members: built.map((b) => b.member),
      fundEntries: [
        built[0].entry,
        {
          id: 'repay-1',
          type: 'loan_repayment',
          amount: 1200,
          direction: 'inflow',
          recordedBy: 'treasurer',
          // Description deliberately mentions a different interest figure (e.g. a typo
          // by the treasurer); the stored split must win.
          description: 'Loan repayment (Interest: ₱999)',
          date: '2026-11-01',
          principalPortion: 1000,
          interestPortion: 200,
        },
      ],
      loans: [],
      settings,
    });

    expect(summary.loanInterestRevenue).toBe(200);
    expect(summary.grossInterestRevenue).toBe(200);
    expect(summary.netDistributableRevenue).toBe(200);
  });

  it('excludes non-member borrowers from dividend payouts while distributing their loan interest to members', () => {
    const built = [memberAt('a', 'Ana Reyes', 2)];
    const nonMember: UserProfile = {
      id: 'ext-1',
      username: 'ext_roberto',
      fullName: 'Roberto Villanueva',
      role: 'member',
      joinedDate: '2026-06-01',
      status: 'active',
      isNonMember: true,
    };

    const summary = calculateDividendSummary({
      members: [...built.map((b) => b.member), nonMember],
      fundEntries: [
        built[0].entry,
        {
          id: 'repay-nm-1',
          type: 'loan_repayment',
          amount: 1000,
          direction: 'inflow',
          memberId: 'ext-1',
          memberName: 'Roberto Villanueva',
          recordedBy: 'treasurer',
          description: 'Non-member loan interest repayment',
          date: '2026-10-15',
          principalPortion: 0,
          interestPortion: 1000,
        },
      ],
      loans: [],
      settings: { ...settings, treasurerFeePercent: 0 },
    });

    expect(summary.memberRows.some((r) => r.memberId === 'ext-1')).toBe(false);
    expect(summary.memberRows).toHaveLength(1);
    expect(summary.grossInterestRevenue).toBe(1000);
    expect(summary.memberRows[0].memberId).toBe('a');
    expect(summary.memberRows[0].dividendEarned).toBe(1000);
  });
});