import React, { useMemo, useState } from 'react';
import {
  HandCoins,
  ShieldCheck,
  ClipboardList,
  KeyRound,
  Plus,
  Minus,
  AlertTriangle,
  BellRing,
  Clock,
  Calendar,
  Eye,
  EyeOff,
  Calculator,
  ChevronRight,
  Check,
  FileText,
  Download,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { calculateLoanSummary } from '../../services/interestEngine';
import { calculateDividendSummary } from '../../services/dividendEngine';
import { calculateShareInterest } from '../../services/shareInterestEngine';
import { getMemberCreditSummary } from '../../utils/creditLimit';
import { getPaymentAlerts, getLoanDueInfo } from '../../utils/paymentAlerts';
import { getShareEnrollmentWindowStatus } from '../../utils/shareWindow';
import { PaymentAlertsBanner } from '../loans/PaymentAlertsBanner';
import { MemberTransactionsPanel } from './MemberTransactionsPanel';
import { downloadFile } from '../../utils/exportUtils';
import {
  buildMemberDataSnapshot,
  buildMemberSnapshotFileName,
} from '../../utils/memberDataExport';
import {
  formatCurrency,
  formatDate,
  formatShares,
  calculateShares,
  DEFAULT_SHARE_VALUE,
} from '../../utils/formatters';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../common/Card';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { EmptyState } from '../common/EmptyState';
import { Modal } from '../common/Modal';
import { ProgressBar } from '../common/ProgressBar';
import { LoanApplicationModal } from '../loans/LoanApplicationModal';
import { CoMakerConsentModal } from '../loans/CoMakerConsentModal';
import { LoanLedgerView } from '../loans/LoanLedgerView';
import { AnnouncementsBoard } from '../common/AnnouncementsBoard';
import { MemberStatementModal } from '../members/MemberStatementModal';
import { CoopMemberPassbook } from './CoopMemberPassbook';
import type { Loan, LoanApplication } from '../../types';
import { cn } from '../../utils/cn';

function matchesUser(
  userId: string | undefined,
  fullName: string | undefined,
  entryId?: string,
  entryName?: string
): boolean {
  if (userId && entryId === userId) return true;
  if (
    fullName &&
    entryName &&
    entryName.trim().toLowerCase() === fullName.trim().toLowerCase()
  ) {
    return true;
  }
  return false;
}

function getApplicationStep(status: LoanApplication['status']): number {
  if (status === 'disbursed') return 3;
  if (status === 'approved') return 2;
  return 1;
}

export const MemberDashboard: React.FC = () => {
  const { currentUser, changePassword } = useAuth();
  const {
    fundEntries,
    shareRequests = [],
    loans,
    applications,
    members,
    settings,
    requestMemberShares,
    cancelShareRequest,
    updateCoMakerStatus,
    updateApplicationStatus,
  } = useData();
  const { showToast } = useToast();

  // GoTyme-inspired privacy toggle for viewing balances in public
  const [hideBalances, setHideBalances] = useState(false);

  const [isApplyModalOpen, setIsApplyModalOpen] = useState(false);
  const [isAddSharesModalOpen, setIsAddSharesModalOpen] = useState(false);
  const [isEstimatorOpen, setIsEstimatorOpen] = useState(false);
  const [isStatementOpen, setIsStatementOpen] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [selectedCoMakerApp, setSelectedCoMakerApp] = useState<LoanApplication | null>(null);
  const [selectedLoanForLedger, setSelectedLoanForLedger] = useState<Loan | null>(null);
  const [appToCancel, setAppToCancel] = useState<LoanApplication | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [isSavingPassword, setIsSavingPassword] = useState(false);

  // Quick Loan Estimator state
  const [estimateAmount, setEstimateAmount] = useState<number>(5000);

  // Dec 15–31 share request sheet state (verified by treasurer before approval)
  const [sharesToAdd, setSharesToAdd] = useState<string>('1');
  const [shareRequestMode, setShareRequestMode] = useState<'paid' | 'committed'>('paid');
  const [shareReference, setShareReference] = useState<string>('');
  const [shareError, setShareError] = useState<string | null>(null);
  const [isSubmittingShares, setIsSubmittingShares] = useState(false);
  const [cancellingShareReqId, setCancellingShareReqId] = useState<string | null>(null);
  const [mobileSection, setMobileSection] = useState<'all' | 'loans' | 'apps' | 'history'>('all');

  const currency = settings.currencySymbol || '₱';
  const shareValue = settings.shareValue || DEFAULT_SHARE_VALUE;
  const monthlyRate = settings.defaultMonthlyInterestRate ?? 5.0;
  const shareWindow = useMemo(
    () => getShareEnrollmentWindowStatus(new Date(), settings.groupType),
    [settings.groupType]
  );

  const maskMoney = (amount: number) =>
    hideBalances ? `${currency} ••••••` : formatCurrency(amount, currency);

  const memberProfile = useMemo(() => {
    if (!currentUser) return undefined;
    return members.find((m) => m.id === currentUser.id) || currentUser;
  }, [members, currentUser]);

  const pendingCoMakerRequests = useMemo(() => {
    if (!currentUser) return [];
    return applications.filter(
      (app) =>
        app.status === 'pending' &&
        app.coMakerRequired &&
        app.coMakerStatus === 'pending' &&
        (app.coMakerId === currentUser.id ||
          (currentUser.fullName && app.coMakerName?.toLowerCase() === currentUser.fullName.toLowerCase()))
    );
  }, [applications, currentUser]);

  const metrics = useMemo(() => {
    const memberTransactions = fundEntries
      .filter((e) =>
        matchesUser(memberProfile?.id, memberProfile?.fullName, e.memberId, e.memberName)
      )
      .sort((a, b) => b.date.localeCompare(a.date));

    const contributions = memberTransactions.filter((e) => e.type === 'contribution');
    const paidShareCapital = contributions.reduce((sum, e) => sum + (e.amount || 0), 0);
    const paidShares = contributions.reduce(
      (sum, e) => sum + (e.sharesCount ?? calculateShares(e.amount || 0, shareValue)),
      0
    );

    const memberLoans = loans
      .filter((l) =>
        matchesUser(memberProfile?.id, memberProfile?.fullName, l.borrowerId, l.borrowerName)
      )
      .map((loan) => ({ loan, summary: calculateLoanSummary(loan) }));

    const activeLoans = memberLoans.filter(
      ({ loan, summary }) => loan.status !== 'paid' && !summary.isFullyPaid
    );
    const activePrincipal = activeLoans.reduce(
      (sum, { summary }) => sum + summary.remainingPrincipal,
      0
    );
    const unpaidInterest = activeLoans.reduce(
      (sum, { summary }) => sum + summary.unpaidInterest,
      0
    );

    const memberApps = applications
      .filter((a) =>
        matchesUser(memberProfile?.id, memberProfile?.fullName, a.borrowerId, a.borrowerName)
      )
      .sort((a, b) => b.appliedDate.localeCompare(a.appliedDate));

    const pendingAppsCount = memberApps.filter(
      (a) => a.status === 'pending' || a.status === 'approved'
    ).length;

    const creditSummary = getMemberCreditSummary(
      memberProfile,
      loans,
      applications,
      settings.memberLoanLimit,
      { fundEntries, settings }
    );

    const memberAlerts = getPaymentAlerts(memberLoans.map((m) => m.loan));

    const memberShareRequests = shareRequests.filter((r) =>
      matchesUser(memberProfile?.id, memberProfile?.fullName, r.memberId, r.memberName)
    );
    const pendingShareRequests = memberShareRequests.filter((r) => r.status === 'pending');
    const pendingSharesTotal = pendingShareRequests.reduce((sum, r) => sum + r.sharesCount, 0);

    // Live cooperative ownership & estimated dividend projection
    const dividendSummary = calculateDividendSummary({
      members: members.length > 0 ? members : memberProfile ? [memberProfile] : [],
      fundEntries,
      loans,
      settings,
    });
    const shareInterest = memberProfile
      ? calculateShareInterest({ member: memberProfile, fundEntries, monthlyRate, shareValue })
      : null;
    const myDividendRow = dividendSummary.memberRows.find(
      (row) =>
        row.memberId === memberProfile?.id ||
        (memberProfile?.fullName &&
          row.memberName.trim().toLowerCase() === memberProfile.fullName.trim().toLowerCase())
    );

    return {
      memberTransactions,
      paidShareCapital,
      paidShares,
      memberLoans,
      activeLoansCount: activeLoans.length,
      activePrincipal,
      unpaidInterest,
      memberApps,
      pendingAppsCount,
      creditSummary,
      memberAlerts,
      memberShareRequests,
      pendingShareRequests,
      pendingSharesTotal,
      ownershipPercent: myDividendRow?.ownershipPercent ?? 0,
      estimatedDividend: myDividendRow?.dividendEarned ?? 0,
      dividendRow: myDividendRow,
      dividendDate: dividendSummary.cycleEnd,
      shareInterest,
    };
  }, [fundEntries, shareRequests, loans, applications, members, memberProfile, shareValue, monthlyRate, settings]);

  const parsedSharesToAdd = useMemo(() => {
    const num = Number(sharesToAdd);
    return Number.isFinite(num) && num > 0 ? Math.round(num * 100) / 100 : 0;
  }, [sharesToAdd]);

  const addedCapitalPreview = useMemo(
    () => Math.round(parsedSharesToAdd * shareValue * 100) / 100,
    [parsedSharesToAdd, shareValue]
  );

  const advanceInterestPreview = useMemo(
    () => Math.round(addedCapitalPreview * (monthlyRate / 100) * 100) / 100,
    [addedCapitalPreview, monthlyRate]
  );

  const amountDueNowPreview =
    shareRequestMode === 'committed' ? advanceInterestPreview : addedCapitalPreview;

  const projectedShareCapital =
    shareRequestMode === 'committed'
      ? metrics.paidShareCapital
      : metrics.paidShareCapital + addedCapitalPreview;
  const projectedTotalShares =
    shareRequestMode === 'committed'
      ? (memberProfile?.committedShares || 0) + parsedSharesToAdd
      : metrics.paidShares + parsedSharesToAdd;

  const adjustShares = (delta: number) => {
    const current = Number(sharesToAdd);
    const base = Number.isFinite(current) && current > 0 ? current : 0;
    const next = Math.max(0.5, Math.min(500, Math.round((base + delta) * 100) / 100));
    setSharesToAdd(String(next));
    setShareError(null);
  };

  const handleAddSharesSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setShareError(null);

    if (!shareWindow.isOpen) {
      setShareError('Share requests are only open from December 15 to December 31.');
      return;
    }
    if (parsedSharesToAdd <= 0 || parsedSharesToAdd > 500) {
      setShareError('Enter a valid number of shares (between 0.5 and 500).');
      return;
    }
    if (!requestMemberShares) {
      setShareError('Share contribution requests are temporarily unavailable.');
      return;
    }

    setIsSubmittingShares(true);
    try {
      await requestMemberShares(
        parsedSharesToAdd,
        undefined,
        shareReference.trim() || undefined,
        shareRequestMode
      );
      showToast(
        shareRequestMode === 'committed'
          ? `Submitted commit request for ${formatShares(parsedSharesToAdd)} with ${formatCurrency(advanceInterestPreview, currency)} advance interest (${monthlyRate}%). Waiting for treasurer verification.`
          : `Submitted request for ${formatShares(parsedSharesToAdd)} (${formatCurrency(addedCapitalPreview, currency)}). Waiting for treasurer payment verification.`,
        'info'
      );
      setSharesToAdd('1');
      setShareRequestMode('paid');
      setShareReference('');
      setIsAddSharesModalOpen(false);
    } catch (err: any) {
      setShareError(err?.message || 'Could not submit share request.');
    } finally {
      setIsSubmittingShares(false);
    }
  };

  const handleCancelShareRequest = async (requestId: string) => {
    if (!cancelShareRequest) return;
    setCancellingShareReqId(requestId);
    try {
      await cancelShareRequest(requestId);
      showToast('Share request cancelled.', 'info');
    } catch (err: any) {
      showToast(err?.message || 'Could not cancel share request.', 'error');
    } finally {
      setCancellingShareReqId(null);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);

    if (newPassword.trim().length < 6) {
      setPasswordError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Passwords do not match.');
      return;
    }

    setIsSavingPassword(true);
    try {
      const res = await changePassword(newPassword);
      if (!res.success) {
        setPasswordError(res.error || 'Failed to update password.');
        return;
      }
      showToast('Password updated successfully.', 'success');
      setNewPassword('');
      setConfirmPassword('');
      setIsPasswordModalOpen(false);
    } finally {
      setIsSavingPassword(false);
    }
  };

  const handleConfirmCancelApplication = async () => {
    if (!appToCancel) return;
    setIsCancelling(true);
    try {
      await updateApplicationStatus(
        appToCancel.id,
        'cancelled',
        'Cancelled by applicant'
      );
      showToast('Loan application cancelled.', 'info');
      setAppToCancel(null);
    } catch (err: any) {
      showToast(err?.message || 'Failed to cancel loan application.', 'error');
    } finally {
      setIsCancelling(false);
    }
  };

  const handleExportMemberData = () => {
    if (!memberProfile) {
      showToast('Member profile is still loading. Try again in a moment.', 'info');
      return;
    }
    const snapshot = buildMemberDataSnapshot({
      member: memberProfile,
      entries: metrics.memberTransactions,
      loans: metrics.memberLoans.map(({ loan }) => loan),
      shareRequests: metrics.memberShareRequests,
      summary: {
        paidShareCapital: metrics.paidShareCapital,
        paidShares: metrics.paidShares,
        ownershipPercent: metrics.ownershipPercent,
        estimatedDividend: metrics.estimatedDividend,
        activePrincipal: metrics.activePrincipal,
        unpaidInterest: metrics.unpaidInterest,
      },
      organizationName: settings.organizationName || 'Huluga Community Fund',
      currencySymbol: currency,
    });
    downloadFile(
      snapshot,
      buildMemberSnapshotFileName(memberProfile.fullName),
      'application/json;charset=utf-8;'
    );
    showToast('Member data export downloaded (JSON).', 'success');
  };

  const estimatorMax = Number.isFinite(metrics.creditSummary.maxLoanableAmount) &&
    metrics.creditSummary.maxLoanableAmount > 0
    ? metrics.creditSummary.maxLoanableAmount
    : 50000;
  const clampedEstimate = Math.min(estimateAmount, Math.max(1000, estimatorMax));
  const estimatedMonthlyInterest = Math.round(clampedEstimate * (monthlyRate / 100) * 100) / 100;

  if (settings.groupType === 'coop') {
    return <CoopMemberPassbook />;
  }

  return (
    <div className="space-y-5 sm:space-y-6" data-testid="member-dashboard">
      {/* Clean Personal Greeting */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.025em] text-zinc-950 dark:text-zinc-50 truncate">
            Welcome, {memberProfile?.fullName || 'Member'}
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
            {settings.organizationName || 'Huluga Community Fund'}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            className="min-h-[38px] sm:min-h-0 rounded-xl"
            onClick={handleExportMemberData}
            icon={<Download className="w-3.5 h-3.5" />}
            aria-label="Export my data as JSON"
            title="Export my data as JSON"
            data-testid="member-export-data-btn"
          >
            <span className="hidden sm:inline">Export</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="min-h-[38px] sm:min-h-0 rounded-xl"
            onClick={() => setIsStatementOpen(true)}
            icon={<FileText className="w-3.5 h-3.5" />}
            data-testid="member-open-statement-btn"
          >
            Statement
          </Button>
          <Badge variant="emerald" size="sm" dot className="hidden sm:inline-flex shrink-0">
            Member
          </Badge>
        </div>
      </div>

      {/* Pending Co-Maker Endorsement Requests */}
      {pendingCoMakerRequests.length > 0 && (
        <div
          className="rounded-2xl border border-amber-200 dark:border-amber-900/70 bg-white dark:bg-zinc-900 shadow-subtle overflow-hidden"
          data-testid="co-maker-requests-banner"
        >
          <div className="flex items-center justify-between gap-2.5 px-4 sm:px-5 py-3 bg-amber-50/70 dark:bg-amber-950/30 border-b border-amber-200/80 dark:border-amber-900/60">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
              <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                Co-Maker Endorsement Requests ({pendingCoMakerRequests.length})
              </h3>
            </div>
            <Badge variant="amber" size="sm">Action Required</Badge>
          </div>

          <div className="divide-y divide-zinc-200/75 dark:divide-zinc-800">
            {pendingCoMakerRequests.map((req) => (
              <div
                key={req.id}
                className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                data-testid={`co-maker-request-${req.id}`}
              >
                <div>
                  <div className="font-semibold text-zinc-950 dark:text-zinc-100 text-sm">
                    {req.borrowerName} ·{' '}
                    <span className="font-mono text-emerald-700 dark:text-emerald-400">
                      {formatCurrency(req.requestedAmount, currency)}
                    </span>
                  </div>
                  <div className="text-zinc-500 dark:text-zinc-400 mt-0.5">
                    Purpose: {req.purpose} · Requested {formatDate(req.appliedDate)}
                  </div>
                </div>

                <Button
                  variant="primary"
                  size="sm"
                  className="min-h-[40px] sm:min-h-0 rounded-xl"
                  onClick={() => setSelectedCoMakerApp(req)}
                  data-testid={`review-co-maker-btn-${req.id}`}
                >
                  Review &amp; Sign
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* GoTyme / Wise Digital Account Card + Quick Action Row */}
      <section
        aria-label="Member wallet overview"
        className="rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-card overflow-hidden"
      >
        {/* Primary Balance Area */}
        <div className="p-5 sm:p-6 space-y-5">
          <div className="flex items-start justify-between gap-4" data-testid="member-stat-share-capital">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-xs sm:text-sm font-medium text-zinc-500 dark:text-zinc-400">
                  My Share Capital
                </span>
                <button
                  type="button"
                  onClick={() => setHideBalances((prev) => !prev)}
                  aria-label={hideBalances ? 'Show balances' : 'Hide balances'}
                  title={hideBalances ? 'Show balances' : 'Hide balances'}
                  data-testid="toggle-balance-privacy"
                  className="p-1 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 dark:hover:text-zinc-200 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                >
                  {hideBalances ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              <div className="text-3xl sm:text-4xl font-bold font-mono tabular-nums tracking-[-0.03em] text-zinc-950 dark:text-zinc-50">
                {maskMoney(metrics.paidShareCapital)}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-zinc-500 dark:text-zinc-400">
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  {(memberProfile?.committedShares || 0) > 0
                    ? `${formatShares(metrics.paidShares)} paid · ${formatShares(memberProfile!.committedShares!)} committed (unpaid)`
                    : `${formatShares(metrics.paidShares)} owned`}
                </span>
                {metrics.ownershipPercent > 0 && (
                  <>
                    <span className="text-zinc-300 dark:text-zinc-700">·</span>
                    <span>{metrics.ownershipPercent.toFixed(1)}% pool share</span>
                  </>
                )}
                {metrics.estimatedDividend > 0 && (
                  <>
                    <span className="text-zinc-300 dark:text-zinc-700">·</span>
                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                      Est. Dividend: {maskMoney(metrics.estimatedDividend)}
                    </span>
                  </>
                )}
              </div>

              {(memberProfile?.committedShares || 0) > 0 && (
                <div
                  data-testid="member-committed-capital-badge"
                  className="inline-flex items-center gap-1.5 mt-2 px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/70 text-xs font-medium text-amber-800 dark:text-amber-300"
                >
                  <span>
                    Committed Capital (Unpaid · Not On Hand):{' '}
                    <strong className="font-mono">
                      {maskMoney(
                        memberProfile!.committedCapital ||
                          memberProfile!.committedShares! * shareValue
                      )}
                    </strong>
                  </span>
                </div>
              )}

              {metrics.shareInterest &&
                (metrics.shareInterest.activeShares > 0 || metrics.shareInterest.owed > 0) && (
                  <div
                    data-testid="member-share-interest"
                    className={cn(
                      'mt-2 text-xs font-medium',
                      metrics.shareInterest.owed > 0
                        ? 'text-rose-700 dark:text-rose-400'
                        : 'text-zinc-600 dark:text-zinc-400'
                    )}
                  >
                    {metrics.shareInterest.owed > 0 ? (
                      <>
                        Share interest to pay: {maskMoney(metrics.shareInterest.owed)} (due{' '}
                        {formatDate(metrics.shareInterest.oldestUnpaidDate || '')}).
                        {metrics.shareInterest.overdue > 0 &&
                          metrics.shareInterest.activeShares > 0 &&
                          ' Unpaid months earn no dividend points. Paying by December 15 earns half back.'}
                      </>
                    ) : (
                      <>
                        Share interest is up to date.
                        {metrics.shareInterest.nextDueDate && (
                          <>
                            {' '}
                            Next: {maskMoney(metrics.shareInterest.nextDueAmount)} on{' '}
                            {formatDate(metrics.shareInterest.nextDueDate)}.
                          </>
                        )}
                      </>
                    )}
                  </div>
                )}

              {metrics.estimatedDividend > 0 && metrics.dividendRow && (
                <div
                  data-testid="member-net-dividend"
                  className="mt-1 text-xs text-zinc-600 dark:text-zinc-400"
                >
                  Estimated payout on {formatDate(metrics.dividendDate)}:{' '}
                  <strong className="font-mono">{maskMoney(metrics.dividendRow.netPayout)}</strong>
                  {metrics.dividendRow.loanDeduction > 0 && (
                    <> after {maskMoney(metrics.dividendRow.loanDeduction)} loan deduction</>
                  )}
                  <div data-testid="member-dividend-points">
                    Dividend points: {metrics.dividendRow.points}
                    {metrics.dividendRow.lostPoints > 0 && (
                      <> ({metrics.dividendRow.lostPoints} lost to late or unpaid interest)</>
                    )}
                  </div>
                </div>
              )}

              {metrics.pendingSharesTotal > 0 && (
                <div
                  className="inline-flex items-center gap-1.5 mt-2 px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-200/80 dark:border-amber-800/70 text-xs font-medium text-amber-800 dark:text-amber-300"
                  data-testid="member-pending-shares-summary"
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>+{formatShares(metrics.pendingSharesTotal)} pending verification</span>
                </div>
              )}
            </div>

            <div className="hidden sm:flex flex-col items-end text-right shrink-0">
              <span className="text-[11px] text-zinc-400 dark:text-zinc-500">Per-share rate</span>
              <span
                className="text-sm font-semibold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-0.5"
                data-testid="member-per-share-value"
              >
                {formatCurrency(shareValue, currency)} / share
              </span>
              <span className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-0.5">
                {shareWindow.statusLabel}
              </span>
            </div>
          </div>

          {/* Monzo / GoTyme Circular Quick Actions Row (Prime Thumb Zone) */}
          <div className="grid grid-cols-4 gap-2 sm:gap-3 pt-1">
            <button
              type="button"
              onClick={() => {
                setShareError(null);
                setIsAddSharesModalOpen(true);
              }}
              data-testid="member-open-add-shares-btn"
              className="group flex flex-col items-center gap-1.5 py-2 px-1 rounded-2xl hover:bg-zinc-50 dark:hover:bg-zinc-850 transition-colors cursor-pointer"
            >
              <span className="relative w-12 h-12 rounded-full bg-emerald-600 text-white group-hover:bg-emerald-700 flex items-center justify-center shadow-xs transition-colors">
                <Plus className="w-5 h-5" aria-hidden="true" />
                {shareWindow.isOpen && (
                  <span
                    className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-amber-400 ring-2 ring-white dark:ring-zinc-900"
                    title="Dec 15–31 share window is open"
                  />
                )}
              </span>
              <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                Add Shares
              </span>
            </button>

            <button
              type="button"
              onClick={() => setIsApplyModalOpen(true)}
              data-testid="member-apply-loan-btn"
              className="group flex flex-col items-center gap-1.5 py-2 px-1 rounded-2xl hover:bg-zinc-50 dark:hover:bg-zinc-850 transition-colors cursor-pointer"
            >
              <span className="w-12 h-12 rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 group-hover:bg-zinc-800 dark:group-hover:bg-white flex items-center justify-center shadow-xs transition-colors">
                <HandCoins className="w-5 h-5" aria-hidden="true" />
              </span>
              <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                Apply Loan
              </span>
            </button>

            <button
              type="button"
              onClick={() => setIsEstimatorOpen(true)}
              data-testid="member-open-calculator-btn"
              className="group flex flex-col items-center gap-1.5 py-2 px-1 rounded-2xl hover:bg-zinc-50 dark:hover:bg-zinc-850 transition-colors cursor-pointer"
            >
              <span className="w-12 h-12 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 group-hover:bg-zinc-200/80 dark:group-hover:bg-zinc-700 flex items-center justify-center transition-colors">
                <Calculator className="w-5 h-5" aria-hidden="true" />
              </span>
              <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                Estimator
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setNewPassword('');
                setConfirmPassword('');
                setPasswordError(null);
                setIsPasswordModalOpen(true);
              }}
              data-testid="member-change-password-btn"
              className="group flex flex-col items-center gap-1.5 py-2 px-1 rounded-2xl hover:bg-zinc-50 dark:hover:bg-zinc-850 transition-colors cursor-pointer"
            >
              <span className="w-12 h-12 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 group-hover:bg-zinc-200/80 dark:group-hover:bg-zinc-700 flex items-center justify-center transition-colors">
                <KeyRound className="w-5 h-5" aria-hidden="true" />
              </span>
              <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                Password
              </span>
            </button>
          </div>
        </div>

        {/* Clean 3-Column Supporting Account Standing Bar */}
        <div className="grid grid-cols-3 border-t border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-850/60 divide-x divide-zinc-200/80 dark:divide-zinc-800">
          <div className="p-3.5 sm:px-5 sm:py-4" data-testid="member-stat-active-loans">
            <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 truncate">
              Active Loan
            </div>
            <div className="mt-1 text-sm sm:text-lg font-semibold font-mono tabular-nums text-zinc-950 dark:text-zinc-50 truncate">
              {maskMoney(metrics.activePrincipal)}
            </div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
              {metrics.activeLoansCount > 0
                ? `${formatCurrency(metrics.unpaidInterest, currency)} int. due`
                : 'No active loans'}
            </div>
          </div>

          <div className="p-3.5 sm:px-5 sm:py-4" data-testid="member-stat-available-credit">
            <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 truncate">
              Max Loanable
            </div>
            <div className="mt-1 text-sm sm:text-lg font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 truncate">
              {Number.isFinite(metrics.creditSummary.maxLoanableAmount)
                ? maskMoney(metrics.creditSummary.maxLoanableAmount)
                : 'Unlimited'}
            </div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
              {metrics.creditSummary.blockReason
                ? metrics.creditSummary.blockReason
                : `Pool ${formatCurrency(metrics.creditSummary.availableFund, currency)}`}
            </div>
          </div>

          <div className="p-3.5 sm:px-5 sm:py-4" data-testid="member-stat-applications">
            <div className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 truncate">
              Pending Apps
            </div>
            <div className="mt-1 text-sm sm:text-lg font-semibold font-mono tabular-nums text-zinc-950 dark:text-zinc-50">
              {metrics.pendingAppsCount}
            </div>
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
              {metrics.memberApps.length} submitted
            </div>
          </div>
        </div>
      </section>

      {/* Calm Share Enrollment Window & Submitted Share Requests Card */}
      <section
        data-testid="member-share-contribution-panel"
        className="rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-subtle overflow-hidden"
      >
        <div className="p-4 sm:px-5 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Calendar className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                  Annual Share Contribution
                </h2>
                <Badge variant={shareWindow.isOpen ? 'emerald' : 'zinc'} size="sm" dot>
                  {shareWindow.statusLabel}
                </Badge>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                {shareWindow.isOpen ? (
                  <>
                    Current treasurer rate:{' '}
                    <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                      {formatCurrency(shareValue, currency)} / share
                    </span>
                    . Requests are credited once payment is verified.
                  </>
                ) : (
                  <span data-testid="member-shares-window-closed">
                    Self-service share requests open every <strong>Dec 15 – Dec 31</strong> at the treasurer&apos;s per-share value ({formatCurrency(shareValue, currency)}/share).
                  </span>
                )}
              </p>
            </div>
          </div>

          {shareWindow.isOpen && (
            <Button
              variant="outline"
              size="sm"
              className="min-h-[42px] sm:min-h-0 rounded-xl shrink-0"
              onClick={() => {
                setShareError(null);
                setIsAddSharesModalOpen(true);
              }}
              icon={<ChevronRight className="w-4 h-4" />}
              iconPosition="right"
              data-testid="member-share-banner-cta"
            >
              Request Shares
            </Button>
          )}
        </div>

        {/* Member's Submitted Share Requests Status List */}
        {metrics.memberShareRequests.length > 0 && (
          <div
            className="border-t border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-850/40 px-4 sm:px-5 py-3 space-y-2"
            data-testid="member-share-requests-list"
          >
            <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Your Share Requests
            </div>
            <div className="divide-y divide-zinc-200/75 dark:divide-zinc-800 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900">
              {metrics.memberShareRequests.slice(0, 5).map((req) => (
                <div
                  key={req.id}
                  data-testid={`member-share-request-${req.id}`}
                  className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-semibold text-zinc-950 dark:text-zinc-100">
                        {req.requestType === 'committed'
                          ? `Commit +${formatShares(req.sharesCount)}`
                          : `+${formatShares(req.sharesCount)}`}
                      </span>
                      {req.requestType === 'committed' && (
                        <Badge variant="amber" size="sm">
                          {req.advanceInterestRate ?? monthlyRate}% Adv. Interest
                        </Badge>
                      )}
                      <span className="text-zinc-500 dark:text-zinc-400">
                        {req.requestType === 'committed'
                          ? `(${formatCurrency(req.amount, currency)} advance interest on ${formatCurrency(req.sharesCount * req.perShareValue, currency)})`
                          : `(${formatCurrency(req.amount, currency)} @ ${formatCurrency(req.perShareValue, currency)}/share)`}
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Requested {formatDate(req.requestedDate)}
                      {req.referenceNo ? ` · Ref: ${req.referenceNo}` : ''}
                      {req.reviewNotes && req.status !== 'pending' ? ` · ${req.reviewNotes}` : ''}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Badge
                      variant={
                        req.status === 'approved'
                          ? 'emerald'
                          : req.status === 'rejected'
                            ? 'rose'
                            : req.status === 'cancelled'
                              ? 'zinc'
                              : 'amber'
                      }
                      size="sm"
                      dot
                    >
                      {req.status === 'pending'
                        ? req.requestType === 'committed'
                          ? 'Pending Payment'
                          : 'Pending Verification'
                        : req.status.charAt(0).toUpperCase() + req.status.slice(1)}
                    </Badge>
                    {req.status === 'pending' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="min-h-[34px] px-2 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:text-rose-400"
                        onClick={() => handleCancelShareRequest(req.id)}
                        isLoading={cancellingShareReqId === req.id}
                        data-testid={`cancel-share-request-${req.id}`}
                      >
                        Cancel
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Cooperative Notice Board (visible when treasurer posts active notices) */}
      <AnnouncementsBoard mode="member" />

      {/* Payment Alerts & Due Reminders */}
      <PaymentAlertsBanner alerts={metrics.memberAlerts} mode="member" currency={currency} />

      {/* Mobile Section Filter Pills */}
      <div
        className="lg:hidden grid grid-cols-4 gap-1 p-1 rounded-xl bg-zinc-200/60 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800"
        role="tablist"
        aria-label="Filter dashboard sections"
        data-testid="member-mobile-section-tabs"
      >
        {(
          [
            { id: 'all', label: 'All' },
            { id: 'loans', label: `Loans (${metrics.memberLoans.length})` },
            { id: 'apps', label: `Apps (${metrics.memberApps.length})` },
            { id: 'history', label: 'Activity' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={mobileSection === tab.id}
            onClick={() => setMobileSection(tab.id)}
            className={cn(
              'min-h-[38px] px-2 rounded-lg text-xs font-medium transition-all truncate cursor-pointer',
              mobileSection === tab.id
                ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 font-semibold shadow-2xs'
                : 'text-zinc-600 dark:text-zinc-400'
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Loans & Applications */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div
          className={cn(
            'lg:col-span-12 grid grid-cols-1 lg:grid-cols-2 gap-5 items-start',
            mobileSection === 'history' && 'hidden lg:grid'
          )}
          data-testid="member-loans-section"
        >
          {/* Visual Loan Repayment Tracker */}
          <Card className={cn(mobileSection === 'apps' && 'hidden lg:block')}>
            <CardHeader className="pb-4 border-b border-zinc-200/80 dark:border-zinc-800">
              <CardTitle>My Loans</CardTitle>
              <CardDescription>Track repayment progress and upcoming interest</CardDescription>
            </CardHeader>
            <CardContent className="pt-2">
              {metrics.memberLoans.length === 0 ? (
                <div className="py-4">
                  <EmptyState
                    icon={<HandCoins className="w-5 h-5" />}
                    title="No Loans Yet"
                    description="You do not have any disbursed loans."
                  />
                </div>
              ) : (
                <div className="divide-y divide-zinc-200/75 dark:divide-zinc-800">
                  {metrics.memberLoans.map(({ loan, summary }) => {
                    const dueInfo = getLoanDueInfo(loan);
                    const isPaid = loan.status === 'paid' || summary.isFullyPaid;
                    return (
                      <div key={loan.id} className="py-4 space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-base font-bold text-zinc-950 dark:text-zinc-50 font-mono tabular-nums">
                                {maskMoney(summary.totalPayoffAmount)}
                              </span>
                              <Badge
                                variant={isPaid ? 'emerald' : 'amber'}
                                size="sm"
                                className="capitalize"
                              >
                                {isPaid ? 'paid' : loan.status}
                              </Badge>
                            </div>
                            <div className="text-xs text-zinc-500 dark:text-zinc-400">
                              Original {formatCurrency(loan.principalAmount, currency)} · {loan.monthlyInterestRate}%/mo · Started {formatDate(loan.startDate)}
                            </div>
                          </div>

                          <Button
                            variant="outline"
                            size="sm"
                            className="min-h-[38px] sm:min-h-0 px-3 rounded-xl text-xs shrink-0"
                            onClick={() => setSelectedLoanForLedger(loan)}
                            data-testid={`member-view-ledger-${loan.id}`}
                          >
                            Payments
                          </Button>
                        </div>

                        {/* Credit-Union Visual Repayment Progress Bar */}
                        <ProgressBar
                          label="Principal Repaid"
                          value={isPaid ? loan.principalAmount : loan.principalPaid || 0}
                          max={loan.principalAmount}
                          valueLabel={`${formatCurrency(loan.principalPaid || 0, currency)} / ${formatCurrency(loan.principalAmount, currency)}`}
                          showPercentage
                          variant="emerald"
                          size="sm"
                        />

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                            Unpaid Int: {formatCurrency(summary.unpaidInterest, currency)}
                          </span>
                          {dueInfo && (
                            <span
                              className={cn(
                                'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium',
                                dueInfo.hasUnpaidInterest
                                  ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                  : dueInfo.daysUntilDue <= 7
                                    ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                    : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'
                              )}
                              data-testid={`member-loan-due-${loan.id}`}
                            >
                              {dueInfo.hasUnpaidInterest ? (
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                              ) : dueInfo.daysUntilDue <= 7 ? (
                                <BellRing className="w-3 h-3 shrink-0" />
                              ) : (
                                <Clock className="w-3 h-3 shrink-0" />
                              )}
                              <span>
                                {dueInfo.hasUnpaidInterest
                                  ? 'Overdue'
                                  : `Next due ${formatDate(dueInfo.nextDueDate)}`}
                              </span>
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Applications with Visual 3-Step Status Tracker */}
          <Card className={cn(mobileSection === 'loans' && 'hidden lg:block')}>
            <CardHeader className="flex flex-row items-start justify-between pb-4 border-b border-zinc-200/80 dark:border-zinc-800">
              <div>
                <CardTitle>My Loan Applications</CardTitle>
                <CardDescription>Live approval progress on your requests</CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsApplyModalOpen(true)}
                icon={<Plus className="w-3.5 h-3.5" />}
                className="min-h-[38px] sm:min-h-0 rounded-xl"
              >
                Apply
              </Button>
            </CardHeader>
            <CardContent className="pt-2">
              {metrics.memberApps.length === 0 ? (
                <div className="py-4">
                  <EmptyState
                    icon={<ClipboardList className="w-5 h-5" />}
                    title="No Applications"
                    description="Tap Apply Loan above to submit a new request."
                  />
                </div>
              ) : (
                <div className="divide-y divide-zinc-200/75 dark:divide-zinc-800">
                  {metrics.memberApps.map((app) => {
                    const step = getApplicationStep(app.status);
                    const isClosedNegative = app.status === 'rejected' || app.status === 'cancelled';

                    return (
                      <div key={app.id} className="py-3.5 space-y-2.5 text-sm">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-semibold text-zinc-950 dark:text-zinc-100 truncate">
                              {app.purpose}
                            </div>
                            <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                              Applied {formatDate(app.appliedDate)}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono font-semibold text-zinc-950 dark:text-zinc-100 tabular-nums">
                              {formatCurrency(app.requestedAmount, currency)}
                            </span>
                            <Badge
                              variant={
                                app.status === 'approved' || app.status === 'disbursed'
                                  ? 'emerald'
                                  : app.status === 'rejected'
                                    ? 'rose'
                                    : app.status === 'cancelled'
                                      ? 'zinc'
                                      : 'amber'
                              }
                              size="sm"
                              className="capitalize"
                            >
                              {app.status}
                            </Badge>
                          </div>
                        </div>

                        {/* 3-Step Visual Progress Tracker */}
                        {!isClosedNegative && (
                          <div className="flex items-center gap-1.5 text-[11px]">
                            {(['Submitted', 'Approved', 'Disbursed'] as const).map((label, idx) => {
                              const stepNum = idx + 1;
                              const done = step >= stepNum;
                              return (
                                <React.Fragment key={label}>
                                  <span
                                    className={cn(
                                      'inline-flex items-center gap-1 font-medium',
                                      done
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : 'text-zinc-400 dark:text-zinc-500'
                                    )}
                                  >
                                    <span
                                      className={cn(
                                        'w-4 h-4 rounded-full flex items-center justify-center text-[10px]',
                                        done
                                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400'
                                          : 'bg-zinc-100 text-zinc-400 dark:bg-zinc-800'
                                      )}
                                    >
                                      {done ? <Check className="w-2.5 h-2.5" /> : stepNum}
                                    </span>
                                    <span>{label}</span>
                                  </span>
                                  {idx < 2 && (
                                    <span
                                      className={cn(
                                        'flex-1 h-0.5 rounded-full',
                                        step > stepNum
                                          ? 'bg-emerald-500'
                                          : 'bg-zinc-200 dark:bg-zinc-800'
                                      )}
                                    />
                                  )}
                                </React.Fragment>
                              );
                            })}
                          </div>
                        )}

                        {app.status === 'pending' && (
                          <div className="flex justify-end">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="min-h-[34px] text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40 px-2.5 text-xs"
                              onClick={() => setAppToCancel(app)}
                              data-testid={`member-cancel-app-${app.id}`}
                            >
                              Cancel
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

      </div>

      {/* Member financial transactions tab: filters, totals, and CSV/JSON export */}
      <MemberTransactionsPanel
        entries={metrics.memberTransactions}
        currency={currency}
        memberName={memberProfile?.fullName}
        organizationName={settings.organizationName}
        className={cn(
          mobileSection !== 'all' && mobileSection !== 'history' && 'hidden lg:block'
        )}
      />

      {/* Focused Add Shares Bottom Sheet / Modal (Dec 15–31) */}
      <Modal
        isOpen={isAddSharesModalOpen}
        onClose={() => !isSubmittingShares && setIsAddSharesModalOpen(false)}
        title="Request Additional Shares"
        description={
          shareWindow.isOpen
            ? `Annual enrollment window (${shareWindow.statusLabel}). Treasurer rate: ${formatCurrency(shareValue, currency)} per share.`
            : 'Self-service share requests open every December 15 – December 31.'
        }
        size="sm"
      >
        {shareWindow.isOpen ? (
          <form
            onSubmit={handleAddSharesSubmit}
            className="space-y-5"
            data-testid="member-add-shares-form"
          >
            {/* Share Type Selector: Pay Capital Now vs Commit Shares (Advance Interest) */}
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-850 border border-zinc-200/80 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => {
                  setShareRequestMode('paid');
                  setShareError(null);
                }}
                data-testid="member-share-mode-paid"
                className={cn(
                  'min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer',
                  shareRequestMode === 'paid'
                    ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 shadow-2xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                )}
              >
                Pay Capital Now
              </button>
              <button
                type="button"
                onClick={() => {
                  setShareRequestMode('committed');
                  setShareError(null);
                }}
                data-testid="member-share-mode-committed"
                className={cn(
                  'min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer',
                  shareRequestMode === 'committed'
                    ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 shadow-2xs ring-1 ring-amber-300 dark:ring-amber-800'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                )}
              >
                Commit Shares ({monthlyRate}%)
              </button>
            </div>

            {/* Giant Touch-Friendly Share Stepper */}
            <div className="space-y-2.5">
              <label
                htmlFor="member-shares-count"
                className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 text-center"
              >
                How many shares would you like to add?
              </label>
              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => adjustShares(-1)}
                  aria-label="Decrease shares by 1"
                  data-testid="member-shares-decrement"
                  className="w-12 h-12 rounded-full border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-850 text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <Minus className="w-5 h-5" aria-hidden="true" />
                </button>
                <input
                  id="member-shares-count"
                  type="number"
                  inputMode="decimal"
                  min="0.5"
                  max="500"
                  step="0.5"
                  value={sharesToAdd}
                  onChange={(e) => {
                    setSharesToAdd(e.target.value);
                    setShareError(null);
                  }}
                  data-testid="member-shares-input"
                  className="w-28 min-h-[52px] text-2xl font-bold font-mono tabular-nums text-center rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/30 focus-visible:border-emerald-600"
                />
                <button
                  type="button"
                  onClick={() => adjustShares(1)}
                  aria-label="Increase shares by 1"
                  data-testid="member-shares-increment"
                  className="w-12 h-12 rounded-full border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-850 text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <Plus className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-5 gap-1.5 pt-1">
                {[1, 2, 3, 5, 10].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setSharesToAdd(String(preset));
                      setShareError(null);
                    }}
                    className={cn(
                      'min-h-[38px] rounded-xl text-xs font-mono tabular-nums border transition-colors cursor-pointer',
                      Number(sharesToAdd) === preset
                        ? 'bg-emerald-50 border-emerald-500 text-emerald-800 font-semibold dark:bg-emerald-950/60 dark:border-emerald-600 dark:text-emerald-300'
                        : 'bg-zinc-50 dark:bg-zinc-850 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:border-zinc-300'
                    )}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            {/* Live Share Capital Calculation Summary */}
            <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-850 p-4 space-y-2.5 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-zinc-500 dark:text-zinc-400">Rate per share</span>
                <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                  {formatCurrency(shareValue, currency)}
                </span>
              </div>

              {shareRequestMode === 'committed' ? (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-500 dark:text-zinc-400">Committed share value</span>
                    <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                      {formatCurrency(addedCapitalPreview, currency)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-amber-800 dark:text-amber-300 font-medium">
                      Advance interest due now ({monthlyRate}%)
                    </span>
                    <span
                      className="font-mono tabular-nums font-bold text-amber-700 dark:text-amber-400"
                      data-testid="member-shares-advance-interest"
                    >
                      {formatCurrency(advanceInterestPreview, currency)}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between">
                    <span className="text-zinc-700 dark:text-zinc-300 font-medium">
                      Projected Committed Shares
                    </span>
                    <span
                      className="font-mono tabular-nums font-bold text-zinc-950 dark:text-zinc-50"
                      data-testid="member-shares-projected-total"
                    >
                      {formatShares(projectedTotalShares)}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-500 dark:text-zinc-400">Amount to pay</span>
                    <span
                      className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400"
                      data-testid="member-shares-calculated-amount"
                    >
                      +{formatCurrency(addedCapitalPreview, currency)}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between">
                    <span className="text-zinc-700 dark:text-zinc-300 font-medium">
                      Projected Total ({formatShares(projectedTotalShares)})
                    </span>
                    <span
                      className="font-mono tabular-nums font-bold text-zinc-950 dark:text-zinc-50"
                      data-testid="member-shares-projected-total"
                    >
                      {formatCurrency(projectedShareCapital, currency)}
                    </span>
                  </div>
                </>
              )}
            </div>

            {/* Optional Payment Reference */}
            <div className="space-y-1.5">
              <label
                htmlFor="member-shares-ref"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                {shareRequestMode === 'committed'
                  ? 'Advance Interest Payment Reference (leave blank if paying later)'
                  : 'Payment Reference / Note (optional)'}
              </label>
              <input
                id="member-shares-ref"
                type="text"
                value={shareReference}
                onChange={(e) => setShareReference(e.target.value)}
                placeholder={
                  shareRequestMode === 'committed'
                    ? 'GCash ref # if paid now, or leave blank to pay later'
                    : 'e.g. GCash #1234 or Cash to Treasurer'
                }
                data-testid="member-shares-note-input"
                className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50/70 dark:bg-zinc-850 text-zinc-950 dark:text-zinc-100 placeholder-zinc-400 focus-visible:outline-none focus-visible:bg-white dark:focus-visible:bg-zinc-900 focus-visible:ring-2 focus-visible:ring-emerald-600/25 focus-visible:border-emerald-600"
              />
            </div>

            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {shareRequestMode === 'committed'
                ? `Committing shares requires paying ${monthlyRate}% advance interest (${formatCurrency(advanceInterestPreview, currency)}) upfront. Your treasurer will verify this payment before approving your committed shares.`
                : 'Your treasurer will be notified right away. Share capital is credited after payment is verified.'}
            </p>

            {shareError && (
              <p
                role="alert"
                className="text-xs text-rose-700 dark:text-rose-400"
                data-testid="member-shares-error"
              >
                {shareError}
              </p>
            )}

            <Button
              type="submit"
              variant="primary"
              size="md"
              className="w-full min-h-[46px] rounded-xl"
              isLoading={isSubmittingShares}
              disabled={parsedSharesToAdd <= 0}
              data-testid="member-add-shares-submit"
            >
              {shareRequestMode === 'committed'
                ? `Submit Commit · ${formatCurrency(amountDueNowPreview, currency)} Adv. Interest`
                : `Submit Request · ${formatCurrency(amountDueNowPreview, currency)}`}
            </Button>
          </form>
        ) : (
          <div className="space-y-4 text-sm text-zinc-600 dark:text-zinc-400">
            <p>
              Self-service share additions are open every <strong>December 15 – December 31</strong> at the treasurer&apos;s configured rate ({formatCurrency(shareValue, currency)}/share).
            </p>
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-850 p-3.5 flex items-center justify-between">
              <span>Current Share Capital</span>
              <span className="font-mono font-bold text-zinc-950 dark:text-zinc-50">
                {formatCurrency(metrics.paidShareCapital, currency)}
              </span>
            </div>
          </div>
        )}
      </Modal>

      {/* Quick Loan Interest Estimator Modal (Credit Union UX) */}
      <Modal
        isOpen={isEstimatorOpen}
        onClose={() => setIsEstimatorOpen(false)}
        title="Quick Loan Estimator"
        description={`Preview exact monthly interest at ${monthlyRate.toFixed(1)}% / month before applying.`}
        size="sm"
        footer={
          <Button
            variant="primary"
            size="md"
            className="w-full min-h-[44px] rounded-xl"
            onClick={() => {
              setIsEstimatorOpen(false);
              setIsApplyModalOpen(true);
            }}
          >
            Continue to Loan Application
          </Button>
        }
      >
        <div className="space-y-5">
          <div className="text-center space-y-1">
            <div className="text-xs text-zinc-500 dark:text-zinc-400">Borrow Amount</div>
            <div className="text-3xl font-bold font-mono tabular-nums text-zinc-950 dark:text-zinc-50">
              {formatCurrency(clampedEstimate, currency)}
            </div>
          </div>

          <input
            type="range"
            min={1000}
            max={Math.max(5000, estimatorMax)}
            step={500}
            value={clampedEstimate}
            onChange={(e) => setEstimateAmount(Number(e.target.value))}
            aria-label="Estimated borrow amount"
            className="w-full h-2 rounded-lg appearance-none cursor-pointer bg-zinc-200 dark:bg-zinc-700 accent-emerald-600"
          />

          <div className="grid grid-cols-4 gap-1.5">
            {[2000, 5000, 10000, 20000].map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => setEstimateAmount(val)}
                className={cn(
                  'min-h-[36px] rounded-xl text-xs font-mono tabular-nums border transition-colors cursor-pointer',
                  clampedEstimate === val
                    ? 'bg-emerald-50 border-emerald-500 text-emerald-800 font-semibold dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-zinc-50 dark:bg-zinc-850 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
                )}
              >
                {formatCurrency(val, currency)}
              </button>
            ))}
          </div>

          <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-850 p-4 space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-zinc-500 dark:text-zinc-400">Monthly interest ({monthlyRate}%)</span>
              <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                {formatCurrency(estimatedMonthlyInterest, currency)} / mo
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500 dark:text-zinc-400">1-month full payoff</span>
              <span className="font-mono font-semibold text-zinc-950 dark:text-zinc-50">
                {formatCurrency(clampedEstimate + estimatedMonthlyInterest, currency)}
              </span>
            </div>
          </div>
        </div>
      </Modal>

      {/* Apply for Loan Modal */}
      <LoanApplicationModal
        isOpen={isApplyModalOpen}
        onClose={() => setIsApplyModalOpen(false)}
        defaultBorrowerId={memberProfile?.id}
      />

      {/* Change Password Modal */}
      <Modal
        isOpen={isPasswordModalOpen}
        onClose={() => setIsPasswordModalOpen(false)}
        title="Change Password"
        description="Update your Huluga account login password (minimum 6 characters)."
        size="sm"
      >
        <form
          onSubmit={handlePasswordSubmit}
          className="space-y-4"
          data-testid="change-password-form"
        >
          <div className="space-y-1">
            <label
              htmlFor="member-new-password"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              New Password
            </label>
            <input
              id="member-new-password"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              data-testid="new-password-input"
              placeholder="At least 6 characters"
              className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50/70 dark:bg-zinc-850 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:bg-white dark:focus:bg-zinc-900 focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="member-confirm-password"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Confirm New Password
            </label>
            <input
              id="member-confirm-password"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              data-testid="confirm-password-input"
              placeholder="Re-enter new password"
              className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50/70 dark:bg-zinc-850 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:bg-white dark:focus:bg-zinc-900 focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600"
            />
          </div>

          {passwordError && (
            <p
              className="text-xs text-rose-600 dark:text-rose-400"
              data-testid="change-password-error"
            >
              {passwordError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setIsPasswordModalOpen(false)}
              disabled={isSavingPassword}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              className="min-h-[42px] rounded-xl"
              isLoading={isSavingPassword}
              data-testid="submit-change-password"
            >
              Save Password
            </Button>
          </div>
        </form>
      </Modal>

      {/* Member Loan Payment Ledger Modal */}
      <LoanLedgerView
        isOpen={Boolean(selectedLoanForLedger)}
        onClose={() => setSelectedLoanForLedger(null)}
        loan={selectedLoanForLedger}
      />

      {/* Printable & Copyable Member Statement of Account (SOA) */}
      <MemberStatementModal
        member={memberProfile ?? null}
        isOpen={isStatementOpen}
        onClose={() => setIsStatementOpen(false)}
      />

      {/* Co-Maker Review & Consent Modal */}
      <CoMakerConsentModal
        isOpen={Boolean(selectedCoMakerApp)}
        onClose={() => setSelectedCoMakerApp(null)}
        application={selectedCoMakerApp}
        onAccept={async (applicationId) => {
          await updateCoMakerStatus(applicationId, 'accepted');
          showToast('You have accepted joint liability as co-maker.', 'success');
        }}
        onDecline={async (applicationId, notes) => {
          await updateCoMakerStatus(applicationId, 'declined', notes);
          showToast('Co-maker request declined.', 'info');
        }}
      />

      {/* Cancel Loan Application Confirmation Modal */}
      <Modal
        isOpen={Boolean(appToCancel)}
        onClose={() => !isCancelling && setAppToCancel(null)}
        title="Cancel Loan Application"
        description="Are you sure you want to cancel this pending loan request? This action cannot be undone."
        size="sm"
        footer={
          <div className="grid grid-cols-2 sm:flex sm:justify-end gap-2 w-full">
            <Button
              variant="outline"
              size="sm"
              className="min-h-[42px] sm:min-h-0 rounded-xl"
              onClick={() => setAppToCancel(null)}
              disabled={isCancelling}
            >
              Keep Application
            </Button>
            <Button
              variant="danger"
              size="sm"
              className="min-h-[42px] sm:min-h-0 rounded-xl"
              onClick={handleConfirmCancelApplication}
              isLoading={isCancelling}
              data-testid="confirm-cancel-loan-app-btn"
            >
              Cancel Application
            </Button>
          </div>
        }
      >
        {appToCancel && (
          <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-850 space-y-1 text-sm">
            <div className="font-semibold text-zinc-950 dark:text-zinc-100">
              {appToCancel.purpose}
            </div>
            <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
              {formatCurrency(appToCancel.requestedAmount, currency)} · Applied{' '}
              {formatDate(appToCancel.appliedDate)}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
