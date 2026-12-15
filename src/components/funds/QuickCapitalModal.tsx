import React, { useState, useEffect, useMemo } from 'react';
import {
  Banknote,
  CalendarClock,
  Minus,
  Plus,
  AlertCircle,
  CheckCircle2,
  UserPlus,
} from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { useData } from '../../context/DataContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  formatCurrency,
  formatPercent,
  formatShares,
  calculateShares,
  DEFAULT_SHARE_VALUE,
  toISODateString,
} from '../../utils/formatters';
import { cn } from '../../utils/cn';

export type QuickCapitalMode = 'cash' | 'committed';

export interface QuickCapitalModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultMode?: QuickCapitalMode;
  onRequestEnrollMember?: () => void;
}

export const QuickCapitalModal: React.FC<QuickCapitalModalProps> = ({
  isOpen,
  onClose,
  defaultMode = 'cash',
  onRequestEnrollMember,
}) => {
  const {
    members,
    fundEntries,
    settings,
    addFundEntry,
    addCommittedSharesForMember,
  } = useData();
  const { currentUser } = useAuth();
  const { showToast } = useToast();

  const currency = settings.currencySymbol || '₱';
  const shareValue = settings.shareValue || DEFAULT_SHARE_VALUE;
  const monthlyRate = settings.defaultMonthlyInterestRate ?? 10.0;

  const activeMembers = useMemo(
    () =>
      members
        .filter((m) => m.status === 'active')
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [members]
  );

  const memberSharesMap = useMemo(() => {
    const map = new Map<string, { paidShares: number; committedShares: number }>();
    for (const m of activeMembers) {
      const contribs = fundEntries.filter(
        (e) =>
          e.type === 'contribution' &&
          (e.memberId === m.id ||
            (e.memberName &&
              e.memberName.trim().toLowerCase() === m.fullName.trim().toLowerCase()))
      );
      const paidShares = contribs.reduce(
        (sum, e) => sum + (e.sharesCount ?? calculateShares(e.amount || 0, shareValue)),
        0
      );
      map.set(m.id, {
        paidShares: Math.round(paidShares * 100) / 100,
        committedShares: Math.round((m.committedShares || 0) * 100) / 100,
      });
    }
    return map;
  }, [activeMembers, fundEntries, shareValue]);

  const [mode, setMode] = useState<QuickCapitalMode>(defaultMode);
  const [selectedMemberId, setSelectedMemberId] = useState<string>('');
  const [sharesCount, setSharesCount] = useState<string>('1');
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'gcash'>('cash');
  const [committedPaidNow, setCommittedPaidNow] = useState<boolean>(false);
  const [referenceNo, setReferenceNo] = useState<string>('');
  const [date, setDate] = useState<string>(() => toISODateString(new Date()));
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setMode(defaultMode);
      setSelectedMemberId((prev) =>
        prev && activeMembers.some((m) => m.id === prev)
          ? prev
          : activeMembers[0]?.id ?? ''
      );
      setSharesCount('1');
      setPaymentMethod('cash');
      setCommittedPaidNow(false);
      setReferenceNo('');
      setDate(toISODateString(new Date()));
      setError(null);
      setIsSubmitting(false);
    }
  }, [isOpen, defaultMode, activeMembers]);

  const selectedMember = useMemo(
    () => activeMembers.find((m) => m.id === selectedMemberId) ?? activeMembers[0],
    [activeMembers, selectedMemberId]
  );

  const numericShares = useMemo(() => {
    const val = parseFloat(sharesCount);
    return Number.isFinite(val) && val > 0 ? Math.round(val * 100) / 100 : 0;
  }, [sharesCount]);

  const capitalValue = Math.round(numericShares * shareValue * 100) / 100;
  const advanceInterest = Math.round(capitalValue * (monthlyRate / 100) * 100) / 100;

  const adjustShares = (delta: number) => {
    const current = parseFloat(sharesCount);
    const base = Number.isFinite(current) && current > 0 ? current : 0;
    const next = Math.max(0.5, Math.min(500, Math.round((base + delta) * 100) / 100));
    setSharesCount(String(next));
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedMember) {
      setError('Please select a member first (or enroll a new member).');
      return;
    }
    if (numericShares <= 0 || numericShares > 500) {
      setError('Enter a valid number of shares (between 0.5 and 500).');
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === 'cash') {
        const methodLabel = paymentMethod === 'gcash' ? 'GCash / E-Wallet' : 'Cash On Hand';
        const sharesLabel = `${numericShares} ${numericShares === 1 ? 'share' : 'shares'}`;
        await addFundEntry({
          type: 'contribution',
          amount: capitalValue,
          sharesCount: numericShares,
          direction: 'inflow',
          memberId: selectedMember.id,
          memberName: selectedMember.fullName,
          recordedBy: currentUser?.fullName || currentUser?.username || 'Treasurer',
          description: `Share capital (${sharesLabel} @ ${formatCurrency(shareValue, currency)} · ${methodLabel})`,
          date: date || toISODateString(new Date()),
          referenceNo: referenceNo.trim() || undefined,
        });
        showToast(
          `Recorded ${formatCurrency(capitalValue, currency)} (${formatShares(numericShares)}) on-the-spot capital for ${selectedMember.fullName}.`,
          'success'
        );
      } else {
        if (!addCommittedSharesForMember) {
          throw new Error('Committed shares feature is unavailable.');
        }
        await addCommittedSharesForMember({
          memberId: selectedMember.id,
          sharesCount: numericShares,
          paidNow: committedPaidNow,
          referenceNo: referenceNo.trim() || undefined,
        });
        showToast(
          committedPaidNow
            ? `Added ${formatShares(numericShares)} committed & recorded ${formatCurrency(advanceInterest, currency)} advance interest for ${selectedMember.fullName}.`
            : `Logged ${formatShares(numericShares)} committed for ${selectedMember.fullName} in Pending Payment status (${formatCurrency(advanceInterest, currency)} advance interest due).`,
          'success'
        );
      }
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Could not record share capital.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => !isSubmitting && onClose()}
      title="Add Member Share Capital"
      description={`Record on-the-spot cash capital or a share commitment (${formatCurrency(shareValue, currency)}/share).`}
      size="md"
    >
      <form
        onSubmit={handleSubmit}
        noValidate
        className="space-y-4"
        data-testid="quick-capital-form"
      >
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-xs text-rose-700 dark:text-rose-300"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Mode Toggle: On-the-Spot Cash vs Committed Shares */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              setMode('cash');
              setError(null);
            }}
            data-testid="quick-capital-mode-cash"
            className={cn(
              'p-3 rounded-xl border text-left transition-all cursor-pointer',
              mode === 'cash'
                ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 ring-1 ring-emerald-500'
                : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
            )}
          >
            <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              <Banknote className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
              <span>On-the-Spot Cash</span>
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
              Adds directly to Cash On Hand &amp; Paid Shares.
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setMode('committed');
              setError(null);
            }}
            data-testid="quick-capital-mode-committed"
            className={cn(
              'p-3 rounded-xl border text-left transition-all cursor-pointer',
              mode === 'committed'
                ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-950/30 ring-1 ring-amber-500'
                : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
            )}
          >
            <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              <CalendarClock className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
              <span>Committed Shares</span>
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
              Not cash on hand · {formatPercent(monthlyRate)} adv. interest.
            </p>
          </button>
        </div>

        {/* Member Selector */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="quick-capital-member"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Member <span className="text-rose-500">*</span>
            </label>
            {onRequestEnrollMember && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequestEnrollMember();
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                <UserPlus className="w-3 h-3" aria-hidden="true" />
                Enroll new member
              </button>
            )}
          </div>
          <select
            id="quick-capital-member"
            value={selectedMember?.id || ''}
            onChange={(e) => setSelectedMemberId(e.target.value)}
            data-testid="quick-capital-member-select"
            className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600"
          >
            {activeMembers.map((m) => {
              const info = memberSharesMap.get(m.id);
              const detail = info
                ? `${info.paidShares} paid${info.committedShares > 0 ? ` · ${info.committedShares} committed` : ''}`
                : '';
              return (
                <option key={m.id} value={m.id}>
                  {m.fullName} (@{m.username}){detail ? ` — ${detail}` : ''}
                </option>
              );
            })}
          </select>
        </div>

        {/* Share Count Stepper + Quick Presets */}
        <div className="space-y-2">
          <label
            htmlFor="quick-capital-shares"
            className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
          >
            Number of Shares
          </label>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => adjustShares(-1)}
              aria-label="Decrease shares"
              data-testid="quick-capital-decrement"
              className="w-11 h-11 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-850 text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Minus className="w-4 h-4" />
            </button>
            <input
              id="quick-capital-shares"
              type="number"
              inputMode="decimal"
              step="0.5"
              min="0.5"
              max="500"
              value={sharesCount}
              onChange={(e) => {
                setSharesCount(e.target.value);
                setError(null);
              }}
              data-testid="quick-capital-shares-input"
              className="flex-1 min-h-[44px] text-lg font-bold font-mono tabular-nums text-center rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 focus:outline-none focus:ring-2 focus:ring-emerald-600/25 focus:border-emerald-600"
            />
            <button
              type="button"
              onClick={() => adjustShares(1)}
              aria-label="Increase shares"
              data-testid="quick-capital-increment"
              className="w-11 h-11 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-850 text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            {[1, 2, 3, 4, 5].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setSharesCount(String(preset))}
                className={cn(
                  'min-h-[36px] rounded-lg text-xs font-mono tabular-nums border transition-colors cursor-pointer',
                  numericShares === preset
                    ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100 font-semibold'
                    : 'bg-zinc-50 dark:bg-zinc-850 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
                )}
              >
                {preset} sh
              </button>
            ))}
          </div>
        </div>

        {/* Mode-specific Controls + Live Calculation */}
        {mode === 'cash' ? (
          <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 p-3.5 space-y-3">
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-white/80 dark:bg-zinc-900 border border-emerald-200/70 dark:border-emerald-900/50">
              <button
                type="button"
                onClick={() => setPaymentMethod('cash')}
                data-testid="quick-capital-method-cash"
                className={cn(
                  'py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer',
                  paymentMethod === 'cash'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-zinc-600 dark:text-zinc-400'
                )}
              >
                Cash On Hand
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('gcash')}
                data-testid="quick-capital-method-gcash"
                className={cn(
                  'py-1.5 rounded-md text-xs font-semibold transition-all cursor-pointer',
                  paymentMethod === 'gcash'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-zinc-600 dark:text-zinc-400'
                )}
              >
                GCash / E-Wallet
              </button>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-600 dark:text-zinc-400">Cash collected now</span>
              <span
                data-testid="quick-capital-cash-total"
                className="text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400"
              >
                +{formatCurrency(capitalValue, currency)}
              </span>
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 p-3.5 space-y-3">
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-amber-100/70 dark:bg-amber-950/60 border border-amber-200/80 dark:border-amber-900/50">
              <button
                type="button"
                onClick={() => setCommittedPaidNow(false)}
                data-testid="quick-capital-commit-pending"
                className={cn(
                  'py-1.5 px-2 rounded-md text-[11px] font-semibold transition-all cursor-pointer',
                  !committedPaidNow
                    ? 'bg-white dark:bg-zinc-900 text-amber-800 dark:text-amber-300 shadow-2xs'
                    : 'text-amber-900/75 dark:text-amber-300/75'
                )}
              >
                Pay Interest Later (Pending)
              </button>
              <button
                type="button"
                onClick={() => setCommittedPaidNow(true)}
                data-testid="quick-capital-commit-paid-now"
                className={cn(
                  'py-1.5 px-2 rounded-md text-[11px] font-semibold transition-all cursor-pointer',
                  committedPaidNow
                    ? 'bg-white dark:bg-zinc-900 text-emerald-700 dark:text-emerald-400 shadow-2xs'
                    : 'text-amber-900/75 dark:text-amber-300/75'
                )}
              >
                Interest Paid Now
              </button>
            </div>

            <div className="space-y-1 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-zinc-600 dark:text-zinc-400">
                  Committed capital <Badge variant="amber" size="sm" className="ml-1">Not On Hand</Badge>
                </span>
                <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                  {formatCurrency(capitalValue, currency)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-medium text-amber-900 dark:text-amber-200">
                  Advance interest ({formatPercent(monthlyRate)})
                </span>
                <span
                  data-testid="quick-capital-advance-interest"
                  className="font-mono font-bold text-amber-700 dark:text-amber-400"
                >
                  {formatCurrency(advanceInterest, currency)}
                </span>
              </div>
              <p className="text-[11px] text-amber-800/85 dark:text-amber-300/85 pt-1 border-t border-amber-200/70 dark:border-amber-900/50">
                {committedPaidNow
                  ? `Activates ${formatShares(numericShares)} committed immediately and records ${formatCurrency(advanceInterest, currency)} cash inflow.`
                  : `Logs ${formatShares(numericShares)} in Pending Payment status until the member pays the ${formatCurrency(advanceInterest, currency)} advance interest.`}
              </p>
            </div>
          </div>
        )}

        {/* Date & Reference # */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label
              htmlFor="quick-capital-ref"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Receipt / Ref # <span className="text-zinc-400 font-normal">(optional)</span>
            </label>
            <input
              id="quick-capital-ref"
              type="text"
              value={referenceNo}
              onChange={(e) => setReferenceNo(e.target.value)}
              placeholder="e.g. CASH-01 or GCash #1234"
              data-testid="quick-capital-ref-input"
              className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="quick-capital-date"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Date
            </label>
            <input
              id="quick-capital-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 text-sm font-mono rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-200/80 dark:border-zinc-800">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="md"
            className="min-h-[44px] rounded-xl"
            isLoading={isSubmitting}
            disabled={!selectedMember || numericShares <= 0}
            icon={<CheckCircle2 className="w-4 h-4" />}
            data-testid="quick-capital-submit-btn"
          >
            {mode === 'cash'
              ? `Record ${formatCurrency(capitalValue, currency)} Cash`
              : committedPaidNow
                ? `Activate · ${formatCurrency(advanceInterest, currency)} Paid`
                : `Save Pending Commit`}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
