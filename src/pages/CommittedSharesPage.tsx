import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  X,
  Plus,
  Search,
  ClipboardCopy,
  ShieldCheck,
  AlertTriangle,
  Banknote,
  Percent,
  CheckCircle2,
  Clock,
  Eye,
  MessageSquareText,
  History,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { useToast } from '../context/ToastContext';
import { PageHeader } from '../components/common/PageHeader';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Modal } from '../components/common/Modal';
import { EmptyState } from '../components/common/EmptyState';
import { QuickCapitalModal } from '../components/funds/QuickCapitalModal';
import { MemberDetailModal } from '../components/members/MemberDetailModal';
import { getInitials } from '../components/members/MemberCard';
import {
  formatCurrency,
  formatDate,
  formatPercent,
  formatShares,
  calculateShares,
  DEFAULT_SHARE_VALUE,
  toISODateString,
} from '../utils/formatters';
import type { FundEntry, ShareRequest, UserProfile } from '../types';
import { cn } from '../utils/cn';

type CommittedFilter = 'all' | 'active' | 'pending' | 'interest_due' | 'settled';

interface MemberCommittedRow {
  member: UserProfile;
  activeShares: number;
  activeCapital: number;
  pendingShares: number;
  pendingCapital: number;
  pendingAdvanceInterest: number;
  pendingRequests: ShareRequest[];
  monthlyInterestDue: number;
  interestPaidTotal: number;
  interestPaidThisMonth: number;
  interestPaymentsCount: number;
  lastInterestPaidDate: string | null;
  settledCapital: number;
  settledShares: number;
  paidUpShares: number;
  paidUpCapital: number;
  interestStatus: 'paid_this_month' | 'due_this_month' | 'pending_advance' | 'settled';
  capitalStatus: 'unpaid' | 'partially_settled' | 'pending_activation' | 'fully_settled';
  settlementPercent: number;
}

const COMMITTED_INTEREST_RE = /(committed|share interest|advance interest)/i;
const COMMITTED_SETTLEMENT_RE = /committed share.*settl/i;

function matchesMember(
  entryMemberId: string | undefined,
  entryMemberName: string | undefined,
  member: UserProfile
): boolean {
  if (entryMemberId && entryMemberId === member.id) return true;
  if (entryMemberName && member.fullName) {
    return entryMemberName.trim().toLowerCase() === member.fullName.trim().toLowerCase();
  }
  return false;
}

function getCurrentMonthPrefix(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.focus();
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export const CommittedSharesPage: React.FC = () => {
  const { currentUser, isTreasurer } = useAuth();
  const {
    members,
    fundEntries,
    shareRequests = [],
    settings,
    reviewShareRequest,
    settleCommittedShares,
    addFundEntry,
  } = useData();
  const { showToast } = useToast();

  const currency = settings.currencySymbol || '₱';
  const shareValue = settings.shareValue || DEFAULT_SHARE_VALUE;
  const monthlyRate = settings.defaultMonthlyInterestRate ?? 10.0;
  const orgName = settings.organizationName || 'Huluga Community Fund';
  const currentMonthPrefix = getCurrentMonthPrefix();

  const [filter, setFilter] = useState<CommittedFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedSummary, setCopiedSummary] = useState(false);

  // Modals
  const [isQuickCapitalOpen, setIsQuickCapitalOpen] = useState(false);
  const [inspectMember, setInspectMember] = useState<UserProfile | null>(null);

  // Pending committed request final confirmation
  const [pendingConfirm, setPendingConfirm] = useState<{
    req: ShareRequest;
    action: 'approved' | 'rejected';
  } | null>(null);
  const [processingRequestId, setProcessingRequestId] = useState<string | null>(null);

  // Record Monthly Interest modal (2-step with final confirmation)
  const [interestModalRow, setInterestModalRow] = useState<MemberCommittedRow | null>(null);
  const [interestAmountInput, setInterestAmountInput] = useState('');
  const [interestRefInput, setInterestRefInput] = useState('');
  const [interestDateInput, setInterestDateInput] = useState(() => toISODateString(new Date()));
  const [interestConfirmStep, setInterestConfirmStep] = useState(false);
  const [isRecordingInterest, setIsRecordingInterest] = useState(false);

  // Settle Committed Capital modal (2-step with final confirmation)
  const [settleModalRow, setSettleModalRow] = useState<MemberCommittedRow | null>(null);
  const [settleSharesInput, setSettleSharesInput] = useState('');
  const [settleRefInput, setSettleRefInput] = useState('');
  const [settleConfirmStep, setSettleConfirmStep] = useState(false);
  const [isSettling, setIsSettling] = useState(false);

  // All pending committed share requests (awaiting advance interest verification)
  const pendingCommittedRequests = useMemo(() => {
    return shareRequests
      .filter((r) => r.status === 'pending' && r.requestType === 'committed')
      .sort((a, b) => (b.requestedDate || '').localeCompare(a.requestedDate || ''));
  }, [shareRequests]);

  // Committed-share-related fund ledger entries (interest deposits + capital settlements)
  const committedHistoryEntries = useMemo(() => {
    return fundEntries
      .filter((e) => {
        if (e.direction !== 'inflow') return false;
        if (e.type === 'deposit' && COMMITTED_INTEREST_RE.test(e.description || '')) return true;
        if (e.type === 'contribution' && COMMITTED_SETTLEMENT_RE.test(e.description || '')) return true;
        return false;
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [fundEntries]);

  // Build unified per-member committed share rows
  const memberRows = useMemo<MemberCommittedRow[]>(() => {
    const rows: MemberCommittedRow[] = [];

    for (const member of members) {
      const activeShares = Math.round((member.committedShares || 0) * 100) / 100;
      const activeCapital =
        activeShares > 0
          ? Math.round((member.committedCapital || activeShares * shareValue) * 100) / 100
          : 0;

      const memberPendingReqs = pendingCommittedRequests.filter((r) =>
        matchesMember(r.memberId, r.memberName, member)
      );
      const pendingShares =
        Math.round(memberPendingReqs.reduce((s, r) => s + (r.sharesCount || 0), 0) * 100) / 100;
      const pendingCapital =
        Math.round(
          memberPendingReqs.reduce(
            (s, r) => s + (r.sharesCount || 0) * (r.perShareValue || shareValue),
            0
          ) * 100
        ) / 100;
      const pendingAdvanceInterest =
        Math.round(
          memberPendingReqs.reduce((s, r) => s + (r.advanceInterestAmount || r.amount || 0), 0) *
            100
        ) / 100;

      // Interest payments (advance + monthly) for this member
      const interestEntries = fundEntries
        .filter(
          (e) =>
            e.type === 'deposit' &&
            e.direction === 'inflow' &&
            COMMITTED_INTEREST_RE.test(e.description || '') &&
            matchesMember(e.memberId, e.memberName, member)
        )
        .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

      const interestPaidTotal =
        Math.round(interestEntries.reduce((s, e) => s + (e.amount || 0), 0) * 100) / 100;
      const interestPaidThisMonth =
        Math.round(
          interestEntries
            .filter((e) => (e.date || '').startsWith(currentMonthPrefix))
            .reduce((s, e) => s + (e.amount || 0), 0) * 100
        ) / 100;
      const lastInterestPaidDate = interestEntries[0]?.date ?? null;

      // Settled committed capital contributions
      const settledEntries = fundEntries.filter(
        (e) =>
          e.type === 'contribution' &&
          e.direction === 'inflow' &&
          COMMITTED_SETTLEMENT_RE.test(e.description || '') &&
          matchesMember(e.memberId, e.memberName, member)
      );
      const settledCapital =
        Math.round(settledEntries.reduce((s, e) => s + (e.amount || 0), 0) * 100) / 100;
      const settledShares =
        Math.round(
          settledEntries.reduce(
            (s, e) => s + (e.sharesCount ?? calculateShares(e.amount || 0, shareValue)),
            0
          ) * 100
        ) / 100;

      // Include member if they have active committed shares, pending committed requests, or settlement/interest history
      const hasCommittedHistory =
        activeShares > 0 ||
        pendingShares > 0 ||
        settledCapital > 0 ||
        interestEntries.length > 0;
      if (!hasCommittedHistory) continue;

      // Total paid-up share capital for context
      const allContribs = fundEntries.filter(
        (e) =>
          e.type === 'contribution' &&
          e.direction === 'inflow' &&
          matchesMember(e.memberId, e.memberName, member)
      );
      const paidUpCapital =
        Math.round(allContribs.reduce((s, e) => s + (e.amount || 0), 0) * 100) / 100;
      const paidUpShares =
        Math.round(
          allContribs.reduce(
            (s, e) => s + (e.sharesCount ?? calculateShares(e.amount || 0, shareValue)),
            0
          ) * 100
        ) / 100;

      const monthlyInterestDue =
        activeCapital > 0
          ? Math.round(activeCapital * (monthlyRate / 100) * 100) / 100
          : 0;

      let interestStatus: MemberCommittedRow['interestStatus'];
      if (activeShares > 0) {
        interestStatus =
          interestPaidThisMonth >= monthlyInterestDue && monthlyInterestDue > 0
            ? 'paid_this_month'
            : 'due_this_month';
      } else if (pendingShares > 0) {
        interestStatus = 'pending_advance';
      } else {
        interestStatus = 'settled';
      }

      let capitalStatus: MemberCommittedRow['capitalStatus'];
      if (activeShares > 0 && settledCapital > 0) {
        capitalStatus = 'partially_settled';
      } else if (activeShares > 0) {
        capitalStatus = 'unpaid';
      } else if (pendingShares > 0) {
        capitalStatus = 'pending_activation';
      } else {
        capitalStatus = 'fully_settled';
      }

      const totalCommittedLifetime = activeCapital + settledCapital;
      const settlementPercent =
        totalCommittedLifetime > 0
          ? Math.min(100, Math.round((settledCapital / totalCommittedLifetime) * 100))
          : 0;

      rows.push({
        member,
        activeShares,
        activeCapital,
        pendingShares,
        pendingCapital,
        pendingAdvanceInterest,
        pendingRequests: memberPendingReqs,
        monthlyInterestDue,
        interestPaidTotal,
        interestPaidThisMonth,
        interestPaymentsCount: interestEntries.length,
        lastInterestPaidDate,
        settledCapital,
        settledShares,
        paidUpShares,
        paidUpCapital,
        interestStatus,
        capitalStatus,
        settlementPercent,
      });
    }

    // Sort: Interest Due first, then Pending Advance, then Active Paid, then Settled
    const priority: Record<MemberCommittedRow['interestStatus'], number> = {
      due_this_month: 0,
      pending_advance: 1,
      paid_this_month: 2,
      settled: 3,
    };
    return rows.sort((a, b) => {
      const diff = priority[a.interestStatus] - priority[b.interestStatus];
      if (diff !== 0) return diff;
      return b.activeCapital - a.activeCapital || a.member.fullName.localeCompare(b.member.fullName);
    });
  }, [members, fundEntries, pendingCommittedRequests, shareValue, monthlyRate, currentMonthPrefix]);

  // Global KPI aggregates
  const kpis = useMemo(() => {
    const activeMembers = memberRows.filter((r) => r.activeShares > 0);
    const activeShares =
      Math.round(activeMembers.reduce((s, r) => s + r.activeShares, 0) * 100) / 100;
    const activeCapital =
      Math.round(activeMembers.reduce((s, r) => s + r.activeCapital, 0) * 100) / 100;
    const expectedMonthlyInterest =
      Math.round(activeMembers.reduce((s, r) => s + r.monthlyInterestDue, 0) * 100) / 100;
    const collectedThisMonth =
      Math.round(memberRows.reduce((s, r) => s + r.interestPaidThisMonth, 0) * 100) / 100;
    const collectedInterestAllTime =
      Math.round(memberRows.reduce((s, r) => s + r.interestPaidTotal, 0) * 100) / 100;
    const settledCapital =
      Math.round(memberRows.reduce((s, r) => s + r.settledCapital, 0) * 100) / 100;
    const settledShares =
      Math.round(memberRows.reduce((s, r) => s + r.settledShares, 0) * 100) / 100;

    const pendingShares =
      Math.round(pendingCommittedRequests.reduce((s, r) => s + (r.sharesCount || 0), 0) * 100) /
      100;
    const pendingCapital =
      Math.round(
        pendingCommittedRequests.reduce(
          (s, r) => s + (r.sharesCount || 0) * (r.perShareValue || shareValue),
          0
        ) * 100
      ) / 100;
    const pendingAdvanceInterest =
      Math.round(
        pendingCommittedRequests.reduce(
          (s, r) => s + (r.advanceInterestAmount || r.amount || 0),
          0
        ) * 100
      ) / 100;

    const interestDueCount = memberRows.filter((r) => r.interestStatus === 'due_this_month').length;
    const settledCount = memberRows.filter((r) => r.settledCapital > 0).length;
    const pendingMembersCount = memberRows.filter((r) => r.pendingShares > 0).length;

    return {
      activeMembersCount: activeMembers.length,
      activeShares,
      activeCapital,
      expectedMonthlyInterest,
      collectedThisMonth,
      collectedInterestAllTime,
      settledCapital,
      settledShares,
      pendingCount: pendingCommittedRequests.length,
      pendingMembersCount,
      pendingShares,
      pendingCapital,
      pendingAdvanceInterest,
      interestDueCount,
      settledCount,
    };
  }, [memberRows, pendingCommittedRequests, shareValue]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return memberRows.filter((row) => {
      if (filter === 'active' && row.activeShares <= 0) return false;
      if (filter === 'pending' && row.pendingShares <= 0) return false;
      if (filter === 'interest_due' && row.interestStatus !== 'due_this_month') return false;
      if (filter === 'settled' && row.settledCapital <= 0) return false;
      if (!q) return true;
      return (
        row.member.fullName.toLowerCase().includes(q) ||
        row.member.username.toLowerCase().includes(q) ||
        (row.member.phoneNumber || '').toLowerCase().includes(q) ||
        row.pendingRequests.some((r) => (r.referenceNo || '').toLowerCase().includes(q))
      );
    });
  }, [memberRows, filter, searchQuery]);

  // Handlers
  const handleCopyFullReport = async () => {
    const today = formatDate(toISODateString(new Date()));
    const lines: string[] = [
      `=== ${orgName.toUpperCase()} ===`,
      `COMMITTED SHARES REPORT (${today})`,
      ``,
      `OVERVIEW (NOT CASH ON HAND UNTIL SETTLED)`,
      `- Active Committed Capital: ${formatCurrency(kpis.activeCapital, currency)} (${formatShares(kpis.activeShares)}, ${kpis.activeMembersCount} member${kpis.activeMembersCount === 1 ? '' : 's'})`,
      `- Expected Monthly Interest (${formatPercent(monthlyRate)}): ${formatCurrency(kpis.expectedMonthlyInterest, currency)}/mo`,
      `- Interest Collected This Month: ${formatCurrency(kpis.collectedThisMonth, currency)}`,
      `- Pending Advance Interest: ${formatCurrency(kpis.pendingAdvanceInterest, currency)} (${formatShares(kpis.pendingShares)} / ${formatCurrency(kpis.pendingCapital, currency)} capital)`,
      `- Settled to Paid-Up Capital: ${formatCurrency(kpis.settledCapital, currency)} (${formatShares(kpis.settledShares)})`,
      ``,
      `MEMBER BREAKDOWN`,
    ];

    if (memberRows.length === 0) {
      lines.push(`- No committed shares recorded yet.`);
    } else {
      for (const row of memberRows) {
        const parts: string[] = [];
        if (row.activeShares > 0) {
          parts.push(
            `${formatShares(row.activeShares)} active (${formatCurrency(row.activeCapital, currency)} unpaid)`
          );
          parts.push(
            row.interestStatus === 'paid_this_month'
              ? `Interest: PAID (${formatCurrency(row.interestPaidThisMonth, currency)} this mo)`
              : `Interest: DUE (${formatCurrency(row.monthlyInterestDue, currency)}/mo)`
          );
        }
        if (row.pendingShares > 0) {
          parts.push(
            `+${formatShares(row.pendingShares)} pending (${formatCurrency(row.pendingAdvanceInterest, currency)} adv. interest due)`
          );
        }
        if (row.settledCapital > 0) {
          parts.push(`Settled: ${formatCurrency(row.settledCapital, currency)}`);
        }
        lines.push(`• ${row.member.fullName}: ${parts.join(' | ')}`);
      }
    }

    const ok = await copyToClipboard(lines.join('\n'));
    if (ok) {
      setCopiedSummary(true);
      showToast('Committed shares report copied — ready to paste.', 'success');
      window.setTimeout(() => setCopiedSummary(false), 2500);
    } else {
      showToast('Could not copy report automatically.', 'error');
    }
  };

  const handleCopyMemberReminder = async (row: MemberCommittedRow) => {
    let message: string;
    if (row.pendingShares > 0 && row.activeShares === 0) {
      message = `Hi ${row.member.fullName}, friendly reminder from ${orgName}: your ${formatShares(row.pendingShares)} committed share request (${formatCurrency(row.pendingCapital, currency)}) is in Pending Payment status. Please settle the ${formatCurrency(row.pendingAdvanceInterest, currency)} (${formatPercent(monthlyRate)}) advance interest so we can activate your committed shares. Thank you!`;
    } else if (row.interestStatus === 'due_this_month') {
      message = `Hi ${row.member.fullName}, friendly reminder from ${orgName}: your monthly share interest of ${formatCurrency(row.monthlyInterestDue, currency)} (${formatPercent(monthlyRate)}) for your ${formatShares(row.activeShares)} committed shares (${formatCurrency(row.activeCapital, currency)} unpaid capital) is due this month. Please send your payment reference once settled. Thank you!`;
    } else {
      message = `Hi ${row.member.fullName}, update from ${orgName}: you currently hold ${formatShares(row.activeShares)} active committed shares (${formatCurrency(row.activeCapital, currency)} unpaid capital). Your monthly interest (${formatCurrency(row.monthlyInterestDue, currency)}) is up to date for this month. Let us know anytime you'd like to settle your committed capital into paid-up shares. Thank you!`;
    }

    const ok = await copyToClipboard(message);
    if (ok) {
      showToast(`Reminder copied for ${row.member.fullName}.`, 'success');
    } else {
      showToast('Could not copy reminder.', 'error');
    }
  };

  const handleCopyPendingReminder = async (req: ShareRequest) => {
    const committedCap = Math.round(req.sharesCount * req.perShareValue * 100) / 100;
    const advAmount = req.advanceInterestAmount || req.amount;
    const rate = req.advanceInterestRate ?? monthlyRate;
    const message = `Hi ${req.memberName}, friendly reminder from ${orgName}: your ${formatShares(req.sharesCount)} committed shares (${formatCurrency(committedCap, currency)}) are currently Pending Payment. Please settle the ${formatCurrency(advAmount, currency)} (${rate}%) advance interest so we can verify and activate them. Thank you!`;
    const ok = await copyToClipboard(message);
    if (ok) {
      showToast(`Pending payment reminder copied for ${req.memberName}.`, 'success');
    } else {
      showToast('Could not copy reminder.', 'error');
    }
  };

  const handleConfirmPendingRequest = async () => {
    if (!pendingConfirm || !reviewShareRequest) return;
    const { req, action } = pendingConfirm;
    const advAmount = req.advanceInterestAmount || req.amount;
    setProcessingRequestId(req.id);
    try {
      await reviewShareRequest(
        req.id,
        action,
        action === 'approved'
          ? 'Advance interest verified & activated by treasurer'
          : 'Advance interest not paid / cancelled'
      );
      showToast(
        action === 'approved'
          ? `Verified ${formatCurrency(advAmount, currency)} advance interest & activated ${formatShares(req.sharesCount)} committed for ${req.memberName}.`
          : `Cancelled pending committed share request for ${req.memberName}.`,
        action === 'approved' ? 'success' : 'info'
      );
      setPendingConfirm(null);
    } catch (err: any) {
      showToast(err?.message || 'Could not update committed share request.', 'error');
    } finally {
      setProcessingRequestId(null);
    }
  };

  const openInterestModal = (row: MemberCommittedRow) => {
    setInterestModalRow(row);
    setInterestAmountInput(String(row.monthlyInterestDue));
    setInterestRefInput('');
    setInterestDateInput(toISODateString(new Date()));
    setInterestConfirmStep(false);
  };

  const handleConfirmRecordInterest = async () => {
    if (!interestModalRow) return;
    const parsedAmount = Math.round(parseFloat(interestAmountInput) * 100) / 100;
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      showToast('Please enter a valid interest amount greater than 0.', 'error');
      setInterestConfirmStep(false);
      return;
    }

    setIsRecordingInterest(true);
    try {
      await addFundEntry({
        type: 'deposit',
        amount: parsedAmount,
        direction: 'inflow',
        memberId: interestModalRow.member.id,
        memberName: interestModalRow.member.fullName,
        recordedBy: currentUser?.fullName || currentUser?.username || 'Treasurer',
        referenceNo: interestRefInput.trim() || undefined,
        description: `Monthly share interest (${formatShares(interestModalRow.activeShares)} committed @ ${formatPercent(monthlyRate)})`,
        date: interestDateInput || toISODateString(new Date()),
      });
      showToast(
        `Recorded ${formatCurrency(parsedAmount, currency)} monthly share interest for ${interestModalRow.member.fullName}.`,
        'success'
      );
      setInterestModalRow(null);
      setInterestConfirmStep(false);
    } catch (err: any) {
      showToast(err?.message || 'Failed to record monthly share interest.', 'error');
    } finally {
      setIsRecordingInterest(false);
    }
  };

  const openSettleModal = (row: MemberCommittedRow) => {
    setSettleModalRow(row);
    setSettleSharesInput(String(row.activeShares));
    setSettleRefInput('');
    setSettleConfirmStep(false);
  };

  const effectiveSettleShares = useMemo(() => {
    if (!settleModalRow) return 0;
    const parsed = parseFloat(settleSharesInput);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.min(settleModalRow.activeShares, Math.round(parsed * 100) / 100);
  }, [settleModalRow, settleSharesInput]);

  const settleCashAmount = useMemo(() => {
    if (!settleModalRow || effectiveSettleShares <= 0) return 0;
    if (effectiveSettleShares >= settleModalRow.activeShares) {
      return settleModalRow.activeCapital;
    }
    return (
      Math.round(
        settleModalRow.activeCapital * (effectiveSettleShares / settleModalRow.activeShares) * 100
      ) / 100
    );
  }, [settleModalRow, effectiveSettleShares]);

  const handleConfirmSettlement = async () => {
    if (!settleModalRow || !settleCommittedShares || effectiveSettleShares <= 0) return;
    setIsSettling(true);
    try {
      await settleCommittedShares(
        settleModalRow.member.id,
        effectiveSettleShares,
        settleRefInput.trim() || undefined
      );
      showToast(
        `Settled ${formatShares(effectiveSettleShares)} (${formatCurrency(settleCashAmount, currency)}) into Paid-Up Capital for ${settleModalRow.member.fullName}.`,
        'success'
      );
      setSettleModalRow(null);
      setSettleConfirmStep(false);
    } catch (err: any) {
      showToast(err?.message || 'Failed to settle committed shares.', 'error');
    } finally {
      setIsSettling(false);
    }
  };

  const filterTabs: { id: CommittedFilter; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: memberRows.length },
    { id: 'active', label: 'Active Unpaid', count: kpis.activeMembersCount },
    { id: 'pending', label: 'Pending Interest', count: kpis.pendingMembersCount },
    { id: 'interest_due', label: 'Interest Due', count: kpis.interestDueCount },
    { id: 'settled', label: 'Settled', count: kpis.settledCount },
  ];

  const renderInterestBadge = (row: MemberCommittedRow) => {
    switch (row.interestStatus) {
      case 'paid_this_month':
        return (
          <Badge variant="emerald" size="sm" dot>
            Interest Paid
          </Badge>
        );
      case 'due_this_month':
        return (
          <Badge variant="rose" size="sm" dot>
            Interest Due
          </Badge>
        );
      case 'pending_advance':
        return (
          <Badge variant="amber" size="sm" dot>
            Pending Advance
          </Badge>
        );
      case 'settled':
        return (
          <Badge variant="zinc" size="sm">
            Completed
          </Badge>
        );
    }
  };

  const renderCapitalBadge = (row: MemberCommittedRow) => {
    switch (row.capitalStatus) {
      case 'unpaid':
        return (
          <Badge variant="amber" size="sm">
            Unpaid Capital
          </Badge>
        );
      case 'partially_settled':
        return (
          <Badge variant="indigo" size="sm">
            Partially Settled ({row.settlementPercent}%)
          </Badge>
        );
      case 'pending_activation':
        return (
          <Badge variant="zinc" size="sm">
            Awaiting Activation
          </Badge>
        );
      case 'fully_settled':
        return (
          <Badge variant="emerald" size="sm" dot>
            Fully Settled
          </Badge>
        );
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6" data-testid="committed-shares-page">
      <PageHeader
        title="Committed Shares"
        description="Track unpaid share commitments, advance & monthly interest payments, and capital settlements."
        badge={
          <Badge variant="amber" size="sm" dot>
            Not Cash On Hand
          </Badge>
        }
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="rounded-xl"
              onClick={handleCopyFullReport}
              data-testid="committed-copy-report-btn"
              icon={
                copiedSummary ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <ClipboardCopy className="w-3.5 h-3.5" />
                )
              }
            >
              {copiedSummary ? 'Copied' : 'Copy Report'}
            </Button>
            {isTreasurer && (
              <Button
                variant="primary"
                size="sm"
                className="rounded-xl"
                onClick={() => setIsQuickCapitalOpen(true)}
                data-testid="committed-add-btn"
                icon={<Plus className="w-3.5 h-3.5" />}
              >
                Add Committed Share
              </Button>
            )}
          </div>
        }
      />

      {/* 4-Card KPI Summary Strip */}
      <section
        aria-label="Committed shares summary metrics"
        className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
      >
        <div
          data-testid="committed-kpi-active"
          className="rounded-2xl border border-amber-200/85 dark:border-amber-900/60 bg-white dark:bg-zinc-900 p-4 shadow-subtle"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] sm:text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Active Committed Capital
            </span>
            <CalendarClock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
          </div>
          <div className="mt-1.5 text-lg sm:text-2xl font-bold font-mono tabular-nums tracking-[-0.02em] text-amber-700 dark:text-amber-400 truncate">
            {formatCurrency(kpis.activeCapital, currency)}
          </div>
          <div className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400 font-mono truncate">
            {formatShares(kpis.activeShares)} · {kpis.activeMembersCount} member
            {kpis.activeMembersCount === 1 ? '' : 's'} (Unpaid)
          </div>
        </div>

        <div
          data-testid="committed-kpi-pending"
          className="rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 shadow-subtle"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] sm:text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Pending Advance Interest
            </span>
            <Clock className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
          </div>
          <div className="mt-1.5 text-lg sm:text-2xl font-bold font-mono tabular-nums tracking-[-0.02em] text-zinc-950 dark:text-zinc-50 truncate">
            {formatCurrency(kpis.pendingAdvanceInterest, currency)}
          </div>
          <div className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400 font-mono truncate">
            {kpis.pendingCount > 0
              ? `${formatShares(kpis.pendingShares)} (${formatCurrency(kpis.pendingCapital, currency)} cap.)`
              : 'All advance interest cleared'}
          </div>
        </div>

        <div
          data-testid="committed-kpi-monthly-interest"
          className="rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 shadow-subtle"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] sm:text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Monthly Interest ({formatPercent(monthlyRate)})
            </span>
            <Percent className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
          </div>
          <div className="mt-1.5 text-lg sm:text-2xl font-bold font-mono tabular-nums tracking-[-0.02em] text-emerald-700 dark:text-emerald-400 truncate">
            {formatCurrency(kpis.expectedMonthlyInterest, currency)}
            <span className="text-xs font-normal text-zinc-500 ml-1">/mo</span>
          </div>
          <div className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400 font-mono truncate">
            Paid this mo: {formatCurrency(kpis.collectedThisMonth, currency)}
            {kpis.interestDueCount > 0 ? ` · ${kpis.interestDueCount} due` : ''}
          </div>
        </div>

        <div
          data-testid="committed-kpi-settled"
          className="rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 shadow-subtle"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] sm:text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Settled to Paid Capital
            </span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
          </div>
          <div className="mt-1.5 text-lg sm:text-2xl font-bold font-mono tabular-nums tracking-[-0.02em] text-zinc-950 dark:text-zinc-50 truncate">
            {formatCurrency(kpis.settledCapital, currency)}
          </div>
          <div className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400 font-mono truncate">
            {formatShares(kpis.settledShares)} converted · {formatCurrency(kpis.collectedInterestAllTime, currency)} int. total
          </div>
        </div>
      </section>

      {/* Pending Advance Interest Approval Queue */}
      {pendingCommittedRequests.length > 0 && (
        <section
          aria-label="Pending committed shares awaiting advance interest"
          data-testid="committed-pending-queue"
          className="rounded-2xl border border-amber-300/90 dark:border-amber-800/80 bg-white dark:bg-zinc-900 shadow-subtle overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-amber-50/80 dark:bg-amber-950/35 border-b border-amber-200 dark:border-amber-900/60">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                Pending Payment — Awaiting Advance Interest
              </h2>
              <Badge variant="amber" size="sm" dot>
                {pendingCommittedRequests.length} pending
              </Badge>
            </div>
            <span className="text-xs text-zinc-600 dark:text-zinc-400">
              Committed shares stay inactive until advance interest is verified
            </span>
          </div>

          <div className="divide-y divide-zinc-200/75 dark:divide-zinc-800">
            {pendingCommittedRequests.map((req) => {
              const committedCap = Math.round(req.sharesCount * req.perShareValue * 100) / 100;
              const advAmount = req.advanceInterestAmount || req.amount;
              const rate = req.advanceInterestRate ?? monthlyRate;
              const isBusy = processingRequestId === req.id;

              return (
                <div
                  key={req.id}
                  data-testid={`committed-pending-row-${req.id}`}
                  className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                        {req.memberName}
                      </span>
                      <Badge variant="amber" size="sm" className="font-mono tabular-nums">
                        +{formatShares(req.sharesCount)} ({formatCurrency(committedCap, currency)})
                      </Badge>
                      <Badge variant="zinc" size="sm">
                        {rate}% Adv. Interest
                      </Badge>
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">
                      Logged {formatDate(req.requestedDate)}
                      {req.referenceNo ? ` · Ref: ${req.referenceNo}` : ''}
                      {req.notes ? ` · ${req.notes}` : ''}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between md:justify-end gap-2.5 shrink-0">
                    <div className="text-left md:text-right mr-1">
                      <span className="font-mono text-sm font-bold tabular-nums text-amber-700 dark:text-amber-400 block">
                        {formatCurrency(advAmount, currency)}
                      </span>
                      <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">
                        Advance Interest Due
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleCopyPendingReminder(req)}
                        data-testid={`committed-pending-remind-${req.id}`}
                        icon={<MessageSquareText className="w-3.5 h-3.5" />}
                      >
                        Remind
                      </Button>
                      {isTreasurer && reviewShareRequest && (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={isBusy}
                            onClick={() => setPendingConfirm({ req, action: 'rejected' })}
                            data-testid={`committed-pending-reject-${req.id}`}
                            icon={<X className="w-3.5 h-3.5" />}
                          >
                            Cancel
                          </Button>
                          <Button
                            variant="primary"
                            size="sm"
                            isLoading={isBusy}
                            onClick={() => setPendingConfirm({ req, action: 'approved' })}
                            data-testid={`committed-pending-activate-${req.id}`}
                            icon={<Check className="w-3.5 h-3.5" />}
                          >
                            Verify &amp; Activate
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Filter Bar + Search */}
      <section className="space-y-3" aria-label="Committed members directory">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div
            data-testid="committed-filter-tabs"
            className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0"
          >
            {filterTabs.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  data-testid={`committed-filter-${tab.id}`}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-colors cursor-pointer shrink-0',
                    active
                      ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950 font-semibold'
                      : 'bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100'
                  )}
                >
                  <span>{tab.label}</span>
                  <span
                    className={cn(
                      'font-mono text-[11px] px-1.5 py-0.25 rounded-full',
                      active
                        ? 'bg-white/20 text-white dark:bg-zinc-900/20 dark:text-zinc-950'
                        : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400'
                    )}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-64">
            <Search
              className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search member or ref..."
              data-testid="committed-search-input"
              className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
            />
          </div>
        </div>

        {/* Member Committed Shares Ledger */}
        {filteredRows.length === 0 ? (
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-8">
            <EmptyState
              icon={<CalendarClock className="w-6 h-6" />}
              title={
                memberRows.length === 0
                  ? 'No committed shares recorded yet'
                  : 'No members match this filter'
              }
              description={
                memberRows.length === 0
                  ? 'Add a member share commitment to track unpaid capital, monthly advance interest, and settlement progress.'
                  : 'Try switching filter tabs or clearing your search query.'
              }
              action={
                memberRows.length === 0 && isTreasurer
                  ? {
                      label: 'Add Committed Share',
                      onClick: () => setIsQuickCapitalOpen(true),
                      icon: <Plus className="w-3.5 h-3.5" />,
                    }
                  : undefined
              }
            />
          </div>
        ) : (
          <div data-testid="committed-members-ledger" className="space-y-3">
            {/* Desktop Table */}
            <div className="hidden md:block rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-subtle overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-zinc-50/90 dark:bg-zinc-850 border-b border-zinc-200/80 dark:border-zinc-800 text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-semibold">
                    <tr>
                      <th className="py-3 px-4">Member</th>
                      <th className="py-3 px-4">Committed Shares &amp; Capital</th>
                      <th className="py-3 px-4">Interest Payment Status</th>
                      <th className="py-3 px-4">Capital Share Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80 text-sm">
                    {filteredRows.map((row) => (
                      <tr
                        key={row.member.id}
                        data-testid={`committed-member-row-${row.member.id}`}
                        className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30 transition-colors"
                      >
                        {/* Member */}
                        <td className="py-3.5 px-4 align-top">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-900/60 text-amber-800 dark:text-amber-300 text-xs font-bold flex items-center justify-center shrink-0">
                              {getInitials(row.member.fullName, row.member.username)}
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-zinc-950 dark:text-zinc-50 truncate">
                                {row.member.fullName}
                              </div>
                              <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono truncate">
                                @{row.member.username}
                                {row.member.phoneNumber ? ` · ${row.member.phoneNumber}` : ''}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Shares & Capital */}
                        <td className="py-3.5 px-4 align-top">
                          <div className="space-y-0.5">
                            <div className="font-mono font-bold tabular-nums text-zinc-950 dark:text-zinc-50">
                              {row.activeShares > 0
                                ? formatCurrency(row.activeCapital, currency)
                                : row.pendingShares > 0
                                ? formatCurrency(row.pendingCapital, currency)
                                : formatCurrency(0, currency)}
                            </div>
                            <div className="text-xs font-mono text-zinc-600 dark:text-zinc-300">
                              {row.activeShares > 0
                                ? `${formatShares(row.activeShares)} active`
                                : '0 active'}
                              {row.pendingShares > 0 && (
                                <span className="text-amber-700 dark:text-amber-400">
                                  {' '}
                                  · +{formatShares(row.pendingShares)} pending
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono">
                              Paid-up: {formatShares(row.paidUpShares)} ({formatCurrency(row.paidUpCapital, currency)})
                            </div>
                          </div>
                        </td>

                        {/* Interest Status */}
                        <td className="py-3.5 px-4 align-top">
                          <div className="space-y-1">
                            {renderInterestBadge(row)}
                            <div className="text-xs font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                              {row.activeShares > 0 ? (
                                <>
                                  {formatCurrency(row.monthlyInterestDue, currency)}/mo{' '}
                                  <span className="text-zinc-400">({formatPercent(monthlyRate)})</span>
                                </>
                              ) : row.pendingShares > 0 ? (
                                <>Adv. Due: {formatCurrency(row.pendingAdvanceInterest, currency)}</>
                              ) : (
                                <>No active interest</>
                              )}
                            </div>
                            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono">
                              Total paid: {formatCurrency(row.interestPaidTotal, currency)}
                              {row.lastInterestPaidDate
                                ? ` · Last ${formatDate(row.lastInterestPaidDate)}`
                                : ''}
                            </div>
                          </div>
                        </td>

                        {/* Capital Share Status */}
                        <td className="py-3.5 px-4 align-top">
                          <div className="space-y-1.5">
                            {renderCapitalBadge(row)}
                            {row.settledCapital > 0 && (
                              <div className="space-y-1">
                                <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                                  Settled: {formatCurrency(row.settledCapital, currency)} ({formatShares(row.settledShares)})
                                </div>
                                {row.activeCapital > 0 && (
                                  <div className="w-28 h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                                    <div
                                      className="h-full bg-emerald-500"
                                      style={{ width: `${row.settlementPercent}%` }}
                                    />
                                  </div>
                                )}
                              </div>
                            )}
                            {row.settledCapital === 0 && row.activeCapital > 0 && (
                              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                Principal unpaid (not on hand)
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Actions */}
                        <td className="py-3.5 px-4 align-top text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {isTreasurer && row.activeShares > 0 && (
                              <>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => openInterestModal(row)}
                                  data-testid={`committed-record-interest-btn-${row.member.id}`}
                                  icon={<Banknote className="w-3.5 h-3.5" />}
                                >
                                  Log Interest
                                </Button>
                                <Button
                                  variant="primary"
                                  size="sm"
                                  onClick={() => openSettleModal(row)}
                                  data-testid={`committed-settle-btn-${row.member.id}`}
                                >
                                  Settle Capital
                                </Button>
                              </>
                            )}
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleCopyMemberReminder(row)}
                              title="Copy Messenger/SMS reminder"
                              data-testid={`committed-remind-btn-${row.member.id}`}
                              icon={<MessageSquareText className="w-3.5 h-3.5" />}
                            >
                              Remind
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setInspectMember(row.member)}
                              title="Inspect full member profile"
                              data-testid={`committed-inspect-btn-${row.member.id}`}
                              icon={<Eye className="w-3.5 h-3.5" />}
                            >
                              Profile
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden space-y-3">
              {filteredRows.map((row) => (
                <div
                  key={row.member.id}
                  data-testid={`committed-member-card-${row.member.id}`}
                  className="rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 shadow-subtle space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-900/60 text-amber-800 dark:text-amber-300 text-xs font-bold flex items-center justify-center shrink-0">
                        {getInitials(row.member.fullName, row.member.username)}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-zinc-950 dark:text-zinc-50 truncate">
                          {row.member.fullName}
                        </div>
                        <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 truncate">
                          @{row.member.username}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      {renderInterestBadge(row)}
                      {renderCapitalBadge(row)}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 rounded-xl bg-zinc-50/80 dark:bg-zinc-850/60 border border-zinc-200/70 dark:border-zinc-800 p-3 text-xs">
                    <div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Committed Capital
                      </div>
                      <div className="font-mono font-bold tabular-nums text-zinc-950 dark:text-zinc-50 mt-0.5">
                        {formatCurrency(
                          row.activeShares > 0 ? row.activeCapital : row.pendingCapital,
                          currency
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                        {row.activeShares > 0
                          ? `${formatShares(row.activeShares)} active`
                          : `${formatShares(row.pendingShares)} pending`}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Interest ({formatPercent(monthlyRate)}/mo)
                      </div>
                      <div className="font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                        {formatCurrency(
                          row.activeShares > 0
                            ? row.monthlyInterestDue
                            : row.pendingAdvanceInterest,
                          currency
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                        Paid total: {formatCurrency(row.interestPaidTotal, currency)}
                      </div>
                    </div>
                  </div>

                  {row.settledCapital > 0 && (
                    <div className="text-xs font-mono text-emerald-700 dark:text-emerald-400 flex items-center justify-between">
                      <span>Settled to Paid Capital</span>
                      <strong>
                        {formatCurrency(row.settledCapital, currency)} ({formatShares(row.settledShares)})
                      </strong>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {isTreasurer && row.activeShares > 0 && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          className="flex-1"
                          onClick={() => openInterestModal(row)}
                          icon={<Banknote className="w-3.5 h-3.5" />}
                        >
                          Log Interest
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          className="flex-1"
                          onClick={() => openSettleModal(row)}
                        >
                          Settle Capital
                        </Button>
                      </>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleCopyMemberReminder(row)}
                      icon={<MessageSquareText className="w-3.5 h-3.5" />}
                    >
                      Remind
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setInspectMember(row.member)}
                      icon={<Eye className="w-3.5 h-3.5" />}
                    >
                      Profile
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Committed Share Payments & Settlements History */}
      <section
        aria-label="Committed share payment history"
        data-testid="committed-history-section"
        className="rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-subtle overflow-hidden"
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-850/40">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-zinc-500" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              Interest &amp; Capital Settlement History
            </h2>
          </div>
          <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
            {committedHistoryEntries.length} record{committedHistoryEntries.length === 1 ? '' : 's'}
          </span>
        </div>

        {committedHistoryEntries.length === 0 ? (
          <div className="p-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
            No committed share interest or settlement payments recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {committedHistoryEntries.slice(0, 20).map((entry: FundEntry) => {
              const isSettlement = entry.type === 'contribution';
              return (
                <div
                  key={entry.id}
                  className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                        {entry.memberName || 'Member'}
                      </span>
                      <Badge variant={isSettlement ? 'emerald' : 'amber'} size="sm">
                        {isSettlement ? 'Capital Settled' : 'Share Interest'}
                      </Badge>
                      <span className="font-mono text-zinc-500 dark:text-zinc-400">
                        {formatDate(entry.date)}
                      </span>
                    </div>
                    <div className="text-zinc-600 dark:text-zinc-400 truncate">
                      {entry.description}
                      {entry.referenceNo ? ` · Ref: ${entry.referenceNo}` : ''}
                    </div>
                  </div>
                  <div className="font-mono font-bold tabular-nums text-sm text-emerald-700 dark:text-emerald-400 shrink-0">
                    +{formatCurrency(entry.amount, currency)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 1. Final Confirmation Modal for Pending Committed Share Verification */}
      <Modal
        isOpen={Boolean(pendingConfirm)}
        onClose={() => {
          if (!processingRequestId) setPendingConfirm(null);
        }}
        title={
          pendingConfirm?.action === 'approved'
            ? 'Confirm Committed Share Activation'
            : 'Confirm Pending Share Cancellation'
        }
        description="Final confirmation required to avoid accidental approval."
        size="sm"
        footer={
          pendingConfirm ? (
            <div className="flex items-center justify-end gap-2 w-full">
              <Button
                variant="outline"
                size="sm"
                disabled={Boolean(processingRequestId)}
                onClick={() => setPendingConfirm(null)}
                data-testid="committed-pending-cancel-confirm-btn"
              >
                Go Back
              </Button>
              <Button
                variant={pendingConfirm.action === 'approved' ? 'primary' : 'danger'}
                size="sm"
                isLoading={processingRequestId === pendingConfirm.req.id}
                onClick={handleConfirmPendingRequest}
                data-testid="committed-pending-confirm-btn"
              >
                {pendingConfirm.action === 'approved'
                  ? 'Confirm & Activate'
                  : 'Confirm Cancellation'}
              </Button>
            </div>
          ) : undefined
        }
      >
        {pendingConfirm && (() => {
          const { req, action } = pendingConfirm;
          const committedCap = Math.round(req.sharesCount * req.perShareValue * 100) / 100;
          const advAmount = req.advanceInterestAmount || req.amount;
          const rate = req.advanceInterestRate ?? monthlyRate;

          return (
            <div className="space-y-4" data-testid="committed-pending-confirm-modal">
              <div
                className={cn(
                  'flex items-start gap-2.5 p-3 rounded-xl border text-xs',
                  action === 'approved'
                    ? 'bg-amber-50/80 border-amber-200 text-amber-900 dark:bg-amber-950/40 dark:border-amber-800/80 dark:text-amber-200'
                    : 'bg-rose-50/80 border-rose-200 text-rose-900 dark:bg-rose-950/40 dark:border-rose-800/80 dark:text-rose-200'
                )}
              >
                {action === 'approved' ? (
                  <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                )}
                <span>
                  {action === 'approved'
                    ? `Only confirm if ${req.memberName} has already paid the ${formatCurrency(advAmount, currency)} (${rate}%) advance interest. Confirming activates their committed shares and logs the deposit in treasury.`
                    : `This pending committed share request for ${req.memberName} will be cancelled and no shares will be activated.`}
                </span>
              </div>

              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-500 dark:text-zinc-400">Member</span>
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                    {req.memberName}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-500 dark:text-zinc-400">Committed Shares</span>
                  <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                    {formatShares(req.sharesCount)} ({formatCurrency(committedCap, currency)})
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-200/80 dark:border-zinc-700/70">
                  <span className="text-zinc-600 dark:text-zinc-300 font-medium">
                    Advance Interest ({rate}%)
                  </span>
                  <span className="font-mono text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatCurrency(advAmount, currency)}
                  </span>
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* 2. Record Monthly Share Interest Modal (2-step with Final Confirmation) */}
      <Modal
        isOpen={Boolean(interestModalRow)}
        onClose={() => {
          if (!isRecordingInterest) {
            setInterestModalRow(null);
            setInterestConfirmStep(false);
          }
        }}
        title={
          interestConfirmStep
            ? 'Confirm Monthly Share Interest Payment'
            : 'Record Monthly Share Interest'
        }
        description={
          interestModalRow
            ? `${interestModalRow.member.fullName} · ${formatShares(interestModalRow.activeShares)} committed (${formatCurrency(interestModalRow.activeCapital, currency)})`
            : undefined
        }
        size="sm"
        footer={
          interestModalRow ? (
            <div className="flex items-center justify-end gap-2 w-full">
              {interestConfirmStep ? (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isRecordingInterest}
                    onClick={() => setInterestConfirmStep(false)}
                    data-testid="committed-interest-back-btn"
                  >
                    Go Back
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    isLoading={isRecordingInterest}
                    onClick={handleConfirmRecordInterest}
                    data-testid="committed-interest-confirm-btn"
                  >
                    Confirm &amp; Record Payment
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setInterestModalRow(null)}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      const val = parseFloat(interestAmountInput);
                      if (!Number.isFinite(val) || val <= 0) {
                        showToast('Enter a valid amount greater than 0.', 'error');
                        return;
                      }
                      setInterestConfirmStep(true);
                    }}
                    data-testid="committed-interest-review-btn"
                  >
                    Review &amp; Confirm
                  </Button>
                </>
              )}
            </div>
          ) : undefined
        }
      >
        {interestModalRow && (
          <div className="space-y-4" data-testid="committed-record-interest-modal">
            {interestConfirmStep ? (
              <>
                <div className="flex items-start gap-2.5 p-3 rounded-xl border bg-amber-50/80 border-amber-200 text-amber-900 dark:bg-amber-950/40 dark:border-amber-800/80 dark:text-amber-200 text-xs">
                  <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <span>
                    Verify that you received{' '}
                    <strong>{formatCurrency(parseFloat(interestAmountInput) || 0, currency)}</strong>{' '}
                    from {interestModalRow.member.fullName}. This will record a treasury deposit inflow.
                  </span>
                </div>
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-3.5 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Member</span>
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                      {interestModalRow.member.fullName}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Interest Amount</span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      {formatCurrency(parseFloat(interestAmountInput) || 0, currency)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Payment Date</span>
                    <span className="font-mono text-zinc-900 dark:text-zinc-100">
                      {formatDate(interestDateInput)}
                    </span>
                  </div>
                  {interestRefInput.trim() && (
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Reference #</span>
                      <span className="font-mono text-zinc-900 dark:text-zinc-100">
                        {interestRefInput.trim()}
                      </span>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="committed-interest-amount"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                  >
                    Interest Amount ({currency})
                  </label>
                  <input
                    id="committed-interest-amount"
                    type="number"
                    step="0.01"
                    min="1"
                    value={interestAmountInput}
                    onChange={(e) => setInterestAmountInput(e.target.value)}
                    data-testid="committed-interest-amount-input"
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                  />
                  <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                    Standard monthly rate ({formatPercent(monthlyRate)}):{' '}
                    <span className="font-mono font-semibold">
                      {formatCurrency(interestModalRow.monthlyInterestDue, currency)}
                    </span>
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="committed-interest-date"
                      className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                    >
                      Date Paid
                    </label>
                    <input
                      id="committed-interest-date"
                      type="date"
                      value={interestDateInput}
                      onChange={(e) => setInterestDateInput(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="committed-interest-ref"
                      className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                    >
                      Ref # (optional)
                    </label>
                    <input
                      id="committed-interest-ref"
                      type="text"
                      value={interestRefInput}
                      onChange={(e) => setInterestRefInput(e.target.value)}
                      placeholder="Cash or GCash #"
                      data-testid="committed-interest-ref-input"
                      className="w-full px-3 py-2 text-sm rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* 3. Settle Committed Capital Modal (2-step with Final Confirmation) */}
      <Modal
        isOpen={Boolean(settleModalRow)}
        onClose={() => {
          if (!isSettling) {
            setSettleModalRow(null);
            setSettleConfirmStep(false);
          }
        }}
        title={
          settleConfirmStep
            ? 'Confirm Committed Capital Settlement'
            : 'Settle Committed Shares to Paid Capital'
        }
        description={
          settleModalRow
            ? `${settleModalRow.member.fullName} · ${formatShares(settleModalRow.activeShares)} unpaid (${formatCurrency(settleModalRow.activeCapital, currency)})`
            : undefined
        }
        size="sm"
        footer={
          settleModalRow ? (
            <div className="flex items-center justify-end gap-2 w-full">
              {settleConfirmStep ? (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isSettling}
                    onClick={() => setSettleConfirmStep(false)}
                    data-testid="committed-settle-back-btn"
                  >
                    Go Back
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    isLoading={isSettling}
                    onClick={handleConfirmSettlement}
                    data-testid="committed-settle-confirm-btn"
                  >
                    Confirm Settlement ({formatCurrency(settleCashAmount, currency)})
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setSettleModalRow(null)}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={effectiveSettleShares <= 0}
                    onClick={() => setSettleConfirmStep(true)}
                    data-testid="committed-settle-review-btn"
                  >
                    Review &amp; Confirm
                  </Button>
                </>
              )}
            </div>
          ) : undefined
        }
      >
        {settleModalRow && (
          <div className="space-y-4" data-testid="committed-settle-modal">
            {settleConfirmStep ? (
              <>
                <div className="flex items-start gap-2.5 p-3 rounded-xl border bg-amber-50/80 border-amber-200 text-amber-900 dark:bg-amber-950/40 dark:border-amber-800/80 dark:text-amber-200 text-xs">
                  <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <span>
                    Only confirm if you have received{' '}
                    <strong>{formatCurrency(settleCashAmount, currency)}</strong> cash/payment from{' '}
                    {settleModalRow.member.fullName}. This converts unpaid committed shares into
                    Paid-Up Share Capital (Cash On Hand).
                  </span>
                </div>
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-3.5 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Shares to Settle</span>
                    <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                      {formatShares(effectiveSettleShares)} of {formatShares(settleModalRow.activeShares)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Cash Received (Paid-Up)</span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      {formatCurrency(settleCashAmount, currency)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Remaining Committed</span>
                    <span className="font-mono text-zinc-900 dark:text-zinc-100">
                      {formatShares(Math.max(0, Math.round((settleModalRow.activeShares - effectiveSettleShares) * 100) / 100))}
                    </span>
                  </div>
                  {settleRefInput.trim() && (
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Reference #</span>
                      <span className="font-mono text-zinc-900 dark:text-zinc-100">
                        {settleRefInput.trim()}
                      </span>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label
                      htmlFor="committed-settle-shares-input"
                      className="text-xs font-medium text-zinc-700 dark:text-zinc-300"
                    >
                      Shares to Settle (max {settleModalRow.activeShares})
                    </label>
                    <div className="flex items-center gap-1.5">
                      {settleModalRow.activeShares >= 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setSettleSharesInput(
                              String(Math.max(0.5, Math.round((settleModalRow.activeShares / 2) * 2) / 2))
                            )
                          }
                          className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 cursor-pointer"
                        >
                          Half
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSettleSharesInput(String(settleModalRow.activeShares))}
                        className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 cursor-pointer"
                      >
                        Full ({settleModalRow.activeShares})
                      </button>
                    </div>
                  </div>
                  <input
                    id="committed-settle-shares-input"
                    type="number"
                    step="0.5"
                    min="0.5"
                    max={settleModalRow.activeShares}
                    value={settleSharesInput}
                    onChange={(e) => setSettleSharesInput(e.target.value)}
                    data-testid="committed-settle-shares-input"
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                  />
                </div>

                <div>
                  <label
                    htmlFor="committed-settle-ref-input"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                  >
                    Payment Ref # (optional)
                  </label>
                  <input
                    id="committed-settle-ref-input"
                    type="text"
                    value={settleRefInput}
                    onChange={(e) => setSettleRefInput(e.target.value)}
                    placeholder="e.g. Cash or GCash #9912"
                    data-testid="committed-settle-ref-input"
                    className="w-full px-3 py-2 text-sm rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                  />
                </div>

                <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/60 p-3 flex items-center justify-between text-xs">
                  <span className="text-emerald-900 dark:text-emerald-200 font-medium">
                    Cash to Receive (Paid-Up)
                  </span>
                  <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400">
                    {formatCurrency(settleCashAmount, currency)}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* 4. Quick Add Committed Shares Modal */}
      <QuickCapitalModal
        isOpen={isQuickCapitalOpen}
        onClose={() => setIsQuickCapitalOpen(false)}
        defaultMode="committed"
      />

      {/* 5. Member Detail Profile Modal */}
      <MemberDetailModal
        member={inspectMember}
        isOpen={Boolean(inspectMember)}
        onClose={() => setInspectMember(null)}
      />
    </div>
  );
};
