import React, { useMemo, useState } from 'react';
import { KeyRound, Copy, Check } from 'lucide-react';
import { Card } from '../common/Card';
import { Badge } from '../common/Badge';
import { useData } from '../../context/DataContext';
import { calculateLoanSummary } from '../../services/interestEngine';
import { getMemberDueStatus } from '../../utils/paymentAlerts';
import { calculateCreditScore } from '../../utils/creditScore';
import { CreditScoreBadge } from '../common/CreditScoreBadge';
import {
  formatCurrency,
  formatDate,
  DEFAULT_SHARE_VALUE,
  calculateShares,
  formatShares,
} from '../../utils/formatters';
import type { UserProfile } from '../../types';
import { cn } from '../../utils/cn';

export interface MemberCardProps {
  member: UserProfile;
  totalContributed?: number;
  activeLoanBalance?: number;
  activePrincipal?: number;
  unpaidInterest?: number;
  onInspect?: (member: UserProfile) => void;
  className?: string;
}

export function getInitials(fullName: string, username: string): string {
  if (fullName && fullName.trim()) {
    const cleanName = fullName.replace(/\(.*?\)/g, '').trim();
    const parts = cleanName.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    if (parts.length === 1 && parts[0].length >= 2) {
      return parts[0].slice(0, 2).toUpperCase();
    }
    if (parts.length === 1) {
      return parts[0][0].toUpperCase();
    }
  }
  return (username || 'M').slice(0, 2).toUpperCase();
}

export const MemberCard: React.FC<MemberCardProps> = ({
  member,
  totalContributed,
  activeLoanBalance,
  activePrincipal,
  unpaidInterest,
  onInspect,
  className,
}) => {
  const { fundEntries, shareRequests = [], loans, settings } = useData();
  const shareValue = settings?.shareValue || DEFAULT_SHARE_VALUE;
  const currency = settings?.currencySymbol || '₱';

  const pendingCommittedShares = useMemo(() => {
    return shareRequests
      .filter(
        (r) =>
          r.status === 'pending' &&
          r.requestType === 'committed' &&
          (r.memberId === member.id ||
            (r.memberName &&
              member.fullName &&
              r.memberName.trim().toLowerCase() === member.fullName.trim().toLowerCase()))
      )
      .reduce((sum, r) => sum + r.sharesCount, 0);
  }, [shareRequests, member]);

  const { computedContributed, computedShares } = useMemo(() => {
    const matching = fundEntries.filter(
      (e) =>
        e.type === 'contribution' &&
        (e.memberId === member.id ||
          (e.memberName &&
            member.fullName &&
            e.memberName.trim().toLowerCase() === member.fullName.trim().toLowerCase()))
    );
    const amount = matching.reduce((sum, e) => sum + (e.amount || 0), 0);
    const shares = matching.reduce(
      (sum, e) => sum + (e.sharesCount ?? calculateShares(e.amount || 0, shareValue)),
      0
    );
    return { computedContributed: amount, computedShares: shares };
  }, [fundEntries, member, shareValue]);

  const computedLoanMetrics = useMemo(() => {
    let principal = 0;
    let interest = 0;
    let payoff = 0;

    const memberLoans = loans.filter(
      (l) =>
        l.borrowerId === member.id ||
        (l.borrowerName &&
          member.fullName &&
          l.borrowerName.trim().toLowerCase() === member.fullName.trim().toLowerCase())
    );

    memberLoans.forEach((l) => {
      const summary = calculateLoanSummary(l);
      if (l.status !== 'paid' && !summary.isFullyPaid) {
        principal += summary.remainingPrincipal;
        interest += summary.unpaidInterest;
        payoff += summary.totalPayoffAmount;
      }
    });

    return {
      principal,
      interest,
      payoff,
      dueStatus: getMemberDueStatus(memberLoans),
    };
  }, [loans, member]);

  const creditScore = useMemo(
    () => calculateCreditScore(member, loans, fundEntries, []),
    [member, loans, fundEntries]
  );

  const finalContributed = totalContributed ?? computedContributed;
  const finalPrincipal = activePrincipal ?? computedLoanMetrics.principal;
  const finalInterest = unpaidInterest ?? computedLoanMetrics.interest;
  const finalActiveBalance = activeLoanBalance ?? (finalPrincipal + finalInterest);

  const initials = getInitials(member.fullName, member.username);
  const [showCredentials, setShowCredentials] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopyCredentials = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const text = `Username: ${member.username}\nPassword: ${member.generatedPassword || 'Set by user'}`;
    try {
      await navigator.clipboard?.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in non-HTTPS or test environments
    }
  };

  return (
    <Card
      data-testid={`member-card-${member.id}`}
      onClick={() => onInspect?.(member)}
      className={cn(
        'group flex flex-col justify-between p-5 transition-colors hover:border-zinc-300 dark:hover:border-zinc-700 cursor-pointer select-none bg-white dark:bg-zinc-900',
        className
      )}
    >
      <div>
        {/* Header: Full member name gets breathing room; only non-default role/status shows a quiet tag */}
        <div className="flex items-start justify-between gap-3 pb-4">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-full bg-zinc-100 dark:bg-zinc-850 border border-zinc-200/80 dark:border-zinc-800 flex items-center justify-center text-xs font-medium text-zinc-600 dark:text-zinc-300 shrink-0"
              data-testid={`member-avatar-${member.id}`}
              aria-label={`${member.fullName} avatar`}
            >
              <span>{initials}</span>
            </div>

            <div className="min-w-0">
              <h3 className="text-[15px] font-semibold text-zinc-950 dark:text-zinc-50 tracking-[-0.01em] leading-snug group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors">
                {member.fullName}
              </h3>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                <span>@{member.username}</span>
                {member.phoneNumber && (
                  <span className="tabular-nums text-zinc-400 dark:text-zinc-500">
                    {member.phoneNumber}
                  </span>
                )}
              </div>
              {member.isNonMember && member.sponsorMemberName && (
                <div
                  className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400"
                  data-testid={`member-sponsor-${member.id}`}
                >
                  Vouched by {member.sponsorMemberName}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
            {member.isNonMember ? (
              <Badge variant="amber" size="sm">
                Non-Member
              </Badge>
            ) : member.role === 'treasurer' ? (
              <Badge variant="indigo" size="sm">
                Treasurer
              </Badge>
            ) : null}

            {member.status !== 'active' && (
              <Badge variant="rose" size="sm">
                Suspended
              </Badge>
            )}
          </div>
        </div>

        {/* Clean 2-Column Financial Ledger (no grey inset box, calm ink hierarchy) */}
        <div className="grid grid-cols-2 gap-4 py-3.5 border-y border-zinc-200/75 dark:border-zinc-800/90">
          <div>
            <span className="text-xs text-zinc-500 dark:text-zinc-400 block">
              Contributed capital
            </span>
            <span
              className={cn(
                'text-base font-semibold tabular-nums mt-1 block',
                finalContributed > 0
                  ? 'text-zinc-950 dark:text-zinc-50'
                  : 'text-zinc-400 dark:text-zinc-500'
              )}
              data-testid={`member-equity-${member.id}`}
            >
              {formatCurrency(finalContributed, currency)}
            </span>
            <span
              className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums block mt-0.5"
              data-testid={`member-shares-${member.id}`}
            >
              {formatShares(totalContributed !== undefined ? calculateShares(totalContributed, shareValue) : computedShares)}
            </span>
            {(member.committedShares ?? 0) > 0 && (
              <span className="text-xs text-amber-700 dark:text-amber-400 tabular-nums block mt-0.5">
                +{formatShares(member.committedShares || 0)} committed
              </span>
            )}
            {pendingCommittedShares > 0 && (
              <span
                data-testid={`member-pending-committed-${member.id}`}
                className="text-xs text-amber-700/80 dark:text-amber-400/80 tabular-nums block mt-0.5"
              >
                +{formatShares(pendingCommittedShares)} pending
              </span>
            )}
          </div>

          <div>
            <span className="text-xs text-zinc-500 dark:text-zinc-400 block">
              Active loan balance
            </span>
            <span
              className={cn(
                'text-base font-semibold tabular-nums mt-1 block',
                finalActiveBalance > 0
                  ? 'text-zinc-950 dark:text-zinc-50'
                  : 'text-zinc-400 dark:text-zinc-500'
              )}
              data-testid={`member-active-loan-${member.id}`}
            >
              {formatCurrency(finalActiveBalance)}
            </span>
            {finalInterest > 0 && (
              <span className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums block mt-0.5">
                {formatCurrency(finalPrincipal)} principal
              </span>
            )}
            {computedLoanMetrics.dueStatus && (
              <span
                className={cn(
                  'inline-block mt-0.5 text-xs font-medium',
                  computedLoanMetrics.dueStatus.hasUnpaidInterest
                    ? 'text-rose-700 dark:text-rose-400'
                    : computedLoanMetrics.dueStatus.daysUntilDue <= 7
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-zinc-500 dark:text-zinc-400'
                )}
                data-testid={`member-due-badge-${member.id}`}
              >
                {computedLoanMetrics.dueStatus.hasUnpaidInterest
                  ? 'Overdue'
                  : computedLoanMetrics.dueStatus.dueCountdownLabel}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Quiet Footer: Standing + Joined date on left, subtle actions on right */}
      <div className="space-y-2 pt-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 text-xs text-zinc-500 dark:text-zinc-400 min-w-0">
            <CreditScoreBadge creditScore={creditScore} size="sm" memberName={member.fullName} />
            <span className="truncate text-zinc-400 dark:text-zinc-500">
              {formatDate(member.joinedDate)}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowCredentials((prev) => !prev);
              }}
              data-testid={`toggle-credentials-${member.id}`}
              aria-label="Toggle login credentials"
              title="View login credentials"
              className={cn(
                'p-1.5 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 cursor-pointer',
                showCredentials
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 dark:text-zinc-500 dark:hover:text-zinc-200 dark:hover:bg-zinc-800'
              )}
            >
              <KeyRound className="w-3.5 h-3.5 stroke-[1.7]" />
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onInspect?.(member);
              }}
              data-testid={`inspect-member-btn-${member.id}`}
              className="text-xs font-medium text-zinc-700 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-zinc-50 px-2 py-1 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 cursor-pointer"
            >
              View Profile
            </button>
          </div>
        </div>

        {showCredentials && (
          <div
            onClick={(e) => e.stopPropagation()}
            data-testid={`member-credentials-${member.id}`}
            className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-850 px-3 py-2 flex items-center justify-between gap-2 text-xs tabular-nums"
          >
            <div className="min-w-0 space-y-0.5">
              <div className="truncate text-zinc-500 dark:text-zinc-400">
                User:{' '}
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {member.username}
                </span>
              </div>
              <div className="truncate text-zinc-500 dark:text-zinc-400">
                Pass:{' '}
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {member.generatedPassword || 'Set by user'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyCredentials}
              data-testid={`copy-credentials-${member.id}`}
              aria-label="Copy login credentials"
              title="Copy credentials"
              className="p-1.5 rounded text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/70 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-zinc-700 transition-colors shrink-0 cursor-pointer"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        )}
      </div>
    </Card>
  );
};
