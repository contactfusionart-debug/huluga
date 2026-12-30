import React, { useMemo, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Minus, Plus, UserPlus } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { PaymentDateField } from '../common/PaymentDateField';
import { SegmentedChoice } from '../common/SegmentedChoice';
import { useData } from '../../context/DataContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { calculateShareInterest, entryBelongsToMember } from '../../services/shareInterestEngine';
import type { UserProfile } from '../../types';
import {
  DEFAULT_SHARE_VALUE,
  calculateShares,
  formatCurrency,
  formatDate,
  formatPercent,
  formatShares,
  toISODateString,
} from '../../utils/formatters';
import { isSameMoney, percentOf, roundMoney } from '../../utils/money';
import {
  MAX_SHARES_PER_ENTRY,
  PAYMENT_METHODS,
  amountForShares,
  findPendingCommitment,
  findSimilarPayment,
  getSettlementDateError,
  parseAmountInput,
  paymentMethodNote,
  previewCommitment,
  sharesForAmount,
  validatePaymentDate,
  type PaymentMethod,
  type SharePrice,
} from '../../utils/shareEntry';
import { cn } from '../../utils/cn';

export type QuickCapitalMode = 'cash' | 'committed';

/** cash: buys new paid shares. settle: pays off committed ones. committed: pays later. */
type EntryKind = 'cash' | 'settle' | 'committed';

export interface QuickCapitalModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultMode?: QuickCapitalMode;
  /** Opens the form with this member already chosen. */
  defaultMemberId?: string;
  /** 'settle' starts on paying the member's committed shares. */
  defaultPurpose?: 'new' | 'settle';
  onRequestEnrollMember?: () => void;
}

/** Mounted only while open, so typed values survive data refreshes and never carry over. */
export const QuickCapitalModal: React.FC<QuickCapitalModalProps> = (props) =>
  props.isOpen ? <ShareCapitalForm {...props} /> : null;

const FORM_ID = 'quick-capital-form';
const roundShares = (shares: number) => Math.round(shares * 100) / 100;
const scrollIntoSight = (node: HTMLElement | null) => {
  node?.scrollIntoView?.({ block: 'nearest' });
};

const fieldClass =
  'w-full h-11 px-3 text-sm rounded-lg border bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500';
const borderClass = (hasError: boolean) =>
  hasError ? 'border-rose-500' : 'border-zinc-300 dark:border-zinc-700';
const labelClass = 'block text-xs font-medium text-zinc-700 dark:text-zinc-300';

function committedPosition(member: UserProfile | undefined, shareValue: number): SharePrice {
  const totalShares = roundShares(member?.committedShares || 0);
  return {
    totalShares,
    capital: totalShares > 0 ? roundMoney(member?.committedCapital || totalShares * shareValue) : 0,
  };
}

const ShareCapitalForm: React.FC<QuickCapitalModalProps> = ({
  onClose,
  defaultMode = 'cash',
  defaultMemberId,
  defaultPurpose = 'new',
  onRequestEnrollMember,
}) => {
  const {
    members,
    fundEntries,
    shareRequests = [],
    settings,
    addFundEntry,
    addCommittedSharesForMember,
    settleCommittedShares,
  } = useData();
  const { currentUser } = useAuth();
  const { showToast } = useToast();

  const currency = settings.currencySymbol || '₱';
  const shareValue = settings.shareValue || DEFAULT_SHARE_VALUE;
  const monthlyRate = settings.defaultMonthlyInterestRate ?? 10.0;
  const money = (amount: number) => formatCurrency(amount, currency);

  const memberOptions = useMemo(
    () =>
      members
        .filter((m) => !m.isNonMember && (m.status === 'active' || m.id === defaultMemberId))
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [members, defaultMemberId]
  );

  const paidSharesOf = (m: UserProfile) =>
    roundShares(
      fundEntries
        .filter((e) => e.type === 'contribution' && entryBelongsToMember(e, m))
        .reduce((sum, e) => sum + (e.sharesCount ?? calculateShares(e.amount || 0, shareValue)), 0)
    );

  const startMember = members.find((m) => m.id === defaultMemberId);
  const startCommitted = committedPosition(startMember, shareValue);
  const startKind: EntryKind | null =
    defaultMode === 'committed'
      ? 'committed'
      : startCommitted.totalShares <= 0
        ? 'cash'
        : defaultPurpose === 'settle'
          ? 'settle'
          : null;

  const [memberId, setMemberId] = useState(startMember?.id ?? '');
  const [kind, setKind] = useState<EntryKind | null>(startKind);
  // Only one of shares/amount is typed; the other is always worked out from it.
  const [quantity, setQuantity] = useState<{ source: 'shares' | 'amount'; text: string }>({
    source: 'shares',
    text: startKind === 'settle' ? String(startCommitted.totalShares) : '1',
  });
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [interestPaid, setInterestPaid] = useState<'later' | 'now'>('later');
  const [referenceNo, setReferenceNo] = useState('');
  const [date, setDate] = useState(() => toISODateString(new Date()));
  const [showProblems, setShowProblems] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [warnedFor, setWarnedFor] = useState<string | null>(null);
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const addAnotherRef = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const memberSelectRef = useRef<HTMLSelectElement>(null);

  const member = memberOptions.find((m) => m.id === memberId);
  const committed = committedPosition(member, shareValue);
  const hasCommitted = committed.totalShares > 0;
  const price: SharePrice = kind === 'settle' ? committed : { totalShares: 1, capital: shareValue };
  const maxShares = kind === 'settle' ? committed.totalShares : MAX_SHARES_PER_ENTRY;

  const typedNumber =
    quantity.source === 'amount'
      ? parseAmountInput(quantity.text)
      : quantity.text.trim()
        ? Number(quantity.text)
        : NaN;
  const hasNumber = Number.isFinite(typedNumber) && typedNumber > 0;
  const fromAmount =
    quantity.source === 'amount' && hasNumber ? sharesForAmount(typedNumber, price) : null;
  const shares = fromAmount ? fromAmount.shares : hasNumber ? roundShares(typedNumber) : 0;
  const capital = fromAmount?.isExact ? roundMoney(typedNumber) : amountForShares(shares, price);

  let quantityProblem: string | null = null;
  if (!hasNumber) {
    quantityProblem =
      quantity.source === 'shares'
        ? 'Enter the number of shares.'
        : 'Enter the amount, for example 10,000.';
  } else if (quantity.source === 'shares' && Math.abs(shares - typedNumber) > 1e-9) {
    quantityProblem = 'Shares can have at most two decimals.';
  } else if (shares > maxShares) {
    quantityProblem =
      kind === 'settle'
        ? `Only ${formatShares(committed.totalShares)} (${money(committed.capital)}) still unpaid.`
        : `One entry can have at most ${maxShares} shares.`;
  } else if (fromAmount && !fromAmount.isExact) {
    quantityProblem = `${money(typedNumber)} does not match a number of shares. Closest amounts:`;
  }
  const isQuantityOk = quantityProblem === null;

  const setShares = (value: number) =>
    setQuantity({ source: 'shares', text: String(roundShares(value)) });

  const paidNow = kind !== 'committed' || interestPaid === 'now';
  const firstInterest = percentOf(capital, monthlyRate);
  const cashIn = kind === 'committed' ? (paidNow ? firstInterest : 0) : capital;

  const dateProblem =
    validatePaymentDate(date) ??
    (kind === 'settle' && member && isQuantityOk
      ? getSettlementDateError({ member, fundEntries, shares, date, shareValue })
      : null);
  const memberProblem = member ? null : 'Choose the member.';
  const kindProblem = kind
    ? null
    : `Choose what this payment is for. ${formatShares(committed.totalShares)} committed earlier are still unpaid.`;
  const isReady = !memberProblem && !kindProblem && isQuantityOk && !dateProblem;

  // Possible double entry. Saving needs a second press while these exact values stay.
  const similarPayment =
    isReady && member && paidNow && cashIn > 0
      ? findSimilarPayment({
          fundEntries,
          member,
          kind: kind === 'committed' ? 'advance_interest' : 'capital',
          amount: cashIn,
          date,
          referenceNo,
        })
      : null;
  const similarPending =
    isReady && member && kind === 'committed'
      ? findPendingCommitment(shareRequests, member.id, shares)
      : null;
  const duplicateWarning = similarPending
    ? `${member?.fullName} already has ${formatShares(similarPending.sharesCount)} waiting for first interest, logged ${formatDate(similarPending.requestedDate)}. ${
        paidNow
          ? 'If this is the payment for those, approve them instead of adding new ones.'
          : 'Save only if this is a separate commitment.'
      }`
    : similarPayment
      ? `${money(similarPayment.amount)} from ${similarPayment.memberName || 'another entry'} on ${formatDate(similarPayment.date)}${
          similarPayment.referenceNo ? ` (ref. ${similarPayment.referenceNo})` : ''
        } is already recorded. Save only if this is a separate payment.`
      : null;
  const entryKey = JSON.stringify([memberId, kind, shares, paidNow, date, referenceNo.trim()]);
  const isWarned = Boolean(duplicateWarning) && warnedFor === entryKey;

  const chooseKind = (next: EntryKind) => {
    setKind(next);
    setSaveError(null);
    if (next === 'settle') setShares(committed.totalShares);
    else if (kind === 'settle') setShares(1);
  };

  const chooseMember = (id: string) => {
    const next = committedPosition(
      memberOptions.find((m) => m.id === id),
      shareValue
    );
    setMemberId(id);
    setSaveError(null);
    if (kind === 'committed') return;
    // Money from someone who still owes shares could be for either, so it must be chosen.
    setKind(next.totalShares > 0 ? null : 'cash');
    if (kind === 'settle') setShares(1);
  };

  const prepareNext = (summary: string) => {
    setLastSaved(summary);
    setMemberId('');
    setKind(kind === 'committed' ? 'committed' : 'cash');
    setShares(1);
    setInterestPaid('later');
    setReferenceNo('');
    setShowProblems(false);
    setWarnedFor(null);
    memberSelectRef.current?.focus();
  };

  const focusFirstProblem = () => {
    const id = memberProblem
      ? 'quick-capital-member'
      : kindProblem
        ? 'quick-capital-kind-settle'
        : !isQuantityOk
          ? `quick-capital-${quantity.source}`
          : 'quick-capital-date';
    document.getElementById(id)?.focus();
  };

  const save = async (target: UserProfile, entryKind: EntryKind): Promise<string> => {
    const reference = referenceNo.trim() || undefined;
    const methodNote = paymentMethodNote(method);

    if (entryKind === 'cash') {
      await addFundEntry({
        type: 'contribution',
        amount: capital,
        sharesCount: shares,
        direction: 'inflow',
        memberId: target.id,
        memberName: target.fullName,
        recordedBy: currentUser?.fullName || currentUser?.username || 'Treasurer',
        description: `Share capital (${formatShares(shares)} @ ${money(shareValue)} · ${methodNote})`,
        date,
        referenceNo: reference,
      });
      return `${money(capital)} for ${formatShares(shares)} recorded for ${target.fullName}.`;
    }

    if (entryKind === 'settle') {
      if (!settleCommittedShares) throw new Error('Committed shares are not available.');
      await settleCommittedShares(target.id, shares, reference, methodNote, date);
      return `${money(capital)} recorded. ${target.fullName} has paid ${formatShares(shares)} committed earlier.`;
    }

    if (!addCommittedSharesForMember) throw new Error('Committed shares are not available.');
    await addCommittedSharesForMember({
      memberId: target.id,
      sharesCount: shares,
      paidNow,
      referenceNo: paidNow ? reference : undefined,
      notes: paidNow ? methodNote : undefined,
      paymentDate: date,
    });
    return paidNow
      ? `${formatShares(shares)} committed for ${target.fullName}. ${money(firstInterest)} interest recorded.`
      : `${formatShares(shares)} saved as pending for ${target.fullName} until ${money(firstInterest)} interest is paid.`;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const addAnother = addAnotherRef.current;
    addAnotherRef.current = false;
    if (submittingRef.current) return;
    setSaveError(null);

    if (!isReady || !member || !kind) {
      setShowProblems(true);
      focusFirstProblem();
      return;
    }
    if (duplicateWarning && !isWarned) {
      setWarnedFor(entryKey);
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const summary = await save(member, kind);
      showToast(summary, 'success');
      if (addAnother) prepareNext(summary);
      else onClose();
    } catch (err: any) {
      setSaveError(err?.message || 'Nothing was saved. Check your connection and try again.');
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const kindOptions: Array<{ value: EntryKind; testId: string; label: string; detail: string }> = [
    ...(hasCommitted
      ? [
          {
            value: 'settle' as const,
            testId: 'quick-capital-mode-settle',
            label: 'Pays committed shares',
            detail: `${formatShares(committed.totalShares)} still unpaid (${money(committed.capital)}).`,
          },
        ]
      : []),
    {
      value: 'cash',
      testId: 'quick-capital-mode-cash',
      label: 'Buys new shares',
      detail: 'Pays in full now. The money goes to cash on hand.',
    },
    {
      value: 'committed',
      testId: 'quick-capital-mode-committed',
      label: 'Commits new shares',
      detail: `Pays for them later, with ${formatPercent(monthlyRate)} interest each month until then.`,
    },
  ];

  const presets =
    kind === 'settle'
      ? [1, 2, 3, 4].filter((n) => n < committed.totalShares)
      : [1, 2, 3, 4, 5];

  return (
    <Modal
      isOpen
      onClose={() => !isSubmitting && onClose()}
      title="Add Member Share Capital"
      description={`One share is ${money(shareValue)}.`}
      size="md"
      footer={
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 w-full">
          <Button
            type="button"
            variant="outline"
            size="md"
            className="min-h-[44px] w-full sm:w-auto"
            disabled={isSubmitting}
            onClick={() => {
              addAnotherRef.current = true;
              formRef.current?.requestSubmit();
            }}
            data-testid="quick-capital-add-another-btn"
          >
            Save &amp; Add Another
          </Button>
          <Button
            type="submit"
            form={FORM_ID}
            variant="primary"
            size="md"
            className="min-h-[44px] w-full sm:w-auto"
            isLoading={isSubmitting}
            data-testid="quick-capital-submit-btn"
          >
            {isWarned
              ? 'Record Anyway'
              : !paidNow
                ? 'Save as Pending'
                : isQuantityOk
                  ? `Record ${money(cashIn)}`
                  : 'Record Payment'}
          </Button>
        </div>
      }
    >
      <form
        id={FORM_ID}
        ref={formRef}
        onSubmit={handleSubmit}
        noValidate
        className="space-y-5"
        data-testid="quick-capital-form"
      >
        {lastSaved && (
          <p
            role="status"
            data-testid="quick-capital-last-saved"
            className="flex items-start gap-2 text-xs text-emerald-800 dark:text-emerald-300"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Saved: {lastSaved}</span>
          </p>
        )}

        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="quick-capital-member" className={labelClass}>
              Member
            </label>
            {onRequestEnrollMember && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequestEnrollMember();
                }}
                className="inline-flex items-center gap-1 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                Enroll new member
              </button>
            )}
          </div>
          <select
            id="quick-capital-member"
            ref={memberSelectRef}
            value={member?.id ?? ''}
            onChange={(e) => chooseMember(e.target.value)}
            aria-invalid={showProblems && Boolean(memberProblem)}
            data-testid="quick-capital-member-select"
            className={cn(fieldClass, borderClass(showProblems && Boolean(memberProblem)))}
          >
            <option value="">Select a member</option>
            {memberOptions.map((m) => (
              <option key={m.id} value={m.id}>
                {m.fullName} (@{m.username})
              </option>
            ))}
          </select>
          {member ? (
            <p
              data-testid="quick-capital-member-shares"
              className="text-xs text-zinc-600 dark:text-zinc-400"
            >
              Has {formatShares(paidSharesOf(member))} paid
              {hasCommitted ? ` and ${formatShares(committed.totalShares)} committed` : ''}.
            </p>
          ) : (
            showProblems && <FieldError>{memberProblem}</FieldError>
          )}
        </div>

        <fieldset>
          <legend className="mb-1 text-xs font-medium text-zinc-700 dark:text-zinc-300">
            What is the member doing?
          </legend>
          <div
            className={cn(
              'rounded-lg border divide-y divide-zinc-200 dark:divide-zinc-700 overflow-hidden',
              borderClass(showProblems && Boolean(kindProblem))
            )}
          >
            {kindOptions.map((option) => (
              <label
                key={option.value}
                className={cn(
                  'relative flex items-start gap-3 px-3.5 py-2.5 cursor-pointer transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset has-[:focus-visible]:ring-emerald-500',
                  kind === option.value
                    ? 'bg-emerald-50 dark:bg-emerald-950/40'
                    : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/60'
                )}
              >
                <input
                  id={`quick-capital-kind-${option.value}`}
                  type="radio"
                  name="quick-capital-kind"
                  value={option.value}
                  checked={kind === option.value}
                  onChange={() => chooseKind(option.value)}
                  data-testid={option.testId}
                  className="mt-0.5 w-4 h-4 shrink-0 accent-emerald-600 dark:[color-scheme:dark] focus:outline-none"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    {option.label}
                  </span>
                  <span className="block text-xs text-zinc-600 dark:text-zinc-400">
                    {option.detail}
                  </span>
                </span>
              </label>
            ))}
          </div>
          {showProblems && <FieldError>{kindProblem}</FieldError>}
        </fieldset>

        <div className="space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="quick-capital-shares" className={labelClass}>
                Shares
              </label>
              <div
                className={cn(
                  'flex h-11 rounded-lg border bg-white dark:bg-zinc-800 overflow-hidden focus-within:ring-2 focus-within:ring-emerald-500/20 focus-within:border-emerald-500',
                  borderClass(!isQuantityOk && quantity.source === 'shares')
                )}
              >
                <StepButton
                  label="Remove one share"
                  testId="quick-capital-decrement"
                  disabled={shares <= 1}
                  onClick={() => setShares(shares - 1)}
                >
                  <Minus className="w-4 h-4" aria-hidden="true" />
                </StepButton>
                <input
                  id="quick-capital-shares"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0.01"
                  max={maxShares}
                  value={quantity.source === 'shares' ? quantity.text : shares || ''}
                  onChange={(e) => setQuantity({ source: 'shares', text: e.target.value })}
                  aria-invalid={!isQuantityOk && quantity.source === 'shares'}
                  data-testid="quick-capital-shares-input"
                  className="w-full min-w-0 text-center text-sm font-semibold tabular-nums bg-transparent text-zinc-900 dark:text-zinc-100 focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                <StepButton
                  label="Add one share"
                  testId="quick-capital-increment"
                  disabled={shares + 1 > maxShares}
                  onClick={() => setShares(shares + 1)}
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                </StepButton>
              </div>
            </div>
            <div className="space-y-1">
              <label htmlFor="quick-capital-amount" className={labelClass}>
                {kind === 'committed' ? 'Share value' : kind === 'settle' ? 'Amount to pay now' : 'Amount paid'} ({currency})
              </label>
              <input
                id="quick-capital-amount"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={
                  quantity.source === 'amount'
                    ? quantity.text
                    : capital > 0
                      ? capital.toLocaleString('en-US', { maximumFractionDigits: 2 })
                      : ''
                }
                onChange={(e) => setQuantity({ source: 'amount', text: e.target.value })}
                aria-invalid={!isQuantityOk && quantity.source === 'amount'}
                data-testid="quick-capital-amount-input"
                className={cn(
                  fieldClass,
                  'text-right font-semibold tabular-nums',
                  borderClass(!isQuantityOk && quantity.source === 'amount')
                )}
              />
            </div>
          </div>

          {quantityProblem ? (
            <div data-testid="quick-capital-quantity-error">
              <FieldError>{quantityProblem}</FieldError>
              {fromAmount && !fromAmount.isExact && shares <= maxShares && (
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {fromAmount.nearest.map((amount) => (
                    <button
                      key={amount}
                      type="button"
                      onClick={() => setQuantity({ source: 'amount', text: String(amount) })}
                      className={presetClass(false)}
                    >
                      {money(amount)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {kind === 'settle' && (
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">You can pay any amount. Interest will be charged only on what is left.</p>
              )}
              <div className="flex flex-wrap gap-2" role="group" aria-label={kind === 'settle' ? 'Common amounts' : 'Common share counts'}>
                {kind === 'settle'
                  ? [1000, 2000, 5000].filter((a) => a < committed.capital).map((amount) => (
                      <button
                        key={amount}
                        type="button"
                        aria-pressed={isSameMoney(capital, amount)}
                        onClick={() => setQuantity({ source: 'amount', text: String(amount) })}
                        className={presetClass(isSameMoney(capital, amount))}
                      >
                        {money(amount)}
                      </button>
                    ))
                  : presets.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        aria-label={formatShares(preset)}
                        aria-pressed={shares === preset}
                        onClick={() => setShares(preset)}
                        className={presetClass(shares === preset)}
                      >
                        {preset}
                      </button>
                    ))}
                {kind === 'settle' && (
                  <button
                    type="button"
                    aria-pressed={shares === committed.totalShares}
                    onClick={() => setShares(committed.totalShares)}
                    data-testid="quick-capital-settle-all"
                    className={presetClass(shares === committed.totalShares)}
                  >
                    Full balance
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {kind === 'committed' && (
          <SegmentedChoice
            label={`First month's interest (${money(firstInterest)})`}
            name="quick-capital-interest"
            value={interestPaid}
            onChange={setInterestPaid}
            options={[
              { value: 'later', label: 'Not paid yet', testId: 'quick-capital-commit-pending' },
              { value: 'now', label: 'Paid', testId: 'quick-capital-commit-paid-now' },
            ]}
          />
        )}

        {paidNow && (
          <SegmentedChoice
            label="Paid by"
            name="quick-capital-method"
            value={method}
            onChange={setMethod}
            options={PAYMENT_METHODS.map((m) => ({
              value: m.value,
              label: m.label,
              testId: `quick-capital-method-${m.value}`,
            }))}
          />
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <PaymentDateField
            id="quick-capital-date"
            label={paidNow ? 'Date paid' : 'Date committed'}
            value={date}
            onChange={setDate}
            error={dateProblem}
            testId="quick-capital-date-input"
          />
          {paidNow && (
            <div className="space-y-1">
              <label htmlFor="quick-capital-ref" className={labelClass}>
                Receipt or ref. no.{' '}
                <span className="font-normal text-zinc-600 dark:text-zinc-400">(optional)</span>
              </label>
              <input
                id="quick-capital-ref"
                type="text"
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
                data-testid="quick-capital-ref-input"
                className={cn(fieldClass, borderClass(false))}
              />
            </div>
          )}
        </div>

        {isReady && member && kind && (
          <EntrySummary
            member={member}
            kind={kind}
            shares={shares}
            capital={capital}
            paidShares={paidSharesOf(member)}
            committed={committed}
            monthlyRate={monthlyRate}
            firstInterest={firstInterest}
            paidNow={paidNow}
            date={date}
            owedInterest={
              kind === 'settle'
                ? calculateShareInterest({ member, fundEntries, monthlyRate, shareValue }).owed
                : 0
            }
            money={money}
          />
        )}

        {isWarned && (
          <div
            role="alert"
            data-testid="quick-capital-duplicate-warning"
            ref={scrollIntoSight}
            className="flex items-start gap-2 p-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{duplicateWarning}</span>
          </div>
        )}
        {saveError && (
          <div
            role="alert"
            ref={scrollIntoSight}
            className="flex items-start gap-2 p-3 rounded-lg border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300"
          >
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{saveError}</span>
          </div>
        )}
      </form>
    </Modal>
  );
};

const presetClass = (selected: boolean) =>
  cn(
    'min-w-[44px] h-9 px-3 rounded-lg border text-sm tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500',
    selected
      ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 font-semibold text-emerald-900 dark:text-emerald-200'
      : 'border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-700'
  );

const FieldError: React.FC<{ children: React.ReactNode }> = ({ children }) =>
  children ? (
    <p role="alert" className="mt-1 text-xs text-rose-700 dark:text-rose-400">
      {children}
    </p>
  ) : null;

const StepButton: React.FC<{
  label: string;
  testId: string;
  disabled: boolean;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ label, testId, disabled, onClick, children }) => (
  <button
    type="button"
    aria-label={label}
    data-testid={testId}
    disabled={disabled}
    onClick={onClick}
    className="w-11 shrink-0 flex items-center justify-center text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-700 disabled:opacity-40 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500"
  >
    {children}
  </button>
);

interface EntrySummaryProps {
  member: UserProfile;
  kind: EntryKind;
  shares: number;
  capital: number;
  paidShares: number;
  committed: SharePrice;
  monthlyRate: number;
  firstInterest: number;
  paidNow: boolean;
  date: string;
  owedInterest: number;
  money: (amount: number) => string;
}

/** Says exactly what saving will change, before it is saved. */
const EntrySummary: React.FC<EntrySummaryProps> = ({
  member,
  kind,
  shares,
  capital,
  paidShares,
  committed,
  monthlyRate,
  firstInterest,
  paidNow,
  date,
  owedInterest,
  money,
}) => {
  const change = (before: number, after: number) => `${roundShares(before)} → ${roundShares(after)}`;
  const rows: Array<{ label: string; value: string; testId?: string; strong?: boolean }> = [];
  let note: string | null = null;

  if (kind === 'committed') {
    rows.push({
      label: paidNow ? 'Interest added to cash on hand' : 'Interest to pay first',
      value: `${paidNow ? '+' : ''}${money(firstInterest)}`,
      testId: 'quick-capital-advance-interest',
      strong: true,
    });
    rows.push({ label: 'Share value still to pay', value: money(capital) });
    if (paidNow) {
      const preview = previewCommitment({ member, shares, capital, monthlyRate, date });
      rows.push({
        label: 'Committed shares',
        value: change(committed.totalShares, committed.totalShares + shares),
      });
      if (preview.nextDueDate) {
        rows.push({
          label: 'Next interest on these shares',
          value: `${money(preview.nextDueAmount)} on ${formatDate(preview.nextDueDate)}`,
        });
      }
      if (preview.owed > 0) {
        note = `With this date, ${money(preview.owed)} more interest on these shares is already due.`;
      }
    } else {
      note = 'The shares stay pending until the first interest is paid and you approve it.';
    }
  } else {
    rows.push({
      label: 'Added to cash on hand',
      value: `+${money(capital)}`,
      testId: 'quick-capital-cash-total',
      strong: true,
    });
    rows.push({ label: 'Paid shares', value: change(paidShares, paidShares + shares) });
    if (kind === 'settle') {
      const remaining = roundShares(committed.totalShares - shares);
      rows.push({ label: 'Committed shares', value: change(committed.totalShares, remaining) });
      rows.push({
        label: 'Monthly interest after this',
        value:
          remaining > 0
            ? money(percentOf(roundMoney(committed.capital - capital), monthlyRate))
            : 'None',
      });
      const partialNote = remaining > 0 ? 'You can pay the rest later. Interest will be charged only on what is left.' : null;
      if (owedInterest > 0) {
        note = `Unpaid interest of ${money(owedInterest)} is not included. Record it separately.${partialNote ? ' ' + partialNote : ''}`;
      } else {
        note = partialNote;
      }
    }
  }

  return (
    <section
      aria-label="What will be recorded"
      data-testid="quick-capital-summary"
      className="rounded-lg bg-zinc-100 dark:bg-zinc-800/70 px-3.5 py-3 text-sm"
    >
      <h3 className="font-semibold text-zinc-900 dark:text-zinc-100">{member.fullName}</h3>
      <dl className="mt-1.5 space-y-1">
        {rows.map((row) => (
          <div key={row.label} className="flex items-baseline justify-between gap-3">
            <dt className="text-zinc-700 dark:text-zinc-300">{row.label}</dt>
            <dd
              data-testid={row.testId}
              className={cn(
                'text-right tabular-nums text-zinc-900 dark:text-zinc-100',
                row.strong && 'font-semibold whitespace-nowrap'
              )}
            >
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
      {note && <p className="mt-2 text-xs text-zinc-700 dark:text-zinc-300">{note}</p>}
    </section>
  );
};
