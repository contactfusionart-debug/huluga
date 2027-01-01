import { buildCoopReconciliation } from './coopAccounting';
import { addMoney, roundMoney, subtractMoney, sumMoney } from '../utils/money';
import type { FundEntry, Loan, UserProfile } from '../types';

export interface CoopSurplusPolicy {
  /** Audited or estimated Net Surplus to allocate (defaults to collected loan interest). */
  netSurplus: number;
  /** CDA statutory Reserve Fund % (min 10% under RA 9520). */
  reserveFundPercent: number;
  /** Cooperative Education & Training Fund (CETF) % (up to 10%). */
  cetfPercent: number;
  /** Optional / Community Development Fund % (e.g., 10%). */
  optionalFundPercent: number;
  /** Percentage of Net Distributable Surplus allocated to Interest on Share Capital (rest goes to Patronage Refund). */
  iscSharePercent: number;
}

export interface CoopMemberSurplusRow {
  memberId: string;
  memberName: string;
  shareCapital: number;
  sharePercent: number;
  loanInterestPaid: number;
  patronagePercent: number;
  iscAmount: number;
  patronageRefund: number;
  totalPayout: number;
}

export interface CoopSurplusSummary {
  collectedLoanInterest: number;
  netSurplus: number;
  reserveFundAmount: number;
  cetfAmount: number;
  optionalFundAmount: number;
  totalStatutoryReserves: number;
  netDistributableSurplus: number;
  iscPool: number;
  patronagePool: number;
  totalShareCapital: number;
  totalPatronageInterest: number;
  memberRows: CoopMemberSurplusRow[];
}

export const DEFAULT_COOP_SURPLUS_POLICY: Omit<CoopSurplusPolicy, 'netSurplus'> = {
  reserveFundPercent: 10,
  cetfPercent: 10,
  optionalFundPercent: 10,
  iscSharePercent: 70,
};

export function calculateCoopSurplusDistribution(input: {
  members: UserProfile[];
  fundEntries: FundEntry[];
  loans: Loan[];
  policy?: Partial<CoopSurplusPolicy>;
}): CoopSurplusSummary {
  const { members, fundEntries, loans, policy = {} } = input;

  const activeLoans = loans.filter((l) => !l.voided);
  const collectedLoanInterest = sumMoney(activeLoans.map((l) => l.interestPaid || 0));

  const netSurplus = Math.max(
    0,
    roundMoney(policy.netSurplus !== undefined ? policy.netSurplus : collectedLoanInterest)
  );
  const reservePct = Math.max(0, Math.min(100, policy.reserveFundPercent ?? DEFAULT_COOP_SURPLUS_POLICY.reserveFundPercent));
  const cetfPct = Math.max(0, Math.min(100, policy.cetfPercent ?? DEFAULT_COOP_SURPLUS_POLICY.cetfPercent));
  const optionalPct = Math.max(0, Math.min(100, policy.optionalFundPercent ?? DEFAULT_COOP_SURPLUS_POLICY.optionalFundPercent));
  const iscPct = Math.max(0, Math.min(100, policy.iscSharePercent ?? DEFAULT_COOP_SURPLUS_POLICY.iscSharePercent));

  const reserveFundAmount = roundMoney(netSurplus * (reservePct / 100));
  const cetfAmount = roundMoney(netSurplus * (cetfPct / 100));
  const optionalFundAmount = roundMoney(netSurplus * (optionalPct / 100));
  const totalStatutoryReserves = Math.min(
    netSurplus,
    addMoney(reserveFundAmount, cetfAmount, optionalFundAmount)
  );
  const netDistributableSurplus = Math.max(0, subtractMoney(netSurplus, totalStatutoryReserves));

  const iscPool = roundMoney(netDistributableSurplus * (iscPct / 100));
  const patronagePool = Math.max(0, subtractMoney(netDistributableSurplus, iscPool));

  const reconciliation = buildCoopReconciliation(members, fundEntries);
  const coopMembers = members.filter((m) => !m.isNonMember);
  const shareByMemberId = new Map<string, number>();
  for (const row of reconciliation.rows) {
    shareByMemberId.set(row.memberId, Math.max(0, row.totalShare));
  }

  // Patronage base: total loan interest paid per member across all non-voided loans
  const interestByMemberId = new Map<string, number>();
  for (const loan of activeLoans) {
    const paid = Math.max(0, roundMoney(loan.interestPaid || 0));
    if (paid <= 0) continue;
    const prev = interestByMemberId.get(loan.borrowerId) || 0;
    interestByMemberId.set(loan.borrowerId, addMoney(prev, paid));
  }

  const totalShareCapital = sumMoney(
    coopMembers.map((m) => shareByMemberId.get(m.id) || 0)
  );
  const totalPatronageInterest = sumMoney(
    coopMembers.map((m) => interestByMemberId.get(m.id) || 0)
  );

  const memberRows: CoopMemberSurplusRow[] = coopMembers
    .map((m) => {
      const shareCapital = shareByMemberId.get(m.id) || 0;
      const loanInterestPaid = interestByMemberId.get(m.id) || 0;
      const sharePercent = totalShareCapital > 0 ? (shareCapital / totalShareCapital) * 100 : 0;
      const patronagePercent =
        totalPatronageInterest > 0 ? (loanInterestPaid / totalPatronageInterest) * 100 : 0;
      const iscAmount =
        totalShareCapital > 0 ? roundMoney(iscPool * (shareCapital / totalShareCapital)) : 0;
      const patronageRefund =
        totalPatronageInterest > 0
          ? roundMoney(patronagePool * (loanInterestPaid / totalPatronageInterest))
          : 0;
      const totalPayout = addMoney(iscAmount, patronageRefund);

      return {
        memberId: m.id,
        memberName: m.fullName || m.username,
        shareCapital,
        sharePercent: Math.round(sharePercent * 100) / 100,
        loanInterestPaid,
        patronagePercent: Math.round(patronagePercent * 100) / 100,
        iscAmount,
        patronageRefund,
        totalPayout,
      };
    })
    .sort((a, b) => b.totalPayout - a.totalPayout || a.memberName.localeCompare(b.memberName));

  return {
    collectedLoanInterest,
    netSurplus,
    reserveFundAmount,
    cetfAmount,
    optionalFundAmount,
    totalStatutoryReserves,
    netDistributableSurplus,
    iscPool,
    patronagePool,
    totalShareCapital,
    totalPatronageInterest,
    memberRows,
  };
}

export function buildCoopSurplusExcelHtml(
  summary: CoopSurplusSummary,
  organizationName: string
): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const rowsHtml = summary.memberRows
    .map(
      (r) =>
        `<tr><td>${esc(r.memberName)}</td><td>${r.shareCapital.toFixed(2)}</td><td>${r.sharePercent.toFixed(2)}%</td><td>${r.loanInterestPaid.toFixed(2)}</td><td>${r.patronagePercent.toFixed(2)}%</td><td>${r.iscAmount.toFixed(2)}</td><td>${r.patronageRefund.toFixed(2)}</td><td>${r.totalPayout.toFixed(2)}</td></tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>${esc(organizationName)} Net Surplus & Patronage</title></head>
<body>
  <h2>${esc(organizationName)} — Cooperative Net Surplus &amp; Patronage Distribution</h2>
  <table border="1" cellspacing="0" cellpadding="6">
    <tr><th>Net Surplus</th><th>Statutory Reserves</th><th>Distributable</th><th>ISC Pool</th><th>Patronage Pool</th></tr>
    <tr><td>${summary.netSurplus.toFixed(2)}</td><td>${summary.totalStatutoryReserves.toFixed(2)}</td><td>${summary.netDistributableSurplus.toFixed(2)}</td><td>${summary.iscPool.toFixed(2)}</td><td>${summary.patronagePool.toFixed(2)}</td></tr>
  </table>
  <br/>
  <table border="1" cellspacing="0" cellpadding="6">
    <tr><th>Member</th><th>Share Capital</th><th>Share %</th><th>Loan Interest Paid</th><th>Patronage %</th><th>ISC</th><th>Patronage Refund</th><th>Total Payout</th></tr>
    ${rowsHtml}
  </table>
</body>
</html>`;
}
