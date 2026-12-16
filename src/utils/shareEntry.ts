import type { FundEntry, ShareRequest, UserProfile } from '../types';
import {
  SHARE_LEDGER_CATEGORY,
  calculateShareInterest,
  entryBelongsToMember,
  isAdvanceInterestEntry,
  type ShareInterestAccount,
} from '../services/shareInterestEngine';
import { toDateKey } from './dividendCycle';
import { formatDate, toISODateString } from './formatters';
import { isSameMoney, percentOf, roundMoney } from './money';

/** Rules for typing in share capital, shared by every form that records it. */

export const MAX_SHARES_PER_ENTRY = 500;

/** Saved on commitments whose first interest is still unpaid. */
export const PENDING_INTEREST_NOTE = 'Pending advance interest payment (to be paid later)';

/** Drops the automatic "still pending" note once the interest has actually been paid. */
export function noteAfterPayment(note?: string): string | undefined {
  const clean = note?.trim();
  return clean && clean !== PENDING_INTEREST_NOTE ? clean : undefined;
}

const roundShares = (shares: number) => Math.round(shares * 100) / 100;

/** Money is dated the day it changed hands, so a date may be past but never ahead. */
export function validatePaymentDate(
  date: string,
  today: string = toISODateString(new Date())
): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Choose the date.';
  const [year, month, day] = date.split('-').map(Number);
  const parsed = new Date(year, month - 1, day);
  if (year < 2000 || parsed.getMonth() !== month - 1 || parsed.getDate() !== day) {
    return 'Choose a valid date.';
  }
  if (date > today) return 'The date cannot be in the future.';
  return null;
}

/** What a number of shares costs. `capital` is the price of `totalShares` together. */
export interface SharePrice {
  totalShares: number;
  capital: number;
}

export function amountForShares(shares: number, price: SharePrice): number {
  if (shares <= 0 || price.totalShares <= 0) return 0;
  if (shares === price.totalShares) return roundMoney(price.capital);
  return roundMoney(price.capital * (shares / price.totalShares));
}

export interface SharesForAmount {
  shares: number;
  /** False when the amount does not match a share count to two decimals. */
  isExact: boolean;
  /** Closest amounts that do match, lowest first. Empty when the amount is exact. */
  nearest: number[];
}

export function sharesForAmount(amount: number, price: SharePrice): SharesForAmount {
  if (!Number.isFinite(amount) || amount <= 0 || price.capital <= 0 || price.totalShares <= 0) {
    return { shares: 0, isExact: false, nearest: [] };
  }
  const raw = (amount * price.totalShares) / price.capital;
  const shares = roundShares(raw);
  if (shares > 0 && isSameMoney(amountForShares(shares, price), amount)) {
    return { shares, isExact: true, nearest: [] };
  }
  const below = Math.floor(raw * 100 + 1e-9) / 100;
  const nearest = [below, roundShares(below + 0.01)]
    .filter((s) => s > 0)
    .map((s) => amountForShares(s, price));
  return { shares, isExact: false, nearest };
}

type InterestMember = Pick<
  UserProfile,
  'id' | 'fullName' | 'joinedDate' | 'committedShares' | 'committedCapital'
>;

/** Day the member's first commitment started; payments of committed capital cannot be earlier. */
export function getFirstCommitmentDate(
  member: InterestMember,
  fundEntries: FundEntry[]
): string | null {
  const dates = fundEntries
    .filter((e) => isAdvanceInterestEntry(e) && entryBelongsToMember(e, member))
    .map((e) => toDateKey(e.date))
    .sort();
  return dates[0] ?? (member.joinedDate ? toDateKey(member.joinedDate) : null);
}

/**
 * Committed capital can only be paid after it was committed. Monthly interest ignores a
 * payment dated before its commitment, so such a date would keep charging paid shares.
 */
export function getSettlementDateError({
  member,
  fundEntries,
  shares,
  date,
  shareValue,
  today = toISODateString(new Date()),
}: {
  member: InterestMember;
  fundEntries: FundEntry[];
  shares: number;
  date: string;
  shareValue?: number;
  today?: string;
}): string | null {
  const dateError = validatePaymentDate(date, today);
  if (dateError) return dateError;

  const first = getFirstCommitmentDate(member, fundEntries);
  if (first && date < first) {
    return `These shares were committed on ${formatDate(first)}. The payment cannot be earlier than that.`;
  }
  const heldOn = (asOf: string) =>
    calculateShareInterest({ member, fundEntries, monthlyRate: 0, shareValue, asOf }).activeShares;
  const held = heldOn(date);
  if (held < shares && heldOn(today) >= shares) {
    return `Only ${held} of these shares were already committed on ${formatDate(date)}. Choose a later date or fewer shares.`;
  }
  return null;
}

/** Interest position of a new commitment whose first month was paid on `date`. */
export function previewCommitment({
  member,
  shares,
  capital,
  monthlyRate,
  date,
  today = toISODateString(new Date()),
}: {
  member: InterestMember;
  shares: number;
  capital: number;
  monthlyRate: number;
  date: string;
  today?: string;
}): ShareInterestAccount {
  const advance: FundEntry = {
    id: 'preview',
    type: 'deposit',
    category: SHARE_LEDGER_CATEGORY.advanceInterest,
    amount: percentOf(capital, monthlyRate),
    sharesCount: shares,
    direction: 'inflow',
    memberId: member.id,
    memberName: member.fullName,
    recordedBy: '',
    description: `(${shares} shares @ ${monthlyRate}%)`,
    date,
  };
  return calculateShareInterest({ member, fundEntries: [advance], monthlyRate, asOf: today });
}

const DUPLICATE_WINDOW_DAYS = 3;

function daysApart(a: string, b: string): number {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;
}

/**
 * Finds a saved payment that looks like the one being typed: the same member, kind and
 * amount within a few days, or the same receipt number on any payment.
 */
export function findSimilarPayment({
  fundEntries,
  member,
  kind,
  amount,
  date,
  referenceNo,
}: {
  fundEntries: FundEntry[];
  member: Pick<UserProfile, 'id' | 'fullName'>;
  kind: 'capital' | 'advance_interest' | 'monthly_interest';
  amount: number;
  date: string;
  referenceNo?: string;
}): FundEntry | null {
  const reference = referenceNo?.trim().toLowerCase();
  const active = fundEntries.filter((e) => !e.voided && e.direction === 'inflow');

  // Short references such as "Cash" are labels, not receipt numbers.
  if (reference && /\d/.test(reference)) {
    const sameReference = active.find((e) => e.referenceNo?.trim().toLowerCase() === reference);
    if (sameReference) return sameReference;
  }

  return (
    active.find((e) => {
      const sameKind =
        kind === 'capital'
          ? e.type === 'contribution'
          : kind === 'advance_interest'
            ? isAdvanceInterestEntry(e)
            : e.category === SHARE_LEDGER_CATEGORY.monthlyInterest;
      return (
        sameKind &&
        entryBelongsToMember(e, member) &&
        isSameMoney(e.amount, amount) &&
        daysApart(toDateKey(e.date), date) <= DUPLICATE_WINDOW_DAYS
      );
    }) ?? null
  );
}

/** A commitment of the same size that is still waiting for its first interest payment. */
export function findPendingCommitment(
  requests: ShareRequest[],
  memberId: string,
  shares: number
): ShareRequest | null {
  return (
    requests.find(
      (r) =>
        r.memberId === memberId &&
        r.status === 'pending' &&
        !r.voided &&
        r.requestType === 'committed' &&
        r.sharesCount === shares
    ) ?? null
  );
}

export type PaymentMethod = 'cash' | 'gcash';

export const PAYMENT_METHODS: Array<{ value: PaymentMethod; label: string; note: string }> = [
  { value: 'cash', label: 'Cash', note: 'Cash On Hand' },
  { value: 'gcash', label: 'GCash / E-Wallet', note: 'GCash / E-Wallet' },
];

/** How the payment is named in the ledger description. */
export function paymentMethodNote(method: PaymentMethod): string {
  return PAYMENT_METHODS.find((m) => m.value === method)?.note ?? '';
}

/** Reads a typed peso amount ("10,000.50"). NaN when it is not a plain amount. */
export function parseAmountInput(text: string): number {
  const clean = text.replace(/[,\s₱]/g, '');
  return /^(\d+\.?\d{0,2}|\.\d{1,2})$/.test(clean) ? Number(clean) : NaN;
}
