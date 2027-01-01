import type { FundEntry, FundEntryType, UserProfile } from '../types';
import { entryBelongsToMember } from './shareInterestEngine';
import { addMoney, roundMoney, subtractMoney } from '../utils/money';

export type CoopEntryCategory =
  | 'coop_initial_share'
  | 'coop_additional_share'
  | 'coop_subs_capital'
  | 'coop_cbu'
  | 'coop_savings_opening'
  | 'coop_savings_deposit'
  | 'coop_savings_withdrawal';

export interface CoopCategorySpec {
  category: CoopEntryCategory;
  label: string;
  shortLabel: string;
  group: 'share' | 'savings';
  entryType: FundEntryType;
  direction: 'inflow' | 'outflow';
  descriptionPrefix: string;
  helperText: string;
}

export const COOP_CATEGORY_SPECS: Record<CoopEntryCategory, CoopCategorySpec> = {
  coop_initial_share: {
    category: 'coop_initial_share',
    label: 'Initial / Prior CY Share',
    shortLabel: 'Initial Share',
    group: 'share',
    entryType: 'contribution',
    direction: 'inflow',
    descriptionPrefix: 'Initial / Prior Share Capital',
    helperText: 'Opening share capital or carried-forward balance from prior year.',
  },
  coop_additional_share: {
    category: 'coop_additional_share',
    label: 'Additional Share',
    shortLabel: 'Addl. Share',
    group: 'share',
    entryType: 'contribution',
    direction: 'inflow',
    descriptionPrefix: 'Additional Share Capital',
    helperText: 'New lump-sum or partial share capital added during the year.',
  },
  coop_subs_capital: {
    category: 'coop_subs_capital',
    label: 'Subscribed Capital (Subs)',
    shortLabel: 'Subs Capital',
    group: 'share',
    entryType: 'contribution',
    direction: 'inflow',
    descriptionPrefix: 'Subscribed Capital (Subs)',
    helperText: 'Recurring capital build-up, salary deduction, or loan retention.',
  },
  coop_cbu: {
    category: 'coop_cbu',
    label: 'CBU (Capital Build-Up)',
    shortLabel: 'CBU',
    group: 'share',
    entryType: 'contribution',
    direction: 'inflow',
    descriptionPrefix: 'Capital Build-Up (CBU)',
    helperText: 'Retained dividend, patronage credit, or CBU added to share capital.',
  },
  coop_savings_opening: {
    category: 'coop_savings_opening',
    label: 'Beginning Savings (Prior CY)',
    shortLabel: 'Prior Savings',
    group: 'savings',
    entryType: 'deposit',
    direction: 'inflow',
    descriptionPrefix: 'Beginning Member Savings',
    helperText: 'Savings balance carried forward from prior calendar year.',
  },
  coop_savings_deposit: {
    category: 'coop_savings_deposit',
    label: 'Savings Deposit',
    shortLabel: 'Savings',
    group: 'savings',
    entryType: 'deposit',
    direction: 'inflow',
    descriptionPrefix: 'Member Savings Deposit',
    helperText: 'Cash or bank deposit added to the member savings account.',
  },
  coop_savings_withdrawal: {
    category: 'coop_savings_withdrawal',
    label: 'Savings Withdrawal',
    shortLabel: 'Withdrawn',
    group: 'savings',
    entryType: 'withdrawal',
    direction: 'outflow',
    descriptionPrefix: 'Member Savings Withdrawal',
    helperText: 'Cash withdrawn from member savings (reduces net cash on hand).',
  },
};

export interface CoopMemberRow {
  memberId: string;
  memberName: string;
  joinedDate: string;
  status: UserProfile['status'];
  initialShare: number;
  additionalShare: number;
  subsCapital: number;
  cbu: number;
  totalShare: number;
  savingsDeposited: number;
  savingsWithdrawn: number;
  netSavings: number;
  totalEquity: number;
}

export interface CoopReconciliationSummary {
  rows: CoopMemberRow[];
  totalInitialShare: number;
  totalAdditionalShare: number;
  totalSubsCapital: number;
  totalCbu: number;
  totalShareCapital: number;
  totalSavingsDeposited: number;
  totalSavingsWithdrawn: number;
  totalNetSavings: number;
  grandTotalEquity: number;
}

export function isCoopSavingsDeposit(entry: FundEntry): boolean {
  if (entry.direction !== 'inflow') return false;
  return (
    entry.category === 'coop_savings_deposit' ||
    entry.category === 'coop_savings_opening'
  );
}

export function isCoopSavingsWithdrawal(entry: FundEntry): boolean {
  if (entry.direction !== 'outflow') return false;
  return entry.type === 'withdrawal' || entry.category === 'coop_savings_withdrawal';
}

export function getCoopCategoryBadge(category?: string): string | null {
  if (!category) return null;
  const spec = COOP_CATEGORY_SPECS[category as CoopEntryCategory];
  return spec ? spec.shortLabel : null;
}

/**
 * Computes the NECCO-style Cooperative Capital Share & Savings Reconciliation
 * summary from active (non-voided) ledger entries and member profiles.
 *
 * Formulas mirror the cooperative workbook:
 *   Total Share = Initial/Prior Share + Additional Share + Subs Capital + CBU
 *   Net Savings = Savings Deposited - Savings Withdrawn
 *   Total       = Total Share + Net Savings
 */
export function buildCoopReconciliation(
  members: UserProfile[],
  fundEntries: FundEntry[]
): CoopReconciliationSummary {
  const activeEntries = fundEntries.filter((e) => !e.voided);
  const coopMembers = members
    .filter((m) => !m.isNonMember)
    .sort((a, b) => a.fullName.localeCompare(b.fullName));

  const rows: CoopMemberRow[] = coopMembers.map((member) => {
    let initialShare = 0;
    let additionalShare = 0;
    let subsCapital = 0;
    let cbu = 0;
    let savingsDeposited = 0;
    let savingsWithdrawn = 0;

    for (const entry of activeEntries) {
      if (!entryBelongsToMember(entry, member)) continue;
      const amt = Number(entry.amount) || 0;
      if (amt <= 0) continue;

      if (entry.type === 'contribution' && entry.direction === 'inflow') {
        switch (entry.category) {
          case 'coop_initial_share':
            initialShare = addMoney(initialShare, amt);
            break;
          case 'coop_subs_capital':
            subsCapital = addMoney(subsCapital, amt);
            break;
          case 'coop_cbu':
            cbu = addMoney(cbu, amt);
            break;
          case 'coop_additional_share':
          default:
            additionalShare = addMoney(additionalShare, amt);
            break;
        }
      } else if (isCoopSavingsDeposit(entry)) {
        savingsDeposited = addMoney(savingsDeposited, amt);
      } else if (isCoopSavingsWithdrawal(entry)) {
        savingsWithdrawn = addMoney(savingsWithdrawn, amt);
      }
    }

    const totalShare = roundMoney(addMoney(initialShare, additionalShare, subsCapital, cbu));
    const netSavings = roundMoney(subtractMoney(savingsDeposited, savingsWithdrawn));
    const totalEquity = roundMoney(addMoney(totalShare, netSavings));

    return {
      memberId: member.id,
      memberName: member.fullName,
      joinedDate: member.joinedDate,
      status: member.status,
      initialShare,
      additionalShare,
      subsCapital,
      cbu,
      totalShare,
      savingsDeposited,
      savingsWithdrawn,
      netSavings,
      totalEquity,
    };
  });

  const sumCol = (fn: (r: CoopMemberRow) => number) =>
    roundMoney(rows.reduce((sum, r) => addMoney(sum, fn(r)), 0));

  const totalInitialShare = sumCol((r) => r.initialShare);
  const totalAdditionalShare = sumCol((r) => r.additionalShare);
  const totalSubsCapital = sumCol((r) => r.subsCapital);
  const totalCbu = sumCol((r) => r.cbu);
  const totalShareCapital = roundMoney(
    addMoney(totalInitialShare, totalAdditionalShare, totalSubsCapital, totalCbu)
  );
  const totalSavingsDeposited = sumCol((r) => r.savingsDeposited);
  const totalSavingsWithdrawn = sumCol((r) => r.savingsWithdrawn);
  const totalNetSavings = roundMoney(subtractMoney(totalSavingsDeposited, totalSavingsWithdrawn));
  const grandTotalEquity = roundMoney(addMoney(totalShareCapital, totalNetSavings));

  return {
    rows,
    totalInitialShare,
    totalAdditionalShare,
    totalSubsCapital,
    totalCbu,
    totalShareCapital,
    totalSavingsDeposited,
    totalSavingsWithdrawn,
    totalNetSavings,
    grandTotalEquity,
  };
}

function escapeHtml(val: string): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtNum(n: number): string {
  if (!n) return '-';
  const abs = Math.abs(n).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return n < 0 ? `(${abs})` : abs;
}

/**
 * Generates an Excel-compatible (.xls) Capital Share & Savings Reconciliation
 * sheet matching the NECCO cooperative workbook columns and totals rows.
 */
export function buildCoopReconciliationExcelHtml(
  orgName: string,
  asOfDate: string,
  summary: CoopReconciliationSummary
): string {
  const rowsHtml = summary.rows
    .map(
      (r) => `<tr>
        <td>${escapeHtml(r.joinedDate || '')}</td>
        <td>${escapeHtml(r.memberName)}</td>
        <td style="text-align:right">${fmtNum(r.initialShare)}</td>
        <td style="text-align:right">${fmtNum(r.additionalShare)}</td>
        <td style="text-align:right">${fmtNum(r.subsCapital)}</td>
        <td style="text-align:right">${fmtNum(r.cbu)}</td>
        <td style="text-align:right;font-weight:bold">${fmtNum(r.totalShare)}</td>
        <td style="text-align:right">${fmtNum(r.savingsDeposited)}</td>
        <td style="text-align:right">${fmtNum(r.savingsWithdrawn)}</td>
        <td style="text-align:right;font-weight:bold">${fmtNum(r.netSavings)}</td>
        <td style="text-align:right;font-weight:bold">${fmtNum(r.totalEquity)}</td>
      </tr>`
    )
    .join('\n');

  const totalsCells = `
    <td style="text-align:right;font-weight:bold">${fmtNum(summary.totalInitialShare)}</td>
    <td style="text-align:right;font-weight:bold">${fmtNum(summary.totalAdditionalShare)}</td>
    <td style="text-align:right;font-weight:bold">${fmtNum(summary.totalSubsCapital)}</td>
    <td style="text-align:right;font-weight:bold">${fmtNum(summary.totalCbu)}</td>
    <td style="text-align:right;font-weight:bold">${fmtNum(summary.totalShareCapital)}</td>
    <td style="text-align:right;font-weight:bold">${fmtNum(summary.totalSavingsDeposited)}</td>
    <td style="text-align:right;font-weight:bold">${fmtNum(summary.totalSavingsWithdrawn)}</td>
    <td style="text-align:right;font-weight:bold">${fmtNum(summary.totalNetSavings)}</td>
    <td style="text-align:right;font-weight:bold">${fmtNum(summary.grandTotalEquity)}</td>
  `;

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  body { font-family: Arial, sans-serif; font-size: 11px; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #d4d4d8; padding: 4px 6px; }
  th { background: #f4f4f5; font-weight: bold; text-align: center; }
  .title { font-size: 14px; font-weight: bold; text-align: center; border: none; }
  .subtitle { font-size: 11px; font-weight: bold; text-align: center; border: none; padding-bottom: 8px; }
  .totals { background: #ecfdf5; }
</style>
</head>
<body>
<table>
  <tr><td colspan="11" class="title">${escapeHtml(orgName.toUpperCase())}</td></tr>
  <tr><td colspan="11" class="subtitle">CAPITAL SHARE &amp; SAVINGS AS OF ${escapeHtml(asOfDate)}</td></tr>
  <tr class="totals"><td colspan="2" style="font-weight:bold">SUMMARY TOTALS</td>${totalsCells}</tr>
  <tr>
    <th>Date</th>
    <th>Name</th>
    <th>Initial / Prior Share</th>
    <th>Additional Share</th>
    <th>Subs Capital</th>
    <th>CBU</th>
    <th>Total Share</th>
    <th>Savings</th>
    <th>Withdrawn</th>
    <th>Net Savings</th>
    <th>Total</th>
  </tr>
  ${rowsHtml}
  <tr class="totals"><td colspan="2" style="font-weight:bold">GRAND TOTAL (${summary.rows.length} members)</td>${totalsCells}</tr>
</table>
</body>
</html>`;
}
