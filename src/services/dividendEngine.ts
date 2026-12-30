import type {
  UserProfile,
  FundEntry,
  Loan,
  AppSettings,
  DividendSummary,
  MemberDividendRow,
} from '../types';
import { DEFAULT_SHARE_VALUE, calculateShares } from '../utils/formatters';
import { allocateProportionally, roundMoney, sumMoney } from '../utils/money';
import {
  dividendDeductionReference,
  dividendPayoutReference,
  getCycleMonths,
  getCycleYearForDate,
  getDividendCycle,
  getRevenueCycleYear,
  toDateKey,
} from '../utils/dividendCycle';
import { calculateLoanSummary } from './interestEngine';
import {
  calculateShareInterest,
  entryBelongsToMember,
  isShareInterestEntry,
  isShareSettlementEntry,
} from './shareInterestEngine';

function roundCents(val: number): number {
  return roundMoney(val);
}

export interface CalculateDividendInput {
  members: UserProfile[];
  fundEntries: FundEntry[];
  loans: Loan[];
  settings: AppSettings;
  /** Cycle to compute; defaults to the cycle running on `asOf`. */
  cycleYear?: number;
  asOf?: Date | string;
}

/**
 * Matches the interest portion written into a loan repayment ledger description, e.g.
 * "Loan repayment: Juan Dela Cruz (Principal: ₱10,000, Interest: ₱1,000)".
 * Ledger entries are readable by every authenticated member, while the loans table is
 * row-scoped to the borrower/co-maker, so the ledger is the cooperative-wide source.
 */
const LOAN_INTEREST_RE = /interest\s*[:=]?\s*[₱P]?\s*([\d,]+(?:\.\d{1,2})?)/i;

function getLedgerLoanInterest(fundEntries: FundEntry[]): number {
  return sumMoney(
    fundEntries
      .filter((e) => e.type === 'loan_repayment' && e.direction === 'inflow')
      .map((e) => {
        // Preferred: the interest split recorded as a real column.
        if (typeof e.interestPortion === 'number' && Number.isFinite(e.interestPortion)) {
          return e.interestPortion;
        }
        // Legacy rows only carried the split inside the description text.
        const match = (e.description || '').match(LOAN_INTEREST_RE);
        if (!match) return 0;
        const parsed = Number(match[1].replace(/,/g, ''));
        return Number.isFinite(parsed) ? parsed : 0;
      })
  );
}

/**
 * Adds anyone who holds shares in the ledger but is missing from the member list, so the
 * share total (and every member's percentage) is the same no matter who is looking.
 */
function withLedgerOnlyHolders(members: UserProfile[], fundEntries: FundEntry[]): UserProfile[] {
  const extra = new Map<string, UserProfile>();
  for (const e of fundEntries) {
    if (!e.memberId || !e.memberName || extra.has(e.memberId)) continue;
    if (e.type !== 'contribution' && !isShareInterestEntry(e)) continue;
    if (members.some((m) => entryBelongsToMember(e, m))) continue;
    if ([...extra.values()].some((m) => entryBelongsToMember(e, m))) continue;
    extra.set(e.memberId, {
      id: e.memberId,
      username: '',
      fullName: e.memberName,
      role: 'member',
      joinedDate: toDateKey(e.date),
      status: 'active',
    });
  }
  return extra.size > 0 ? [...members, ...extra.values()] : members;
}

/**
 * Computes the dividend for one cycle (December 16 to December 15):
 * 1. Total interest = loan interest + committed-share interest received in the cycle
 * 2. Less the treasurer fee (%) and any other fees (fixed or %)
 * 3. Split by points. Every share can earn 1 point a month from the month it starts: a
 *    paid share always does; a committed share earns 1 when that month's interest was
 *    paid on time, 0.5 when paid late and 0 while unpaid
 * 4. Less the member's own unpaid loan = the amount to hand out on December 15
 */
export function calculateDividendSummary({
  members,
  fundEntries: allEntries,
  loans,
  settings,
  cycleYear: requestedYear,
  asOf = new Date(),
}: CalculateDividendInput): DividendSummary {
  const fundEntries = allEntries.filter((e) => !e.voided);
  const cycleYear = requestedYear ?? getCycleYearForDate(asOf);
  const cycle = getDividendCycle(cycleYear);
  const today = toDateKey(asOf);
  // A finished cycle is judged as of December 15 so later activity cannot change it.
  const measuredOn = today < cycle.endDate ? today : cycle.endDate;

  const shareValue = settings.shareValue || DEFAULT_SHARE_VALUE;
  const monthlyRate = settings.defaultMonthlyInterestRate ?? 10;
  const treasurerFeePercent = settings.treasurerFeePercent ?? 10;
  const customFees = settings.customDividendFees ?? [];

  // --- 1. Interest received in this cycle ---------------------------------
  const cycleEntries = fundEntries.filter((e) => getRevenueCycleYear(e) === cycleYear);

  // The ledger is readable by every member while the loans table is limited to the
  // borrower, so the ledger is the source. The loan totals are only used when the ledger
  // has no interest breakdown at all (records from before the split was stored).
  const loanInterestRevenue =
    getLedgerLoanInterest(fundEntries) > 0
      ? getLedgerLoanInterest(cycleEntries)
      : sumMoney(
          loans
            .filter((l) => getCycleYearForDate(l.lastPaymentDate || l.startDate) === cycleYear)
            .map((l) => l.interestPaid || 0)
        );
  const shareInterestRevenue = sumMoney(
    cycleEntries.filter(isShareInterestEntry).map((e) => e.amount || 0)
  );
  const grossInterestRevenue = roundCents(loanInterestRevenue + shareInterestRevenue);

  // --- 2. Fees --------------------------------------------------------------
  const treasurerFeeAmount = roundCents(
    grossInterestRevenue * (Math.max(0, treasurerFeePercent) / 100)
  );
  const customFeesBreakdown = customFees.map((fee) => ({
    ...fee,
    calculatedAmount:
      fee.type === 'percent'
        ? roundCents(grossInterestRevenue * (Math.max(0, fee.value) / 100))
        : roundCents(Math.max(0, fee.value)),
  }));
  const totalFees = sumMoney([
    treasurerFeeAmount,
    ...customFeesBreakdown.map((f) => f.calculatedAmount),
  ]);
  const netDistributableRevenue = roundCents(Math.max(0, grossInterestRevenue - totalFees));

  // --- 3. Shares and points --------------------------------------------------
  const months = getCycleMonths(cycleYear).filter((m) => m.start <= measuredOn);
  const isFinal = today >= cycle.endDate;
  const shareholderMembers = members.filter((m) => !m.isNonMember);
  const memberStats = withLedgerOnlyHolders(shareholderMembers, fundEntries).map((member) => {
    const memberContribs = fundEntries.filter(
      (e) =>
        e.type === 'contribution' &&
        toDateKey(e.date) <= cycle.endDate &&
        entryBelongsToMember(e, member)
    );
    const capitalContributed = sumMoney(memberContribs.map((e) => e.amount || 0));
    const paidShares = roundCents(
      memberContribs.reduce(
        (sum, e) => sum + (e.sharesCount ?? calculateShares(e.amount || 0, shareValue)),
        0
      )
    );

    // The profile only holds today's commitment, so for a past cycle add back whatever
    // was settled after it ended.
    const settledLater = fundEntries.filter(
      (e) =>
        isShareSettlementEntry(e) &&
        toDateKey(e.date) > measuredOn &&
        entryBelongsToMember(e, member)
    );
    const committed = calculateShareInterest({
      member: {
        ...member,
        committedShares:
          (member.committedShares || 0) +
          settledLater.reduce(
            (sum, e) => sum + (e.sharesCount ?? calculateShares(e.amount || 0, shareValue)),
            0
          ),
        committedCapital:
          (member.committedCapital || (member.committedShares || 0) * shareValue) +
          sumMoney(settledLater.map((e) => e.amount || 0)),
      },
      fundEntries,
      monthlyRate,
      shareValue,
      asOf: measuredOn,
    });
    const committedShares = committed.activeShares;
    const committedPoints = committed.pointsFor(months, isFinal);
    const paidPoints = memberContribs.reduce((sum, e) => {
      const held = months.filter((m) => toDateKey(e.date) <= m.end).length;
      return sum + held * (e.sharesCount ?? calculateShares(e.amount || 0, shareValue));
    }, 0);

    return {
      member,
      capitalContributed,
      paidShares,
      committedShares,
      points: roundCents(paidPoints + committedPoints.earned),
      lostPoints: committedPoints.lost,
      shareInterestOverdue: committed.overdue,
      shares: roundCents(paidShares + committedShares),
    };
  });

  const totalShares = roundCents(memberStats.reduce((sum, m) => sum + m.shares, 0));
  const totalPoints = roundCents(memberStats.reduce((sum, m) => sum + m.points, 0));
  const lostPoints = roundCents(memberStats.reduce((sum, m) => sum + m.lostPoints, 0));
  const monthsCounted = months.length;
  // What one share earns when it was held, and paid on time, in every month so far.
  const dividendPerShare =
    totalPoints > 0 ? roundCents((netDistributableRevenue * monthsCounted) / totalPoints) : 0;

  // Largest-remainder split, so the member rows always add back to the exact net revenue.
  const dividendAllocations = allocateProportionally(
    netDistributableRevenue,
    memberStats.map((m) => m.points)
  );

  // --- 4. Loan deductions and payouts ----------------------------------------
  const deductionPrefix = dividendDeductionReference(cycleYear);
  const payoutPrefix = dividendPayoutReference(cycleYear);

  const memberRows: MemberDividendRow[] = memberStats.map((stats, index) => {
    const { member, capitalContributed, shares } = stats;
    const adjustments = fundEntries.filter(
      (e) =>
        e.type === 'adjustment' && e.direction === 'outflow' && entryBelongsToMember(e, member)
    );
    const deductions = adjustments.filter((e) => e.referenceNo?.startsWith(deductionPrefix));
    const sumOf = (entries: FundEntry[]) => sumMoney(entries.map((e) => e.amount || 0));

    const coMakerDeducted = sumOf(deductions.filter((e) => e.referenceNo?.endsWith('-COMAKER')));
    const borrowerDeducted = sumOf(deductions.filter((e) => !e.referenceNo?.endsWith('-COMAKER')));
    const paidOut = sumOf(adjustments.filter((e) => e.referenceNo?.startsWith(payoutPrefix)));

    const dividendEarned = roundCents(
      Math.max(0, (dividendAllocations[index] ?? 0) - coMakerDeducted)
    );
    const totalYearEndReturn = roundCents(
      Math.max(0, capitalContributed + dividendEarned - borrowerDeducted)
    );

    const unpaidDebtBalance = sumMoney(
      loans
        .filter(
          (l) =>
            l.status !== 'paid' &&
            entryBelongsToMember({ memberId: l.borrowerId, memberName: l.borrowerName }, member)
        )
        .map((l) => {
          const summary = calculateLoanSummary(l);
          return summary.remainingPrincipal + summary.unpaidInterest;
        })
    );

    // What is already deducted uses up the dividend first; what is left of the dividend
    // still has to cover the loan balance before anything is handed out.
    const loanAlreadyDeducted = Math.min(dividendEarned, borrowerDeducted);
    const beforeLoan = roundCents(dividendEarned - loanAlreadyDeducted);
    const loanToDeduct = Math.min(roundCents(Math.max(0, beforeLoan - paidOut)), unpaidDebtBalance);
    const netPayout = roundCents(Math.max(0, beforeLoan - loanToDeduct));

    return {
      memberId: member.id,
      memberName: member.fullName,
      username: member.username,
      capitalContributed,
      shares,
      paidShares: stats.paidShares,
      committedShares: stats.committedShares,
      points: stats.points,
      lostPoints: stats.lostPoints,
      dividendPercent: totalPoints > 0 ? roundCents((stats.points / totalPoints) * 100) : 0,
      shareInterestOverdue: stats.shareInterestOverdue,
      ownershipPercent: totalShares > 0 ? roundCents((shares / totalShares) * 100) : 0,
      dividendEarned,
      totalYearEndReturn,
      unpaidDebtBalance,
      loanDeduction: roundCents(loanAlreadyDeducted + loanToDeduct),
      loanToDeduct,
      netPayout,
      paidOut,
      remainingPayout: roundCents(Math.max(0, netPayout - paidOut)),
    };
  });

  return {
    cycleYear,
    cycleStart: cycle.startDate,
    cycleEnd: cycle.endDate,
    isPayoutOpen: today >= cycle.endDate,
    loanInterestRevenue,
    shareInterestRevenue,
    grossInterestRevenue,
    treasurerFeePercent,
    treasurerFeeAmount,
    customFeesBreakdown,
    totalFees,
    netDistributableRevenue,
    totalShares,
    totalPoints,
    lostPoints,
    monthsCounted,
    dividendPerShare,
    memberRows,
  };
}
