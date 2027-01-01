import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  Square,
  CheckCircle2,
  Receipt,
  Search,
  AlertCircle,
  Loader2,
  Calendar,
} from 'lucide-react';
import { useData } from '../../context/DataContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { calculateLoanSummary } from '../../services/interestEngine';
import { formatCurrency, formatDate, toISODateString } from '../../utils/formatters';
import { addMoney, roundMoney, sumMoney } from '../../utils/money';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { EmptyState } from '../common/EmptyState';
import { PaymentReceiptModal } from '../common/PaymentReceiptModal';
import type { PaymentReceiptData } from '../../utils/receiptGenerator';
import { cn } from '../../utils/cn';

export interface CoopBatchPayrollSheetProps {
  selectedDate: string;
  currency: string;
  organizationName: string;
}

interface RowDraft {
  principal: string;
  interest: string;
  subsCapital: string;
}

interface PostedResult {
  id: string;
  borrowerName: string;
  loanType: string;
  principalPaid: number;
  interestPaid: number;
  subsCapitalPaid: number;
  totalPosted: number;
  receipt: PaymentReceiptData;
}

export const CoopBatchPayrollSheet: React.FC<CoopBatchPayrollSheetProps> = ({
  selectedDate,
  currency,
  organizationName,
}) => {
  const { loans, recordPayment, addFundEntry } = useData();
  const { currentUser } = useAuth();
  const { showToast } = useToast();

  const todayKey = toISODateString(new Date());
  const [paymentDate, setPaymentDate] = useState<string>(selectedDate || todayKey);
  const [paymentMethod, setPaymentMethod] = useState<'Payroll Deduction' | 'Cash' | 'GCash' | 'Bank Transfer'>('Payroll Deduction');
  const [batchRef, setBatchRef] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({});
  const [isPosting, setIsPosting] = useState<boolean>(false);
  const [postedResults, setPostedResults] = useState<PostedResult[]>([]);
  const [activeReceipt, setActiveReceipt] = useState<PaymentReceiptData | null>(null);

  const activeLoanRows = useMemo(() => {
    return loans
      .filter((l) => l.status === 'active' && !l.voided)
      .map((loan) => {
        const summary = calculateLoanSummary(loan);
        const isPastMaturity =
          loan.interestMode === 'fixed'
            ? Boolean(loan.dueDate && loan.dueDate < todayKey)
            : summary.unpaidInterest > 0;
        return {
          loan,
          summary,
          loanType: (loan.loanType || 'regular').trim(),
          isPastMaturity,
        };
      })
      .filter((row) => row.summary.totalPayoffAmount > 0.005)
      .sort((a, b) => a.loan.borrowerName.localeCompare(b.loan.borrowerName));
  }, [loans, todayKey]);

  const loanTypes = useMemo(() => {
    const set = new Set<string>();
    for (const row of activeLoanRows) {
      set.add(row.loanType.toLowerCase());
    }
    return Array.from(set).sort();
  }, [activeLoanRows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeLoanRows.filter((row) => {
      if (typeFilter === 'past_maturity' && !row.isPastMaturity) return false;
      if (typeFilter !== 'all' && typeFilter !== 'past_maturity') {
        if (row.loanType.toLowerCase() !== typeFilter) return false;
      }
      if (!q) return true;
      return (
        row.loan.borrowerName.toLowerCase().includes(q) ||
        row.loanType.toLowerCase().includes(q) ||
        (row.loan.applicationNo || '').toLowerCase().includes(q)
      );
    });
  }, [activeLoanRows, searchQuery, typeFilter]);

  const getDraft = (loanId: string): RowDraft =>
    drafts[loanId] || { principal: '', interest: '', subsCapital: '' };

  const updateDraft = (loanId: string, field: keyof RowDraft, value: string) => {
    setDrafts((prev) => {
      const current = prev[loanId] || { principal: '', interest: '', subsCapital: '' };
      return { ...prev, [loanId]: { ...current, [field]: value } };
    });
    const num = parseFloat(value) || 0;
    if (num > 0) {
      setSelectedIds((prev) => ({ ...prev, [loanId]: true }));
    }
  };

  const toggleSelect = (loanId: string) => {
    setSelectedIds((prev) => ({ ...prev, [loanId]: !prev[loanId] }));
  };

  const selectedEntries = useMemo(() => {
    return activeLoanRows
      .filter((r) => selectedIds[r.loan.id])
      .map((r) => {
        const d = getDraft(r.loan.id);
        const principal = Math.max(0, roundMoney(parseFloat(d.principal) || 0));
        const interest = Math.max(0, roundMoney(parseFloat(d.interest) || 0));
        const subsCapital = Math.max(0, roundMoney(parseFloat(d.subsCapital) || 0));
        const loanTotal = addMoney(principal, interest);
        const rowTotal = addMoney(loanTotal, subsCapital);
        const invalidPrincipal = principal > r.summary.remainingPrincipal + 0.001;
        const invalidInterest = interest > r.summary.unpaidInterest + 0.001;
        return {
          ...r,
          principal,
          interest,
          subsCapital,
          loanTotal,
          rowTotal,
          hasError: invalidPrincipal || invalidInterest || rowTotal <= 0,
        };
      });
  }, [activeLoanRows, selectedIds, drafts]);

  const grandTotal = useMemo(
    () => sumMoney(selectedEntries.map((e) => e.rowTotal)),
    [selectedEntries]
  );

  const hasValidationErrors = selectedEntries.some((e) => e.hasError);

  const handleBatchPost = async () => {
    if (selectedEntries.length === 0) {
      showToast('Select at least one borrower and enter an amount to post.', 'warning');
      return;
    }
    if (hasValidationErrors) {
      showToast('Fix highlighted rows where payment exceeds remaining principal/interest or is ₱0.', 'error');
      return;
    }

    setIsPosting(true);
    const results: PostedResult[] = [];
    const recordedBy = currentUser?.fullName || currentUser?.username || 'Treasurer';

    try {
      for (const item of selectedEntries) {
        if (item.loanTotal > 0) {
          await recordPayment({
            loanId: item.loan.id,
            borrowerId: item.loan.borrowerId,
            amount: item.loanTotal,
            principalPortion: item.principal,
            interestPortion: item.interest,
            paymentDate,
            referenceNo: batchRef.trim() || undefined,
            notes: `[${paymentMethod}] Coop batch payroll deduction (${item.loanType})`,
            recordedBy,
          });
        }

        if (item.subsCapital > 0) {
          await addFundEntry({
            type: 'contribution',
            category: 'coop_subs_capital',
            amount: item.subsCapital,
            direction: 'inflow',
            memberId: item.loan.borrowerId,
            memberName: item.loan.borrowerName,
            recordedBy,
            description: `Subscribed Share Capital (${paymentMethod})`,
            date: paymentDate,
            referenceNo: batchRef.trim() || undefined,
          });
        }

        const nextRemPrincipal = Math.max(0, roundMoney(item.summary.remainingPrincipal - item.principal));
        const nextRemInterest = Math.max(0, roundMoney(item.summary.unpaidInterest - item.interest));

        results.push({
          id: `${item.loan.id}-${Date.now()}`,
          borrowerName: item.loan.borrowerName,
          loanType: item.loanType,
          principalPaid: item.principal,
          interestPaid: item.interest,
          subsCapitalPaid: item.subsCapital,
          totalPosted: item.rowTotal,
          receipt: {
            receiptNumber: batchRef.trim() || `PAY-${paymentDate.replace(/-/g, '')}`,
            organizationName,
            currency,
            date: paymentDate,
            memberName: item.loan.borrowerName,
            categoryLabel: item.subsCapital > 0 ? 'Payroll Deduction (Loan + Subs Capital)' : `Coop Loan Amortization (${item.loanType})`,
            amount: item.rowTotal,
            principalPortion: item.principal,
            interestPortion: item.interest,
            remainingBalance: addMoney(nextRemPrincipal, nextRemInterest),
            paymentMethod,
            referenceNo: batchRef.trim() || undefined,
            recordedBy,
            notes: item.subsCapital > 0 ? `Includes Subs Capital ${formatCurrency(item.subsCapital, currency)}` : undefined,
          },
        });
      }

      setPostedResults((prev) => [...results, ...prev]);
      setSelectedIds({});
      setDrafts({});
      showToast(
        `Posted ${results.length} payroll deduction${results.length === 1 ? '' : 's'} totaling ${formatCurrency(grandTotal, currency)}.`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Failed while posting batch payroll deductions.', 'error');
    } finally {
      setIsPosting(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="coop-batch-payroll-sheet">
      {/* Batch Controls Header */}
      <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Batch Payroll Deduction &amp; Amortization Sheet
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Enter Principal Paid, Interest Paid, and optional Subs Capital across multiple members and post together.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="emerald" size="sm">
              {selectedEntries.length} selected · {formatCurrency(grandTotal, currency)}
            </Badge>
            <Button
              variant="primary"
              size="sm"
              className="rounded-xl"
              disabled={selectedEntries.length === 0 || isPosting}
              onClick={handleBatchPost}
              data-testid="coop-batch-post-btn"
              icon={isPosting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
            >
              {isPosting ? 'Posting…' : `Post ${selectedEntries.length || ''} Selected`}
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 pt-1">
          <div>
            <label htmlFor="payroll-date" className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1">
              Posting Date
            </label>
            <div className="relative">
              <Calendar className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="payroll-date"
                type="date"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                data-testid="coop-batch-date-input"
                className="w-full pl-8 pr-2.5 py-1.5 text-xs font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
              />
            </div>
          </div>

          <div>
            <label htmlFor="payroll-method" className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1">
              Channel
            </label>
            <select
              id="payroll-method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as any)}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
            >
              <option value="Payroll Deduction">Payroll Deduction</option>
              <option value="Cash">Cash</option>
              <option value="GCash">GCash</option>
              <option value="Bank Transfer">Bank Transfer</option>
            </select>
          </div>

          <div>
            <label htmlFor="payroll-ref" className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1">
              Batch Ref / Payroll Period
            </label>
            <input
              id="payroll-ref"
              type="text"
              placeholder="e.g. PAY-2026-01-15"
              value={batchRef}
              onChange={(e) => setBatchRef(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
            />
          </div>

          <div>
            <label htmlFor="payroll-search" className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1">
              Search Borrower / App #
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="payroll-search"
                type="text"
                placeholder="Name, type, app #..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                data-testid="coop-batch-search-input"
                className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
              />
            </div>
          </div>
        </div>

        {/* Product Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: `All Active (${activeLoanRows.length})` },
            {
              id: 'past_maturity',
              label: `Past Maturity (${activeLoanRows.filter((r) => r.isPastMaturity).length})`,
            },
            ...loanTypes.map((t) => ({ id: t, label: t })),
          ].map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setTypeFilter(pill.id)}
              className={cn(
                'px-2.5 py-1 rounded-lg text-[11px] font-medium capitalize border transition-colors cursor-pointer',
                typeFilter === pill.id
                  ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100'
                  : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              )}
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>

      {/* Recently Posted Results with 1-Tap Receipts */}
      {postedResults.length > 0 && (
        <div
          className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/20 p-3.5 space-y-2"
          data-testid="coop-batch-posted-results"
        >
          <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
            Posted in this session ({postedResults.length})
          </p>
          <div className="divide-y divide-emerald-200/60 dark:divide-emerald-800/40">
            {postedResults.map((res) => (
              <div key={res.id} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">{res.borrowerName}</span>{' '}
                  <span className="text-zinc-500 capitalize">({res.loanType})</span>
                  <span className="ml-2 font-mono text-emerald-700 dark:text-emerald-400">
                    Prin {formatCurrency(res.principalPaid, currency)} · Int {formatCurrency(res.interestPaid, currency)}
                    {res.subsCapitalPaid > 0 ? ` · Subs ${formatCurrency(res.subsCapitalPaid, currency)}` : ''}
                  </span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setActiveReceipt(res.receipt)}
                  icon={<Receipt className="w-3 h-3" />}
                >
                  Receipt
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Active Cooperative Loans Table */}
      {filteredRows.length === 0 ? (
        <EmptyState
          icon={<AlertCircle className="w-6 h-6" />}
          title="No matching active loans"
          description="Try clearing the search or selecting All Active loans."
        />
      ) : (
        <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/50 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                  <th className="py-2.5 px-3 w-9">Pick</th>
                  <th className="py-2.5 px-3">Borrower &amp; Loan</th>
                  <th className="py-2.5 px-3 text-right">Due Bal (Prin / Int)</th>
                  <th className="py-2.5 px-3 text-right w-32">Principal Paid</th>
                  <th className="py-2.5 px-3 text-right w-32">Interest Paid</th>
                  <th className="py-2.5 px-3 text-right w-32">Subs Capital</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/80">
                {filteredRows.slice(0, 120).map((row) => {
                  const checked = Boolean(selectedIds[row.loan.id]);
                  const draft = getDraft(row.loan.id);
                  const pVal = parseFloat(draft.principal) || 0;
                  const iVal = parseFloat(draft.interest) || 0;
                  const badP = checked && pVal > row.summary.remainingPrincipal + 0.001;
                  const badI = checked && iVal > row.summary.unpaidInterest + 0.001;

                  return (
                    <tr
                      key={row.loan.id}
                      className={cn(
                        'transition-colors',
                        checked ? 'bg-emerald-50/40 dark:bg-emerald-950/15' : 'hover:bg-zinc-50/60 dark:hover:bg-zinc-800/30'
                      )}
                    >
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => toggleSelect(row.loan.id)}
                          aria-label={`Select ${row.loan.borrowerName}`}
                          data-testid={`coop-batch-select-${row.loan.id}`}
                          className="text-zinc-600 dark:text-zinc-400 hover:text-emerald-600 cursor-pointer"
                        >
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {row.loan.borrowerName}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-zinc-500">
                          <span className="capitalize font-medium">{row.loanType}</span>
                          {row.loan.applicationNo && (
                            <span className="font-mono">#{row.loan.applicationNo}</span>
                          )}
                          {row.loan.dueDate && (
                            <span className={row.isPastMaturity ? 'text-rose-600 dark:text-rose-400 font-medium' : ''}>
                              · Due {formatDate(row.loan.dueDate)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {formatCurrency(row.summary.remainingPrincipal, currency)}
                        </div>
                        <div className="text-[11px] text-amber-700 dark:text-amber-400">
                          Int {formatCurrency(row.summary.unpaidInterest, currency)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          placeholder="0.00"
                          value={draft.principal}
                          onChange={(e) => updateDraft(row.loan.id, 'principal', e.target.value)}
                          data-testid={`coop-batch-principal-${row.loan.id}`}
                          className={cn(
                            'w-full px-2 py-1 text-right font-mono tabular-nums rounded-md border bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100',
                            badP ? 'border-rose-500' : 'border-zinc-300 dark:border-zinc-700'
                          )}
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          placeholder="0.00"
                          value={draft.interest}
                          onChange={(e) => updateDraft(row.loan.id, 'interest', e.target.value)}
                          data-testid={`coop-batch-interest-${row.loan.id}`}
                          className={cn(
                            'w-full px-2 py-1 text-right font-mono tabular-nums rounded-md border bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100',
                            badI ? 'border-rose-500' : 'border-zinc-300 dark:border-zinc-700'
                          )}
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          placeholder="0.00"
                          value={draft.subsCapital}
                          onChange={(e) => updateDraft(row.loan.id, 'subsCapital', e.target.value)}
                          data-testid={`coop-batch-subs-${row.loan.id}`}
                          className="w-full px-2 py-1 text-right font-mono tabular-nums rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filteredRows.length > 120 && (
            <div className="px-4 py-2 border-t border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-500">
              Showing first 120 of {filteredRows.length} active loans — use Search or Loan Product filter to narrow the list.
            </div>
          )}
        </div>
      )}

      <PaymentReceiptModal
        isOpen={Boolean(activeReceipt)}
        onClose={() => setActiveReceipt(null)}
        receipt={activeReceipt}
      />
    </div>
  );
};
