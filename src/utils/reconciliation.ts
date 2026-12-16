import type {
  AppSettings,
  DividendSummary,
  FundEntry,
  Loan,
  ShareRequest,
  UserProfile,
} from '../types';
import { calculateLoanSummary } from '../services/interestEngine';
import { DEFAULT_SHARE_VALUE } from './formatters';
import { calculateShareInterest } from '../services/shareInterestEngine';
import { roundMoney, subtractMoney, sumMoney } from './money';

export type ReconciliationSeverity = 'error' | 'warning';

export interface ReconciliationIssue {
  id: string;
  severity: ReconciliationSeverity;
  title: string;
  detail: string;
  amount?: number;
}

export interface BooksTotals {
  totalInflows: number;
  totalOutflows: number;
  cashOnHand: number;
  paidShareCapital: number;
  paidShares: number;
  activeLoanPrincipal: number;
  unpaidInterest: number;
  loanInterestCollected: number;
}

export interface ReconciliationResult {
  ok: boolean;
  issues: ReconciliationIssue[];
  errorCount: number;
  warningCount: number;
  totals: BooksTotals;
}

export interface ReconcileBooksInput {
  fundEntries: FundEntry[];
  loans: Loan[];
  members: UserProfile[];
  shareRequests?: ShareRequest[];
  settings: AppSettings;
  dividendSummary?: DividendSummary;
}

const TOLERANCE = 0.005;

function differs(a: number, b: number): boolean {
  return Math.abs(a - b) > TOLERANCE;
}

/**
 * Cross-checks the books using only data the treasurer already has loaded.
 * Every check here is an invariant that must hold for any set of records; a
 * failure means data drifted somewhere (import, partial write, manual edit),
 * not that the viewer's screen is wrong.
 */
export function reconcileBooks({
  fundEntries,
  loans,
  members,
  shareRequests = [],
  settings,
  dividendSummary,
}: ReconcileBooksInput): ReconciliationResult {
  const issues: ReconciliationIssue[] = [];
  const shareValue = settings.shareValue || DEFAULT_SHARE_VALUE;

  const totalInflows = sumMoney(
    fundEntries.filter((e) => e.direction === 'inflow').map((e) => e.amount)
  );
  const totalOutflows = sumMoney(
    fundEntries.filter((e) => e.direction === 'outflow').map((e) => e.amount)
  );
  const cashOnHand = subtractMoney(totalInflows, totalOutflows);

  const contributions = fundEntries.filter((e) => e.type === 'contribution');
  const paidShareCapital = sumMoney(contributions.map((e) => e.amount || 0));
  const paidShares = roundMoney(
    contributions.reduce(
      (sum, e) => sum + (e.sharesCount ?? (shareValue > 0 ? (e.amount || 0) / shareValue : 0)),
      0
    )
  );

  const activeLoans = loans.filter((l) => l.status !== 'paid');
  let activeLoanPrincipal = 0;
  let unpaidInterest = 0;
  for (const loan of activeLoans) {
    const summary = calculateLoanSummary(loan);
    activeLoanPrincipal += summary.remainingPrincipal;
    unpaidInterest += summary.unpaidInterest;
  }
  activeLoanPrincipal = roundMoney(activeLoanPrincipal);
  unpaidInterest = roundMoney(unpaidInterest);

  const loanInterestCollected = sumMoney(loans.map((l) => l.interestPaid || 0));

  // --- Ledger integrity -----------------------------------------------------
  const invalidEntries = fundEntries.filter(
    (e) => !Number.isFinite(e.amount) || e.amount <= 0
  );
  if (invalidEntries.length > 0) {
    issues.push({
      id: 'ledger-invalid-amount',
      severity: 'error',
      title: `${invalidEntries.length} ledger ${invalidEntries.length === 1 ? 'entry has' : 'entries have'} a non-positive amount`,
      detail: invalidEntries
        .slice(0, 3)
        .map((e) => `${e.date} · ${e.description} (${e.amount})`)
        .join('; '),
    });
  }

  const seenReferences = new Map<string, FundEntry>();
  const duplicateReferences = new Set<string>();
  for (const entry of fundEntries) {
    const reference = (entry.referenceNo || '').trim().toUpperCase();
    // Dividend rows share one reference per cycle by design.
    if (!reference || /^DIV-(DED|PAY)-/.test(reference)) continue;
    const previous = seenReferences.get(reference);
    if (previous && previous.type === entry.type) {
      duplicateReferences.add(reference);
    } else if (!previous) {
      seenReferences.set(reference, entry);
    }
  }
  if (duplicateReferences.size > 0) {
    issues.push({
      id: 'ledger-duplicate-reference',
      severity: 'warning',
      title: `${duplicateReferences.size} reference ${duplicateReferences.size === 1 ? 'number is' : 'numbers are'} posted twice`,
      detail: `Possible double entry: ${Array.from(duplicateReferences).slice(0, 3).join(', ')}`,
    });
  }

  // --- Cash ---------------------------------------------------------------
  if (cashOnHand < -TOLERANCE) {
    issues.push({
      id: 'cash-negative',
      severity: 'error',
      title: 'Cash on hand is negative',
      detail: 'Outflows exceed inflows in the fund ledger.',
      amount: cashOnHand,
    });
  }

  // --- Loans --------------------------------------------------------------
  const overpaidPrincipal = loans.filter(
    (l) => l.principalPaid - l.principalAmount > TOLERANCE
  );
  if (overpaidPrincipal.length > 0) {
    issues.push({
      id: 'loan-overpaid-principal',
      severity: 'error',
      title: `${overpaidPrincipal.length} ${overpaidPrincipal.length === 1 ? 'loan has' : 'loans have'} more principal paid than borrowed`,
      detail: overpaidPrincipal
        .slice(0, 3)
        .map((l) => `${l.borrowerName}: paid ${l.principalPaid} of ${l.principalAmount}`)
        .join('; '),
    });
  }

  for (const loan of loans) {
    const summary = calculateLoanSummary(loan);
    if (summary.totalInterestPaid - summary.totalInterestIncurred > TOLERANCE) {
      issues.push({
        id: `loan-overpaid-interest-${loan.id}`,
        severity: 'error',
        title: `Interest paid exceeds interest accrued for ${loan.borrowerName}`,
        detail: `Paid ${summary.totalInterestPaid}, accrued ${summary.totalInterestIncurred}.`,
        amount: subtractMoney(summary.totalInterestPaid, summary.totalInterestIncurred),
      });
    }
    if (summary.remainingPrincipal + loan.principalPaid - loan.principalAmount > TOLERANCE) {
      issues.push({
        id: `loan-principal-mismatch-${loan.id}`,
        severity: 'error',
        title: `Principal does not balance for ${loan.borrowerName}`,
        detail: 'Remaining principal + principal paid should equal the amount borrowed.',
      });
    }
  }

  // --- Share capital ------------------------------------------------------
  if (shareValue > 0) {
    const mismatchedContributions = contributions.filter(
      (e) =>
        typeof e.sharesCount === 'number' &&
        differs(e.sharesCount * shareValue, e.amount || 0)
    );
    if (mismatchedContributions.length > 0) {
      issues.push({
        id: 'contribution-share-mismatch',
        severity: 'warning',
        title: `${mismatchedContributions.length} contribution ${mismatchedContributions.length === 1 ? 'entry does' : 'entries do'} not match the current share value`,
        detail:
          'Expected when the per-share value changed during the year; otherwise re-check these entries.',
      });
    }
  }

  const commitmentMismatches = members.filter(
    (m) =>
      (m.committedShares || 0) > 0 &&
      (m.committedCapital || 0) > 0 &&
      shareValue > 0 &&
      differs((m.committedShares || 0) * shareValue, m.committedCapital || 0)
  );
  if (commitmentMismatches.length > 0) {
    issues.push({
      id: 'member-commitment-mismatch',
      severity: 'warning',
      title: `${commitmentMismatches.length} member commitment ${commitmentMismatches.length === 1 ? 'is' : 'are'} inconsistent`,
      detail: commitmentMismatches
        .slice(0, 3)
        .map((m) => `${m.fullName}: ${m.committedShares} shares vs ₱${m.committedCapital}`)
        .join('; '),
    });
  }

  // The monthly interest is worked out from the ledger, so it must agree with the
  // committed shares kept on the member's profile.
  const monthlyRate = settings.defaultMonthlyInterestRate ?? 10;
  const commitmentLedgerGaps = members.flatMap((m) => {
    const account = calculateShareInterest({ member: m, fundEntries, monthlyRate, shareValue });
    const onProfile = m.committedCapital || (m.committedShares || 0) * shareValue;
    return Math.abs(account.activeCapital - onProfile) > 1
      ? [`${m.fullName}: ledger ₱${account.activeCapital} vs profile ₱${onProfile}`]
      : [];
  });
  if (commitmentLedgerGaps.length > 0) {
    issues.push({
      id: 'commitment-ledger-gap',
      severity: 'warning',
      title: `${commitmentLedgerGaps.length} member ${commitmentLedgerGaps.length === 1 ? 'commitment does' : 'commitments do'} not match the ledger`,
      detail: commitmentLedgerGaps.slice(0, 3).join('; '),
    });
  }

  const invalidShareRequests = shareRequests.filter((r) => {
    if (!Number.isFinite(r.sharesCount) || r.sharesCount <= 0) return true;

    // Committed-share requests store the 10% advance interest in `amount`,
    // not the full capital value, so validate the advance interest formula.
    if (r.requestType === 'committed') {
      const capital = r.sharesCount * r.perShareValue;
      const rate = r.advanceInterestRate ?? 0;
      const advance =
        r.advanceInterestAmount && r.advanceInterestAmount > 0
          ? r.advanceInterestAmount
          : r.amount;
      if (!Number.isFinite(advance) || advance <= 0) return true;
      // Legacy rows may omit the rate; only the positivity check applies then.
      if (!(rate > 0)) return false;
      return differs(roundMoney(capital * (rate / 100)), advance);
    }

    return (
      Number.isFinite(r.perShareValue) &&
      r.perShareValue > 0 &&
      differs(r.sharesCount * r.perShareValue, r.amount)
    );
  });
  if (invalidShareRequests.length > 0) {
    issues.push({
      id: 'share-request-invalid',
      severity: 'warning',
      title: `${invalidShareRequests.length} share ${invalidShareRequests.length === 1 ? 'request is' : 'requests are'} inconsistent`,
      detail: invalidShareRequests
        .slice(0, 3)
        .map((r) =>
          r.requestType === 'committed'
            ? `${r.memberName}: ${r.sharesCount} × ₱${r.perShareValue} at ${r.advanceInterestRate ?? 0}% vs advance ₱${r.advanceInterestAmount ?? r.amount}`
            : `${r.memberName}: ${r.sharesCount} × ₱${r.perShareValue} vs ₱${r.amount}`
        )
        .join('; '),
    });
  }

  // --- Dividends ----------------------------------------------------------
  if (dividendSummary && dividendSummary.totalPoints > 0) {
    const hasDeductions = fundEntries.some(
      (e) =>
        e.type === 'adjustment' &&
        e.direction === 'outflow' &&
        (e.referenceNo || '').startsWith(`DIV-DED-${dividendSummary.cycleYear}`)
    );
    const allocated = sumMoney(
      dividendSummary.memberRows.map((row) => row.dividendEarned)
    );
    if (!hasDeductions && differs(allocated, dividendSummary.netDistributableRevenue)) {
      issues.push({
        id: 'dividend-allocation',
        severity: 'error',
        title: 'Member dividends do not add up to the distributable amount',
        detail: `Members total ₱${allocated}, distributable is ₱${dividendSummary.netDistributableRevenue}.`,
        amount: subtractMoney(allocated, dividendSummary.netDistributableRevenue),
      });
    }
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.length - errorCount;

  return {
    ok: errorCount === 0,
    issues,
    errorCount,
    warningCount,
    totals: {
      totalInflows,
      totalOutflows,
      cashOnHand,
      paidShareCapital,
      paidShares,
      activeLoanPrincipal,
      unpaidInterest,
      loanInterestCollected,
    },
  };
}
