import React, { useState, useMemo } from 'react';
import {
  Calendar,
  MapPin,
  Phone,
  ShieldCheck,
  UserCheck,
  UserMinus,
  AlertTriangle,
  Wallet,
  HandCoins,
  FileText,
  Pencil,
  UserX,
} from 'lucide-react';
import { Modal } from '../common/Modal';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { calculateLoanSummary } from '../../services/interestEngine';
import { formatCurrency, formatDate, formatPercent } from '../../utils/formatters';
import { getMemberCreditSummary } from '../../utils/creditLimit';
import { calculateCreditScore } from '../../utils/creditScore';
import { CreditScoreBadge } from '../common/CreditScoreBadge';
import type { ShareRequest, UserProfile, UserRole } from '../../types';
import { getInitials } from './MemberCard';
import { MemberStatementModal } from './MemberStatementModal';
import { EditMemberModal } from './EditMemberModal';
import { SuspendMemberModal } from './SuspendMemberModal';
import { cn } from '../../utils/cn';

export interface MemberDetailModalProps {
  member: UserProfile | null;
  isOpen: boolean;
  onClose: () => void;
}

export const MemberDetailModal: React.FC<MemberDetailModalProps> = ({
  member,
  isOpen,
  onClose,
}) => {
  const { currentUser, isTreasurer } = useAuth();
  const {
    members,
    fundEntries,
    shareRequests = [],
    loans,
    applications,
    settings,
    updateMemberRole,
    updateMemberCreditLimit,
    addFundEntry,
    reviewShareRequest,
    settleCommittedShares,
    addCommittedSharesForMember,
  } = useData();
  const { showToast } = useToast();

  const [isUpdatingRole, setIsUpdatingRole] = useState(false);
  const [isRecordingShareInterest, setIsRecordingShareInterest] = useState(false);
  const [isSettleOpen, setIsSettleOpen] = useState(false);
  const [settleSharesInput, setSettleSharesInput] = useState<string>('');
  const [settleRefInput, setSettleRefInput] = useState<string>('');
  const [isSettlingCommitted, setIsSettlingCommitted] = useState(false);
  const [isAddCommittedOpen, setIsAddCommittedOpen] = useState(false);
  const [addCommittedSharesInput, setAddCommittedSharesInput] = useState<string>('1');
  const [addCommittedPaidNow, setAddCommittedPaidNow] = useState<boolean>(false);
  const [addCommittedRefInput, setAddCommittedRefInput] = useState<string>('');
  const [isSavingCommitted, setIsSavingCommitted] = useState(false);
  const [approvingPendingCommitId, setApprovingPendingCommitId] = useState<string | null>(null);
  const [pendingCommitConfirm, setPendingCommitConfirm] = useState<{
    req: ShareRequest;
    action: 'approved' | 'rejected';
  } | null>(null);
  const [creditLimitInput, setCreditLimitInput] = useState<string>('');
  const [isUpdatingCreditLimit, setIsUpdatingCreditLimit] = useState(false);
  const [isStatementOpen, setIsStatementOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<UserProfile | null>(null);
  const [suspendingMember, setSuspendingMember] = useState<UserProfile | null>(null);

  // Keep member details synchronized with DataContext changes (e.g. after role update)
  const currentMember = useMemo(() => {
    if (!member) return null;
    return members.find((m) => m.id === member.id) || member;
  }, [members, member]);

  const creditSummary = useMemo(
    () =>
      getMemberCreditSummary(
        currentMember ?? undefined,
        loans,
        applications,
        settings?.memberLoanLimit,
        { fundEntries, settings }
      ),
    [currentMember, loans, applications, fundEntries, settings]
  );

  const creditScore = useMemo(
    () => calculateCreditScore(currentMember, loans, fundEntries, []),
    [currentMember, loans, fundEntries]
  );

  React.useEffect(() => {
    if (isOpen && currentMember) {
      setCreditLimitInput(
        currentMember.creditLimit !== undefined ? String(currentMember.creditLimit) : ''
      );
    }
  }, [isOpen, currentMember]);

  // Member capital contributions
  const memberContributions = useMemo(() => {
    if (!currentMember) return [];
    return fundEntries.filter(
      (e) =>
        e.type === 'contribution' &&
        (e.memberId === currentMember.id ||
          (e.memberName &&
            currentMember.fullName &&
            e.memberName.trim().toLowerCase() === currentMember.fullName.trim().toLowerCase()))
    );
  }, [fundEntries, currentMember]);

  const totalContributed = useMemo(() => {
    return memberContributions.reduce((sum, e) => sum + (e.amount || 0), 0);
  }, [memberContributions]);

  // Pending committed share requests (awaiting advance interest payment)
  const pendingCommittedRequests = useMemo(() => {
    if (!currentMember) return [];
    return shareRequests.filter(
      (r) =>
        r.status === 'pending' &&
        r.requestType === 'committed' &&
        (r.memberId === currentMember.id ||
          (r.memberName &&
            currentMember.fullName &&
            r.memberName.trim().toLowerCase() === currentMember.fullName.trim().toLowerCase()))
    );
  }, [shareRequests, currentMember]);

  // Member loans history
  const memberLoans = useMemo(() => {
    if (!currentMember) return [];
    return loans.filter(
      (l) =>
        l.borrowerId === currentMember.id ||
        (l.borrowerName &&
          currentMember.fullName &&
          l.borrowerName.trim().toLowerCase() === currentMember.fullName.trim().toLowerCase())
    );
  }, [loans, currentMember]);

  // 4 Financial Summary Metrics
  const loanMetrics = useMemo(() => {
    let activePrincipal = 0;
    let unpaidInterest = 0;
    let completedCount = 0;

    memberLoans.forEach((l) => {
      const summary = calculateLoanSummary(l);
      if (l.status === 'paid' || summary.isFullyPaid) {
        completedCount += 1;
      } else {
        activePrincipal += summary.remainingPrincipal;
        unpaidInterest += summary.unpaidInterest;
      }
    });

    return { activePrincipal, unpaidInterest, completedCount };
  }, [memberLoans]);

  if (!currentMember) return null;

  const initials = getInitials(currentMember.fullName, currentMember.username);
  const isSelf = currentUser?.id === currentMember.id;

  const handleRoleChange = async (newRole: UserRole) => {
    // Guardrail: prevent a treasurer from demoting themselves
    if (newRole === 'member' && isSelf) {
      showToast(
        'Cannot demote yourself. The organization must retain an active treasurer.',
        'error'
      );
      return;
    }

    setIsUpdatingRole(true);
    try {
      await updateMemberRole(currentMember.id, newRole);
      const actionText = newRole === 'treasurer' ? 'promoted to Treasurer' : 'demoted to Member';
      showToast(`${currentMember.fullName} has been successfully ${actionText}.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to update member role.', 'error');
    } finally {
      setIsUpdatingRole(false);
    }
  };

  return (
    <>
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!pendingCommitConfirm) onClose();
      }}
      title="Member Profile"
      description={`Detailed record and borrowing ledger for ${currentMember.fullName}`}
      size="lg"
      footer={
        <div className="flex items-center justify-between gap-2 w-full">
          <Button
            variant="outline"
            size="md"
            onClick={() => setIsStatementOpen(true)}
            icon={<FileText className="w-4 h-4" />}
            data-testid="open-member-statement-btn"
          >
            Statement (SOA)
          </Button>
          <Button variant="secondary" size="md" onClick={onClose} data-testid="close-member-modal-btn">
            Close
          </Button>
        </div>
      }
    >
      <div className="space-y-6" data-testid="member-detail-modal-content">
        {/* Identity Header Card */}
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 sm:p-5 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div
                className="w-13 h-13 rounded-full bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-lg font-bold text-zinc-800 dark:text-zinc-200 shrink-0 shadow-xs select-none"
                aria-label={`${currentMember.fullName} initials`}
              >
                <span>{initials}</span>
              </div>

              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-lg font-bold text-zinc-900 dark:text-zinc-50 tracking-tight">
                    {currentMember.fullName}
                  </h3>
                  <span className="text-xs font-mono text-zinc-400 dark:text-zinc-500">
                    ID: {currentMember.id}
                  </span>
                </div>
                <div className="flex items-center gap-2 mt-0.5 text-xs text-zinc-500 dark:text-zinc-400 flex-wrap">
                  <span className="font-mono">@{currentMember.username}</span>
                  <span>•</span>
                  <span className="flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-zinc-400" />
                    Joined {formatDate(currentMember.joinedDate)}
                  </span>
                  {currentMember.phoneNumber && (
                    <>
                      <span>•</span>
                      <span className="flex items-center gap-1 font-mono">
                        <Phone className="w-3.5 h-3.5 text-zinc-400" />
                        {currentMember.phoneNumber}
                      </span>
                    </>
                  )}
                  {currentMember.address && (
                    <>
                      <span>•</span>
                      <span className="flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-zinc-400" />
                        {currentMember.address}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {currentMember.role === 'treasurer' ? (
                <Badge variant="indigo" size="md" dot data-testid="modal-role-badge">
                  Treasurer
                </Badge>
              ) : (
                <Badge variant="zinc" size="md" data-testid="modal-role-badge">
                  Member
                </Badge>
              )}

              {currentMember.status === 'active' ? (
                <Badge variant="emerald" size="md" dot>
                  Active
                </Badge>
              ) : (
                <Badge variant="rose" size="md" dot>
                  Suspended
                </Badge>
              )}
            </div>
          </div>
        </div>

        {/* 4 Financial Summary Cells */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-3.5 space-y-1">
            <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400 block">
              Total Contributed
            </span>
            <span
              className="text-base sm:text-lg font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50 block"
              data-testid="detail-equity-contributed"
            >
              {formatCurrency(totalContributed)}
            </span>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-3.5 space-y-1">
            <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400 block">
              Active Loan Principal
            </span>
            <span
              className="text-base sm:text-lg font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50 block"
              data-testid="detail-active-principal"
            >
              {formatCurrency(loanMetrics.activePrincipal)}
            </span>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-3.5 space-y-1">
            <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400 block">
              Unpaid Accrued Interest
            </span>
            <span
              className={cn(
                'text-base sm:text-lg font-bold font-mono tabular-nums block',
                loanMetrics.unpaidInterest > 0
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-zinc-900 dark:text-zinc-50'
              )}
              data-testid="detail-unpaid-interest"
            >
              {formatCurrency(loanMetrics.unpaidInterest)}
            </span>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-3.5 space-y-1">
            <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400 block">
              Completed Loans
            </span>
            <span
              className="text-base sm:text-lg font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50 block"
              data-testid="detail-completed-loans"
            >
              {loanMetrics.completedCount}
            </span>
          </div>
        </div>

        {/* Committed Shares (Unpaid Capital · Not Cash On Hand) */}
        {(currentMember.committedShares ?? 0) > 0 && (() => {
          const committedShares = currentMember.committedShares || 0;
          const committedCap = currentMember.committedCapital || committedShares * (settings?.shareValue || 2000);
          const rate = settings?.defaultMonthlyInterestRate ?? 10.0;
          const monthlyInterest = Math.round(committedCap * (rate / 100) * 100) / 100;
          const parsedSettleShares = parseFloat(settleSharesInput);
          const effectiveSettleShares =
            Number.isFinite(parsedSettleShares) && parsedSettleShares > 0
              ? Math.min(committedShares, parsedSettleShares)
              : committedShares;
          const settlePreviewAmount =
            effectiveSettleShares >= committedShares
              ? committedCap
              : Math.round(committedCap * (effectiveSettleShares / committedShares) * 100) / 100;

          return (
            <div
              data-testid="member-committed-shares-panel"
              className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-950/20 p-4 space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                      Committed Shares (Unpaid Capital)
                    </h4>
                    <Badge variant="amber" size="sm">
                      Not Cash On Hand
                    </Badge>
                  </div>
                  <p className="text-xs text-amber-800/80 dark:text-amber-300/80 mt-0.5 font-mono tabular-nums">
                    {committedShares} {committedShares === 1 ? 'share' : 'shares'} ({formatCurrency(committedCap)}) &bull; {formatCurrency(monthlyInterest)}/mo interest ({formatPercent(rate)}/mo)
                  </p>
                </div>
                {isTreasurer && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        setSettleSharesInput(String(committedShares));
                        setSettleRefInput('');
                        setIsSettleOpen((prev) => !prev);
                      }}
                      data-testid="open-settle-committed-btn"
                    >
                      {isSettleOpen ? 'Close Settlement' : 'Settle to Paid Capital'}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      isLoading={isRecordingShareInterest}
                      onClick={async () => {
                        setIsRecordingShareInterest(true);
                        try {
                          await addFundEntry({
                            type: 'deposit',
                            amount: monthlyInterest,
                            direction: 'inflow',
                            memberId: currentMember.id,
                            memberName: currentMember.fullName,
                            recordedBy: currentUser?.fullName || 'Treasurer',
                            description: `Monthly share interest (${committedShares} committed ${committedShares === 1 ? 'share' : 'shares'})`,
                            date: new Date().toISOString().split('T')[0],
                          });
                          showToast(
                            `Recorded ${formatCurrency(monthlyInterest)} monthly share interest for ${currentMember.fullName}.`,
                            'success'
                          );
                        } catch (err: any) {
                          showToast(err?.message || 'Failed to record share interest.', 'error');
                        } finally {
                          setIsRecordingShareInterest(false);
                        }
                      }}
                      data-testid="record-share-interest-btn"
                    >
                      Record Monthly Share Interest
                    </Button>
                  </div>
                )}
              </div>

              {isTreasurer && isSettleOpen && (
                <div
                  data-testid="settle-committed-shares-form"
                  className="pt-3 border-t border-amber-200/80 dark:border-amber-900/50 space-y-2.5"
                >
                  <p className="text-xs text-amber-900/85 dark:text-amber-200/85">
                    Convert unpaid committed shares into <strong>Paid-Up Share Capital (Cash On Hand)</strong> once the member pays the principal share capital.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="settle-committed-shares-input"
                        className="block text-[11px] font-medium text-amber-900 dark:text-amber-200 mb-1"
                      >
                        Shares to settle (max {committedShares})
                      </label>
                      <input
                        id="settle-committed-shares-input"
                        type="number"
                        step="0.5"
                        min="0.5"
                        max={committedShares}
                        value={settleSharesInput}
                        onChange={(e) => setSettleSharesInput(e.target.value)}
                        data-testid="settle-committed-shares-input"
                        className="w-full px-3 py-1.5 text-sm font-mono tabular-nums rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="settle-committed-ref-input"
                        className="block text-[11px] font-medium text-amber-900 dark:text-amber-200 mb-1"
                      >
                        Payment Ref # (optional)
                      </label>
                      <input
                        id="settle-committed-ref-input"
                        type="text"
                        value={settleRefInput}
                        onChange={(e) => setSettleRefInput(e.target.value)}
                        placeholder="e.g. GCash #9912 or Cash"
                        data-testid="settle-committed-ref-input"
                        className="w-full px-3 py-1.5 text-sm rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-xs font-mono text-amber-900 dark:text-amber-200">
                      Cash to receive now:{' '}
                      <strong className="text-emerald-700 dark:text-emerald-400">
                        {formatCurrency(settlePreviewAmount)}
                      </strong>
                    </span>
                    <Button
                      variant="primary"
                      size="sm"
                      isLoading={isSettlingCommitted}
                      data-testid="confirm-settle-committed-btn"
                      onClick={async () => {
                        if (!settleCommittedShares) return;
                        setIsSettlingCommitted(true);
                        try {
                          await settleCommittedShares(
                            currentMember.id,
                            effectiveSettleShares,
                            settleRefInput.trim() || undefined
                          );
                          showToast(
                            `Settled ${effectiveSettleShares} committed share(s) (${formatCurrency(settlePreviewAmount)}) into Paid-Up Capital for ${currentMember.fullName}.`,
                            'success'
                          );
                          setIsSettleOpen(false);
                        } catch (err: any) {
                          showToast(err?.message || 'Failed to settle committed shares.', 'error');
                        } finally {
                          setIsSettlingCommitted(false);
                        }
                      }}
                    >
                      Confirm Settlement ({formatCurrency(settlePreviewAmount)})
                    </Button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Pending Committed Shares (Awaiting Advance Interest Payment) */}
        {pendingCommittedRequests.length > 0 && (
          <div
            data-testid="member-pending-committed-panel"
            className="rounded-xl border border-amber-300 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-semibold text-amber-950 dark:text-amber-100">
                  Pending Committed Shares (Payment Required)
                </h4>
                <Badge variant="amber" size="sm" dot>
                  Pending Payment
                </Badge>
              </div>
              <span className="text-[11px] text-amber-800/85 dark:text-amber-300/85">
                Inactive until advance interest is paid
              </span>
            </div>

            <div className="divide-y divide-amber-200/70 dark:divide-amber-900/50 rounded-lg border border-amber-200/80 dark:border-amber-900/50 bg-white/90 dark:bg-zinc-900/80">
              {pendingCommittedRequests.map((req) => {
                const committedCap = Math.round(req.sharesCount * req.perShareValue * 100) / 100;
                const advAmount = req.advanceInterestAmount || req.amount;
                const isBusy = approvingPendingCommitId === req.id;

                return (
                  <div
                    key={req.id}
                    data-testid={`pending-committed-row-${req.id}`}
                    className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="font-semibold text-zinc-900 dark:text-zinc-100 font-mono">
                        {req.sharesCount} {req.sharesCount === 1 ? 'share' : 'shares'} ({formatCurrency(committedCap)}) ·{' '}
                        <span className="text-amber-700 dark:text-amber-400">
                          {formatCurrency(advAmount)} advance interest ({req.advanceInterestRate ?? settings?.defaultMonthlyInterestRate ?? 10}%)
                        </span>
                      </div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        Logged {formatDate(req.requestedDate)}
                        {req.referenceNo ? ` · Ref: ${req.referenceNo}` : ''}
                        {req.notes ? ` · ${req.notes}` : ''}
                      </div>
                    </div>

                    {isTreasurer && reviewShareRequest && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={isBusy}
                          data-testid={`reject-pending-committed-${req.id}`}
                          onClick={() => setPendingCommitConfirm({ req, action: 'rejected' })}
                        >
                          Cancel
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          isLoading={isBusy}
                          data-testid={`approve-pending-committed-${req.id}`}
                          onClick={() => setPendingCommitConfirm({ req, action: 'approved' })}
                        >
                          Mark Interest Paid &amp; Activate
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Treasurer Action: Add Committed Shares (Paid Now or Pay Interest Later) */}
        {isTreasurer && addCommittedSharesForMember && (() => {
          const shareVal = settings?.shareValue || 2000;
          const rate = settings?.defaultMonthlyInterestRate ?? 10.0;
          const parsedShares = Math.max(0, parseFloat(addCommittedSharesInput) || 0);
          const committedCap = Math.round(parsedShares * shareVal * 100) / 100;
          const advInt = Math.round(committedCap * (rate / 100) * 100) / 100;

          return (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    Add Committed Shares for Member
                  </h4>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Log committed shares as <strong>Pending Payment</strong> if the member will pay the {formatPercent(rate)} advance interest later.
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  data-testid="open-add-committed-shares-btn"
                  onClick={() => {
                    setAddCommittedSharesInput('1');
                    setAddCommittedPaidNow(false);
                    setAddCommittedRefInput('');
                    setIsAddCommittedOpen((prev) => !prev);
                  }}
                >
                  {isAddCommittedOpen ? 'Close' : '+ Add Committed Shares'}
                </Button>
              </div>

              {isAddCommittedOpen && (
                <div
                  data-testid="add-committed-shares-form"
                  className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-3 text-xs"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="add-committed-shares-count"
                        className="block text-[11px] font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                      >
                        Number of shares to commit
                      </label>
                      <input
                        id="add-committed-shares-count"
                        type="number"
                        step="0.5"
                        min="0.5"
                        max="500"
                        value={addCommittedSharesInput}
                        onChange={(e) => setAddCommittedSharesInput(e.target.value)}
                        data-testid="add-committed-shares-input"
                        className="w-full px-3 py-1.5 text-sm font-mono tabular-nums rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="add-committed-ref"
                        className="block text-[11px] font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                      >
                        Payment Ref # (if paid now)
                      </label>
                      <input
                        id="add-committed-ref"
                        type="text"
                        value={addCommittedRefInput}
                        onChange={(e) => setAddCommittedRefInput(e.target.value)}
                        placeholder="Leave blank if paying later"
                        data-testid="add-committed-ref-input"
                        className="w-full px-3 py-1.5 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-zinc-200/70 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={() => setAddCommittedPaidNow(false)}
                      data-testid="add-committed-mode-pending"
                      className={cn(
                        'py-1.5 px-2 rounded-md text-[11px] font-semibold transition-all cursor-pointer',
                        !addCommittedPaidNow
                          ? 'bg-white dark:bg-zinc-800 text-amber-800 dark:text-amber-300 shadow-2xs'
                          : 'text-zinc-600 dark:text-zinc-400'
                      )}
                    >
                      Pay Interest Later (Pending)
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddCommittedPaidNow(true)}
                      data-testid="add-committed-mode-paid"
                      className={cn(
                        'py-1.5 px-2 rounded-md text-[11px] font-semibold transition-all cursor-pointer',
                        addCommittedPaidNow
                          ? 'bg-white dark:bg-zinc-800 text-emerald-700 dark:text-emerald-400 shadow-2xs'
                          : 'text-zinc-600 dark:text-zinc-400'
                      )}
                    >
                      Interest Paid Now
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-zinc-600 dark:text-zinc-400">
                      Committed: <strong className="text-zinc-900 dark:text-zinc-100">{formatCurrency(committedCap)}</strong> · Adv. Interest ({formatPercent(rate)}):{' '}
                      <strong className="text-amber-700 dark:text-amber-400">{formatCurrency(advInt)}</strong>
                    </span>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={parsedShares <= 0}
                      isLoading={isSavingCommitted}
                      data-testid="submit-add-committed-shares-btn"
                      onClick={async () => {
                        setIsSavingCommitted(true);
                        try {
                          await addCommittedSharesForMember({
                            memberId: currentMember.id,
                            sharesCount: parsedShares,
                            paidNow: addCommittedPaidNow,
                            referenceNo: addCommittedRefInput.trim() || undefined,
                          });
                          showToast(
                            addCommittedPaidNow
                              ? `Added ${parsedShares} committed share(s) & recorded ${formatCurrency(advInt)} advance interest.`
                              : `Added ${parsedShares} committed share(s) in Pending Payment status (${formatCurrency(advInt)} advance interest due).`,
                            'success'
                          );
                          setIsAddCommittedOpen(false);
                        } catch (err: any) {
                          showToast(err?.message || 'Failed to add committed shares.', 'error');
                        } finally {
                          setIsSavingCommitted(false);
                        }
                      }}
                    >
                      {addCommittedPaidNow ? 'Save & Record Paid Interest' : 'Save as Pending Payment'}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Community Credit Score Breakdown */}
        {currentMember && (
          <CreditScoreBadge creditScore={creditScore} showDetails={true} />
        )}

        {/* Credit Limit & Borrowing Exposure */}
        <div
          className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-4 space-y-3"
          data-testid="member-credit-limit-section"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Credit Limit &amp; Borrowing Exposure
              </h4>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {creditSummary.isCustomLimit
                  ? 'Custom per-member credit limit'
                  : 'Using organization default loan limit'}
              </p>
            </div>
            <div className="text-right font-mono text-xs">
              <div className="text-zinc-500 dark:text-zinc-400">
                Available:{' '}
                <strong
                  data-testid="member-available-credit"
                  className="text-emerald-700 dark:text-emerald-400"
                >
                  {creditSummary.hasLimit
                    ? formatCurrency(creditSummary.availableCredit)
                    : 'Unlimited'}
                </strong>
              </div>
              {creditSummary.hasLimit && (
                <div className="text-zinc-500 dark:text-zinc-400">
                  Used {formatCurrency(creditSummary.usedCredit)} of{' '}
                  {formatCurrency(creditSummary.creditLimit)}
                </div>
              )}
            </div>
          </div>

          {creditSummary.hasLimit && (
            <div className="w-full h-2 rounded-full bg-zinc-200 dark:bg-zinc-700 overflow-hidden">
              <div
                className={cn(
                  'h-full transition-all',
                  creditSummary.utilizationPercent >= 90
                    ? 'bg-rose-500'
                    : creditSummary.utilizationPercent >= 70
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
                )}
                style={{ width: `${creditSummary.utilizationPercent}%` }}
              />
            </div>
          )}

          {isTreasurer && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <input
                type="number"
                min="0"
                step="500"
                value={creditLimitInput}
                onChange={(e) => setCreditLimitInput(e.target.value)}
                placeholder={`Org default (${formatCurrency(settings?.memberLoanLimit ?? 50000)})`}
                data-testid="member-credit-limit-input"
                className="flex-1 min-w-[180px] px-3 py-1.5 text-sm font-mono tabular-nums rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
              />
              <Button
                variant="primary"
                size="sm"
                isLoading={isUpdatingCreditLimit}
                data-testid="save-credit-limit-btn"
                onClick={async () => {
                  const parsed = creditLimitInput.trim()
                    ? parseFloat(creditLimitInput)
                    : undefined;
                  if (parsed !== undefined && (isNaN(parsed) || parsed <= 0)) {
                    showToast('Credit limit must be greater than 0, or leave blank for default.', 'error');
                    return;
                  }
                  setIsUpdatingCreditLimit(true);
                  try {
                    await updateMemberCreditLimit(currentMember.id, parsed);
                    showToast(
                      parsed
                        ? `Credit limit set to ${formatCurrency(parsed)} for ${currentMember.fullName}.`
                        : `Credit limit reset to organization default for ${currentMember.fullName}.`,
                      'success'
                    );
                  } catch (err: any) {
                    showToast(err?.message || 'Failed to update credit limit.', 'error');
                  } finally {
                    setIsUpdatingCreditLimit(false);
                  }
                }}
              >
                Save Limit
              </Button>
              {creditSummary.isCustomLimit && (
                <Button
                  variant="outline"
                  size="sm"
                  isLoading={isUpdatingCreditLimit}
                  data-testid="reset-credit-limit-btn"
                  onClick={async () => {
                    setIsUpdatingCreditLimit(true);
                    try {
                      await updateMemberCreditLimit(currentMember.id, undefined);
                      setCreditLimitInput('');
                      showToast(
                        `Credit limit reset to organization default for ${currentMember.fullName}.`,
                        'success'
                      );
                    } catch (err: any) {
                      showToast(err?.message || 'Failed to reset credit limit.', 'error');
                    } finally {
                      setIsUpdatingCreditLimit(false);
                    }
                  }}
                >
                  Use Default
                </Button>
              )}
            </div>
          )}
        </div>

        {/* Treasurer Administrative Controls (Hidden for regular members) */}
        {isTreasurer && (
          <div
            className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-800/40 p-4 space-y-3"
            data-testid="treasurer-admin-controls"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  Administrative Role Management
                </h4>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Update administrative responsibilities and treasury ledger privileges for this member.
                </p>
              </div>

              <div>
                {currentMember.role === 'member' ? (
                  <Button
                    variant="primary"
                    size="sm"
                    isLoading={isUpdatingRole}
                    onClick={() => handleRoleChange('treasurer')}
                    icon={<UserCheck className="w-4 h-4" />}
                    data-testid="promote-to-treasurer-btn"
                  >
                    Promote to Treasurer
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isSelf}
                    isLoading={isUpdatingRole}
                    onClick={() => handleRoleChange('member')}
                    icon={<UserMinus className="w-4 h-4" />}
                    data-testid="demote-to-member-btn"
                    title={isSelf ? 'Cannot demote yourself' : 'Demote to Member'}
                  >
                    Demote to Member
                  </Button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-zinc-200/80 dark:border-zinc-700/60">
              <div className="text-xs text-zinc-500 dark:text-zinc-400">
                {currentMember.status === 'suspended' && currentMember.suspendReason ? (
                  <span className="text-rose-600 dark:text-rose-400">
                    Suspended{currentMember.suspendedBy ? ` by ${currentMember.suspendedBy}` : ''} · {currentMember.suspendReason}
                  </span>
                ) : currentMember.editReason ? (
                  <span className="text-amber-700 dark:text-amber-400">
                    Edited{currentMember.editedBy ? ` by ${currentMember.editedBy}` : ''} · {currentMember.editReason}
                  </span>
                ) : (
                  <span>Edit contact details or suspend/reactivate with safeguards.</span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setEditingMember(currentMember)}
                  icon={<Pencil className="w-3.5 h-3.5" />}
                  data-testid="edit-member-profile-btn"
                >
                  Edit Details
                </Button>
                <Button
                  variant={currentMember.status === 'suspended' ? 'primary' : 'outline'}
                  size="sm"
                  onClick={() => setSuspendingMember(currentMember)}
                  icon={
                    currentMember.status === 'suspended' ? (
                      <UserCheck className="w-3.5 h-3.5" />
                    ) : (
                      <UserX className="w-3.5 h-3.5" />
                    )
                  }
                  className={
                    currentMember.status !== 'suspended'
                      ? 'text-rose-600 hover:text-rose-700 hover:bg-rose-50 border-rose-200 dark:text-rose-400 dark:border-rose-900/60 dark:hover:bg-rose-950/40'
                      : undefined
                  }
                  data-testid="suspend-reactivate-member-btn"
                >
                  {currentMember.status === 'suspended' ? 'Reactivate' : 'Suspend'}
                </Button>
              </div>
            </div>

            {/* Self-Demotion Guardrail Notice */}
            {isSelf && currentMember.role === 'treasurer' && (
              <div
                className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-lg p-2.5 flex items-center gap-2"
                data-testid="self-demotion-guardrail-notice"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  Self-demotion disabled: Huluga requires at least one active treasurer in the organization.
                </span>
              </div>
            )}
          </div>
        )}

        {/* Member Capital Contributions Ledger */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
              <Wallet className="w-4 h-4 text-zinc-500" />
              Capital Contributions
            </h4>
            <span className="text-xs font-mono tabular-nums text-zinc-500">
              {memberContributions.length} record{memberContributions.length === 1 ? '' : 's'}
            </span>
          </div>

          {memberContributions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 p-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
              No capital contributions recorded yet for this member.
            </div>
          ) : (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left" data-testid="member-contributions-table">
                  <thead className="bg-zinc-50 dark:bg-zinc-800/60 border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 uppercase text-[10px] tracking-wider select-none font-medium">
                    <tr>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Description</th>
                      <th className="py-2.5 px-3">Reference #</th>
                      <th className="py-2.5 px-3 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {memberContributions.map((entry) => (
                      <tr key={entry.id} className="hover:bg-zinc-50/50 dark:hover:bg-zinc-800/30">
                        <td className="py-2.5 px-3 font-mono text-zinc-600 dark:text-zinc-400">
                          {formatDate(entry.date)}
                        </td>
                        <td className="py-2.5 px-3 text-zinc-800 dark:text-zinc-200 font-medium">
                          {entry.description}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-zinc-500">
                          {entry.referenceNo || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                          +{formatCurrency(entry.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Member Loan & Repayment History */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
              <HandCoins className="w-4 h-4 text-zinc-500" />
              Loan &amp; Repayment History
            </h4>
            <span className="text-xs font-mono tabular-nums text-zinc-500">
              {memberLoans.length} loan{memberLoans.length === 1 ? '' : 's'}
            </span>
          </div>

          {memberLoans.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-200 dark:border-zinc-800 p-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
              No loan records on file for this member.
            </div>
          ) : (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left" data-testid="member-loans-table">
                  <thead className="bg-zinc-50 dark:bg-zinc-800/60 border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 uppercase text-[10px] tracking-wider select-none font-medium">
                    <tr>
                      <th className="py-2.5 px-3">Loan ID</th>
                      <th className="py-2.5 px-3">Start Date</th>
                      <th className="py-2.5 px-3">Principal</th>
                      <th className="py-2.5 px-3">Rate</th>
                      <th className="py-2.5 px-3">Principal Paid</th>
                      <th className="py-2.5 px-3">Payoff Balance</th>
                      <th className="py-2.5 px-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {memberLoans.map((loan) => {
                      const summary = calculateLoanSummary(loan);
                      const isPaid = loan.status === 'paid' || summary.isFullyPaid;
                      return (
                        <tr key={loan.id} className="hover:bg-zinc-50/50 dark:hover:bg-zinc-800/30">
                          <td className="py-2.5 px-3 font-mono font-medium text-zinc-900 dark:text-zinc-100">
                            {loan.id}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-zinc-600 dark:text-zinc-400">
                            {formatDate(loan.startDate)}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-zinc-800 dark:text-zinc-200 font-semibold">
                            {formatCurrency(loan.principalAmount)}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                            {formatPercent(loan.monthlyInterestRate)}/mo
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                            {formatCurrency(loan.principalPaid || 0)}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
                            {formatCurrency(summary.totalPayoffAmount)}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {isPaid ? (
                              <Badge variant="emerald" size="sm" dot>
                                Fully Paid
                              </Badge>
                            ) : loan.status === 'defaulted' ? (
                              <Badge variant="rose" size="sm" dot>
                                Defaulted
                              </Badge>
                            ) : (
                              <Badge variant="amber" size="sm" dot>
                                Active
                              </Badge>
                            )}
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

    <MemberStatementModal
      member={currentMember}
      isOpen={isStatementOpen}
      onClose={() => setIsStatementOpen(false)}
    />

    <EditMemberModal
      member={editingMember}
      onClose={() => setEditingMember(null)}
    />

    <SuspendMemberModal
      member={suspendingMember}
      onClose={() => setSuspendingMember(null)}
    />

    <Modal
      isOpen={Boolean(pendingCommitConfirm)}
      onClose={() => {
        if (!approvingPendingCommitId) setPendingCommitConfirm(null);
      }}
      title={
        pendingCommitConfirm?.action === 'approved'
          ? 'Confirm Committed Share Activation'
          : 'Confirm Pending Share Cancellation'
      }
      description="Final confirmation required to avoid accidental approval."
      size="sm"
      footer={
        pendingCommitConfirm ? (
          <div className="flex items-center justify-end gap-2 w-full">
            <Button
              variant="outline"
              size="sm"
              disabled={Boolean(approvingPendingCommitId)}
              onClick={() => setPendingCommitConfirm(null)}
              data-testid="cancel-pending-committed-confirm-btn"
            >
              Go Back
            </Button>
            <Button
              variant={pendingCommitConfirm.action === 'approved' ? 'primary' : 'danger'}
              size="sm"
              isLoading={approvingPendingCommitId === pendingCommitConfirm.req.id}
              data-testid="confirm-pending-committed-btn"
              onClick={async () => {
                if (!reviewShareRequest || !pendingCommitConfirm) return;
                const { req, action } = pendingCommitConfirm;
                const advAmount = req.advanceInterestAmount || req.amount;
                setApprovingPendingCommitId(req.id);
                try {
                  if (action === 'approved') {
                    await reviewShareRequest(
                      req.id,
                      'approved',
                      'Advance interest paid & verified'
                    );
                    showToast(
                      `Marked advance interest (${formatCurrency(advAmount)}) paid & activated ${req.sharesCount} committed share(s).`,
                      'success'
                    );
                  } else {
                    await reviewShareRequest(req.id, 'rejected', 'Advance interest not paid');
                    showToast('Pending committed share cancelled/rejected.', 'info');
                  }
                  setPendingCommitConfirm(null);
                } catch (err: any) {
                  showToast(
                    err?.message ||
                      (action === 'approved'
                        ? 'Failed to activate committed shares.'
                        : 'Failed to reject request.'),
                    'error'
                  );
                } finally {
                  setApprovingPendingCommitId(null);
                }
              }}
            >
              {pendingCommitConfirm.action === 'approved'
                ? 'Confirm & Activate'
                : 'Confirm Cancellation'}
            </Button>
          </div>
        ) : undefined
      }
    >
      {pendingCommitConfirm && (() => {
        const { req, action } = pendingCommitConfirm;
        const committedCap = Math.round(req.sharesCount * req.perShareValue * 100) / 100;
        const advAmount = req.advanceInterestAmount || req.amount;
        const rate = req.advanceInterestRate ?? settings?.defaultMonthlyInterestRate ?? 10;

        return (
          <div className="space-y-4" data-testid="pending-committed-confirm-modal">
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
                  ? `Only confirm if ${currentMember.fullName} has already paid the ${formatCurrency(advAmount)} (${rate}%) advance interest. This will activate their committed shares and record the advance interest in the treasury ledger.`
                  : `This pending committed share request for ${currentMember.fullName} will be cancelled and will not be activated.`}
              </span>
            </div>

            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500 dark:text-zinc-400">Member</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {currentMember.fullName}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500 dark:text-zinc-400">Committed Shares</span>
                <span className="font-mono font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                  {req.sharesCount} {req.sharesCount === 1 ? 'share' : 'shares'} ({formatCurrency(committedCap)})
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-200/80 dark:border-zinc-700/70">
                <span className="text-zinc-600 dark:text-zinc-300 font-medium">
                  Advance Interest ({rate}%)
                </span>
                <span className="font-mono text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(advAmount)}
                </span>
              </div>
              {req.referenceNo && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-500 dark:text-zinc-400">Payment Ref</span>
                  <span className="font-mono text-zinc-800 dark:text-zinc-200">
                    {req.referenceNo}
                  </span>
                </div>
              )}
            </div>
          </div>
        );
      })()}
    </Modal>
    </>
  );
};
