import { calculateLoanSummary } from '../services/interestEngine';
import { calculateDividendSummary } from '../services/dividendEngine';
import { buildCoopReconciliation } from '../services/coopAccounting';
import { isShareInterestEntry } from '../services/shareInterestEngine';
import { DEFAULT_SHARE_VALUE, calculateShares, formatCurrency, formatPercent, formatShares, toISODateString } from './formatters';
import { roundMoney, subtractMoney, sumMoney } from './money';
import type { AppSettings, FundEntry, Loan, ShareRequest, UserProfile } from '../types';

export interface MonthlyFinancialReport {
  isCoop: boolean;
  monthKey: string; // YYYY-MM
  monthLabel: string;
  organizationName: string;
  currency: string;
  shareValue: number;
  monthlyRate: number;
  // Cumulative balances (all time up to end of report)
  cashOnHand: number;
  totalInflowsAllTime: number;
  totalOutflowsAllTime: number;
  paidShareCapital: number;
  paidShares: number;
  coopNetSavings: number;
  coopTotalMemberEquity: number;
  committedCapital: number;
  committedShares: number;
  pendingCommittedShares: number;
  pendingCommittedAdvanceInterest: number;
  // Selected month activity
  monthInflows: number;
  monthOutflows: number;
  monthContributions: number;
  monthShareInterest: number;
  monthLoanRepayments: number;
  monthLoanDisbursements: number;
  monthEntryCount: number;
  // Loans
  activeLoansCount: number;
  activeLoansPrincipal: number;
  activeLoansUnpaidInterest: number;
  nonMemberLoansCount: number;
  nonMemberLoansPrincipal: number;
  overdueLoans: Array<{
    loanId: string;
    borrowerName: string;
    isNonMember: boolean;
    remainingPrincipal: number;
    unpaidInterest: number;
    startDate: string;
    dueDate?: string;
    loanType?: string;
  }>;
  // Members & Dividends
  memberCount: number;
  nonMemberCount: number;
  projectedGrossInterest: number;
  projectedNetDividendPool: number;
  projectedDividendPerShare: number;
}

export function buildMonthlyFinancialReport(input: {
  monthKey: string; // YYYY-MM
  fundEntries: FundEntry[];
  loans: Loan[];
  members: UserProfile[];
  shareRequests?: ShareRequest[];
  settings: AppSettings;
}): MonthlyFinancialReport {
  const { monthKey, fundEntries, loans, members, shareRequests = [], settings } = input;
  const isCoop = settings.groupType === 'coop';
  const todayKey = toISODateString(new Date());
  const currency = settings.currencySymbol || '₱';
  const shareValue = settings.shareValue || DEFAULT_SHARE_VALUE;
  const monthlyRate = settings.defaultMonthlyInterestRate ?? 10;
  const organizationName = settings.organizationName || 'Huluga Community Fund';
  const coopRec = isCoop ? buildCoopReconciliation(members, fundEntries) : null;

  const [yStr, mStr] = monthKey.split('-');
  const dt = new Date(Number(yStr) || new Date().getFullYear(), (Number(mStr) || 1) - 1, 1);
  const monthLabel = dt.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const totalInflowsAllTime = sumMoney(
    fundEntries.filter((e) => e.direction === 'inflow').map((e) => e.amount)
  );
  const totalOutflowsAllTime = sumMoney(
    fundEntries.filter((e) => e.direction === 'outflow').map((e) => e.amount)
  );
  const cashOnHand = subtractMoney(totalInflowsAllTime, totalOutflowsAllTime);

  const contribEntries = fundEntries.filter((e) => e.type === 'contribution');
  const paidShareCapital = sumMoney(contribEntries.map((e) => e.amount));
  const paidShares = roundMoney(
    contribEntries.reduce(
      (sum, e) => sum + (e.sharesCount ?? calculateShares(e.amount || 0, shareValue)),
      0
    )
  );

  const cooperativeMembers = members.filter((m) => !m.isNonMember);
  const nonMembers = members.filter((m) => m.isNonMember);
  const nonMemberIdSet = new Set(nonMembers.map((m) => m.id));

  const committedShares = roundMoney(
    cooperativeMembers.reduce((sum, m) => sum + (m.committedShares || 0), 0)
  );
  const committedCapital = sumMoney(
    cooperativeMembers.map((m) => m.committedCapital || (m.committedShares || 0) * shareValue)
  );

  const pendingCommitted = shareRequests.filter(
    (r) => r.status === 'pending' && r.requestType === 'committed'
  );
  const pendingCommittedShares = roundMoney(
    pendingCommitted.reduce((sum, r) => sum + r.sharesCount, 0)
  );
  const pendingCommittedAdvanceInterest = sumMoney(
    pendingCommitted.map((r) => r.advanceInterestAmount || r.amount || 0)
  );

  // Month-scoped entries
  const monthRows = fundEntries.filter((e) => (e.date || '').startsWith(monthKey));
  const monthInflows = sumMoney(monthRows.filter((e) => e.direction === 'inflow').map((e) => e.amount));
  const monthOutflows = sumMoney(monthRows.filter((e) => e.direction === 'outflow').map((e) => e.amount));
  const monthContributions = sumMoney(monthRows.filter((e) => e.type === 'contribution').map((e) => e.amount));
  const monthShareInterest = sumMoney(monthRows.filter(isShareInterestEntry).map((e) => e.amount));
  const monthLoanRepayments = sumMoney(monthRows.filter((e) => e.type === 'loan_repayment').map((e) => e.amount));
  const monthLoanDisbursements = sumMoney(
    monthRows.filter((e) => e.type === 'loan_disbursement').map((e) => e.amount)
  );

  // Active & overdue loans
  const activeLoans = loans.filter((l) => l.status === 'active' && !l.voided);
  let activeLoansPrincipal = 0;
  let activeLoansUnpaidInterest = 0;
  let nonMemberLoansCount = 0;
  let nonMemberLoansPrincipal = 0;
  const overdueLoans: MonthlyFinancialReport['overdueLoans'] = [];

  for (const loan of activeLoans) {
    const s = calculateLoanSummary(loan);
    activeLoansPrincipal = roundMoney(activeLoansPrincipal + s.remainingPrincipal);
    activeLoansUnpaidInterest = roundMoney(activeLoansUnpaidInterest + s.unpaidInterest);
    const isNM = nonMemberIdSet.has(loan.borrowerId);
    if (isNM) {
      nonMemberLoansCount += 1;
      nonMemberLoansPrincipal = roundMoney(nonMemberLoansPrincipal + s.remainingPrincipal);
    }
    const isOverdue =
      loan.interestMode === 'fixed'
        ? Boolean(loan.dueDate && loan.dueDate < todayKey)
        : s.unpaidInterest > 0;
    if (isOverdue) {
      overdueLoans.push({
        loanId: loan.id,
        borrowerName: loan.borrowerName,
        isNonMember: isNM,
        remainingPrincipal: s.remainingPrincipal,
        unpaidInterest: s.unpaidInterest,
        startDate: loan.startDate,
        dueDate: loan.dueDate,
        loanType: loan.loanType,
      });
    }
  }

  const dividend = calculateDividendSummary({
    members,
    fundEntries,
    loans,
    settings,
  });

  return {
    isCoop,
    monthKey,
    monthLabel,
    organizationName,
    currency,
    shareValue,
    monthlyRate,
    cashOnHand,
    totalInflowsAllTime,
    totalOutflowsAllTime,
    paidShareCapital: coopRec ? coopRec.totalShareCapital : paidShareCapital,
    paidShares,
    coopNetSavings: coopRec ? coopRec.totalNetSavings : 0,
    coopTotalMemberEquity: coopRec ? coopRec.grandTotalEquity : paidShareCapital,
    committedCapital,
    committedShares,
    pendingCommittedShares,
    pendingCommittedAdvanceInterest,
    monthInflows,
    monthOutflows,
    monthContributions,
    monthShareInterest,
    monthLoanRepayments,
    monthLoanDisbursements,
    monthEntryCount: monthRows.length,
    activeLoansCount: activeLoans.length,
    activeLoansPrincipal,
    activeLoansUnpaidInterest,
    nonMemberLoansCount,
    nonMemberLoansPrincipal,
    overdueLoans,
    memberCount: cooperativeMembers.length,
    nonMemberCount: nonMembers.length,
    projectedGrossInterest: dividend.grossInterestRevenue,
    projectedNetDividendPool: dividend.netDistributableRevenue,
    projectedDividendPerShare: dividend.dividendPerShare,
  };
}

export function formatMonthlyMeetingText(r: MonthlyFinancialReport): string {
  const c = r.currency;
  if (r.isCoop) {
    return [
      `${r.organizationName.toUpperCase()} — COOPERATIVE FINANCIAL REPORT (${r.monthLabel.toUpperCase()})`,
      '',
      '1. STATEMENT OF FINANCIAL CONDITION',
      `- Total Paid-Up Share Capital: ${formatCurrency(r.paidShareCapital, c)}`,
      `- Net Member Savings Deposits: ${formatCurrency(r.coopNetSavings, c)}`,
      `- Total Member Equity & Savings: ${formatCurrency(r.coopTotalMemberEquity, c)}`,
      `- Active Loans Principal: ${formatCurrency(r.activeLoansPrincipal, c)} (${r.activeLoansCount} active)`,
      `- Active Scheduled Interest: ${formatCurrency(r.activeLoansUnpaidInterest, c)}`,
      `- Past-Maturity Loans: ${r.overdueLoans.length}`,
      '',
      `2. ${r.monthLabel.toUpperCase()} ACTIVITY (${r.monthEntryCount} entries)`,
      `- Share Capital / CBU Inflows: +${formatCurrency(r.monthContributions, c)}`,
      `- Loan Repayments Collected: +${formatCurrency(r.monthLoanRepayments, c)}`,
      `- Loan Disbursements: -${formatCurrency(r.monthLoanDisbursements, c)}`,
      `- Net Month Cash Flow: ${formatCurrency(r.monthInflows - r.monthOutflows, c)}`,
      '',
      `- Total Cooperative Members: ${r.memberCount}`,
    ].join('\n');
  }
  const lines = [
    `${r.organizationName.toUpperCase()} — MONTHLY FINANCIAL REPORT (${r.monthLabel.toUpperCase()})`,
    '',
    '1. TREASURY & BALANCE SHEET',
    `- Net Cash On Hand: ${formatCurrency(r.cashOnHand, c)}`,
    `- Paid-Up Share Capital: ${formatCurrency(r.paidShareCapital, c)} (${formatShares(r.paidShares)})`,
    `- Committed Share Capital (Not Cash On Hand): ${formatCurrency(r.committedCapital, c)} (${formatShares(r.committedShares)})`,
    ...(r.pendingCommittedShares > 0
      ? [
          `- Pending Committed Shares: ${formatShares(r.pendingCommittedShares)} (${formatCurrency(r.pendingCommittedAdvanceInterest, c)} advance int. pending)`,
        ]
      : []),
    `- Active Loans Principal: ${formatCurrency(r.activeLoansPrincipal, c)} (${r.activeLoansCount} active, incl. ${r.nonMemberLoansCount} non-member: ${formatCurrency(r.nonMemberLoansPrincipal, c)})`,
    `- Accrued Unpaid Loan Interest: ${formatCurrency(r.activeLoansUnpaidInterest, c)}`,
    '',
    `2. ${r.monthLabel.toUpperCase()} ACTIVITY (${r.monthEntryCount} entries)`,
    `- Paid Share Contributions: +${formatCurrency(r.monthContributions, c)}`,
    `- Share Interest Collected: +${formatCurrency(r.monthShareInterest, c)}`,
    `- Loan Repayments Collected: +${formatCurrency(r.monthLoanRepayments, c)}`,
    `- Loan Disbursements: -${formatCurrency(r.monthLoanDisbursements, c)}`,
    `- Net Month Cash Flow: ${formatCurrency(r.monthInflows - r.monthOutflows, c)}`,
    '',
    '3. PROJECTED DIVIDEND POOL',
    `- Gross Interest Revenue: ${formatCurrency(r.projectedGrossInterest, c)}`,
    `- Net Distributable Pool: ${formatCurrency(r.projectedNetDividendPool, c)}`,
    `- Estimated Dividend / Share: ${formatCurrency(r.projectedDividendPerShare, c)}`,
    `- Roster: ${r.memberCount} members, ${r.nonMemberCount} non-member borrowers (${formatCurrency(r.shareValue, c)}/share, ${formatPercent(r.monthlyRate)}/mo)`,
  ];
  return lines.join('\n');
}

/**
 * Generates an Excel-compatible SpreadsheetML (.xls) file containing the full monthly report
 * plus itemized overdue/active loans so it opens cleanly in Microsoft Excel and Google Sheets.
 */
export function buildMonthlyReportExcelHtml(r: MonthlyFinancialReport): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const c = r.currency;
  const overdueRows = r.overdueLoans
    .map(
      (l) =>
        `<tr><td>${esc(l.borrowerName)}${l.isNonMember ? ' (Non-Member)' : ''}</td><td>${esc(l.startDate)}</td><td>${l.remainingPrincipal.toFixed(2)}</td><td>${l.unpaidInterest.toFixed(2)}</td></tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>${esc(r.organizationName)} Monthly Report ${esc(r.monthLabel)}</title></head>
<body>
  <h2>${esc(r.organizationName)} — Monthly Financial Report (${esc(r.monthLabel)})</h2>
  <table border="1" cellspacing="0" cellpadding="6">
    <tr><th colspan="2" align="left">Balance Sheet &amp; Treasury Summary</th></tr>
    <tr><td>Net Cash On Hand (${esc(c)})</td><td>${r.cashOnHand.toFixed(2)}</td></tr>
    <tr><td>Paid-Up Share Capital (${formatShares(r.paidShares)})</td><td>${r.paidShareCapital.toFixed(2)}</td></tr>
    <tr><td>Committed Share Capital — Not On Hand (${formatShares(r.committedShares)})</td><td>${r.committedCapital.toFixed(2)}</td></tr>
    <tr><td>Active Loans Principal (${r.activeLoansCount} loans)</td><td>${r.activeLoansPrincipal.toFixed(2)}</td></tr>
    <tr><td>Non-Member Loans Principal (${r.nonMemberLoansCount} loans)</td><td>${r.nonMemberLoansPrincipal.toFixed(2)}</td></tr>
    <tr><td>Accrued Unpaid Loan Interest</td><td>${r.activeLoansUnpaidInterest.toFixed(2)}</td></tr>
    <tr><td>Projected Net Dividend Pool</td><td>${r.projectedNetDividendPool.toFixed(2)}</td></tr>
    <tr><td>Estimated Dividend per Share</td><td>${r.projectedDividendPerShare.toFixed(2)}</td></tr>
  </table>
  <br/>
  <table border="1" cellspacing="0" cellpadding="6">
    <tr><th colspan="2" align="left">${esc(r.monthLabel)} Cash Flow (${r.monthEntryCount} entries)</th></tr>
    <tr><td>Paid Share Contributions</td><td>${r.monthContributions.toFixed(2)}</td></tr>
    <tr><td>Committed Share Interest Collected</td><td>${r.monthShareInterest.toFixed(2)}</td></tr>
    <tr><td>Loan Repayments Collected</td><td>${r.monthLoanRepayments.toFixed(2)}</td></tr>
    <tr><td>Loan Disbursements</td><td>${(-r.monthLoanDisbursements).toFixed(2)}</td></tr>
    <tr><td>Net Month Cash Flow</td><td>${(r.monthInflows - r.monthOutflows).toFixed(2)}</td></tr>
  </table>
  <br/>
  <table border="1" cellspacing="0" cellpadding="6">
    <tr><th colspan="4" align="left">Loans with Unpaid Accrued Interest (${r.overdueLoans.length})</th></tr>
    <tr><th>Borrower</th><th>Start Date</th><th>Remaining Principal</th><th>Unpaid Interest</th></tr>
    ${overdueRows || '<tr><td colspan="4">No unpaid loan interest</td></tr>'}
  </table>
</body>
</html>`;
}
