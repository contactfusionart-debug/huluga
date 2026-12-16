import { describe, it, expect } from 'vitest';
import { calculateDividendSummary } from './dividendEngine';
import { addMonthsToDate, calculateShareInterest, isShareInterestEntry } from './shareInterestEngine';
import { getCycleYearForDate, getDividendCycle, getRevenueCycleYear } from '../utils/dividendCycle';
import type { AppSettings, FundEntry, Loan, UserProfile } from '../types';

const settings: AppSettings = {
  organizationName: 'Huluga',
  currencySymbol: '₱',
  defaultMonthlyInterestRate: 10,
  shareValue: 5000,
  treasurerFeePercent: 10,
  customDividendFees: [],
};

let n = 0;
function row(partial: Partial<FundEntry>): FundEntry {
  return {
    id: `e-${++n}`,
    type: 'deposit',
    amount: 0,
    direction: 'inflow',
    memberId: 'jona',
    memberName: 'Jona',
    recordedBy: 't',
    description: '',
    date: '2027-01-10',
    ...partial,
  };
}
const person = (id: string, fullName: string, committedShares = 0): UserProfile => ({
  id,
  username: id,
  fullName,
  role: 'member',
  joinedDate: '2027-01-10',
  status: 'active',
  committedShares,
  committedCapital: committedShares * 5000,
});
const advance = (date = '2027-01-10', shares = 4) =>
  row({
    amount: shares * 500,
    sharesCount: shares,
    category: 'share_interest_advance',
    description: `Advance interest for committed shares (${shares} shares @ 10%)`,
    date,
  });
const monthly = (date: string, amount = 2000) =>
  row({ amount, category: 'share_interest_monthly', description: 'Monthly share interest', date });
const settle = (date: string, shares: number) =>
  row({
    type: 'contribution',
    amount: shares * 5000,
    sharesCount: shares,
    category: 'share_settlement',
    description: 'Committed share capital settled',
    date,
  });
const jona = person('jona', 'Jona', 4);
const interest = (fundEntries: FundEntry[], asOf: string, member = jona) =>
  calculateShareInterest({ member, fundEntries, monthlyRate: 10, shareValue: 5000, asOf });

describe('dividend cycle', () => {
  it('runs from December 16 to December 15', () => {
    expect(getDividendCycle(2027)).toEqual({ year: 2027, startDate: '2026-12-16', endDate: '2027-12-15' });
    expect(getCycleYearForDate('2026-12-15')).toBe(2026);
    expect(getCycleYearForDate('2026-12-16')).toBe(2027);
    expect(getCycleYearForDate('2027-01-01')).toBe(2027);
  });

  it('moves interest settled during a payout into the next cycle', () => {
    expect(getRevenueCycleYear({ date: '2027-12-15', referenceNo: 'DIV-DED-2027-abc' })).toBe(2028);
    expect(getRevenueCycleYear({ date: '2027-12-15' })).toBe(2027);
  });
});

describe('monthly interest on committed shares', () => {
  it('charges 10% every month after the advance month', () => {
    const start = interest([advance()], '2027-01-20');
    expect(start).toMatchObject({ owed: 0, status: 'paid', nextDueDate: '2027-02-10', nextDueAmount: 2000 });

    // Due on the day itself, but not yet missed.
    expect(interest([advance()], '2027-02-10')).toMatchObject({ owed: 2000, overdue: 0, status: 'due', isUpToDate: true });

    expect(interest([advance()], '2027-04-11')).toMatchObject({
      owed: 6000,
      monthsBehind: 3,
      oldestUnpaidDate: '2027-02-10',
      status: 'overdue',
      isUpToDate: false,
    });
  });

  it('clears the oldest month first and carries payments made ahead', () => {
    expect(interest([advance(), monthly('2027-03-20', 3000)], '2027-03-20')).toMatchObject({
      owed: 1000,
      oldestUnpaidDate: '2027-03-10',
    });
    expect(interest([advance(), monthly('2027-02-01', 6000)], '2027-02-15')).toMatchObject({
      owed: 0,
      nextDueDate: '2027-05-10',
    });
  });

  it('drops the monthly interest as the capital is paid and stops at zero', () => {
    const half = { ...jona, committedShares: 2, committedCapital: 10000 };
    expect(interest([advance(), settle('2027-01-25', 2)], '2027-02-10', half)).toMatchObject({
      activeShares: 2,
      owed: 1000,
    });
    const none = { ...jona, committedShares: 0, committedCapital: 0 };
    expect(interest([advance(), settle('2027-01-25', 4)], '2027-06-10', none)).toMatchObject({
      activeShares: 0,
      owed: 0,
      nextDueDate: null,
      status: 'none',
    });
  });

  it('still remembers months missed before the capital was paid', () => {
    const none = { ...jona, committedShares: 0, committedCapital: 0 };
    expect(interest([advance(), settle('2027-03-15', 4)], '2027-06-10', none).owed).toBe(4000);
  });

  it('keeps separate due dates for separate commitments', () => {
    const six = { ...jona, committedShares: 6, committedCapital: 30000 };
    const account = interest([advance(), advance('2027-01-20', 2)], '2027-02-15', six);
    expect(account).toMatchObject({ owed: 2000, nextDueDate: '2027-02-20', nextDueAmount: 1000 });
  });

  it('handles month ends', () => {
    expect(addMonthsToDate('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonthsToDate('2027-01-31', 2)).toBe('2027-03-31');
    expect(addMonthsToDate('2027-11-30', 3)).toBe('2028-02-29');
  });

  it('counts interest by category even when the treasurer typed a custom note', () => {
    expect(isShareInterestEntry(row({ category: 'share_interest_advance', description: 'GCash 123' }))).toBe(true);
    expect(isShareInterestEntry(row({ category: 'other', description: 'share interest' }))).toBe(false);
    expect(isShareInterestEntry(row({ description: 'Monthly share interest' }))).toBe(true);
  });
});

describe('December 15 dividend with committed shares', () => {
  // Ana has 6 paid shares; Jona has 4 committed shares.
  const ana = person('ana', 'Ana');
  const anaShares = row({
    type: 'contribution',
    amount: 30000,
    sharesCount: 6,
    memberId: 'ana',
    memberName: 'Ana',
    description: '6 shares',
  });
  const loanInterest = (amount: number, date = '2027-06-01') =>
    row({
      type: 'loan_repayment',
      memberId: 'ana',
      memberName: 'Ana',
      amount,
      interestPortion: amount,
      principalPortion: 0,
      date,
    });
  // February to December: 11 months after the advance month.
  const allMonths = Array.from({ length: 11 }, (_, i) => monthly(addMonthsToDate('2027-01-10', i + 1)));
  const compute = (fundEntries: FundEntry[], loans: Loan[] = [], cycleYear = 2027, asOf = '2027-12-15') =>
    calculateDividendSummary({ members: [ana, jona], fundEntries, loans, settings, cycleYear, asOf });
  const of = (s: ReturnType<typeof compute>, id: string) => s.memberRows.find((r) => r.memberId === id)!;
  const loanOf = (principalAmount: number): Loan => ({
    id: 'l1',
    borrowerId: 'jona',
    borrowerName: 'Jona',
    principalAmount,
    monthlyInterestRate: 0,
    startDate: '2027-11-20',
    status: 'active',
    principalPaid: 0,
    interestPaid: 0,
  });

  it('shares total interest less fees by share percentage, committed shares included', () => {
    const s = compute([anaShares, advance(), ...allMonths, loanInterest(6000)]);
    expect(s.grossInterestRevenue).toBe(30000); // 24,000 share interest + 6,000 loan interest
    expect(s.treasurerFeeAmount).toBe(3000);
    expect(s.totalShares).toBe(10);
    expect(of(s, 'ana')).toMatchObject({ ownershipPercent: 60, dividendEarned: 16200, netPayout: 16200 });
    expect(of(s, 'jona')).toMatchObject({
      ownershipPercent: 40,
      committedShares: 4,
      dividendEarned: 10800,
      netPayout: 10800,
    });
  });

  it('matches the approved example: cash, always on time, and irregular', () => {
    const ben = person('ben', 'Ben', 4);
    const cora = person('cora', 'Cora', 4);
    const as = (m: UserProfile, e: FundEntry): FundEntry => ({ ...e, memberId: m.id, memberName: m.fullName });
    const due = (k: number) => addMonthsToDate('2027-01-10', k);
    const s = calculateDividendSummary({
      members: [ana, ben, cora],
      fundEntries: [
        { ...anaShares, amount: 20000, sharesCount: 4 },
        as(ben, advance()),
        ...allMonths.map((e) => as(ben, e)),
        // Cora: 6 on time (advance + 5), 2 paid late together, 4 never paid.
        as(cora, advance()),
        ...[1, 2, 3, 4, 5].map((k) => as(cora, monthly(due(k)))),
        as(cora, monthly('2027-08-25', 4000)),
      ],
      loans: [],
      settings,
      cycleYear: 2027,
      asOf: '2027-12-15',
    });
    expect(s.netDistributableRevenue).toBe(36000);
    expect([of(s, 'ana'), of(s, 'ben'), of(s, 'cora')].map((r) => r.points)).toEqual([48, 48, 28]);
    expect(of(s, 'cora')).toMatchObject({ lostPoints: 20, dividendEarned: 8129.03 });
    expect(Math.abs(of(s, 'ana').dividendEarned - 13935.48)).toBeLessThan(0.015);
    expect(Math.abs(of(s, 'ben').dividendEarned - 13935.48)).toBeLessThan(0.015);
    const total = s.memberRows.reduce((sum, r) => sum + r.dividendEarned, 0);
    expect(Math.round(total * 100)).toBe(3600000);
  });

  const points = (entries: FundEntry[], asOf = '2027-12-15') => of(compute(entries, [], 2027, asOf), 'jona').points;

  it('accepts payment up to 7 days late, then counts half', () => {
    const rest = allMonths.slice(1);
    expect(points([advance(), monthly('2027-02-17'), ...rest])).toBe(48);
    expect(points([advance(), monthly('2027-02-18'), ...rest])).toBe(46);
    expect(points([advance(), ...rest])).toBe(44);
  });

  it('does not make later on-time months late because one month was missed', () => {
    expect(points([advance(), ...allMonths.slice(1)])).toBe(44);
    expect(points([advance(), ...allMonths.slice(1), monthly('2027-12-12')])).toBe(46);
  });

  it('does not give full points for skipping the year and paying it all in December', () => {
    // Advance, then Feb-Nov late and only the December month on time: 1 + 10 x 0.5 + 1.
    expect(points([advance(), monthly('2027-12-10', 22000)])).toBe(28);
  });

  it('counts payments made ahead as on time and part payments in part', () => {
    expect(points([advance(), monthly('2027-01-20', 22000)])).toBe(48);
    expect(points([advance(), monthly('2027-02-10', 1000), ...allMonths.slice(1)])).toBe(46);
  });

  it('ignores payments made after December 15 for that year', () => {
    expect(points([advance(), monthly('2027-12-16', 22000)], '2028-01-05')).toBe(4);
  });

  it('counts late joiners only from the month they start, cash or committed', () => {
    const cash = { ...anaShares, date: '2027-06-20', sharesCount: 4, amount: 20000 };
    const start = advance('2027-06-20');
    const paid = [1, 2, 3, 4, 5].map((k) => monthly(addMonthsToDate('2027-06-20', k)));
    const s = compute([cash, start, ...paid]);
    expect(of(s, 'ana').points).toBe(24);
    expect(of(s, 'jona').points).toBe(24);
  });

  it('never counts a share twice when it is paid up mid-month', () => {
    const s = calculateDividendSummary({
      members: [person('jona', 'Jona', 0)],
      fundEntries: [advance(), ...allMonths.slice(0, 4), settle('2027-05-25', 4)],
      loans: [],
      settings,
      cycleYear: 2027,
      asOf: '2027-12-15',
    });
    expect(of(s, 'jona')).toMatchObject({ points: 48, lostPoints: 0, shares: 4 });
  });

  it('does not mark a month as lost before its grace period ends', () => {
    expect(of(compute([advance()], [], 2027, '2027-02-17'), 'jona')).toMatchObject({ points: 12, lostPoints: 0 });
    expect(of(compute([advance()], [], 2027, '2027-02-18'), 'jona')).toMatchObject({ points: 8, lostPoints: 4 });
  });

  it('counts each year only once', () => {
    const entries = [anaShares, loanInterest(1000, '2027-12-15'), loanInterest(500, '2027-12-16')];
    expect(compute(entries).grossInterestRevenue).toBe(1000);
    expect(compute(entries, [], 2028, '2028-01-05').grossInterestRevenue).toBe(500);
  });

  it('does not change a finished cycle when shares are settled later', () => {
    const before = of(compute([anaShares, advance(), ...allMonths]), 'jona').dividendEarned;
    const later = calculateDividendSummary({
      members: [ana, person('jona', 'Jona', 0)],
      fundEntries: [anaShares, advance(), ...allMonths, settle('2028-01-05', 4)],
      loans: [],
      settings,
      cycleYear: 2027,
      asOf: '2028-02-01',
    });
    expect(of(later, 'jona').dividendEarned).toBe(before);
  });

  it('takes out the unpaid loan, then the payout, and never pays twice', () => {
    const base = [anaShares, advance(), ...allMonths, loanInterest(6000)];
    const small = of(compute(base, [loanOf(800)]), 'jona');
    expect(small).toMatchObject({ dividendEarned: 10800, loanDeduction: 800, loanToDeduct: 800, netPayout: 10000 });

    const large = of(compute(base, [loanOf(50000)]), 'jona');
    expect(large).toMatchObject({ loanDeduction: 10800, netPayout: 0, remainingPayout: 0 });

    const deducted = row({ type: 'adjustment', direction: 'outflow', amount: 800, date: '2027-12-15', referenceNo: 'DIV-DED-2027-x' });
    const paid = row({ type: 'adjustment', direction: 'outflow', amount: 10000, date: '2027-12-15', referenceNo: 'DIV-PAY-2027' });
    const done = of(compute([...base, deducted, paid], []), 'jona');
    expect(done).toMatchObject({ loanDeduction: 800, netPayout: 10000, paidOut: 10000, remainingPayout: 0 });
  });
});
