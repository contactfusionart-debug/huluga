import type { FundEntry, UserProfile } from '../types';
import { DEFAULT_SHARE_VALUE, calculateShares } from '../utils/formatters';
import { percentOf, roundMoney, sumMoney } from '../utils/money';
import { toDateKey } from '../utils/dividendCycle';

/** `category` values written on ledger rows so reports never depend on the wording. */
export const SHARE_LEDGER_CATEGORY = {
  advanceInterest: 'share_interest_advance',
  monthlyInterest: 'share_interest_monthly',
  settlement: 'share_settlement',
  dividendPayout: 'dividend_payout',
} as const;

// Only used for older rows that were saved without a category.
const SHARE_INTEREST_RE = /(committed|share interest|advance interest)/i;
const ADVANCE_INTEREST_RE = /advance interest/i;
const SETTLEMENT_RE = /committed share.*settl/i;

type LedgerRow = Pick<FundEntry, 'type' | 'direction' | 'category' | 'description' | 'voided'>;

/** Interest paid on committed shares (the advance month or any later month). */
export function isShareInterestEntry(e: LedgerRow): boolean {
  if (e.voided || e.type !== 'deposit' || e.direction !== 'inflow') return false;
  if (e.category) {
    return (
      e.category === SHARE_LEDGER_CATEGORY.advanceInterest ||
      e.category === SHARE_LEDGER_CATEGORY.monthlyInterest
    );
  }
  return SHARE_INTEREST_RE.test(e.description || '');
}

/** The first month's interest, paid when the shares are committed. */
export function isAdvanceInterestEntry(e: LedgerRow): boolean {
  if (!isShareInterestEntry(e)) return false;
  if (e.category) return e.category === SHARE_LEDGER_CATEGORY.advanceInterest;
  return ADVANCE_INTEREST_RE.test(e.description || '');
}

/** Committed capital that was paid and became paid-up share capital. */
export function isShareSettlementEntry(e: LedgerRow): boolean {
  if (e.voided || e.type !== 'contribution' || e.direction !== 'inflow') return false;
  if (e.category) return e.category === SHARE_LEDGER_CATEGORY.settlement;
  return SETTLEMENT_RE.test(e.description || '');
}

/** Keeps the standard wording and adds the treasurer's note after it. */
export function describeWithNote(standard: string, note?: string): string {
  const clean = note?.trim();
  return clean ? `${standard} - ${clean}` : standard;
}

export function entryBelongsToMember(
  entry: Pick<FundEntry, 'memberId' | 'memberName'>,
  member: { id: string; fullName?: string }
): boolean {
  if (entry.memberId && entry.memberId === member.id) return true;
  return Boolean(
    entry.memberName &&
      member.fullName &&
      entry.memberName.trim().toLowerCase() === member.fullName.trim().toLowerCase()
  );
}

/** Same day N months later, clamped to the month's last day (Jan 31 -> Feb 28). */
export function addMonthsToDate(dateKey: string, months: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const index = year * 12 + (month - 1) + months;
  const targetYear = Math.floor(index / 12);
  const targetMonth = index - targetYear * 12;
  const lastDay = new Date(targetYear, targetMonth + 1, 0).getDate();
  return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(
    Math.min(day, lastDay)
  ).padStart(2, '0')}`;
}

export type ShareInterestStatus = 'none' | 'paid' | 'due' | 'overdue';

export interface ShareInterestCharge {
  dueDate: string;
  amount: number;
  paid: number;
  unpaid: number;
}

export interface ShareInterestAccount {
  /** Committed shares still unpaid on the as-of date. */
  activeShares: number;
  activeCapital: number;
  /** Interest charged per month on the remaining committed capital. */
  monthlyInterest: number;
  /** All share interest received up to the as-of date. */
  totalPaid: number;
  /** Unpaid interest due on or before the as-of date. */
  owed: number;
  /** Unpaid interest whose due date has already passed. */
  overdue: number;
  /** Number of monthly due dates that have passed without full payment. */
  monthsBehind: number;
  oldestUnpaidDate: string | null;
  /** Next future month still to be paid (months paid ahead are skipped). */
  nextDueDate: string | null;
  nextDueAmount: number;
  status: ShareInterestStatus;
  /** True while no due date has been missed. */
  isUpToDate: boolean;
  charges: ShareInterestCharge[];
  /** True when no advance payment was found and the joined date was used instead. */
  usesJoinedDate: boolean;
  /**
   * Dividend points earned by the committed shares in the given months. Each share can
   * earn one point a month: full when that month's interest was paid on time, half when
   * it was paid late, none while it is unpaid. `lost` is what was missed.
   * With `final` set, a month still unpaid earns nothing even inside the grace period.
   */
  pointsFor: (
    months: Array<{ start: string; end: string }>,
    final?: boolean
  ) => { earned: number; lost: number };
}

/** Days after the due date that still count as paid on time. */
export const SHARE_INTEREST_GRACE_DAYS = 7;
/** Points earned for a month whose interest was paid after the grace period. */
export const LATE_INTEREST_POINTS = 0.5;

function addDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

interface ShareLot {
  startDate: string;
  /** Month number of the first charge: 1 when an advance covered month one, else 0. */
  firstChargeMonth: number;
  shares: number;
  capital: number;
  monthlyInterest: number;
}

const MAX_MONTHS = 1200;

function parseRate(description: string | undefined): number | null {
  const match = (description || '').match(/@\s*([\d.]+)\s*%/);
  const rate = match ? Number(match[1]) : NaN;
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}

function parseShares(description: string | undefined): number | null {
  const match = (description || '').match(/\(\s*([\d.]+)\s+(?:committed\s+)?shares?\b/i);
  const shares = match ? Number(match[1]) : NaN;
  return Number.isFinite(shares) && shares > 0 ? shares : null;
}

export interface ShareInterestInput {
  member: Pick<UserProfile, 'id' | 'fullName' | 'joinedDate' | 'committedShares' | 'committedCapital'>;
  fundEntries: FundEntry[];
  /** Monthly rate in percent, used when a row does not state its own. */
  monthlyRate: number;
  shareValue?: number;
  asOf?: Date | string;
}

/**
 * Works out a member's monthly interest on committed shares from the ledger alone, so a
 * member and the treasurer always see the same figures.
 *
 * Each advance payment starts a commitment and covers its first month. From the same day
 * of the next month on, the monthly interest falls due on whatever capital is still
 * unpaid. Capital payments reduce the oldest commitment first and interest payments
 * clear the oldest month first.
 */
export function calculateShareInterest({
  member,
  fundEntries,
  monthlyRate,
  shareValue = DEFAULT_SHARE_VALUE,
  asOf = new Date(),
}: ShareInterestInput): ShareInterestAccount {
  const asOfKey = toDateKey(asOf);
  const rows = fundEntries
    .filter((e) => toDateKey(e.date) <= asOfKey && entryBelongsToMember(e, member))
    .sort((a, b) => toDateKey(a.date).localeCompare(toDateKey(b.date)));

  const interestRows = rows.filter(isShareInterestEntry);
  const advanceRows = interestRows.filter(isAdvanceInterestEntry);
  const settlements = rows.filter(isShareSettlementEntry).map((e) => ({
    date: toDateKey(e.date),
    capital: e.amount || 0,
    shares: e.sharesCount ?? calculateShares(e.amount || 0, shareValue),
  }));

  const lots: ShareLot[] = advanceRows.map((e) => {
    const rate = parseRate(e.description) ?? monthlyRate;
    const capital = rate > 0 ? roundMoney((e.amount * 100) / rate) : 0;
    return {
      startDate: toDateKey(e.date),
      firstChargeMonth: 1,
      shares: e.sharesCount ?? parseShares(e.description) ?? calculateShares(capital, shareValue),
      capital,
      monthlyInterest: e.amount,
    };
  });

  // Committed shares with no advance on record: interest runs from the joined date.
  const profileShares = member.committedShares || 0;
  const joined = member.joinedDate ? toDateKey(member.joinedDate) : '';
  const hasAdvance = fundEntries.some(
    (e) => isAdvanceInterestEntry(e) && entryBelongsToMember(e, member)
  );
  const usesJoinedDate = !hasAdvance && profileShares > 0 && joined !== '' && joined <= asOfKey;
  if (usesJoinedDate) {
    const capital = roundMoney(
      (member.committedCapital || profileShares * shareValue) +
        sumMoney(settlements.map((s) => s.capital))
    );
    lots.push({
      startDate: joined,
      firstChargeMonth: 0,
      shares: profileShares + settlements.reduce((sum, s) => sum + s.shares, 0),
      capital,
      monthlyInterest: percentOf(capital, monthlyRate),
    });
  }

  /** Capital and shares left per commitment once payments up to `dateKey` are applied. */
  const remainingOn = (dateKey: string) => {
    const left = lots.map((lot) => ({ capital: lot.capital, shares: lot.shares }));
    for (const payment of settlements) {
      if (payment.date > dateKey) continue;
      let capital = payment.capital;
      let shares = payment.shares;
      lots.forEach((lot, i) => {
        if (lot.startDate > payment.date) return;
        const c = Math.min(left[i].capital, capital);
        const s = Math.min(left[i].shares, shares);
        left[i].capital = roundMoney(left[i].capital - c);
        left[i].shares = Math.round((left[i].shares - s) * 100) / 100;
        capital = roundMoney(capital - c);
        shares = Math.round((shares - s) * 100) / 100;
      });
    }
    return left;
  };

  const interestOn = (lot: ShareLot, capitalLeft: number): number =>
    lot.capital > 0 ? roundMoney((lot.monthlyInterest * capitalLeft) / lot.capital) : 0;

  const now = remainingOn(asOfKey);
  const activeShares = Math.round(now.reduce((sum, l) => sum + l.shares, 0) * 100) / 100;
  const activeCapital = sumMoney(now.map((l) => l.capital));
  const monthlyInterest = sumMoney(lots.map((lot, i) => interestOn(lot, now[i].capital)));

  const monthlyPaid = sumMoney(
    interestRows.filter((e) => !isAdvanceInterestEntry(e)).map((e) => e.amount || 0)
  );

  // Every charge up to today, plus enough future months to place anything paid ahead.
  const byDate = new Map<string, number>();
  const addCharge = (date: string, amount: number) => {
    if (amount > 0) byDate.set(date, roundMoney((byDate.get(date) || 0) + amount));
  };
  const nextMonth = lots.map((lot, i) => {
    let k = lot.firstChargeMonth;
    for (; k < MAX_MONTHS; k++) {
      const due = addMonthsToDate(lot.startDate, k);
      if (due > asOfKey) break;
      addCharge(due, interestOn(lot, remainingOn(due)[i].capital));
    }
    return k;
  });
  if (monthlyInterest > 0) {
    const charged = sumMoney([...byDate.values()]);
    const paidAhead = Math.max(0, monthlyPaid - charged);
    const monthsAhead = Math.min(MAX_MONTHS, 1 + Math.ceil(paidAhead / monthlyInterest));
    lots.forEach((lot, i) => {
      for (let n = 0; n < monthsAhead; n++) {
        addCharge(addMonthsToDate(lot.startDate, nextMonth[i] + n), interestOn(lot, now[i].capital));
      }
    });
  }

  let pool = monthlyPaid;
  const charges: ShareInterestCharge[] = [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dueDate, amount]) => {
      const paid = Math.min(pool, amount);
      pool = roundMoney(pool - paid);
      return { dueDate, amount, paid, unpaid: roundMoney(amount - paid) };
    });

  // For points, each payment first covers the month it was paid for (due within the grace
  // days before or after it), then the oldest missed month, then months ahead. Otherwise
  // one missed month would make every later on-time payment look late.
  const timing = charges.map((c) => ({ ...c, left: c.amount, onTime: 0, late: 0 }));
  for (const payment of interestRows) {
    if (isAdvanceInterestEntry(payment)) continue;
    const paidOn = toDateKey(payment.date);
    const from = addDays(paidOn, -SHARE_INTEREST_GRACE_DAYS);
    const to = addDays(paidOn, SHARE_INTEREST_GRACE_DAYS);
    let cash = payment.amount || 0;
    const current = timing.filter((c) => c.dueDate >= from && c.dueDate <= to);
    for (const charge of [...current, ...timing]) {
      const used = Math.min(cash, charge.left);
      if (used <= 0) continue;
      charge.left = roundMoney(charge.left - used);
      if (charge.dueDate >= from) charge.onTime += used;
      else charge.late += used;
      cash = roundMoney(cash - used);
    }
  }

  const creditOn = (dueDate: string, final: boolean): number => {
    if (dueDate > asOfKey) return 1; // not due yet, so nothing has been missed
    const charge = timing.find((c) => c.dueDate === dueDate);
    if (!charge) return 1;
    const waiting = !final && asOfKey <= addDays(dueDate, SHARE_INTEREST_GRACE_DAYS);
    return (
      (charge.onTime + charge.late * LATE_INTEREST_POINTS + (waiting ? charge.left : 0)) /
      charge.amount
    );
  };

  const pointsFor: ShareInterestAccount['pointsFor'] = (months, final = false) => {
    let earned = 0;
    let lost = 0;
    for (const month of months) {
      if (month.start > asOfKey) break;
      // Shares paid up during the month count as cash shares for that month instead.
      const left = remainingOn(month.end < asOfKey ? month.end : asOfKey);
      lots.forEach((lot, i) => {
        if (lot.startDate > month.end || left[i].shares <= 0) return;
        let n = 0;
        while (addMonthsToDate(lot.startDate, n) < month.start) n++;
        const credit =
          n < lot.firstChargeMonth ? 1 : creditOn(addMonthsToDate(lot.startDate, n), final);
        earned += left[i].shares * credit;
        lost += left[i].shares * (1 - credit);
      });
    }
    return { earned: roundMoney(earned), lost: roundMoney(lost) };
  };

  const unpaid = charges.filter((c) => c.unpaid > 0);
  const missed = unpaid.filter((c) => c.dueDate < asOfKey);
  const owed = sumMoney(unpaid.filter((c) => c.dueDate <= asOfKey).map((c) => c.unpaid));
  const overdue = sumMoney(missed.map((c) => c.unpaid));
  const next = unpaid.find((c) => c.dueDate > asOfKey);

  let status: ShareInterestStatus = 'none';
  if (overdue > 0) status = 'overdue';
  else if (owed > 0) status = 'due';
  else if (activeShares > 0) status = 'paid';

  return {
    activeShares,
    activeCapital,
    monthlyInterest,
    totalPaid: sumMoney(interestRows.map((e) => e.amount || 0)),
    owed,
    overdue,
    monthsBehind: missed.length,
    oldestUnpaidDate: unpaid[0] && unpaid[0].dueDate <= asOfKey ? unpaid[0].dueDate : null,
    nextDueDate: next?.dueDate ?? null,
    nextDueAmount: next?.unpaid ?? 0,
    status,
    isUpToDate: overdue <= 0,
    charges,
    usesJoinedDate,
    pointsFor,
  };
}
