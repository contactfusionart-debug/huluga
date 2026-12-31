import React, { useMemo, useState } from 'react';
import { Check, CheckCircle2, Receipt } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { Button } from '../common/Button';
import { PaymentReceiptModal } from '../common/PaymentReceiptModal';
import { calculateLoanSummary, allocatePayment } from '../../services/interestEngine';
import { SHARE_LEDGER_CATEGORY } from '../../services/shareInterestEngine';
import { formatCurrency, formatDate, toISODateString } from '../../utils/formatters';
import { roundMoney, sumMoney } from '../../utils/money';
import type { CalendarDueItem } from '../../utils/dueCalendar';
import type { PaymentReceiptData } from '../../utils/receiptGenerator';
import { cn } from '../../utils/cn';

export interface BatchCollectionSheetProps {
  monthLabel: string;
  monthItems: CalendarDueItem[];
  selectedDate: string;
  currency: string;
  organizationName: string;
}

interface RowDraft {
  checked: boolean;
  amount: string;
  method: 'cash' | 'e-wallet';
  referenceNo: string;
}

interface PostedReceiptSummary {
  id: string;
  memberName: string;
  categoryLabel: string;
  amount: number;
  receipt: PaymentReceiptData;
}

export const BatchCollectionSheet: React.FC<BatchCollectionSheetProps> = ({
  monthLabel,
  monthItems,
  selectedDate,
  currency,
  organizationName,
}) => {
  const { currentUser } = useAuth();
  const { recordPayment, addFundEntry, settings } = useData();
  const { showToast } = useToast();

  const [scope, setScope] = useState<'month' | 'day'>('month');
  const [paymentDate, setPaymentDate] = useState<string>(() => toISODateString(new Date()));
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({});
  const [confirming, setConfirming] = useState(false);
  const [isPosting, setIsPosting] = useState(false);
  const [postedResults, setPostedResults] = useState<PostedReceiptSummary[]>([]);
  const [activeReceipt, setActiveReceipt] = useState<PaymentReceiptData | null>(null);

  const unpaidItems = useMemo(() => {
    const base = monthItems.filter((i) => i.status !== 'paid');
    if (scope === 'day') return base.filter((i) => i.date === selectedDate);
    return base;
  }, [monthItems, scope, selectedDate]);

  const getDraft = (item: CalendarDueItem): RowDraft => {
    return (
      drafts[item.id] ?? {
        checked: false,
        amount: String(item.amountDue),
        method: 'cash',
        referenceNo: '',
      }
    );
  };

  const updateDraft = (item: CalendarDueItem, patch: Partial<RowDraft>) => {
    setDrafts((prev) => ({
      ...prev,
      [item.id]: { ...getDraft(item), ...patch },
    }));
  };

  const selectedRows = useMemo(() => {
    return unpaidItems
      .map((item) => ({ item, draft: getDraft(item) }))
      .filter(({ draft }) => draft.checked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unpaidItems, drafts]);

  const selectedTotal = useMemo(() => {
    return sumMoney(
      selectedRows.map(({ draft }) => {
        const n = parseFloat(draft.amount);
        return Number.isFinite(n) && n > 0 ? roundMoney(n) : 0;
      })
    );
  }, [selectedRows]);

  const allChecked = unpaidItems.length > 0 && selectedRows.length === unpaidItems.length;

  const toggleSelectAll = () => {
    const nextChecked = !allChecked;
    setDrafts((prev) => {
      const next = { ...prev };
      for (const item of unpaidItems) {
        next[item.id] = { ...(prev[item.id] ?? getDraft(item)), checked: nextChecked };
      }
      return next;
    });
  };

  const handlePostBatch = async () => {
    if (selectedRows.length === 0) return;

    // Validate amounts & e-wallet refs
    for (const { item, draft } of selectedRows) {
      const num = parseFloat(draft.amount);
      if (!Number.isFinite(num) || num <= 0) {
        showToast(`Enter a valid amount for ${item.memberName}.`, 'error');
        return;
      }
      if (draft.method === 'e-wallet' && !draft.referenceNo.trim()) {
        showToast(`Enter an E-Wallet reference # for ${item.memberName}.`, 'error');
        return;
      }
    }

    setIsPosting(true);
    const recorder = currentUser?.fullName || currentUser?.username || 'Treasurer';
    const monthlyRate = settings?.defaultMonthlyInterestRate ?? 10;
    const posted: PostedReceiptSummary[] = [];

    try {
      for (const { item, draft } of selectedRows) {
        const amount = roundMoney(parseFloat(draft.amount));
        const methodLabel = draft.method === 'e-wallet' ? 'E-Wallet / GCash' : 'Cash';
        const ref = draft.referenceNo.trim() || undefined;

        if (item.kind === 'loan' && item.loan) {
          const summary = calculateLoanSummary(item.loan);
          const alloc = allocatePayment(amount, summary.unpaidInterest, summary.remainingPrincipal);
          const saved = await recordPayment({
            loanId: item.loan.id,
            borrowerId: item.loan.borrowerId,
            recordedBy: recorder,
            amount,
            interestPortion: alloc.interestPortion,
            principalPortion: alloc.principalPortion,
            paymentDate,
            referenceNo: ref,
            notes: `Batch collection (${methodLabel}) for ${formatDate(item.date)} due`,
          });

          const newRemaining = Math.max(
            0,
            roundMoney(summary.totalPayoffAmount - alloc.interestPortion - alloc.principalPortion)
          );
          posted.push({
            id: saved.id,
            memberName: item.memberName,
            categoryLabel: 'Loan Repayment',
            amount,
            receipt: {
              receiptNumber: ref || saved.id.slice(0, 8).toUpperCase(),
              organizationName,
              currency,
              date: paymentDate,
              memberName: item.memberName,
              isNonMember: item.isNonMember,
              categoryLabel: 'Loan Repayment',
              amount,
              interestPortion: alloc.interestPortion,
              principalPortion: alloc.principalPortion,
              remainingBalance: newRemaining,
              paymentMethod: methodLabel,
              referenceNo: ref,
              recordedBy: recorder,
            },
          });
        } else {
          const entry = await addFundEntry({
            type: 'deposit',
            category: SHARE_LEDGER_CATEGORY.monthlyInterest,
            direction: 'inflow',
            amount,
            sharesCount: item.sharesCount,
            memberId: item.memberId,
            memberName: item.memberName,
            recordedBy: recorder,
            date: paymentDate,
            referenceNo: ref,
            description: `Monthly interest for committed shares (${item.sharesCount ?? 0} shares @ ${monthlyRate}%) - ${methodLabel}`,
          });

          posted.push({
            id: entry.id,
            memberName: item.memberName,
            categoryLabel: 'Committed Share Interest',
            amount,
            receipt: {
              receiptNumber: ref || entry.id.slice(0, 8).toUpperCase(),
              organizationName,
              currency,
              date: paymentDate,
              memberName: item.memberName,
              categoryLabel: 'Committed Share Interest',
              amount,
              sharesCount: item.sharesCount,
              paymentMethod: methodLabel,
              referenceNo: ref,
              recordedBy: recorder,
            },
          });
        }
      }

      setPostedResults(posted);
      setDrafts({});
      setConfirming(false);
      showToast(
        `Posted ${posted.length} payment${posted.length === 1 ? '' : 's'} totaling ${formatCurrency(sumMoney(posted.map((p) => p.amount)), currency)}.`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Batch posting stopped due to an error.', 'error');
    } finally {
      setIsPosting(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="batch-collection-sheet">
      {postedResults.length > 0 && (
        <div
          data-testid="batch-posted-summary"
          className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25 p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900 dark:text-emerald-200">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                Posted {postedResults.length} payment{postedResults.length === 1 ? '' : 's'} (
                {formatCurrency(sumMoney(postedResults.map((p) => p.amount)), currency)})
              </span>
            </div>
            <button
              type="button"
              onClick={() => setPostedResults([])}
              className="text-xs text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
          <ul className="divide-y divide-emerald-200/60 dark:divide-emerald-900/40 text-xs">
            {postedResults.map((res) => (
              <li key={res.id} className="py-2 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="font-semibold text-zinc-950 dark:text-zinc-50">{res.memberName}</span>
                  <span className="text-zinc-500 dark:text-zinc-400 ml-2">{res.categoryLabel}</span>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">
                    {formatCurrency(res.amount, currency)}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setActiveReceipt(res.receipt)}
                    data-testid={`batch-receipt-btn-${res.id}`}
                    icon={<Receipt className="w-3.5 h-3.5" />}
                  >
                    Receipt
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Sheet Toolbar */}
      <div className="rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden shadow-2xs">
        <div className="px-4 sm:px-5 py-3.5 border-b border-zinc-200/80 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex p-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-850 border border-zinc-200/80 dark:border-zinc-800 text-xs">
              <button
                type="button"
                onClick={() => setScope('month')}
                data-testid="batch-scope-month"
                className={cn(
                  'px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer',
                  scope === 'month'
                    ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 font-semibold shadow-2xs'
                    : 'text-zinc-500 dark:text-zinc-400'
                )}
              >
                All {monthLabel}
              </button>
              <button
                type="button"
                onClick={() => setScope('day')}
                data-testid="batch-scope-day"
                className={cn(
                  'px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer',
                  scope === 'day'
                    ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 font-semibold shadow-2xs'
                    : 'text-zinc-500 dark:text-zinc-400'
                )}
              >
                Selected day ({formatDate(selectedDate)})
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="batch-payment-date" className="text-zinc-500 dark:text-zinc-400">
              Payment date
            </label>
            <input
              id="batch-payment-date"
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              data-testid="batch-payment-date-input"
              className="px-2.5 py-1.5 text-xs tabular-nums rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
            />
          </div>
        </div>

        {unpaidItems.length === 0 ? (
          <div className="p-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
            No unpaid dues in this view. Switch to another month or date on the calendar.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-850/60 text-xs text-zinc-500 dark:text-zinc-400">
                  <tr>
                    <th className="py-2.5 pl-4 pr-2 text-left w-10">
                      <input
                        type="checkbox"
                        checked={allChecked}
                        onChange={toggleSelectAll}
                        aria-label="Select all unpaid dues"
                        data-testid="batch-select-all"
                        className="h-4 w-4 rounded border-zinc-300 dark:border-zinc-700 text-emerald-700 cursor-pointer"
                      />
                    </th>
                    <th className="py-2.5 px-3 text-left font-medium">Member</th>
                    <th className="py-2.5 px-3 text-left font-medium">Type &amp; Due Date</th>
                    <th className="py-2.5 px-3 text-right font-medium">Amount ({currency})</th>
                    <th className="py-2.5 px-3 text-left font-medium">Method</th>
                    <th className="py-2.5 pl-3 pr-4 text-left font-medium">Ref # (optional)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
                  {unpaidItems.map((item) => {
                    const draft = getDraft(item);
                    return (
                      <tr
                        key={item.id}
                        data-testid={`batch-row-${item.id}`}
                        className={cn(
                          'transition-colors',
                          draft.checked
                            ? 'bg-emerald-50/40 dark:bg-emerald-950/20'
                            : 'hover:bg-zinc-50/60 dark:hover:bg-zinc-850/40'
                        )}
                      >
                        <td className="py-3 pl-4 pr-2 align-middle">
                          <input
                            type="checkbox"
                            checked={draft.checked}
                            onChange={(e) => updateDraft(item, { checked: e.target.checked })}
                            aria-label={`Select ${item.memberName}`}
                            data-testid={`batch-check-${item.id}`}
                            className="h-4 w-4 rounded border-zinc-300 dark:border-zinc-700 text-emerald-700 cursor-pointer"
                          />
                        </td>
                        <td className="py-3 px-3 align-middle">
                          <div className="font-medium text-zinc-950 dark:text-zinc-50">
                            {item.memberName}
                          </div>
                          {item.isNonMember && (
                            <div className="text-[11px] text-amber-700 dark:text-amber-400">
                              Non-member{item.sponsorMemberName ? ` (vouched by ${item.sponsorMemberName})` : ''}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 align-middle text-xs text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                          <div>{item.kind === 'loan' ? 'Loan interest' : 'Committed share'}</div>
                          <div className="text-zinc-400 dark:text-zinc-500 tabular-nums">
                            {formatDate(item.date)}
                          </div>
                        </td>
                        <td className="py-3 px-3 align-middle text-right">
                          <input
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min="1"
                            value={draft.amount}
                            onChange={(e) =>
                              updateDraft(item, { amount: e.target.value, checked: true })
                            }
                            data-testid={`batch-amount-${item.id}`}
                            className="w-28 px-2.5 py-1.5 text-right text-xs font-semibold tabular-nums rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-950 dark:text-zinc-50"
                          />
                        </td>
                        <td className="py-3 px-3 align-middle">
                          <select
                            value={draft.method}
                            onChange={(e) =>
                              updateDraft(item, {
                                method: e.target.value as 'cash' | 'e-wallet',
                                checked: true,
                              })
                            }
                            data-testid={`batch-method-${item.id}`}
                            className="px-2 py-1.5 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
                          >
                            <option value="cash">Cash</option>
                            <option value="e-wallet">GCash / E-Wallet</option>
                          </select>
                        </td>
                        <td className="py-3 pl-3 pr-4 align-middle">
                          <input
                            type="text"
                            placeholder={draft.method === 'e-wallet' ? 'Required ref #' : 'Optional'}
                            value={draft.referenceNo}
                            onChange={(e) =>
                              updateDraft(item, { referenceNo: e.target.value, checked: true })
                            }
                            data-testid={`batch-ref-${item.id}`}
                            className="w-36 px-2.5 py-1.5 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Sticky Action Footer */}
            <div className="px-4 sm:px-5 py-3.5 border-t border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-850/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-zinc-600 dark:text-zinc-400">
                <strong className="text-zinc-950 dark:text-zinc-50 tabular-nums">
                  {selectedRows.length}
                </strong>{' '}
                selected — Total to post:{' '}
                <strong className="text-zinc-950 dark:text-zinc-50 tabular-nums">
                  {formatCurrency(selectedTotal, currency)}
                </strong>
              </div>

              {confirming ? (
                <div className="flex items-center gap-2" data-testid="batch-confirm-bar">
                  <span className="text-xs text-amber-800 dark:text-amber-300">
                    Confirm posting {selectedRows.length} payment{selectedRows.length === 1 ? '' : 's'}?
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isPosting}
                    onClick={() => setConfirming(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    isLoading={isPosting}
                    onClick={handlePostBatch}
                    data-testid="confirm-batch-post-btn"
                    icon={<Check className="w-3.5 h-3.5" />}
                  >
                    Confirm &amp; Post
                  </Button>
                </div>
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={selectedRows.length === 0 || isPosting}
                  onClick={() => setConfirming(true)}
                  data-testid="start-batch-post-btn"
                >
                  Post {selectedRows.length} Payment{selectedRows.length === 1 ? '' : 's'}
                </Button>
              )}
            </div>
          </>
        )}
      </div>

      <PaymentReceiptModal
        isOpen={Boolean(activeReceipt)}
        onClose={() => setActiveReceipt(null)}
        receipt={activeReceipt}
      />
    </div>
  );
};
