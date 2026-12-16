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
import { calculateLoanSummary } from './interestEngine';

function roundCents(val: number): number {
  return roundMoney(val);
}

export interface CalculateDividendInput {
  members: UserProfile[];
  fundEntries: FundEntry[];
  loans: Loan[];
  settings: AppSettings;
}

const SHARE_INTEREST_RE = /(committed|share interest|advance interest)/i;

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
 * Computes the 1-year cycle year-end dividend distribution:
 * 1. Gross Interest Revenue = loan interest collected + committed share interest deposits
 * 2. Deduct Treasurer Handling Fee (%) and any custom fees (fixed or %)
 * 3. Net Distributable Revenue = max(0, Gross Interest - Total Fees)
 * 4. Divide Net Distributable Revenue by total paid-up community shares -> Dividend Per Share
 * 5. Allocate each member's dividend = memberShares * dividendPerShare
 */
export function calculateDividendSummary({
  members,
  fundEntries,
  loans,
  settings,
}: CalculateDividendInput): DividendSummary {
  const cycleYear = settings.cycleYear ?? new Date().getFullYear();
  const shareValue = settings.shareValue || DEFAULT_SHARE_VALUE;
  const treasurerFeePercent = settings.treasurerFeePercent ?? 10;
  const customFees = settings.customDividendFees ?? [];

  // Loan interest collected across the whole cooperative. The loans table is RLS-scoped
  // (a member only sees their own/co-made loans), so summing it undercounts revenue for
  // members. The fund ledger is visible to every authenticated member, so use the interest
  // recorded there and fall back to the loans table for legacy entries without a breakdown.
  const loanInterestFromLoans = roundCents(
    loans.reduce((sum, l) => sum + (l.interestPaid || 0), 0)
  );
  const loanInterestRevenue = roundCents(
    Math.max(getLedgerLoanInterest(fundEntries), loanInterestFromLoans)
  );
  const shareInterestRevenue = roundCents(
    fundEntries
      .filter(
        (e) =>
          e.type === 'deposit' &&
          e.direction === 'inflow' &&
          SHARE_INTEREST_RE.test(e.description || '')
      )
      .reduce((sum, e) => sum + (e.amount || 0), 0)
  );
  const grossInterestRevenue = roundCents(loanInterestRevenue + shareInterestRevenue);

  const treasurerFeeAmount = roundCents(
    grossInterestRevenue * (Math.max(0, treasurerFeePercent) / 100)
  );

  const customFeesBreakdown = customFees.map((fee) => {
    const calculatedAmount =
      fee.type === 'percent'
        ? roundCents(grossInterestRevenue * (Math.max(0, fee.value) / 100))
        : roundCents(Math.max(0, fee.value));
    return {
      ...fee,
      calculatedAmount,
    };
  });

  const customFeesTotal = customFeesBreakdown.reduce(
    (sum, f) => sum + f.calculatedAmount,
    0
  );
  const totalFees = roundCents(treasurerFeeAmount + customFeesTotal);

  const netDistributableRevenue = roundCents(Math.max(0, grossInterestRevenue - totalFees));

  // Compute each member's contributions & shares
  const memberStats = members.map((member) => {
    const memberContribs = fundEntries.filter(
      (e) =>
        e.type === 'contribution' &&
        (e.memberId === member.id ||
          (e.memberName &&
            member.fullName &&
            e.memberName.trim().toLowerCase() === member.fullName.trim().toLowerCase()))
    );
    const capitalContributed = sumMoney(memberContribs.map((e) => e.amount || 0));
    const shares = roundCents(
      memberContribs.reduce(
        (sum, e) => sum + (e.sharesCount ?? calculateShares(e.amount || 0, shareValue)),
        0
      )
    );
    return { member, capitalContributed, shares };
  });

  const totalShares = roundCents(memberStats.reduce((sum, m) => sum + m.shares, 0));

  const dividendPerShare =
    totalShares > 0 ? roundCents(netDistributableRevenue / totalShares) : 0;

  // Split the distributable revenue across members by share weight using largest
  // remainder, so the member rows always add back to the exact net revenue.
  const dividendAllocations = allocateProportionally(
    netDistributableRevenue,
    memberStats.map((m) => m.shares)
  );

  const memberRows: MemberDividendRow[] = memberStats.map(
    ({ member, capitalContributed, shares }, index) => {
      const ownershipPercent =
        totalShares > 0 ? roundCents((shares / totalShares) * 100) : 0;
      const rawDividendEarned = dividendAllocations[index] ?? 0;

      // Subtract any already-applied year-end debt deductions for this cycleYear
      const dedPrefix = `DIV-DED-${cycleYear}`;
      const memberDeductions = fundEntries.filter(
        (e) =>
          e.type === 'adjustment' &&
          e.direction === 'outflow' &&
          e.referenceNo?.startsWith(dedPrefix) &&
          (e.memberId === member.id ||
            (e.memberName &&
              member.fullName &&
              e.memberName.trim().toLowerCase() === member.fullName.trim().toLowerCase()))
      );
      const coMakerDeducted = roundCents(
        memberDeductions
          .filter((e) => e.referenceNo?.endsWith('-COMAKER'))
          .reduce((sum, e) => sum + (e.amount || 0), 0)
      );
      const borrowerDeducted = roundCents(
        memberDeductions
          .filter((e) => !e.referenceNo?.endsWith('-COMAKER'))
          .reduce((sum, e) => sum + (e.amount || 0), 0)
      );

      const dividendEarned = roundCents(Math.max(0, rawDividendEarned - coMakerDeducted));
      const totalYearEndReturn = roundCents(
        Math.max(0, capitalContributed + dividendEarned - borrowerDeducted)
      );

      const unpaidDebtBalance = roundCents(
        loans
          .filter(
            (l) =>
              l.status !== 'paid' &&
              (l.borrowerId === member.id ||
                (l.borrowerName &&
                  member.fullName &&
                  l.borrowerName.trim().toLowerCase() === member.fullName.trim().toLowerCase()))
          )
          .reduce((sum, l) => {
            const summary = calculateLoanSummary(l);
            return sum + summary.remainingPrincipal + summary.unpaidInterest;
          }, 0)
      );

      return {
        memberId: member.id,
        memberName: member.fullName,
        username: member.username,
        capitalContributed,
        shares,
        ownershipPercent,
        dividendEarned,
        totalYearEndReturn,
        unpaidDebtBalance,
      };
    }
  );

  return {
    cycleYear,
    loanInterestRevenue,
    shareInterestRevenue,
    grossInterestRevenue,
    treasurerFeePercent,
    treasurerFeeAmount,
    customFeesBreakdown,
    totalFees,
    netDistributableRevenue,
    totalShares,
    dividendPerShare,
    memberRows,
  };
}
