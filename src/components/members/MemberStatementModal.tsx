import React, { useMemo, useState } from 'react';
import {
  Copy,
  Check,
  Printer,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { BrandMark } from '../common/BrandMark';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { calculateLoanSummary } from '../../services/interestEngine';
import { calculateDividendSummary } from '../../services/dividendEngine';
import { calculateShareInterest } from '../../services/shareInterestEngine';
import {
  formatCurrency,
  formatDate,
  formatShares,
  calculateShares,
  DEFAULT_SHARE_VALUE,
  toISODateString,
} from '../../utils/formatters';
import type { UserProfile } from '../../types';
import { cn } from '../../utils/cn';

export interface MemberStatementModalProps {
  member: UserProfile | null;
  isOpen: boolean;
  onClose: () => void;
}

function matchesMember(
  member: UserProfile,
  entryId?: string,
  entryName?: string
): boolean {
  if (entryId && entryId === member.id) return true;
  if (
    entryName &&
    member.fullName &&
    entryName.trim().toLowerCase() === member.fullName.trim().toLowerCase()
  ) {
    return true;
  }
  return false;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export const MemberStatementModal: React.FC<MemberStatementModalProps> = ({
  member,
  isOpen,
  onClose,
}) => {
  const { members, fundEntries, loans, settings } = useData();
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);

  const currency = settings.currencySymbol || '₱';
  const shareValue = settings.shareValue || DEFAULT_SHARE_VALUE;
  const orgName = settings.organizationName || 'Huluga Community Fund';
  const todayIso = toISODateString(new Date());

  const statement = useMemo(() => {
    if (!member) return null;

    const memberTransactions = fundEntries
      .filter((e) => matchesMember(member, e.memberId, e.memberName))
      .sort((a, b) => b.date.localeCompare(a.date));

    const contributions = memberTransactions.filter((e) => e.type === 'contribution');
    const paidShareCapital = contributions.reduce((sum, e) => sum + (e.amount || 0), 0);
    const paidShares = contributions.reduce(
      (sum, e) => sum + (e.sharesCount ?? calculateShares(e.amount || 0, shareValue)),
      0
    );
    const committedShares = Math.round((member.committedShares || 0) * 100) / 100;
    const committedCapital =
      Math.round((member.committedCapital || committedShares * shareValue) * 100) / 100;

    const memberLoans = loans
      .filter((l) => matchesMember(member, l.borrowerId, l.borrowerName))
      .map((loan) => ({ loan, summary: calculateLoanSummary(loan) }));

    const activeLoans = memberLoans.filter(
      ({ loan, summary }) => loan.status !== 'paid' && !summary.isFullyPaid
    );
    const completedLoansCount = memberLoans.length - activeLoans.length;

    const totalRemainingPrincipal = activeLoans.reduce(
      (sum, { summary }) => sum + summary.remainingPrincipal,
      0
    );
    const totalUnpaidInterest = activeLoans.reduce(
      (sum, { summary }) => sum + summary.unpaidInterest,
      0
    );
    const totalPayoff = activeLoans.reduce(
      (sum, { summary }) => sum + summary.totalPayoffAmount,
      0
    );

    const dividendSummary = calculateDividendSummary({
      members: members.length > 0 ? members : [member],
      fundEntries,
      loans,
      settings,
    });
    const dividendRow = dividendSummary.memberRows.find(
      (r) =>
        r.memberId === member.id ||
        r.memberName.trim().toLowerCase() === member.fullName.trim().toLowerCase()
    );

    const shareInterest = calculateShareInterest({
      member,
      fundEntries,
      monthlyRate: settings.defaultMonthlyInterestRate ?? 10,
      shareValue,
    });

    const isGoodStanding = activeLoans.length === 0 && totalPayoff <= 0;

    return {
      memberTransactions,
      paidShareCapital,
      paidShares,
      committedShares,
      committedCapital,
      memberLoans,
      activeLoans,
      completedLoansCount,
      totalRemainingPrincipal,
      totalUnpaidInterest,
      totalPayoff,
      ownershipPercent: dividendRow?.ownershipPercent ?? 0,
      dividendPoints: dividendRow?.points ?? 0,
      dividendPercent: dividendRow?.dividendPercent ?? 0,
      estimatedDividend: dividendRow?.dividendEarned ?? 0,
      loanDeduction: dividendRow?.loanDeduction ?? 0,
      netPayout: dividendRow?.netPayout ?? 0,
      dividendDate: dividendSummary.cycleEnd,
      shareInterest,
      estimatedYearEndReturn: dividendRow?.totalYearEndReturn ?? paidShareCapital,
      isGoodStanding,
    };
  }, [member, members, fundEntries, loans, settings, shareValue]);

  if (!member || !statement) return null;

  const buildPlainTextSOA = () => {
    const lines = [
      `=== ${orgName.toUpperCase()} ===`,
      `STATEMENT OF ACCOUNT (${formatDate(todayIso)})`,
      `Member: ${member.fullName} (@${member.username})`,
      `Status: ${statement.isGoodStanding ? 'Good Standing (No Active Loan Balance)' : 'Active Loan Balance'}`,
      ``,
      `SHARE CAPITAL`,
      `- Paid-Up Share Capital (On Hand): ${formatCurrency(statement.paidShareCapital, currency)}`,
      `- Paid Shares: ${formatShares(statement.paidShares)} (@ ${formatCurrency(shareValue, currency)}/share)`,
      ...(statement.committedShares > 0
        ? [
            `- Committed Share Capital (Unpaid · Not On Hand): ${formatCurrency(statement.committedCapital, currency)} (${formatShares(statement.committedShares)})`,
          ]
        : []),
      ...(statement.committedShares > 0 || statement.shareInterest.owed > 0
        ? [
            `- Committed Share Interest Owed: ${formatCurrency(statement.shareInterest.owed, currency)}`,
            ...(statement.shareInterest.nextDueDate
              ? [
                  `- Next Share Interest: ${formatCurrency(statement.shareInterest.nextDueAmount, currency)} on ${formatDate(statement.shareInterest.nextDueDate)}`,
                ]
              : []),
          ]
        : []),
      `- Pool Ownership: ${statement.ownershipPercent.toFixed(1)}%`,
      `- Dividend Points: ${statement.dividendPoints} (${statement.dividendPercent.toFixed(1)}% of all points)`,
      `- Est. Dividend (${formatDate(statement.dividendDate)}): ${formatCurrency(statement.estimatedDividend, currency)}`,
      `- Less Unpaid Loan: ${formatCurrency(statement.loanDeduction, currency)}`,
      `- Est. Net Payout: ${formatCurrency(statement.netPayout, currency)}`,
      ``,
      `LOAN STANDING`,
      `- Active Loans: ${statement.activeLoans.length}`,
      `- Remaining Principal: ${formatCurrency(statement.totalRemainingPrincipal, currency)}`,
      `- Unpaid Interest: ${formatCurrency(statement.totalUnpaidInterest, currency)}`,
      `- Total Payoff Balance: ${formatCurrency(statement.totalPayoff, currency)}`,
      `- Completed Loans: ${statement.completedLoansCount}`,
    ];

    if (statement.memberTransactions.length > 0) {
      lines.push(``, `RECENT LEDGER ACTIVITY (Latest 5)`);
      statement.memberTransactions.slice(0, 5).forEach((tx) => {
        const sign = tx.direction === 'inflow' ? '+' : '-';
        lines.push(
          `- ${formatDate(tx.date)} | ${tx.description} | ${sign}${formatCurrency(tx.amount, currency)}`
        );
      });
    }

    return lines.join('\n');
  };

  const handleCopySOA = async () => {
    const ok = await copyTextToClipboard(buildPlainTextSOA());
    if (ok) {
      setCopied(true);
      showToast('Statement of Account copied to clipboard.', 'success');
      window.setTimeout(() => setCopied(false), 2500);
    } else {
      showToast('Could not copy automatically. Try printing or saving as PDF.', 'error');
    }
  };

  const handlePrintSOA = () => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Statement of Account (SOA)"
      description={`${orgName} · Generated ${formatDate(todayIso)}`}
      size="lg"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="rounded-xl"
              onClick={handleCopySOA}
              icon={copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              data-testid="copy-statement-btn"
            >
              {copied ? 'Copied' : 'Copy Summary'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="rounded-xl"
              onClick={handlePrintSOA}
              icon={<Printer className="w-3.5 h-3.5" />}
              data-testid="print-statement-btn"
            >
              Print / PDF
            </Button>
          </div>
          <Button variant="primary" size="sm" className="rounded-xl" onClick={onClose}>
            Done
          </Button>
        </div>
      }
    >
      <div className="space-y-5" data-testid="member-statement-modal-content">
        {/* Official Member Header + Standing Badge */}
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-850/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <BrandMark size="md" />
            <div>
              <h3 className="text-base font-bold text-zinc-950 dark:text-zinc-50">
                {member.fullName}
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono">
                @{member.username} · Joined {formatDate(member.joinedDate)}
              </p>
            </div>
          </div>

          {statement.isGoodStanding ? (
            <div
              data-testid="soa-good-standing-badge"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 text-xs font-semibold text-emerald-800 dark:text-emerald-300 self-start sm:self-auto"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Good Standing · No Active Debt</span>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 text-xs font-semibold text-amber-800 dark:text-amber-300 self-start sm:self-auto">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Active Loan Balance</span>
            </div>
          )}
        </div>

        {/* Share Capital & Loan Balance Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Share Capital Summary
            </div>
            <div className="text-2xl font-bold font-mono tabular-nums text-zinc-950 dark:text-zinc-50">
              {formatCurrency(statement.paidShareCapital, currency)}
            </div>
            <dl className="space-y-1 text-xs border-t border-zinc-100 dark:border-zinc-800 pt-2.5">
              <div className="flex justify-between">
                <dt className="text-zinc-500 dark:text-zinc-400">Verified Paid Shares</dt>
                <dd className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
                  {formatShares(statement.paidShares)}
                </dd>
              </div>
              {statement.committedShares > 0 && (
                <div className="flex justify-between">
                  <dt className="text-amber-700 dark:text-amber-400">Committed (Unpaid · Not On Hand)</dt>
                  <dd className="font-mono font-semibold text-amber-700 dark:text-amber-400">
                    {formatCurrency(statement.committedCapital, currency)} ({formatShares(statement.committedShares)})
                  </dd>
                </div>
              )}
              {(statement.committedShares > 0 || statement.shareInterest.owed > 0) && (
                <div className="flex justify-between gap-3" data-testid="statement-share-interest">
                  <dt className="text-zinc-500 dark:text-zinc-400">Share Interest</dt>
                  <dd
                    className={cn(
                      'font-mono font-medium text-right',
                      statement.shareInterest.owed > 0
                        ? 'text-rose-700 dark:text-rose-400'
                        : 'text-zinc-900 dark:text-zinc-100'
                    )}
                  >
                    {statement.shareInterest.owed > 0
                      ? `${formatCurrency(statement.shareInterest.owed, currency)} owed`
                      : statement.shareInterest.nextDueDate
                        ? `Paid · next ${formatDate(statement.shareInterest.nextDueDate)}`
                        : 'Paid'}
                  </dd>
                </div>
              )}
              <div className="flex justify-between">
                <dt className="text-zinc-500 dark:text-zinc-400">Pool Ownership</dt>
                <dd className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
                  {statement.ownershipPercent.toFixed(1)}%
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-zinc-500 dark:text-zinc-400">Dividend Points</dt>
                <dd className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
                  {statement.dividendPoints} ({statement.dividendPercent.toFixed(1)}%)
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-zinc-500 dark:text-zinc-400">Est. Year-End Dividend</dt>
                <dd className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(statement.estimatedDividend, currency)}
                </dd>
              </div>
              {statement.loanDeduction > 0 && (
                <div className="flex justify-between">
                  <dt className="text-zinc-500 dark:text-zinc-400">Est. Net Payout (after loan)</dt>
                  <dd className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                    {formatCurrency(statement.netPayout, currency)}
                  </dd>
                </div>
              )}
            </dl>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-2.5">
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Loan Obligation Summary
            </div>
            <div
              className={cn(
                'text-2xl font-bold font-mono tabular-nums',
                statement.totalPayoff > 0
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              )}
            >
              {formatCurrency(statement.totalPayoff, currency)}
            </div>
            <dl className="space-y-1 text-xs border-t border-zinc-100 dark:border-zinc-800 pt-2.5">
              <div className="flex justify-between">
                <dt className="text-zinc-500 dark:text-zinc-400">Remaining Principal</dt>
                <dd className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
                  {formatCurrency(statement.totalRemainingPrincipal, currency)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-zinc-500 dark:text-zinc-400">Accrued Unpaid Interest</dt>
                <dd className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
                  {formatCurrency(statement.totalUnpaidInterest, currency)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-zinc-500 dark:text-zinc-400">Completed Loans</dt>
                <dd className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
                  {statement.completedLoansCount}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        {/* Itemized Recent Ledger */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Account Ledger History
            </h4>
            <Badge variant="zinc" size="sm">
              {statement.memberTransactions.length}{' '}
              {statement.memberTransactions.length === 1 ? 'entry' : 'entries'}
            </Badge>
          </div>

          {statement.memberTransactions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 p-5 text-center text-xs text-zinc-500 dark:text-zinc-400">
              No recorded contributions or loan transactions yet.
            </div>
          ) : (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-zinc-50 dark:bg-zinc-850 border-b border-zinc-200 dark:border-zinc-800 text-[10px] uppercase tracking-wider text-zinc-500">
                    <tr>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Description</th>
                      <th className="py-2.5 px-3">Ref #</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {statement.memberTransactions.slice(0, 15).map((tx) => {
                      const isInflow = tx.direction === 'inflow';
                      return (
                        <tr key={tx.id}>
                          <td className="py-2 px-3 font-mono text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                            {formatDate(tx.date)}
                          </td>
                          <td className="py-2 px-3 text-zinc-800 dark:text-zinc-200">
                            {tx.description}
                          </td>
                          <td className="py-2 px-3 font-mono text-zinc-500 whitespace-nowrap">
                            {tx.referenceNo || '—'}
                          </td>
                          <td
                            className={cn(
                              'py-2 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap',
                              isInflow
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-700 dark:text-rose-400'
                            )}
                          >
                            {isInflow ? '+' : '-'}
                            {formatCurrency(tx.amount, currency)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};
