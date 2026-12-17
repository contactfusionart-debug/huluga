import React, { useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { PaymentDateField } from '../common/PaymentDateField';
import { SegmentedChoice } from '../common/SegmentedChoice';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import {
  SHARE_LEDGER_CATEGORY,
  calculateShareInterest,
  describeWithNote,
} from '../../services/shareInterestEngine';
import type { UserProfile } from '../../types';
import {
  DEFAULT_SHARE_VALUE,
  formatCurrency,
  formatDate,
  formatPercent,
  formatShares,
  toISODateString,
} from '../../utils/formatters';
import { percentOf, roundMoney } from '../../utils/money';
import {
  PAYMENT_METHODS,
  findSimilarPayment,
  getFirstCommitmentDate,
  parseAmountInput,
  paymentMethodNote,
  validatePaymentDate,
  type PaymentMethod,
} from '../../utils/shareEntry';
import { cn } from '../../utils/cn';

export interface RecordShareInterestModalProps {
  /** Member paying the monthly interest. The dialog is closed while null. */
  member: UserProfile | null;
  onClose: () => void;
}

/** Monthly interest on committed shares: enter, check, then record. */
export const RecordShareInterestModal: React.FC<RecordShareInterestModalProps> = ({
  member,
  onClose,
}) => (member ? <InterestForm key={member.id} member={member} onClose={onClose} /> : null);

const InterestForm: React.FC<{ member: UserProfile; onClose: () => void }> = ({
  member,
  onClose,
}) => {
  const { fundEntries, settings, addFundEntry } = useData();
  const { currentUser } = useAuth();
  const { showToast } = useToast();

  const currency = settings.currencySymbol || '₱';
  const shareValue = settings.shareValue || DEFAULT_SHARE_VALUE;
  const monthlyRate = settings.defaultMonthlyInterestRate ?? 10.0;
  const money = (value: number) => formatCurrency(value, currency);

  const interest = calculateShareInterest({ member, fundEntries, monthlyRate, shareValue });
  const activeShares = member.committedShares || 0;
  const activeCapital = member.committedCapital || activeShares * shareValue;
  const monthly = interest.monthlyInterest || percentOf(activeCapital, monthlyRate);

  const [amountText, setAmountText] = useState(() =>
    (interest.owed > 0 ? interest.owed : monthly).toLocaleString('en-US', {
      maximumFractionDigits: 2,
    })
  );
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [referenceNo, setReferenceNo] = useState('');
  const [date, setDate] = useState(() => toISODateString(new Date()));
  const [isReviewing, setIsReviewing] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);

  const parsed = parseAmountInput(amountText);
  const amount = parsed > 0 ? roundMoney(parsed) : 0;
  const amountProblem = amount > 0 ? null : 'Enter an amount greater than 0.';
  const firstCommitted = getFirstCommitmentDate(member, fundEntries);
  const dateProblem =
    validatePaymentDate(date) ??
    (firstCommitted && date < firstCommitted
      ? `These shares were committed on ${formatDate(firstCommitted)}. Interest cannot be paid earlier than that.`
      : null);

  const effect =
    amount <= 0
      ? null
      : amount < interest.owed
        ? `${money(roundMoney(interest.owed - amount))} will still be owed.`
        : amount > interest.owed
          ? `${money(roundMoney(amount - interest.owed))} will count toward the next month.`
          : 'Interest will be up to date.';

  const similar =
    isReviewing && amount > 0
      ? findSimilarPayment({
          fundEntries,
          member,
          kind: 'monthly_interest',
          amount,
          date,
          referenceNo,
        })
      : null;

  const handleConfirm = async () => {
    if (savingRef.current || amountProblem || dateProblem) return;
    savingRef.current = true;
    setIsSaving(true);
    setSaveError(null);
    try {
      await addFundEntry({
        type: 'deposit',
        category: SHARE_LEDGER_CATEGORY.monthlyInterest,
        amount,
        direction: 'inflow',
        memberId: member.id,
        memberName: member.fullName,
        recordedBy: currentUser?.fullName || currentUser?.username || 'Treasurer',
        referenceNo: referenceNo.trim() || undefined,
        description: describeWithNote(
          `Monthly share interest (${formatShares(activeShares)} committed @ ${formatPercent(monthlyRate)})`,
          paymentMethodNote(method)
        ),
        date,
      });
      showToast(`${money(amount)} share interest recorded for ${member.fullName}.`, 'success');
      onClose();
    } catch (err: any) {
      setSaveError(err?.message || 'Nothing was saved. Check your connection and try again.');
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  const reviewRows: Array<[string, string]> = [
    ['Amount received', money(amount)],
    ['Date paid', formatDate(date)],
    ['Paid by', PAYMENT_METHODS.find((m) => m.value === method)?.label ?? ''],
    ...(referenceNo.trim() ? [['Receipt or ref. no.', referenceNo.trim()] as [string, string]] : []),
  ];

  return (
    <Modal
      isOpen
      onClose={() => !isSaving && onClose()}
      title={isReviewing ? 'Check Before Recording' : 'Record Monthly Share Interest'}
      description={`${member.fullName} · ${formatShares(activeShares)} committed (${money(activeCapital)})`}
      size="sm"
      footer={
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 w-full">
        {isReviewing ? (
          <>
            <Button
              variant="outline"
              size="md"
              className="w-full sm:w-auto min-h-[44px]"
              disabled={isSaving}
              onClick={() => setIsReviewing(false)}
              data-testid="committed-interest-back-btn"
            >
              Go Back
            </Button>
            <Button
              variant="primary"
              size="md"
              className="w-full sm:w-auto min-h-[44px]"
              isLoading={isSaving}
              onClick={handleConfirm}
              data-testid="committed-interest-confirm-btn"
            >
              {similar ? 'Record Anyway' : `Record ${money(amount)}`}
            </Button>
          </>
        ) : (
          <>
            <Button variant="outline" size="md" className="w-full sm:w-auto min-h-[44px]" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              className="w-full sm:w-auto min-h-[44px]"
              disabled={Boolean(amountProblem || dateProblem)}
              onClick={() => setIsReviewing(true)}
              data-testid="committed-interest-review-btn"
            >
              Review
            </Button>
          </>
        )}
        </div>
      }
    >
      <div className="space-y-4" data-testid="committed-record-interest-modal">
        {isReviewing ? (
          <>
            <dl className="space-y-1.5">
              {reviewRows.map(([label, value]) => (
                <div key={label} className="flex items-baseline justify-between gap-3">
                  <dt>{label}</dt>
                  <dd className="text-right font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="text-xs">{effect}</p>
            {similar && (
              <div
                role="alert"
                data-testid="committed-interest-duplicate-warning"
                className="flex items-start gap-2 p-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {money(similar.amount)} from {similar.memberName || 'another entry'} on{' '}
                  {formatDate(similar.date)}
                  {similar.referenceNo ? ` (ref. ${similar.referenceNo})` : ''} is already recorded.
                  Continue only if this is a separate payment.
                </span>
              </div>
            )}
            {saveError && (
              <p role="alert" className="text-xs text-rose-700 dark:text-rose-400">
                {saveError}
              </p>
            )}
          </>
        ) : (
          <>
            <p className="text-sm" data-testid="committed-interest-owed">
              {interest.owed > 0 ? (
                <>
                  Owes{' '}
                  <strong className="tabular-nums text-zinc-900 dark:text-zinc-100">
                    {money(interest.owed)}
                  </strong>
                  {interest.oldestUnpaidDate && ` since ${formatDate(interest.oldestUnpaidDate)}`}.
                  One month is {money(monthly)}.
                </>
              ) : interest.nextDueDate ? (
                `Up to date. Next is ${money(interest.nextDueAmount)} on ${formatDate(interest.nextDueDate)}.`
              ) : (
                `Up to date. One month is ${money(monthly)}.`
              )}
            </p>

            <div className="space-y-1">
              <label
                htmlFor="committed-interest-amount"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Amount received ({currency})
              </label>
              <input
                id="committed-interest-amount"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={amountText}
                onChange={(e) => setAmountText(e.target.value)}
                aria-invalid={Boolean(amountProblem)}
                aria-describedby="committed-interest-effect"
                data-testid="committed-interest-amount-input"
                className={cn(
                  'w-full h-11 px-3 text-sm font-semibold tabular-nums rounded-lg border bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500',
                  amountProblem ? 'border-rose-500' : 'border-zinc-300 dark:border-zinc-700'
                )}
              />
              <p
                id="committed-interest-effect"
                className={cn('text-xs', amountProblem && 'text-rose-700 dark:text-rose-400')}
              >
                {amountProblem ?? effect}
              </p>
            </div>

            <SegmentedChoice
              label="Paid by"
              name="committed-interest-method"
              value={method}
              onChange={setMethod}
              options={PAYMENT_METHODS.map((m) => ({ value: m.value, label: m.label }))}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <PaymentDateField
                id="committed-interest-date"
                label="Date paid"
                value={date}
                onChange={setDate}
                error={dateProblem}
              />
              <div className="space-y-1">
                <label
                  htmlFor="committed-interest-ref"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                >
                  Receipt or ref. no. <span className="font-normal">(optional)</span>
                </label>
                <input
                  id="committed-interest-ref"
                  type="text"
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  data-testid="committed-interest-ref-input"
                  className="w-full h-11 px-3 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};
