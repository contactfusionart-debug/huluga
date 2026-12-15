import React, { useMemo, useState } from 'react';
import {
  Wallet,
  HandCoins,
  ShieldCheck,
  ClipboardList,
  KeyRound,
  Plus,
  Minus,
  History,
  AlertTriangle,
  BellRing,
  Clock,
  Calendar,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { calculateLoanSummary } from '../../services/interestEngine';
import { getMemberCreditSummary } from '../../utils/creditLimit';
import { getPaymentAlerts, getLoanDueInfo } from '../../utils/paymentAlerts';
import { getShareEnrollmentWindowStatus } from '../../utils/shareWindow';
import { PaymentAlertsBanner } from '../loans/PaymentAlertsBanner';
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
import { PageHeader } from '../common/PageHeader';
import { EmptyState } from '../common/EmptyState';
import { Modal } from '../common/Modal';
import { LoanApplicationModal } from '../loans/LoanApplicationModal';
import { CoMakerConsentModal } from '../loans/CoMakerConsentModal';
import { LoanLedgerView } from '../loans/LoanLedgerView';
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

  const [isApplyModalOpen, setIsApplyModalOpen] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [selectedCoMakerApp, setSelectedCoMakerApp] = useState<LoanApplication | null>(null);
  const [selectedLoanForLedger, setSelectedLoanForLedger] = useState<Loan | null>(null);
  const [appToCancel, setAppToCancel] = useState<LoanApplication | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [isSavingPassword, setIsSavingPassword] = useState(false);

  // Dec 15–31 inline member share request state (verified by treasurer before approval)
  const [sharesToAdd, setSharesToAdd] = useState<string>('1');
  const [shareReference, setShareReference] = useState<string>('');
  const [shareError, setShareError] = useState<string | null>(null);
  const [isSubmittingShares, setIsSubmittingShares] = useState(false);
  const [cancellingShareReqId, setCancellingShareReqId] = useState<string | null>(null);
  // Mobile section filter so members can jump cleanly without long vertical scrolling
  const [mobileSection, setMobileSection] = useState<'all' | 'loans' | 'apps' | 'history'>('all');

  const currency = settings.currencySymbol || '₱';
  const shareValue = settings.shareValue || DEFAULT_SHARE_VALUE;
  const shareWindow = useMemo(() => getShareEnrollmentWindowStatus(new Date()), []);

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
    };
  }, [fundEntries, shareRequests, loans, applications, memberProfile, shareValue, settings]);

  const parsedSharesToAdd = useMemo(() => {
    const num = Number(sharesToAdd);
    return Number.isFinite(num) && num > 0 ? Math.round(num * 100) / 100 : 0;
  }, [sharesToAdd]);

  const addedCapitalPreview = useMemo(
    () => Math.round(parsedSharesToAdd * shareValue * 100) / 100,
    [parsedSharesToAdd, shareValue]
  );

  const projectedShareCapital = metrics.paidShareCapital + addedCapitalPreview;
  const projectedTotalShares = metrics.paidShares + parsedSharesToAdd;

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
        shareReference.trim() || undefined
      );
      showToast(
        `Submitted request for ${formatShares(parsedSharesToAdd)} (${formatCurrency(addedCapitalPreview, currency)}). Waiting for treasurer payment verification.`,
        'info'
      );
      setSharesToAdd('1');
      setShareReference('');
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

  return (
    <div className="space-y-6" data-testid="member-dashboard">
      <PageHeader
        title={`Welcome, ${memberProfile?.fullName || 'Member'}`}
        description="Track your share capital, active loans, credit limit, and transaction history."
        badge={
          <Badge variant="emerald" size="sm" dot className="shrink-0">
            Member
          </Badge>
        }
        actions={
          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setNewPassword('');
                setConfirmPassword('');
                setPasswordError(null);
                setIsPasswordModalOpen(true);
              }}
              icon={<KeyRound className="w-3.5 h-3.5" />}
              className="w-full sm:w-auto justify-center min-h-[44px] sm:min-h-0"
              data-testid="member-change-password-btn"
            >
              Change Password
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsApplyModalOpen(true)}
              icon={<Plus className="w-3.5 h-3.5" />}
              className="w-full sm:w-auto justify-center min-h-[44px] sm:min-h-0"
              data-testid="member-apply-loan-btn"
            >
              Apply for Loan
            </Button>
          </div>
        }
      />

      {/* Pending Co-Maker Endorsement Requests */}
      {pendingCoMakerRequests.length > 0 && (
        <div
          className="rounded-lg border border-amber-200 dark:border-amber-900/70 bg-white dark:bg-zinc-900 overflow-hidden"
          data-testid="co-maker-requests-banner"
        >
          <div className="flex items-center justify-between gap-2.5 px-4 py-3 bg-amber-50/70 dark:bg-amber-950/30 border-b border-amber-200/80 dark:border-amber-900/60">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Co-Maker Endorsement Requests ({pendingCoMakerRequests.length})
              </h3>
            </div>
            <Badge variant="amber" size="sm">Action Required</Badge>
          </div>

          <div className="divide-y divide-zinc-200/75 dark:divide-zinc-800">
            {pendingCoMakerRequests.map((req) => (
              <div
                key={req.id}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                data-testid={`co-maker-request-${req.id}`}
              >
                <div>
                  <div className="font-semibold text-zinc-950 dark:text-zinc-100">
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

      {/* Compact 2x2 Mobile / 4-Col Desktop Member Account Summary Strip */}
      <section
        aria-label="Member account summary"
        className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden"
      >
        <div className="grid grid-cols-2 lg:grid-cols-4">
          <div
            className="p-3.5 sm:p-5 border-b border-r border-zinc-200 dark:border-zinc-800 lg:border-b-0"
            data-testid="member-stat-share-capital"
          >
            <div className="text-[11px] sm:text-xs font-medium text-zinc-500 dark:text-zinc-400">
              My Share Capital
            </div>
            <div className="mt-1 sm:mt-1.5 text-lg sm:text-2xl font-semibold font-mono tabular-nums tracking-[-0.02em] text-zinc-950 dark:text-zinc-50 truncate">
              {formatCurrency(metrics.paidShareCapital, currency)}
            </div>
            <div className="mt-1 text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 leading-snug">
              {(memberProfile?.committedShares || 0) > 0
                ? `${formatShares(metrics.paidShares)} paid · ${formatShares(memberProfile!.committedShares!)} committed`
                : `${formatShares(metrics.paidShares)} owned`}
            </div>
            {metrics.pendingSharesTotal > 0 && (
              <div
                className="mt-1 text-[11px] sm:text-xs font-medium text-amber-700 dark:text-amber-400"
                data-testid="member-pending-shares-summary"
              >
                +{formatShares(metrics.pendingSharesTotal)} pending verification
              </div>
            )}
          </div>

          <div
            className="p-3.5 sm:p-5 border-b border-zinc-200 dark:border-zinc-800 lg:border-b-0 lg:border-r"
            data-testid="member-stat-active-loans"
          >
            <div className="text-[11px] sm:text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Active Loan Balance
            </div>
            <div className="mt-1 sm:mt-1.5 text-lg sm:text-2xl font-semibold font-mono tabular-nums tracking-[-0.02em] text-zinc-950 dark:text-zinc-50 truncate">
              {formatCurrency(metrics.activePrincipal, currency)}
            </div>
            <div className="mt-1 text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 leading-snug">
              {metrics.activeLoansCount > 0
                ? `${metrics.activeLoansCount} active · ${formatCurrency(metrics.unpaidInterest, currency)} unpaid interest`
                : 'No active loans'}
            </div>
          </div>

          <div
            className="p-3.5 sm:p-5 border-r border-zinc-200 dark:border-zinc-800"
            data-testid="member-stat-available-credit"
          >
            <div className="text-[11px] sm:text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Max Loanable Amount
            </div>
            <div className="mt-1 sm:mt-1.5 text-lg sm:text-2xl font-semibold font-mono tabular-nums tracking-[-0.02em] text-zinc-950 dark:text-zinc-50 truncate">
              {Number.isFinite(metrics.creditSummary.maxLoanableAmount)
                ? formatCurrency(metrics.creditSummary.maxLoanableAmount, currency)
                : 'Unlimited'}
            </div>
            <div className="mt-1 text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 leading-snug">
              {metrics.creditSummary.blockReason
                ? metrics.creditSummary.blockReason
                : metrics.creditSummary.hasLimit
                  ? `Limit: ${formatCurrency(metrics.creditSummary.creditLimit, currency)} · Pool: ${formatCurrency(metrics.creditSummary.availableFund, currency)}`
                  : `Pool Available: ${formatCurrency(metrics.creditSummary.availableFund, currency)}`}
            </div>
          </div>

          <div className="p-3.5 sm:p-5" data-testid="member-stat-applications">
            <div className="text-[11px] sm:text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Loan Applications
            </div>
            <div className="mt-1 sm:mt-1.5 text-lg sm:text-2xl font-semibold font-mono tabular-nums tracking-[-0.02em] text-zinc-950 dark:text-zinc-50">
              {metrics.pendingAppsCount}
            </div>
            <div className="mt-1 text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 leading-snug">
              {metrics.memberApps.length} total submitted
            </div>
          </div>
        </div>

        {/* Inline Annual Share Capital Contribution Bar (Dec 15 – Dec 31) */}
        <div
          data-testid="member-share-contribution-panel"
          className="border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/75 dark:bg-zinc-850/60 p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                Add Shares &amp; Check Share Capital
              </h2>
              <Badge variant={shareWindow.isOpen ? 'emerald' : 'zinc'} size="sm" dot>
                {shareWindow.statusLabel}
              </Badge>
            </div>
            <div className="text-xs text-zinc-600 dark:text-zinc-400 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
              <span>Treasurer rate:</span>
              <span
                className="font-mono font-semibold tabular-nums text-zinc-950 dark:text-zinc-100"
                data-testid="member-per-share-value"
              >
                {formatCurrency(shareValue, currency)} / share
              </span>
            </div>
          </div>

          {shareWindow.isOpen ? (
            <form
              onSubmit={handleAddSharesSubmit}
              className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end"
              data-testid="member-add-shares-form"
            >
              {/* Touch-Friendly Share Quantity Stepper + Quick Presets */}
              <div className="lg:col-span-4 space-y-2">
                <label
                  htmlFor="member-shares-count"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Number of Shares
                </label>
                <div className="flex items-stretch gap-1.5">
                  <button
                    type="button"
                    onClick={() => adjustShares(-1)}
                    aria-label="Decrease shares by 1"
                    data-testid="member-shares-decrement"
                    className="min-h-[44px] w-11 shrink-0 inline-flex items-center justify-center rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 active:bg-zinc-200 transition-colors cursor-pointer"
                  >
                    <Minus className="w-4 h-4" aria-hidden="true" />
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
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm text-center font-mono tabular-nums rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/30 focus-visible:border-emerald-600"
                  />
                  <button
                    type="button"
                    onClick={() => adjustShares(1)}
                    aria-label="Increase shares by 1"
                    data-testid="member-shares-increment"
                    className="min-h-[44px] w-11 shrink-0 inline-flex items-center justify-center rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 active:bg-zinc-200 transition-colors cursor-pointer"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {[1, 2, 3, 5, 10].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setSharesToAdd(String(preset));
                        setShareError(null);
                      }}
                      className={cn(
                        'min-h-[36px] rounded-md text-xs font-mono tabular-nums border transition-colors cursor-pointer',
                        Number(sharesToAdd) === preset
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-800 font-semibold dark:bg-emerald-950/60 dark:border-emerald-700 dark:text-emerald-300'
                          : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:border-zinc-300'
                      )}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              {/* Optional Payment Reference */}
              <div className="lg:col-span-3 space-y-1.5">
                <label
                  htmlFor="member-shares-ref"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Payment Ref / Note (optional)
                </label>
                <input
                  id="member-shares-ref"
                  type="text"
                  value={shareReference}
                  onChange={(e) => setShareReference(e.target.value)}
                  placeholder="e.g. GCash #1234 or Cash"
                  data-testid="member-shares-note-input"
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-100 placeholder-zinc-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/30 focus-visible:border-emerald-600"
                />
              </div>

              {/* Live Calculated Share Capital Preview */}
              <div className="lg:col-span-3 flex items-center justify-between gap-4 px-3.5 py-2.5 min-h-[44px] rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
                <div>
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">Requesting</div>
                  <div
                    className="text-sm font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400"
                    data-testid="member-shares-calculated-amount"
                  >
                    +{formatCurrency(addedCapitalPreview, currency)}
                  </div>
                </div>
                <div className="h-7 w-px bg-zinc-200 dark:bg-zinc-800" aria-hidden="true" />
                <div className="text-right lg:text-left">
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    If Approved ({formatShares(projectedTotalShares)})
                  </div>
                  <div
                    className="text-sm font-semibold font-mono tabular-nums text-zinc-950 dark:text-zinc-50"
                    data-testid="member-shares-projected-total"
                  >
                    {formatCurrency(projectedShareCapital, currency)}
                  </div>
                </div>
              </div>

              {/* Submit Button */}
              <div className="lg:col-span-2">
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  className="w-full min-h-[44px]"
                  isLoading={isSubmittingShares}
                  disabled={parsedSharesToAdd <= 0}
                  data-testid="member-add-shares-submit"
                  icon={<Plus className="w-4 h-4" />}
                >
                  Request Shares
                </Button>
              </div>

              <p className="lg:col-span-12 text-xs text-zinc-500 dark:text-zinc-400">
                Your treasurer will be notified. Share capital is credited once your payment is verified and approved.
              </p>

              {shareError && (
                <p
                  role="alert"
                  className="lg:col-span-12 text-xs text-rose-700 dark:text-rose-400"
                  data-testid="member-shares-error"
                >
                  {shareError}
                </p>
              )}
            </form>
          ) : (
            <div
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-zinc-600 dark:text-zinc-400"
              data-testid="member-shares-window-closed"
            >
              <span>
                Self-service share requests open every <strong>December 15 – December 31</strong> using the treasurer&apos;s per-share value.
              </span>
              <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100 shrink-0">
                Current: {formatShares(metrics.paidShares)} ({formatCurrency(metrics.paidShareCapital, currency)})
              </span>
            </div>
          )}

          {/* Member's Submitted Share Requests Status List */}
          {metrics.memberShareRequests.length > 0 && (
            <div
              className="mt-4 pt-3.5 border-t border-zinc-200 dark:border-zinc-800 space-y-2"
              data-testid="member-share-requests-list"
            >
              <div className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Your Share Requests
              </div>
              <div className="divide-y divide-zinc-200/75 dark:divide-zinc-800 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
                {metrics.memberShareRequests.slice(0, 5).map((req) => (
                  <div
                    key={req.id}
                    data-testid={`member-share-request-${req.id}`}
                    className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-semibold text-zinc-950 dark:text-zinc-100">
                        +{formatShares(req.sharesCount)}
                      </span>{' '}
                      <span className="text-zinc-500 dark:text-zinc-400">
                        ({formatCurrency(req.amount, currency)} @ {formatCurrency(req.perShareValue, currency)}/share)
                      </span>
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
                          ? 'Pending Verification'
                          : req.status.charAt(0).toUpperCase() + req.status.slice(1)}
                      </Badge>
                      {req.status === 'pending' && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-auto px-2 py-0.5 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:text-rose-400"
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
        </div>
      </section>

      {/* Payment Alerts & Due Reminders */}
      <PaymentAlertsBanner alerts={metrics.memberAlerts} mode="member" currency={currency} />

      {/* Mobile Quick Section Switcher (reduces long vertical scrolling on phones) */}
      <div
        className="lg:hidden grid grid-cols-4 gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
        role="tablist"
        aria-label="Filter dashboard sections"
        data-testid="member-mobile-section-tabs"
      >
        {(
          [
            { id: 'all', label: 'All' },
            { id: 'loans', label: `Loans (${metrics.memberLoans.length})` },
            { id: 'apps', label: `Apps (${metrics.memberApps.length})` },
            { id: 'history', label: 'History' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={mobileSection === tab.id}
            onClick={() => setMobileSection(tab.id)}
            className={cn(
              'min-h-[38px] px-2 rounded-md text-xs font-medium transition-colors truncate cursor-pointer',
              mobileSection === tab.id
                ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 font-semibold shadow-2xs'
                : 'text-zinc-600 dark:text-zinc-400'
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Loans & Applications + Transaction History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div
          className={cn(
            'lg:col-span-6 space-y-5',
            mobileSection === 'history' && 'hidden lg:block'
          )}
          data-testid="member-loans-section"
        >
          <Card className={cn(mobileSection === 'apps' && 'hidden lg:block')}>
            <CardHeader className="pb-3.5 border-b border-zinc-200 dark:border-zinc-800">
              <CardTitle>My Loans</CardTitle>
              <CardDescription>Your active and past loan balances</CardDescription>
            </CardHeader>
            <CardContent className="pt-1">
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
                    return (
                      <div
                        key={loan.id}
                        className="py-3 flex items-center justify-between gap-3 text-sm"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-zinc-950 dark:text-zinc-100 font-mono tabular-nums">
                              {formatCurrency(loan.principalAmount, currency)}
                            </span>
                            <Badge
                              variant={
                                loan.status === 'paid' || summary.isFullyPaid ? 'emerald' : 'amber'
                              }
                              size="sm"
                              className="capitalize"
                            >
                              {loan.status === 'paid' || summary.isFullyPaid ? 'paid' : loan.status}
                            </Badge>
                            {dueInfo && (
                              <span
                                className={cn(
                                  'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium',
                                  dueInfo.hasUnpaidInterest
                                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                    : dueInfo.daysUntilDue <= 7
                                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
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
                                    ? `Interest Due · ${dueInfo.dueCountdownLabel}`
                                    : dueInfo.dueCountdownLabel}
                                </span>
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400">
                            Started {formatDate(loan.startDate)} · {loan.monthlyInterestRate}%/mo
                            {dueInfo ? ` · Next due ${formatDate(dueInfo.nextDueDate)}` : ''}
                          </div>
                        </div>

                        <div className="text-right shrink-0 font-mono space-y-1">
                          <div className="font-semibold text-zinc-950 dark:text-zinc-100 tabular-nums">
                            {formatCurrency(summary.totalPayoffAmount, currency)}
                          </div>
                          <div className="text-[11px] text-zinc-500">
                            Int: {formatCurrency(summary.unpaidInterest, currency)}
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
                            className="min-h-[36px] sm:min-h-0 px-2.5 text-xs font-sans text-emerald-700 hover:text-emerald-800 dark:text-emerald-400"
                            onClick={() => setSelectedLoanForLedger(loan)}
                            data-testid={`member-view-ledger-${loan.id}`}
                          >
                            Payments
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className={cn(mobileSection === 'loans' && 'hidden lg:block')}>
            <CardHeader className="flex flex-row items-start justify-between pb-3.5 border-b border-zinc-200 dark:border-zinc-800">
              <div>
                <CardTitle>My Loan Applications</CardTitle>
                <CardDescription>Track approval status of your loan requests</CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsApplyModalOpen(true)}
                icon={<Plus className="w-3.5 h-3.5" />}
                className="min-h-[38px] sm:min-h-0"
              >
                Apply
              </Button>
            </CardHeader>
            <CardContent className="pt-1">
              {metrics.memberApps.length === 0 ? (
                <div className="py-4">
                  <EmptyState
                    icon={<ClipboardList className="w-5 h-5" />}
                    title="No Applications"
                    description="Click Apply for Loan to submit a new request."
                  />
                </div>
              ) : (
                <div className="divide-y divide-zinc-200/75 dark:divide-zinc-800">
                  {metrics.memberApps.map((app) => (
                    <div
                      key={app.id}
                      className="py-3 flex items-center justify-between gap-3 text-sm"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-zinc-950 dark:text-zinc-100 truncate">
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
                        {app.status === 'pending' && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="min-h-[36px] sm:min-h-0 text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40 px-2.5 text-xs"
                            onClick={() => setAppToCancel(app)}
                            data-testid={`member-cancel-app-${app.id}`}
                          >
                            Cancel
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Column 2: Transaction History */}
        <Card
          className={cn(
            'lg:col-span-6 flex flex-col',
            (mobileSection === 'loans' || mobileSection === 'apps') && 'hidden lg:flex'
          )}
          data-testid="member-transactions-section"
        >
          <CardHeader className="pb-3.5 border-b border-zinc-200 dark:border-zinc-800">
            <CardTitle className="flex items-center gap-2">
              <History className="w-4 h-4 text-zinc-400" />
              Transaction History
            </CardTitle>
            <CardDescription>
              Your share contributions, loan disbursements, and repayments
            </CardDescription>
          </CardHeader>
          <CardContent className="flex-1 pt-1">
            {metrics.memberTransactions.length === 0 ? (
              <div className="py-4">
                <EmptyState
                  icon={<Wallet className="w-5 h-5" />}
                  title="No Transactions"
                  description="Your share and loan transactions will appear here."
                />
              </div>
            ) : (
              <div className="divide-y divide-zinc-200/75 dark:divide-zinc-800">
                {metrics.memberTransactions.map((entry) => {
                  const isInflow = entry.direction === 'inflow';
                  return (
                    <div
                      key={entry.id}
                      className="py-3 flex items-center justify-between gap-3 text-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-zinc-950 dark:text-zinc-100 flex items-center gap-2 min-w-0">
                          <span className="truncate">{entry.description}</span>
                          <Badge variant="zinc" size="sm" className="capitalize text-[10px] shrink-0">
                            {entry.type.replace('_', ' ')}
                          </Badge>
                        </div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                          {formatDate(entry.date)}
                          {entry.referenceNo ? ` · Ref: ${entry.referenceNo}` : ''}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span
                          className={cn(
                            'font-mono font-semibold tabular-nums',
                            isInflow
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          )}
                        >
                          {isInflow ? '+' : '-'}
                          {formatCurrency(entry.amount, currency)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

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
              className="w-full px-3 py-2 text-sm rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-850 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600"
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
              className="w-full px-3 py-2 text-sm rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-850 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600"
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
          <div className="flex justify-end gap-2 w-full">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAppToCancel(null)}
              disabled={isCancelling}
            >
              Keep Application
            </Button>
            <Button
              variant="danger"
              size="sm"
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
          <div className="p-3 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-850 space-y-1 text-sm">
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
