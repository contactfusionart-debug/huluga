import React, { useState, useMemo, useEffect } from 'react';
import {
  Users,
  UserPlus,
  Link2,
  Search,
  HandCoins,
  Wallet,
  ShieldCheck,
  X,
  LayoutGrid,
  List,
  Eye,
  Phone,
  AlertTriangle,
  BellRing,
  Clock,
  PiggyBank,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { PageHeader } from '../components/common/PageHeader';
import { EmptyState } from '../components/common/EmptyState';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '../components/common/Table';
import { MemberCard, getInitials } from '../components/members/MemberCard';
import { MemberDetailModal } from '../components/members/MemberDetailModal';
import { EnrollMemberModal } from '../components/members/EnrollMemberModal';
import { useNavigate } from 'react-router-dom';
import { calculateLoanSummary } from '../services/interestEngine';
import { buildCoopReconciliation } from '../services/coopAccounting';
import { getMemberDueStatus, type MemberDueStatus } from '../utils/paymentAlerts';
import { calculateCreditScore } from '../utils/creditScore';
import { CreditScoreBadge } from '../components/common/CreditScoreBadge';
import {
  formatCurrency,
  formatDate,
  formatShares,
  calculateShares,
  DEFAULT_SHARE_VALUE,
} from '../utils/formatters';
import type { UserProfile } from '../types';
import { cn } from '../utils/cn';

export interface MembersPageProps {
  className?: string;
}

export type MemberRoleTab = 'all' | 'treasurer' | 'member' | 'non-member';

export const MembersPage: React.FC<MembersPageProps> = ({ className }) => {
  const { isTreasurer } = useAuth();
  const { members, fundEntries, loans, settings, dataSource } = useData();
  const shareValue = settings?.shareValue || DEFAULT_SHARE_VALUE;
  const currency = settings?.currencySymbol || '₱';
  const isCoopGroup = settings?.groupType === 'coop';
  const needsGroupSetup = dataSource === 'supabase' && !settings?.activeGroupId;

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [roleTab, setRoleTab] = useState<MemberRoleTab>('all');
  const [viewMode, setViewMode] = useState<'card' | 'list'>(() =>
    settings?.groupType === 'coop' ? 'list' : 'card'
  );

  useEffect(() => {
    setViewMode(isCoopGroup ? 'list' : 'card');
  }, [isCoopGroup]);
  const [selectedMember, setSelectedMember] = useState<UserProfile | null>(null);
  const [isEnrollModalOpen, setIsEnrollModalOpen] = useState<boolean>(false);
  const navigate = useNavigate();

  const memberMetricsMap = useMemo(() => {
    const map = new Map<
      string,
      {
        contributed: number;
        shares: number;
        payoff: number;
        principal: number;
        dueStatus: MemberDueStatus | null;
      }
    >();
    members.forEach((member) => {
      const matchingEntries = fundEntries.filter(
        (e) =>
          e.type === 'contribution' &&
          (e.memberId === member.id ||
            (e.memberName &&
              member.fullName &&
              e.memberName.trim().toLowerCase() === member.fullName.trim().toLowerCase()))
      );
      const contributed = matchingEntries.reduce((sum, e) => sum + (e.amount || 0), 0);
      const shares = matchingEntries.reduce(
        (sum, e) => sum + (e.sharesCount ?? calculateShares(e.amount || 0, shareValue)),
        0
      );

      let principal = 0;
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
          payoff += summary.totalPayoffAmount;
        }
      });

      map.set(member.id, {
        contributed,
        shares,
        payoff,
        principal,
        dueStatus: getMemberDueStatus(memberLoans),
      });
    });
    return map;
  }, [members, fundEntries, loans, shareValue]);

  // Active Borrowers Set (members with active loans that are not fully paid)
  const activeBorrowerIds = useMemo(() => {
    const ids = new Set<string>();
    loans.forEach((l) => {
      const summary = calculateLoanSummary(l);
      if (l.status !== 'paid' && !summary.isFullyPaid) {
        if (l.borrowerId) ids.add(l.borrowerId);
        const matched = members.find(
          (m) =>
            m.id === l.borrowerId ||
            (l.borrowerName &&
              m.fullName &&
              l.borrowerName.toLowerCase().trim() === m.fullName.toLowerCase().trim())
        );
        if (matched) ids.add(matched.id);
      }
    });
    return ids;
  }, [loans, members]);

  // Summary Metrics (exclude external non-member borrowers from cooperative member counts)
  const cooperativeMembers = useMemo(
    () => members.filter((m) => !m.isNonMember),
    [members]
  );
  const nonMembers = useMemo(
    () => members.filter((m) => m.isNonMember),
    [members]
  );
  const totalMembers = cooperativeMembers.length;
  const activeBorrowersCount = activeBorrowerIds.size;

  const coopReconciliation = useMemo(
    () => (isCoopGroup ? buildCoopReconciliation(members, fundEntries) : null),
    [isCoopGroup, members, fundEntries]
  );

  const coopRowByMemberId = useMemo(() => {
    const map = new Map<string, ReturnType<typeof buildCoopReconciliation>['rows'][number]>();
    if (coopReconciliation) {
      for (const row of coopReconciliation.rows) {
        map.set(row.memberId, row);
      }
    }
    return map;
  }, [coopReconciliation]);

  const totalMemberEquity = useMemo(() => {
    if (coopReconciliation) return coopReconciliation.totalShareCapital;
    return fundEntries
      .filter((e) => e.type === 'contribution')
      .reduce((sum, e) => sum + (e.amount || 0), 0);
  }, [fundEntries, coopReconciliation]);

  const treasurersCount = useMemo(() => {
    return cooperativeMembers.filter((m) => m.role === 'treasurer').length;
  }, [cooperativeMembers]);

  const regularMembersCount = totalMembers - treasurersCount;

  // Filter members by role tab and search query
  const filteredMembers = useMemo(() => {
    const query = searchQuery.trim().toLowerCase().replace(/^@/, '');

    return members.filter((m) => {
      // Role / membership filter
      if (roleTab === 'non-member') {
        if (!m.isNonMember) return false;
      } else {
        if (m.isNonMember) return false;
        if (roleTab === 'treasurer' && m.role !== 'treasurer') {
          return false;
        }
        if (roleTab === 'member' && m.role !== 'member') {
          return false;
        }
      }

      // Search filter
      if (!query) return true;
      const matchName = m.fullName.toLowerCase().includes(query);
      const matchUsername = m.username.toLowerCase().includes(query);
      return matchName || matchUsername;
    });
  }, [members, roleTab, searchQuery]);

  return (
    <div className={cn('space-y-6', className)} data-testid="members-page">
      {/* Page Header */}
      <PageHeader
        title="Member Directory"
        description={
          isTreasurer
            ? 'View registered members, track contributed capital equity, monitor borrowing status, and manage administrative roles.'
            : 'Explore the Huluga community member roster, collective equity contributions, and borrowing history.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {isTreasurer && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigate('/my-groups')}
                  icon={<Link2 className="w-4 h-4" />}
                  data-testid="invite-member-button"
                >
                  Invite Member
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setIsEnrollModalOpen(true)}
                  disabled={needsGroupSetup}
                  title={needsGroupSetup ? 'Create a group in My Groups first' : undefined}
                  icon={<UserPlus className="w-4 h-4" />}
                  data-testid="enroll-member-button"
                >
                  Enroll Member
                </Button>
              </>
            )}
          </div>
        }
      />

      {needsGroupSetup && isTreasurer && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>Create or select your active Huluga group before enrolling members.</span>
          </div>
          <Button variant="primary" size="sm" onClick={() => navigate('/my-groups')}>
            Go to My Groups
          </Button>
        </div>
      )}

      {/* Unified Hairline-Divided Member Summary Strip */}
      <section
        aria-label="Member directory summary"
        className="rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xs overflow-hidden"
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-zinc-200/80 dark:divide-zinc-800">
          <div className="p-4 sm:p-5 border-r lg:border-r-0 border-zinc-200/80 dark:border-zinc-800" data-testid="stat-total-members">
            <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
              <Users className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
              <span>Total Members</span>
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-semibold font-mono tabular-nums tracking-[-0.02em] text-zinc-950 dark:text-zinc-50">
              {totalMembers}
            </div>
            <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {treasurersCount} treasurer{treasurersCount === 1 ? '' : 's'}, {regularMembersCount} member{regularMembersCount === 1 ? '' : 's'}
            </div>
          </div>

          <div className="p-4 sm:p-5" data-testid="stat-active-borrowers">
            <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
              <HandCoins className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
              <span>Active Borrowers</span>
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-semibold font-mono tabular-nums tracking-[-0.02em] text-zinc-950 dark:text-zinc-50">
              {activeBorrowersCount}
            </div>
            <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Members with active loans
            </div>
          </div>

          <div className="p-4 sm:p-5 border-r lg:border-r-0 border-zinc-200/80 dark:border-zinc-800" data-testid="stat-total-equity">
            <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
              <Wallet className="w-3.5 h-3.5 text-zinc-400 shrink-0 stroke-[1.7]" aria-hidden="true" />
              <span>{isCoopGroup ? 'Total Share Capital' : 'Total Member Equity'}</span>
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-semibold tabular-nums tracking-[-0.02em] text-zinc-950 dark:text-zinc-50 truncate">
              {formatCurrency(totalMemberEquity, currency)}
            </div>
            <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {isCoopGroup ? 'Paid-up share capital + CBU' : 'Sum of capital contributions'}
            </div>
          </div>

          <div className="p-4 sm:p-5" data-testid="stat-treasurers-count">
            <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {isCoopGroup ? (
                <PiggyBank className="w-3.5 h-3.5 text-sky-500 shrink-0" aria-hidden="true" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
              )}
              <span>{isCoopGroup ? 'Net Member Savings' : 'Treasurers'}</span>
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-semibold font-mono tabular-nums tracking-[-0.02em] text-zinc-950 dark:text-zinc-50 truncate">
              {isCoopGroup
                ? formatCurrency(coopReconciliation?.totalNetSavings ?? 0, currency)
                : treasurersCount}
            </div>
            <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {isCoopGroup
                ? `Total Equity: ${formatCurrency(coopReconciliation?.grandTotalEquity ?? 0, currency)}`
                : 'Active administrative stewards'}
            </div>
          </div>
        </div>
      </section>

      {/* Search and Role Filter Tabs */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
        {/* Role Tabs */}
        <div
          className="inline-flex items-center rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800/80 border border-zinc-200/80 dark:border-zinc-700/80 shrink-0 self-start sm:self-auto"
          role="tablist"
          aria-label="Member role filter tabs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={roleTab === 'all'}
            onClick={() => setRoleTab('all')}
            data-testid="tab-all"
            className={cn(
              'px-3 py-1.5 text-xs font-medium rounded-lg transition-colors select-none flex items-center gap-1.5',
              roleTab === 'all'
                ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 shadow-xs font-semibold'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
            )}
          >
            <span>All</span>
            <span className="font-mono text-[10px] tabular-nums px-1.5 py-0.5 rounded-full bg-zinc-200/70 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-300">
              {totalMembers}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={roleTab === 'treasurer'}
            onClick={() => setRoleTab('treasurer')}
            data-testid="tab-treasurers"
            className={cn(
              'px-3 py-1.5 text-xs font-medium rounded-lg transition-colors select-none flex items-center gap-1.5',
              roleTab === 'treasurer'
                ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 shadow-xs font-semibold'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
            )}
          >
            <span>Treasurers</span>
            <span className="font-mono text-[10px] tabular-nums px-1.5 py-0.5 rounded-full bg-zinc-200/70 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-300">
              {treasurersCount}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={roleTab === 'member'}
            onClick={() => setRoleTab('member')}
            data-testid="tab-members"
            className={cn(
              'px-3 py-1.5 text-xs font-medium rounded-lg transition-colors select-none flex items-center gap-1.5',
              roleTab === 'member'
                ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 shadow-xs font-semibold'
                : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
            )}
          >
            <span>Members</span>
            <span className="font-mono text-[10px] tabular-nums px-1.5 py-0.5 rounded-full bg-zinc-200/70 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-300">
              {regularMembersCount}
            </span>
          </button>

          {nonMembers.length > 0 && (
            <button
              type="button"
              role="tab"
              aria-selected={roleTab === 'non-member'}
              onClick={() => setRoleTab('non-member')}
              data-testid="tab-non-members"
              className={cn(
                'px-3 py-1.5 text-xs font-medium rounded-lg transition-colors select-none flex items-center gap-1.5',
                roleTab === 'non-member'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 shadow-xs font-semibold'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              )}
            >
              <span>Non-Members</span>
              <span className="font-mono text-[10px] tabular-nums px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300">
                {nonMembers.length}
              </span>
            </button>
          )}
        </div>

        {/* Search Input + Card/List View Switcher */}
        <div className="flex items-center gap-2 flex-1 sm:justify-end">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by name or @username..."
              data-testid="search-members-input"
              className="w-full pl-9 pr-8 py-1.5 text-xs sm:text-sm bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-zinc-300 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div
            className="inline-flex items-center rounded-lg bg-zinc-100 p-0.5 dark:bg-zinc-800/80 border border-zinc-200/80 dark:border-zinc-700/80 shrink-0"
            role="group"
            aria-label="Switch member view mode"
          >
            <button
              type="button"
              onClick={() => setViewMode('card')}
              aria-pressed={viewMode === 'card'}
              aria-label="Card view"
              data-testid="view-mode-card"
              className={cn(
                'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors',
                viewMode === 'card'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 shadow-xs'
                  : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              )}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Cards</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-pressed={viewMode === 'list'}
              aria-label="List view"
              data-testid="view-mode-list"
              className={cn(
                'inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors',
                viewMode === 'list'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 shadow-xs'
                  : 'text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              )}
            >
              <List className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">List</span>
            </button>
          </div>
        </div>
      </div>

      {/* Member Cards Grid / List View or Empty State */}
      {filteredMembers.length > 0 ? (
        viewMode === 'card' ? (
          <div
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6"
            data-testid="members-grid"
          >
            {filteredMembers.map((member) => (
              <MemberCard
                key={member.id}
                member={member}
                onInspect={(m) => setSelectedMember(m)}
              />
            ))}
          </div>
        ) : (
          <div
            className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-subtle overflow-hidden"
            data-testid="members-list"
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Member</TableHead>
                  {isCoopGroup ? (
                    <>
                      <TableHead className="text-right">Share Capital</TableHead>
                      <TableHead className="text-right">Net Savings</TableHead>
                      <TableHead className="text-right hidden md:table-cell">Total Equity</TableHead>
                    </>
                  ) : (
                    <>
                      <TableHead>Role &amp; Status</TableHead>
                      <TableHead className="text-right">Contributed Capital</TableHead>
                    </>
                  )}
                  <TableHead className="text-right">Active Loan Balance</TableHead>
                  {!isCoopGroup && <TableHead className="hidden md:table-cell">Joined</TableHead>}
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredMembers.map((member) => {
                  const metrics = memberMetricsMap.get(member.id) || {
                    contributed: 0,
                    shares: 0,
                    payoff: 0,
                    principal: 0,
                    dueStatus: null,
                  };
                  const coopRow = coopRowByMemberId.get(member.id);
                  const isSuspended = member.status === 'suspended';

                  return (
                    <TableRow key={member.id} data-testid={`member-list-row-${member.id}`}>
                      <TableCell>
                        <div className="flex items-center gap-2.5 min-w-[160px]">
                          <div className="w-8 h-8 rounded-full bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-xs font-bold text-zinc-700 dark:text-zinc-200 shrink-0">
                            {getInitials(member.fullName, member.username)}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                              <span className="truncate">{member.fullName}</span>
                              {metrics.dueStatus && (
                                <span
                                  title={
                                    metrics.dueStatus.hasUnpaidInterest
                                      ? 'Unpaid interest is overdue · settle with the Treasurer'
                                      : `${metrics.dueStatus.dueCountdownLabel} (${formatDate(metrics.dueStatus.nextDueDate)})`
                                  }
                                  className={cn(
                                    'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium shrink-0',
                                    metrics.dueStatus.hasUnpaidInterest
                                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                      : metrics.dueStatus.daysUntilDue <= 7
                                        ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                        : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'
                                  )}
                                  data-testid={`list-due-indicator-${member.id}`}
                                >
                                  {metrics.dueStatus.hasUnpaidInterest ? (
                                    <AlertTriangle className="w-3 h-3" />
                                  ) : metrics.dueStatus.daysUntilDue <= 7 ? (
                                    <BellRing className="w-3 h-3" />
                                  ) : (
                                    <Clock className="w-3 h-3" />
                                  )}
                                  <span>{metrics.dueStatus.dueCountdownLabel}</span>
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono truncate flex items-center gap-1.5">
                              <span>@{member.username}</span>
                              {member.phoneNumber && (
                                <span className="hidden sm:inline-flex items-center gap-0.5 text-zinc-400">
                                  · <Phone className="w-3 h-3" /> {member.phoneNumber}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </TableCell>
                      {isCoopGroup ? (
                        <>
                          <TableCell className="text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                              {formatCurrency(coopRow?.totalShare ?? metrics.contributed, currency)}
                            </div>
                            {(coopRow?.cbu || 0) > 0 && (
                              <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                                CBU {formatCurrency(coopRow!.cbu, currency)}
                              </div>
                            )}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="font-semibold text-sky-700 dark:text-sky-400">
                              {formatCurrency(coopRow?.netSavings ?? 0, currency)}
                            </div>
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums whitespace-nowrap hidden md:table-cell">
                            <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                              {formatCurrency(coopRow?.totalEquity ?? metrics.contributed, currency)}
                            </div>
                          </TableCell>
                        </>
                      ) : (
                        <>
                          <TableCell>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <CreditScoreBadge
                                creditScore={calculateCreditScore(member, loans, fundEntries, [])}
                                size="sm"
                              />
                              <Badge
                                variant={member.role === 'treasurer' ? 'indigo' : 'zinc'}
                                size="sm"
                                dot={member.role === 'treasurer'}
                              >
                                {member.role === 'treasurer' ? 'Treasurer' : 'Member'}
                              </Badge>
                              <Badge
                                variant={isSuspended ? 'rose' : 'emerald'}
                                size="sm"
                                dot
                              >
                                {isSuspended ? 'Suspended' : 'Active'}
                              </Badge>
                            </div>
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                              {formatCurrency(metrics.contributed, currency)}
                            </div>
                            <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                              {formatShares(metrics.shares)}
                            </div>
                          </TableCell>
                        </>
                      )}
                      <TableCell className="text-right font-mono tabular-nums whitespace-nowrap">
                        <div
                          className={cn(
                            'font-semibold',
                            metrics.payoff > 0
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-zinc-900 dark:text-zinc-100'
                          )}
                        >
                          {formatCurrency(metrics.payoff, currency)}
                        </div>
                        {metrics.principal > 0 && (
                          <div className="text-[11px] text-zinc-500">
                            ({formatCurrency(metrics.principal, currency)} principal)
                          </div>
                        )}
                      </TableCell>
                      {!isCoopGroup && (
                        <TableCell className="hidden md:table-cell text-xs text-zinc-500 whitespace-nowrap">
                          {formatDate(member.joinedDate)}
                        </TableCell>
                      )}
                      <TableCell className="text-right whitespace-nowrap">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setSelectedMember(member)}
                          icon={<Eye className="w-3.5 h-3.5" />}
                          data-testid={`inspect-member-list-btn-${member.id}`}
                        >
                          {isCoopGroup ? 'Passbook' : 'View Profile'}
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )
      ) : (
        <div data-testid="empty-search-state">
          <EmptyState
            icon={<Users className="w-6 h-6" />}
            title="No members found"
            description={
              searchQuery
                ? `No member profiles match your search "${searchQuery}".`
                : 'No members match the selected role filter.'
            }
            action={
              searchQuery || roleTab !== 'all'
                ? {
                    label: 'Clear search & filters',
                    onClick: () => {
                      setSearchQuery('');
                      setRoleTab('all');
                    },
                  }
                : undefined
            }
          />
        </div>
      )}

      {/* Member Detail & Profile Modal */}
      <MemberDetailModal
        member={selectedMember}
        isOpen={Boolean(selectedMember)}
        onClose={() => setSelectedMember(null)}
      />

      {/* Treasurer Enroll Member Modal */}
      <EnrollMemberModal
        isOpen={isEnrollModalOpen}
        onClose={() => setIsEnrollModalOpen(false)}
      />
    </div>
  );
};
