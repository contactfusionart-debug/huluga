import React, { useMemo, useState } from 'react';
import { PiggyBank, ArrowDownLeft, ArrowUpRight, AlertTriangle } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { PaymentDateField } from '../common/PaymentDateField';
import { useData } from '../../context/DataContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  COOP_CATEGORY_SPECS,
  buildCoopReconciliation,
  type CoopEntryCategory,
} from '../../services/coopAccounting';
import { formatCurrency, toISODateString } from '../../utils/formatters';
import { addMoney, roundMoney, subtractMoney } from '../../utils/money';

export interface CoopTransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultCategory?: CoopEntryCategory;
  defaultMemberId?: string;
}

const SHARE_CATEGORIES: CoopEntryCategory[] = [
  'coop_additional_share',
  'coop_subs_capital',
  'coop_cbu',
  'coop_initial_share',
];

const SAVINGS_CATEGORIES: CoopEntryCategory[] = [
  'coop_savings_deposit',
  'coop_savings_withdrawal',
  'coop_savings_opening',
];

const PAYMENT_CHANNELS = ['Cash', 'GCash', 'Bank Transfer', 'Payroll Deduction'] as const;

export const CoopTransactionModal: React.FC<CoopTransactionModalProps> = (props) =>
  props.isOpen ? <CoopTransactionForm {...props} /> : null;

const CoopTransactionForm: React.FC<CoopTransactionModalProps> = ({
  onClose,
  defaultCategory = 'coop_additional_share',
  defaultMemberId,
}) => {
  const { members, fundEntries, settings, addFundEntry } = useData();
  const { currentUser } = useAuth();
  const { showToast } = useToast();

  const currency = settings.currencySymbol || '₱';
  const shareValue = settings.shareValue || 0;

  const [category, setCategory] = useState<CoopEntryCategory>(defaultCategory);
  const [memberId, setMemberId] = useState<string>(defaultMemberId || '');
  const [amountInput, setAmountInput] = useState<string>('');
  const [date, setDate] = useState<string>(toISODateString(new Date()));
  const [channel, setChannel] = useState<string>('Cash');
  const [referenceNo, setReferenceNo] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  const spec = COOP_CATEGORY_SPECS[category];

  const memberOptions = useMemo(
    () =>
      members
        .filter((m) => !m.isNonMember && (m.status === 'active' || m.id === defaultMemberId))
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [members, defaultMemberId]
  );

  const reconciliation = useMemo(
    () => buildCoopReconciliation(members, fundEntries),
    [members, fundEntries]
  );

  const selectedMember = memberOptions.find((m) => m.id === memberId);
  const memberRow = reconciliation.rows.find((r) => r.memberId === memberId);
  const parsedAmount = roundMoney(parseFloat(amountInput.replace(/,/g, '')) || 0);

  const projectedShare = memberRow
    ? spec.group === 'share'
      ? addMoney(memberRow.totalShare, parsedAmount)
      : memberRow.totalShare
    : 0;
  const projectedSavings = memberRow
    ? spec.group === 'savings'
      ? spec.direction === 'inflow'
        ? addMoney(memberRow.netSavings, parsedAmount)
        : subtractMoney(memberRow.netSavings, parsedAmount)
      : memberRow.netSavings
    : 0;
  const projectedTotal = addMoney(projectedShare, projectedSavings);

  const willSavingsGoNegative =
    spec.category === 'coop_savings_withdrawal' && parsedAmount > 0 && projectedSavings < 0;

  const submitEntry = async () => {
    if (submitting) return;
    if (!selectedMember) {
      showToast('Select a cooperative member.', 'error');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      showToast('Enter a valid amount greater than 0.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const descParts = [
        `${spec.descriptionPrefix} — ${selectedMember.fullName}`,
        channel ? `[${channel}]` : '',
        notes.trim() ? `(${notes.trim()})` : '',
      ].filter(Boolean);

      const sharesCount =
        spec.group === 'share' && shareValue > 0
          ? Math.round((parsedAmount / shareValue) * 10000) / 10000
          : undefined;

      await addFundEntry({
        type: spec.entryType,
        direction: spec.direction,
        amount: parsedAmount,
        sharesCount,
        category: spec.category,
        memberId: selectedMember.id,
        memberName: selectedMember.fullName,
        recordedBy: currentUser?.id || 'treasurer',
        description: descParts.join(' '),
        date: date || toISODateString(new Date()),
        referenceNo: referenceNo.trim() || undefined,
      });

      showToast(
        `Recorded ${spec.shortLabel} (${formatCurrency(parsedAmount, currency)}) for ${selectedMember.fullName}.`,
        'success'
      );
      onClose();
    } catch (err: any) {
      showToast(err?.message || 'Could not record cooperative transaction.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitEntry();
  };

  return (
    <Modal
      isOpen
      onClose={() => !submitting && onClose()}
      title="Record Cooperative Share / Savings"
      description="Post Initial Share, Additional Share, Subs Capital, CBU, or Savings Deposit / Withdrawal."
      size="md"
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            isLoading={submitting}
            data-testid="coop-tx-submit-btn"
            onClick={() => void submitEntry()}
          >
            Save {spec.shortLabel}
          </Button>
        </div>
      }
    >
      <form id="coop-tx-form" onSubmit={handleSubmit} className="space-y-4">
        {/* Category selector grouped by Share Capital vs Member Savings */}
        <div className="space-y-2.5">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400 mb-1.5">
              Share Capital
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {SHARE_CATEGORIES.map((cat) => {
                const item = COOP_CATEGORY_SPECS[cat];
                const active = category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    data-testid={`coop-cat-${cat}`}
                    onClick={() => setCategory(cat)}
                    className={`px-3 py-2 rounded-lg border text-left text-xs font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-900 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-200'
                        : 'border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800/60'
                    }`}
                  >
                    {item.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400 mb-1.5">
              Member Savings
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {SAVINGS_CATEGORIES.map((cat) => {
                const item = COOP_CATEGORY_SPECS[cat];
                const active = category === cat;
                const isOutflow = item.direction === 'outflow';
                return (
                  <button
                    key={cat}
                    type="button"
                    data-testid={`coop-cat-${cat}`}
                    onClick={() => setCategory(cat)}
                    className={`px-2.5 py-2 rounded-lg border text-left text-xs font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${
                      active
                        ? isOutflow
                          ? 'border-rose-600 bg-rose-50 text-rose-900 dark:border-rose-500 dark:bg-rose-950/40 dark:text-rose-200'
                          : 'border-sky-600 bg-sky-50 text-sky-900 dark:border-sky-500 dark:bg-sky-950/40 dark:text-sky-200'
                        : 'border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800/60'
                    }`}
                  >
                    {isOutflow ? (
                      <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <ArrowDownLeft className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="truncate">{item.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">{spec.helperText}</p>
        </div>

        {/* Member */}
        <div>
          <label
            htmlFor="coop-tx-member"
            className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
          >
            Member
          </label>
          <select
            id="coop-tx-member"
            data-testid="coop-tx-member-select"
            value={memberId}
            onChange={(e) => setMemberId(e.target.value)}
            required
            className="w-full h-11 px-3 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          >
            <option value="">Select member...</option>
            {memberOptions.map((m) => (
              <option key={m.id} value={m.id}>
                {m.fullName}
              </option>
            ))}
          </select>
        </div>

        {/* Amount + Date */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="coop-tx-amount"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
            >
              Amount ({currency}) — exact centavos allowed
            </label>
            <input
              id="coop-tx-amount"
              data-testid="coop-tx-amount-input"
              type="number"
              min="0.01"
              step="0.01"
              required
              placeholder="e.g. 5000.00 or 232.50"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="w-full h-11 px-3 text-sm font-mono tabular-nums rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <PaymentDateField
            id="coop-tx-date"
            label="Transaction Date"
            value={date}
            onChange={setDate}
          />
        </div>

        {/* Channel & Reference */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="coop-tx-channel"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
            >
              Channel
            </label>
            <select
              id="coop-tx-channel"
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
              className="w-full h-10 px-3 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              {PAYMENT_CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="coop-tx-ref"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
            >
              OR / Ref # (optional)
            </label>
            <input
              id="coop-tx-ref"
              type="text"
              value={referenceNo}
              onChange={(e) => setReferenceNo(e.target.value)}
              placeholder="e.g. OR-2026-0142"
              className="w-full h-10 px-3 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="coop-tx-notes"
            className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
          >
            Notes (optional)
          </label>
          <input
            id="coop-tx-notes"
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. From sharing CY 2025, payroll deduction, or CBU rollover"
            className="w-full h-10 px-3 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>

        {/* Live Member Balance Preview */}
        {memberRow && (
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/70 p-3 space-y-2 text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-zinc-800 dark:text-zinc-200">
              <PiggyBank className="w-3.5 h-3.5 text-emerald-600" />
              <span>{memberRow.memberName} — Balance Preview</span>
            </div>
            <div className="grid grid-cols-3 gap-2 font-mono tabular-nums">
              <div>
                <div className="text-[10px] font-sans text-zinc-500">Total Share</div>
                <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {formatCurrency(projectedShare, currency)}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-sans text-zinc-500">Net Savings</div>
                <div
                  className={`font-semibold ${
                    projectedSavings < 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-sky-700 dark:text-sky-400'
                  }`}
                >
                  {formatCurrency(projectedSavings, currency)}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-sans text-zinc-500">Total Equity</div>
                <div className="font-bold text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(projectedTotal, currency)}
                </div>
              </div>
            </div>
          </div>
        )}

        {willSavingsGoNegative && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40 p-2.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Withdrawal exceeds current savings balance ({formatCurrency(memberRow?.netSavings || 0, currency)}).
              Net savings will show as negative ({formatCurrency(projectedSavings, currency)}) and offset against total equity.
            </span>
          </div>
        )}
      </form>
    </Modal>
  );
};
