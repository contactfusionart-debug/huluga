import React, { useState, useMemo, useEffect } from 'react';
import {
  TrendingUp,
  Percent,
  MinusCircle,
  PieChart,
  Plus,
  Trash2,
  Save,
  Calendar,
  Coins,
  HandCoins,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { useToast } from '../context/ToastContext';
import { calculateDividendSummary } from '../services/dividendEngine';
import { calculateLoanSummary, allocatePayment } from '../services/interestEngine';
import { SHARE_LEDGER_CATEGORY } from '../services/shareInterestEngine';
import {
  dividendDeductionReference,
  dividendPayoutReference,
  getCycleYearForDate,
  getDividendCycle,
} from '../utils/dividendCycle';
import { subtractMoney, sumMoney } from '../utils/money';
import {
  formatCurrency,
  formatDate,
  formatPercent,
  formatShares,
  toISODateString,
} from '../utils/formatters';
import { StatCard } from '../components/common/StatCard';
import { ProgressBar } from '../components/common/ProgressBar';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { Modal } from '../components/common/Modal';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../components/common/Table';
import { EmptyState } from '../components/common/EmptyState';
import { CoopSurplusDistributionView } from '../components/dividends/CoopSurplusDistributionView';
import type { DividendFee, MemberDividendRow } from '../types';

const trimShares = (n: number) => String(Math.round(n * 100) / 100);

/** Days after December 15 during which an unfinished payout still opens first. */
const PAYOUT_FOLLOW_UP_DAYS = 31;

export const DividendsPage: React.FC = () => {
  const { currentUser, isTreasurer } = useAuth();
  const { members, fundEntries, loans, settings, updateSettings, recordPayment, addFundEntry } = useData();
  const { showToast } = useToast();

  const currency = settings?.currencySymbol || '₱';

  // null = not chosen yet, so the page picks the cycle that needs attention.
  const [chosenYear, setChosenYear] = useState<number | null>(null);
  const [treasurerFeePercent, setTreasurerFeePercent] = useState<number>(
    settings?.treasurerFeePercent ?? 10
  );
  const [isSavingPolicy, setIsSavingPolicy] = useState(false);

  // Add custom fee state
  const [newFeeName, setNewFeeName] = useState('');
  const [newFeeType, setNewFeeType] = useState<'fixed' | 'percent'>('fixed');
  const [newFeeValue, setNewFeeValue] = useState('');

  // Year-end debt deduction modal state
  const [deductMemberRow, setDeductMemberRow] = useState<MemberDividendRow | null>(null);
  const [selectedLoanId, setSelectedLoanId] = useState<string>('');
  const [deductionSource, setDeductionSource] = useState<'borrower_share' | 'co_maker_profit'>('borrower_share');
  const [deductAmount, setDeductAmount] = useState<string>('');
  const [isDeducting, setIsDeducting] = useState(false);

  // December 15 payout modal state
  const [payoutRow, setPayoutRow] = useState<MemberDividendRow | null>(null);
  const [isPayingOut, setIsPayingOut] = useState(false);

  useEffect(() => {
    setTreasurerFeePercent(settings?.treasurerFeePercent ?? 10);
  }, [settings]);

  const currentCycleYear = getCycleYearForDate(new Date());

  const availableYears = useMemo(() => {
    const years = fundEntries.map((e) => getCycleYearForDate(e.date)).filter(Number.isFinite);
    const first = Math.min(currentCycleYear, ...years);
    return Array.from({ length: currentCycleYear - first + 1 }, (_, i) => currentCycleYear - i);
  }, [fundEntries, currentCycleYear]);

  const defaultYear = useMemo(() => {
    const previous = currentCycleYear - 1;
    const daysSinceEnd =
      (Date.now() - new Date(`${getDividendCycle(previous).endDate}T00:00:00`).getTime()) / 86400000;
    if (daysSinceEnd > PAYOUT_FOLLOW_UP_DAYS) return currentCycleYear;
    const summary = calculateDividendSummary({
      members,
      fundEntries,
      loans,
      settings,
      cycleYear: previous,
    });
    return summary.memberRows.some((r) => r.remainingPayout > 0 || r.loanToDeduct > 0)
      ? previous
      : currentCycleYear;
  }, [members, fundEntries, loans, settings, currentCycleYear]);

  const cycleYear = chosenYear ?? defaultYear;

  const dividendSummary = useMemo(
    () => calculateDividendSummary({ members, fundEntries, loans, settings, cycleYear }),
    [members, fundEntries, loans, settings, cycleYear]
  );

  const cashOnHand = useMemo(
    () =>
      subtractMoney(
        sumMoney(fundEntries.filter((e) => e.direction === 'inflow').map((e) => e.amount)),
        sumMoney(fundEntries.filter((e) => e.direction === 'outflow').map((e) => e.amount))
      ),
    [fundEntries]
  );

  const handleSaveFeePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isTreasurer) return;

    const cleanPercent = Number(treasurerFeePercent);
    if (isNaN(cleanPercent) || cleanPercent < 0 || cleanPercent > 100) {
      showToast('Treasurer handling fee must be between 0% and 100%.', 'error');
      return;
    }

    setIsSavingPolicy(true);
    try {
      await updateSettings({
        treasurerFeePercent: cleanPercent,
      });
      showToast('Treasurer fee updated.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to update dividend policy.', 'error');
    } finally {
      setIsSavingPolicy(false);
    }
  };

  const handleAddCustomFee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isTreasurer) return;

    const cleanName = newFeeName.trim();
    const numValue = parseFloat(newFeeValue);

    if (!cleanName) {
      showToast('Fee name is required.', 'error');
      return;
    }
    if (isNaN(numValue) || numValue <= 0) {
      showToast('Fee value must be greater than 0.', 'error');
      return;
    }
    if (newFeeType === 'percent' && numValue > 100) {
      showToast('Percentage fee cannot exceed 100%.', 'error');
      return;
    }

    const newFee: DividendFee = {
      id: `fee-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      type: newFeeType,
      value: numValue,
    };

    const existingFees = settings?.customDividendFees ?? [];
    try {
      await updateSettings({
        customDividendFees: [...existingFees, newFee],
      });
      setNewFeeName('');
      setNewFeeValue('');
      showToast(`Added fee: ${cleanName}`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to add fee.', 'error');
    }
  };

  const handleRemoveCustomFee = async (feeId: string) => {
    if (!isTreasurer) return;
    const existingFees = settings?.customDividendFees ?? [];
    try {
      await updateSettings({
        customDividendFees: existingFees.filter((f) => f.id !== feeId),
      });
      showToast('Fee removed.', 'info');
    } catch (err: any) {
      showToast(err?.message || 'Failed to remove fee.', 'error');
    }
  };

  const unpaidLoansForModal = useMemo(() => {
    if (!deductMemberRow) return [];
    return loans
      .filter(
        (l) =>
          l.status !== 'paid' &&
          (l.borrowerId === deductMemberRow.memberId ||
            l.borrowerName.trim().toLowerCase() === deductMemberRow.memberName.trim().toLowerCase())
      )
      .map((loan) => ({ loan, summary: calculateLoanSummary(loan) }))
      .filter(({ summary }) => summary.totalPayoffAmount > 0);
  }, [deductMemberRow, loans]);

  const activeSelectedLoan = useMemo(() => {
    return (
      unpaidLoansForModal.find((item) => item.loan.id === selectedLoanId) ||
      unpaidLoansForModal[0] ||
      null
    );
  }, [unpaidLoansForModal, selectedLoanId]);

  const coMakerDividendRow = useMemo(() => {
    const loan = activeSelectedLoan?.loan;
    if (!loan?.coMakerId && !loan?.coMakerName) return null;
    return (
      dividendSummary.memberRows.find(
        (r) =>
          (loan.coMakerId && r.memberId === loan.coMakerId) ||
          (loan.coMakerName && r.memberName.trim().toLowerCase() === loan.coMakerName.trim().toLowerCase())
      ) || null
    );
  }, [activeSelectedLoan, dividendSummary.memberRows]);

  const maxDeductibleForSelection = useMemo(() => {
    if (!deductMemberRow || !activeSelectedLoan) return 0;
    const payoff = activeSelectedLoan.summary.totalPayoffAmount;
    if (deductionSource === 'co_maker_profit') {
      const coMakerProfitOnly = coMakerDividendRow?.dividendEarned ?? 0;
      return Math.round(Math.min(payoff, coMakerProfitOnly) * 100) / 100;
    }
    return Math.round(Math.min(payoff, deductMemberRow.totalYearEndReturn) * 100) / 100;
  }, [deductMemberRow, activeSelectedLoan, deductionSource, coMakerDividendRow]);

  const openDeductModal = (row: MemberDividendRow) => {
    setDeductMemberRow(row);
    setDeductionSource('borrower_share');
    const firstLoan = loans.find(
      (l) =>
        l.status !== 'paid' &&
        (l.borrowerId === row.memberId ||
          l.borrowerName.trim().toLowerCase() === row.memberName.trim().toLowerCase())
    );
    if (firstLoan) {
      setSelectedLoanId(firstLoan.id);
      const summary = calculateLoanSummary(firstLoan);
      const suggested = Math.round(Math.min(summary.totalPayoffAmount, row.loanToDeduct) * 100) / 100;
      setDeductAmount(suggested > 0 ? String(suggested) : '');
    } else {
      setSelectedLoanId('');
      setDeductAmount('');
    }
  };

  const handleApplyDebtDeduction = async () => {
    if (!deductMemberRow || !activeSelectedLoan) return;
    const numAmount = parseFloat(deductAmount);
    if (isNaN(numAmount) || numAmount <= 0) {
      showToast('Please enter a deduction amount greater than 0.', 'error');
      return;
    }
    if (numAmount > maxDeductibleForSelection + 0.01) {
      showToast(
        `Deduction cannot exceed ${formatCurrency(maxDeductibleForSelection, currency)}.`,
        'error'
      );
      return;
    }

    setIsDeducting(true);
    setChosenYear(cycleYear);
    try {
      const { loan, summary } = activeSelectedLoan;
      const allocation = allocatePayment(
        numAmount,
        summary.unpaidInterest,
        summary.remainingPrincipal
      );
      const isCoMaker = deductionSource === 'co_maker_profit';
      const sourceLabel = isCoMaker
        ? `Co-Maker (${coMakerDividendRow?.memberName || loan.coMakerName}) Profit Share Only`
        : `Borrower (${deductMemberRow.memberName}) Year-End Share`;
      const todayDate = toISODateString(new Date());
      const refNo = `${dividendDeductionReference(cycleYear)}-${isCoMaker ? 'COMAKER' : 'BORROWER'}`;

      await recordPayment({
        loanId: loan.id,
        borrowerId: loan.borrowerId,
        recordedBy: currentUser?.id || 'treasurer',
        amount: numAmount,
        interestPortion: allocation.interestPortion,
        principalPortion: allocation.principalPortion,
        paymentDate: todayDate,
        referenceNo: refNo,
        notes: `Year-end cycle (${cycleYear}) debt deduction from ${sourceLabel}`,
      });

      // Record an offsetting non-cash fund adjustment outflow so net treasury cash stays neutral
      // and the deducted share/dividend balance cannot be deducted multiple times.
      await addFundEntry({
        type: 'adjustment',
        amount: numAmount,
        direction: 'outflow',
        memberId: isCoMaker
          ? coMakerDividendRow?.memberId || loan.coMakerId
          : deductMemberRow.memberId,
        memberName: isCoMaker
          ? coMakerDividendRow?.memberName || loan.coMakerName
          : deductMemberRow.memberName,
        recordedBy: currentUser?.fullName || currentUser?.id || 'Treasurer',
        description: `Year-end cycle (${cycleYear}) share/dividend offset for ${deductMemberRow.memberName}'s unpaid loan`,
        date: todayDate,
        referenceNo: refNo,
      });

      showToast(
        `Deducted ${formatCurrency(numAmount, currency)} toward ${deductMemberRow.memberName}'s unpaid loan.`,
        'success'
      );
      setDeductMemberRow(null);
    } catch (err: any) {
      showToast(err?.message || 'Failed to apply year-end debt deduction.', 'error');
    } finally {
      setIsDeducting(false);
    }
  };

  const handleConfirmPayout = async () => {
    if (!payoutRow) return;
    const amount = payoutRow.remainingPayout;
    if (amount <= 0 || amount > cashOnHand) return;

    setIsPayingOut(true);
    setChosenYear(cycleYear);
    try {
      // A later top-up gets its own number so it is easy to tell apart in the ledger.
      const prefix = dividendPayoutReference(cycleYear);
      const earlier = fundEntries.filter(
        (e) => e.memberId === payoutRow.memberId && e.referenceNo?.startsWith(prefix)
      ).length;
      await addFundEntry({
        type: 'adjustment',
        category: SHARE_LEDGER_CATEGORY.dividendPayout,
        amount,
        direction: 'outflow',
        memberId: payoutRow.memberId,
        memberName: payoutRow.memberName,
        recordedBy: currentUser?.fullName || currentUser?.id || 'Treasurer',
        description: `Dividend payout ${cycleYear} (${formatShares(payoutRow.shares)})`,
        date: toISODateString(new Date()),
        referenceNo: earlier > 0 ? `${prefix}-${earlier + 1}` : prefix,
      });
      showToast(
        `Recorded ${formatCurrency(amount, currency)} dividend payout for ${payoutRow.memberName}.`,
        'success'
      );
      setPayoutRow(null);
    } catch (err: any) {
      showToast(err?.message || 'Failed to record the dividend payout.', 'error');
    } finally {
      setIsPayingOut(false);
    }
  };

  const totalPaidOut = sumMoney(dividendSummary.memberRows.map((r) => r.paidOut));
  const totalToPay = sumMoney(dividendSummary.memberRows.map((r) => r.remainingPayout));
  const canSeeLoan = (row: MemberDividendRow) => isTreasurer || row.memberId === currentUser?.id;

  if (settings?.groupType === 'coop') {
    return <CoopSurplusDistributionView />;
  }

  return (
    <div className="space-y-6" data-testid="dividends-page">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-zinc-200 dark:border-zinc-800">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
              Year-End Dividend Distribution
            </h1>
            <Badge variant="indigo" size="sm" dot className="font-mono">
              {dividendSummary.cycleYear} Cycle
            </Badge>
          </div>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            Interest earned from {formatDate(dividendSummary.cycleStart)} to {formatDate(dividendSummary.cycleEnd)}, less fees, shared by points. Distributed every December 15.
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 shrink-0">
          <Calendar className="w-4 h-4 text-zinc-400" aria-hidden="true" />
          Dividend cycle
          <select
            value={cycleYear}
            onChange={(e) => setChosenYear(Number(e.target.value))}
            data-testid="dividend-cycle-select"
            className="px-3 py-2 text-sm font-mono rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
          >
            {availableYears.map((year) => (
              <option key={year} value={year}>
                {year}
                {year === currentCycleYear ? ' (current)' : ''}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Top 4 Summary StatCards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4" data-testid="dividend-summary-stats">
        <StatCard
          title="Gross Interest Revenue"
          value={formatCurrency(dividendSummary.grossInterestRevenue, currency)}
          subtitle={
            (dividendSummary.shareInterestRevenue ?? 0) > 0
              ? `Loans ${formatCurrency(dividendSummary.loanInterestRevenue ?? 0, currency)} + Shares ${formatCurrency(dividendSummary.shareInterestRevenue ?? 0, currency)}`
              : 'Total loan & share interest collected'
          }
          icon={<TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
        />

        <StatCard
          title="Total Fee Deductions"
          value={formatCurrency(dividendSummary.totalFees, currency)}
          subtitle={`Includes ${formatPercent(dividendSummary.treasurerFeePercent)} treasurer fee`}
          changeType="negative"
          icon={<MinusCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />}
        />

        <StatCard
          title="Net Distributable Revenue"
          value={formatCurrency(dividendSummary.netDistributableRevenue, currency)}
          subtitle="Available for shareholders"
          changeType="positive"
          icon={<Coins className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
        />

        <StatCard
          title="Dividend Per Share"
          value={formatCurrency(dividendSummary.dividendPerShare, currency)}
          subtitle={`Per share with full points (${dividendSummary.monthsCounted} of 12 months)`}
          icon={<PieChart className="w-4 h-4" />}
        />
      </div>

      {/* Step-by-Step Dividend Formula Strip */}
      <div
        data-testid="dividend-formula-strip"
        className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 shadow-subtle space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
            How Your Dividend Is Computed
          </span>
          <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
            ({formatCurrency(dividendSummary.grossInterestRevenue, currency)} − {formatCurrency(dividendSummary.totalFees, currency)}) ÷ {trimShares(dividendSummary.totalPoints)} points
          </span>
        </div>
        <ProgressBar
          label="Shareholder Net Revenue Retention (after Fees)"
          value={dividendSummary.netDistributableRevenue}
          max={Math.max(dividendSummary.grossInterestRevenue, 1)}
          valueLabel={`${formatCurrency(dividendSummary.netDistributableRevenue, currency)} / ${formatCurrency(dividendSummary.grossInterestRevenue, currency)}`}
          showPercentage
          variant="emerald"
          size="md"
        />
        <ol className="space-y-1 text-xs text-zinc-600 dark:text-zinc-400 list-decimal list-inside">
          <li>
            Every share can earn 1 point a month, starting the month it was bought or committed.
          </li>
          <li>
            Paid shares always earn the point. Committed shares earn 1 when the monthly interest is paid within 7 days of its due date, ½ when paid later, and 0 while unpaid.
          </li>
          <li>
            Total interest earned, less the treasurer fee and other fees, is divided by everyone&apos;s points.
          </li>
          <li>The member&apos;s own unpaid loan is taken out. What is left is the net payout.</li>
        </ol>
        {dividendSummary.lostPoints > 0 && (
          <p
            className="text-xs font-medium text-amber-800 dark:text-amber-300"
            data-testid="dividend-lost-note"
          >
            {trimShares(dividendSummary.lostPoints)} points were lost to late or unpaid monthly interest. Their part of the dividend goes to everyone by points.{dividendSummary.isPayoutOpen ? '' : ' Paying a missed month by December 15 earns half of it back.'}
          </p>
        )}
      </div>

      {/* Fee & Deduction Configuration */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Treasurer Handling Fee */}
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Percent className="w-4 h-4 text-zinc-500" />
              Treasurer Fee
            </CardTitle>
            <CardDescription>
              Taken from the total interest before it is shared.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveFeePolicy} className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label
                    htmlFor="treasurer-fee-input"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Treasurer Handling Fee (%)
                  </label>
                  <span className="text-xs font-mono tabular-nums text-rose-600 dark:text-rose-400">
                    -{formatCurrency(dividendSummary.treasurerFeeAmount, currency)}
                  </span>
                </div>
                <input
                  id="treasurer-fee-input"
                  type="number"
                  step="0.5"
                  min="0"
                  max="100"
                  value={treasurerFeePercent}
                  disabled={!isTreasurer || isSavingPolicy}
                  onChange={(e) => setTreasurerFeePercent(parseFloat(e.target.value) || 0)}
                  data-testid="input-treasurer-fee"
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 disabled:opacity-60"
                />
              </div>

              {isTreasurer && (
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  isLoading={isSavingPolicy}
                  icon={<Save className="w-3.5 h-3.5" />}
                  className="w-full"
                  data-testid="save-dividend-policy-btn"
                >
                  Save Fee Policy
                </Button>
              )}
            </form>
          </CardContent>
        </Card>

        {/* Right: Other Deductible Fees */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <MinusCircle className="w-4 h-4 text-zinc-500" />
              Other Deductible Fees
            </CardTitle>
            <CardDescription>
              Add administrative, transfer, or year-end event fees to deduct before dividing revenue.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {isTreasurer && (
              <form
                onSubmit={handleAddCustomFee}
                className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5 p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50"
                data-testid="add-custom-fee-form"
              >
                <div className="flex-1">
                  <label
                    htmlFor="custom-fee-name"
                    className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1"
                  >
                    Fee Name
                  </label>
                  <input
                    id="custom-fee-name"
                    type="text"
                    placeholder="e.g. Bank / GCash Fees"
                    value={newFeeName}
                    onChange={(e) => setNewFeeName(e.target.value)}
                    className="w-full px-3 py-1.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                  />
                </div>

                <div className="w-full sm:w-32">
                  <label
                    htmlFor="custom-fee-type"
                    className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1"
                  >
                    Fee Type
                  </label>
                  <select
                    id="custom-fee-type"
                    value={newFeeType}
                    onChange={(e) => setNewFeeType(e.target.value as 'fixed' | 'percent')}
                    className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                  >
                    <option value="fixed">Fixed ({currency})</option>
                    <option value="percent">% of Interest</option>
                  </select>
                </div>

                <div className="w-full sm:w-28">
                  <label
                    htmlFor="custom-fee-value"
                    className="block text-[11px] font-medium text-zinc-600 dark:text-zinc-400 mb-1"
                  >
                    Amount / %
                  </label>
                  <input
                    id="custom-fee-value"
                    type="number"
                    step="0.01"
                    min="0.01"
                    placeholder="0.00"
                    value={newFeeValue}
                    onChange={(e) => setNewFeeValue(e.target.value)}
                    className="w-full px-3 py-1.5 text-sm font-mono tabular-nums rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                  />
                </div>

                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  icon={<Plus className="w-3.5 h-3.5" />}
                  data-testid="add-custom-fee-btn"
                >
                  Add Fee
                </Button>
              </form>
            )}

            {/* Breakdown List */}
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 flex items-center justify-between text-sm bg-white dark:bg-zinc-900">
                <div>
                  <span className="font-medium text-zinc-900 dark:text-zinc-100">
                    Treasurer Handling Fee
                  </span>
                  <span className="ml-2 text-xs font-mono text-zinc-500">
                    ({formatPercent(dividendSummary.treasurerFeePercent)} of gross interest)
                  </span>
                </div>
                <span className="font-mono tabular-nums font-medium text-rose-600 dark:text-rose-400">
                  -{formatCurrency(dividendSummary.treasurerFeeAmount, currency)}
                </span>
              </div>

              {dividendSummary.customFeesBreakdown.length === 0 ? (
                <div className="px-4 py-3 text-xs text-zinc-500 dark:text-zinc-400 bg-zinc-50/40 dark:bg-zinc-900/30">
                  No additional custom fees added for this cycle.
                </div>
              ) : (
                dividendSummary.customFeesBreakdown.map((fee) => (
                  <div
                    key={fee.id}
                    className="px-4 py-2.5 flex items-center justify-between text-sm bg-white dark:bg-zinc-900"
                    data-testid={`custom-fee-row-${fee.id}`}
                  >
                    <div>
                      <span className="font-medium text-zinc-900 dark:text-zinc-100">
                        {fee.name}
                      </span>
                      <span className="ml-2 text-xs font-mono text-zinc-500">
                        (
                        {fee.type === 'percent'
                          ? `${formatPercent(fee.value)} of interest`
                          : 'Fixed deduction'}
                        )
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono tabular-nums font-medium text-rose-600 dark:text-rose-400">
                        -{formatCurrency(fee.calculatedAmount, currency)}
                      </span>
                      {isTreasurer && (
                        <button
                          type="button"
                          onClick={() => handleRemoveCustomFee(fee.id)}
                          className="p-1 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 rounded transition-colors"
                          aria-label={`Remove ${fee.name}`}
                          data-testid={`remove-fee-btn-${fee.id}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Shareholder Dividend Distribution Table */}
      <section className="space-y-3" aria-labelledby="shareholder-distribution-heading">
        <div>
          <h2
            id="shareholder-distribution-heading"
            className="text-base font-semibold text-zinc-900 dark:text-zinc-100"
          >
            Shareholder Year-End Payout Breakdown
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {formatCurrency(dividendSummary.netDistributableRevenue, currency)} shared across {trimShares(dividendSummary.totalPoints)} points.
            {isTreasurer &&
              (dividendSummary.isPayoutOpen
                ? ` Still to pay: ${formatCurrency(totalToPay, currency)} · Paid out: ${formatCurrency(totalPaidOut, currency)}.`
                : ` Estimate so far; payouts open on ${formatDate(dividendSummary.cycleEnd)}.`)}
          </p>
        </div>

        {dividendSummary.memberRows.length === 0 ? (
          <EmptyState
            icon={<PieChart className="w-6 h-6" />}
            title="No shareholders found"
            description="Members who contribute capital shares will appear here for year-end dividend distribution."
          />
        ) : (
          <Table data-testid="dividend-distribution-table">
            <TableHeader>
              <TableRow>
                <TableHead>Shareholder</TableHead>
                <TableHead className="text-right">Shares</TableHead>
                <TableHead className="text-right">Points</TableHead>
                <TableHead className="text-right">Dividend</TableHead>
                <TableHead className="text-right">Less Loan</TableHead>
                <TableHead className="text-right">Net Payout</TableHead>
                {isTreasurer && <TableHead className="text-right">Action</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {dividendSummary.memberRows.map((row) => {
                const isMe = currentUser?.id === row.memberId;
                const unpaidDebt = row.unpaidDebtBalance ?? 0;
                const showLoan = canSeeLoan(row);
                return (
                  <TableRow
                    key={row.memberId}
                    className={isMe ? 'bg-emerald-50/30 dark:bg-emerald-950/10' : undefined}
                    data-testid={`dividend-row-${row.memberId}`}
                  >
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-zinc-900 dark:text-zinc-100">
                          {row.memberName}
                        </span>
                        {isMe && (
                          <Badge variant="emerald" size="sm">
                            You
                          </Badge>
                        )}
                      </div>
                      {row.username && (
                        <span className="text-xs font-mono text-zinc-400">@{row.username}</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                      <div>{formatShares(row.shares)}</div>
                      {row.committedShares > 0 && (
                        <div className="text-[11px] font-sans font-normal text-zinc-500 dark:text-zinc-400">
                          {trimShares(row.paidShares)} paid · {trimShares(row.committedShares)} committed
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                      <div className="font-medium text-zinc-900 dark:text-zinc-100" data-testid={`dividend-points-${row.memberId}`}>
                        {trimShares(row.points)}
                      </div>
                      <div className="text-[11px]">{formatPercent(row.dividendPercent)}</div>
                      {row.lostPoints > 0 && (
                        <div
                          className="text-[11px] font-sans font-medium text-amber-700 dark:text-amber-400"
                          data-testid={`dividend-lost-${row.memberId}`}
                        >
                          {trimShares(row.lostPoints)} lost · interest late or unpaid
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                      {formatCurrency(row.dividendEarned, currency)}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {showLoan && row.loanDeduction > 0 ? (
                        <span className="whitespace-nowrap font-semibold text-rose-600 dark:text-rose-400">
                          -{formatCurrency(row.loanDeduction, currency)}
                        </span>
                      ) : (
                        <span className="text-zinc-400">{showLoan ? '—' : 'Private'}</span>
                      )}
                      {showLoan && unpaidDebt > row.loanToDeduct && (
                        <div className="text-[11px] font-sans text-zinc-500 dark:text-zinc-400">
                          Loan balance {formatCurrency(unpaidDebt, currency)}
                        </div>
                      )}
                    </TableCell>
                    <TableCell
                      className="text-right font-mono tabular-nums font-bold text-zinc-900 dark:text-zinc-50"
                      data-testid={`dividend-net-${row.memberId}`}
                    >
                      {showLoan ? (
                        formatCurrency(row.netPayout, currency)
                      ) : (
                        <span className="font-normal text-zinc-400">Private</span>
                      )}
                      {showLoan && row.paidOut > 0 && (
                        <div className="text-[11px] font-sans font-medium text-emerald-700 dark:text-emerald-400">
                          Paid {formatCurrency(row.paidOut, currency)}
                        </div>
                      )}
                    </TableCell>
                    {isTreasurer && (
                      <TableCell className="text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {unpaidDebt > 0 && (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openDeductModal(row)}
                              data-testid={`deduct-debt-btn-${row.memberId}`}
                            >
                              Deduct Loan
                            </Button>
                          )}
                          {dividendSummary.isPayoutOpen && row.remainingPayout > 0 && (
                            <Button
                              variant="primary"
                              size="sm"
                              disabled={row.loanToDeduct > 0}
                              title={row.loanToDeduct > 0 ? 'Deduct the unpaid loan first' : undefined}
                              onClick={() => setPayoutRow(row)}
                              data-testid={`pay-dividend-btn-${row.memberId}`}
                              icon={<HandCoins className="w-3.5 h-3.5" />}
                            >
                              Pay Out
                            </Button>
                          )}
                          {dividendSummary.isPayoutOpen && row.paidOut > 0 && row.remainingPayout <= 0 && (
                            <Badge variant="emerald" size="sm" dot>
                              Paid Out
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>

      {/* December 15 Dividend Payout Modal */}
      <Modal
        isOpen={Boolean(payoutRow)}
        onClose={() => !isPayingOut && setPayoutRow(null)}
        title="Record Dividend Payout"
        description="Records that the member has received this money and takes it out of cash on hand."
        size="md"
        footer={
          <div className="flex justify-end gap-2 w-full">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPayoutRow(null)}
              disabled={isPayingOut}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleConfirmPayout}
              isLoading={isPayingOut}
              disabled={!payoutRow || payoutRow.remainingPayout > cashOnHand}
              data-testid="confirm-dividend-payout-btn"
            >
              Confirm Payout
            </Button>
          </div>
        }
      >
        {payoutRow && (
          <div className="space-y-3 text-sm" data-testid="dividend-payout-modal">
            <dl className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3 space-y-1.5 text-xs">
              {[
                ['Member', payoutRow.memberName],
                ['Shares', formatShares(payoutRow.shares)],
                ['Points', `${trimShares(payoutRow.points)} (${formatPercent(payoutRow.dividendPercent)})`],
                ['Dividend', formatCurrency(payoutRow.dividendEarned, currency)],
                ['Less loan', `-${formatCurrency(payoutRow.loanDeduction, currency)}`],
                ...(payoutRow.paidOut > 0
                  ? [['Already paid', `-${formatCurrency(payoutRow.paidOut, currency)}`]]
                  : []),
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4">
                  <dt className="text-zinc-500">{label}</dt>
                  <dd className="font-medium text-zinc-900 dark:text-zinc-100 text-right">{value}</dd>
                </div>
              ))}
              <div className="flex justify-between gap-4 border-t border-zinc-200 dark:border-zinc-800 pt-1.5">
                <dt className="font-semibold text-zinc-900 dark:text-zinc-100">Amount to hand over</dt>
                <dd className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(payoutRow.remainingPayout, currency)}
                </dd>
              </div>
            </dl>
            <p
              className={
                payoutRow.remainingPayout > cashOnHand
                  ? 'text-xs font-medium text-rose-700 dark:text-rose-400'
                  : 'text-xs text-zinc-500 dark:text-zinc-400'
              }
            >
              Cash on hand: {formatCurrency(cashOnHand, currency)}
              {payoutRow.remainingPayout > cashOnHand && '. This is not enough for the payout.'}
            </p>
          </div>
        )}
      </Modal>

      {/* Year-End Unpaid Debt Deduction Modal */}
      <Modal
        isOpen={Boolean(deductMemberRow)}
        onClose={() => !isDeducting && setDeductMemberRow(null)}
        title="Year-End Unpaid Debt Deduction"
        description="Deduct unpaid loan balance from the borrower's year-end share or the co-maker's profit share only."
        size="md"
        footer={
          <div className="flex justify-end gap-2 w-full">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDeductMemberRow(null)}
              disabled={isDeducting}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleApplyDebtDeduction}
              isLoading={isDeducting}
              disabled={!activeSelectedLoan || maxDeductibleForSelection <= 0}
              data-testid="confirm-debt-deduction-btn"
            >
              Apply Deduction
            </Button>
          </div>
        }
      >
        {deductMemberRow && activeSelectedLoan && (
          <div className="space-y-4 text-sm">
            {unpaidLoansForModal.length > 1 && (
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Select Unpaid Loan
                </label>
                <select
                  value={activeSelectedLoan.loan.id}
                  onChange={(e) => setSelectedLoanId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900"
                >
                  {unpaidLoansForModal.map(({ loan, summary }) => (
                    <option key={loan.id} value={loan.id}>
                      {formatCurrency(summary.totalPayoffAmount, currency)} due (Started {loan.startDate})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/40 space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-zinc-500">Borrower</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {deductMemberRow.memberName}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Unpaid Loan Payoff</span>
                <span className="font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-400">
                  {formatCurrency(activeSelectedLoan.summary.totalPayoffAmount, currency)}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                Deduction Source
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer">
                <input
                  type="radio"
                  name="deductionSource"
                  checked={deductionSource === 'borrower_share'}
                  onChange={() => {
                    setDeductionSource('borrower_share');
                    const max = Math.round(
                      Math.min(activeSelectedLoan.summary.totalPayoffAmount, deductMemberRow.loanToDeduct) * 100
                    ) / 100;
                    setDeductAmount(max > 0 ? String(max) : '');
                  }}
                  className="mt-0.5"
                />
                <div className="text-xs space-y-0.5">
                  <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                    Borrower&apos;s Year-End Share ({formatCurrency(deductMemberRow.totalYearEndReturn, currency)})
                  </div>
                  <div className="text-zinc-500 dark:text-zinc-400">
                    Capital: {formatCurrency(deductMemberRow.capitalContributed, currency)} + Profit Share:{' '}
                    {formatCurrency(deductMemberRow.dividendEarned, currency)}
                  </div>
                </div>
              </label>

              {coMakerDividendRow && (
                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-zinc-200 dark:border-zinc-800 cursor-pointer">
                  <input
                    type="radio"
                    name="deductionSource"
                    checked={deductionSource === 'co_maker_profit'}
                    onChange={() => {
                      setDeductionSource('co_maker_profit');
                      const max = Math.round(
                        Math.min(activeSelectedLoan.summary.totalPayoffAmount, coMakerDividendRow.dividendEarned) * 100
                      ) / 100;
                      setDeductAmount(max > 0 ? String(max) : '');
                    }}
                    className="mt-0.5"
                  />
                  <div className="text-xs space-y-0.5">
                    <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                      Co-Maker ({coMakerDividendRow.memberName}) Profit Share Only ({formatCurrency(coMakerDividendRow.dividendEarned, currency)})
                    </div>
                    <div className="text-zinc-500 dark:text-zinc-400">
                      Co-maker&apos;s share capital ({formatCurrency(coMakerDividendRow.capitalContributed, currency)}) is protected and excluded.
                    </div>
                  </div>
                </label>
              )}
            </div>

            <div>
              <label
                htmlFor="deduct-amount-input"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
              >
                Amount to Deduct (Max: {formatCurrency(maxDeductibleForSelection, currency)})
              </label>
              <input
                id="deduct-amount-input"
                type="number"
                step="0.01"
                min="0.01"
                max={maxDeductibleForSelection}
                value={deductAmount}
                onChange={(e) => setDeductAmount(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
              />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
