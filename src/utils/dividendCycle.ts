import { toISODateString } from './formatters';

/**
 * Dividends are distributed every December 15. A cycle therefore runs from
 * December 16 of the previous year up to and including December 15, and is named
 * after the year it is paid out: cycle 2027 = Dec 16, 2026 to Dec 15, 2027.
 */
export interface DividendCycle {
  year: number;
  /** First day counted (YYYY-MM-DD). */
  startDate: string;
  /** Last day counted, which is also the distribution day (YYYY-MM-DD). */
  endDate: string;
}

export function getDividendCycle(year: number): DividendCycle {
  return { year, startDate: `${year - 1}-12-16`, endDate: `${year}-12-15` };
}

/**
 * The twelve months of a cycle: Dec 16 - Jan 15, Jan 16 - Feb 15, ... Nov 16 - Dec 15.
 * Each share can earn one dividend point in each of them.
 */
export function getCycleMonths(year: number): Array<{ start: string; end: string }> {
  const key = (index: number, day: number) =>
    `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}-${day}`;
  const december = (year - 1) * 12 + 11;
  return Array.from({ length: 12 }, (_, k) => ({
    start: key(december + k, 16),
    end: key(december + k + 1, 15),
  }));
}

/** Reduces a Date or ISO timestamp to its plain calendar date. */
export function toDateKey(value: Date | string): string {
  return typeof value === 'string' ? value.slice(0, 10) : toISODateString(value);
}

/** The cycle year a given day belongs to. */
export function getCycleYearForDate(value: Date | string = new Date()): number {
  const key = toDateKey(value);
  const year = Number(key.slice(0, 4));
  return key.slice(5) > '12-15' ? year + 1 : year;
}

const DIVIDEND_REFERENCE_RE = /^DIV-(?:DED|PAY)-(\d{4})/;

/**
 * Cycle whose revenue a ledger row belongs to. Interest settled by deducting a loan
 * from the cycle-Y dividend is income of the NEXT cycle; counting it in cycle Y would
 * change everybody's dividend in the middle of the payout.
 */
export function getRevenueCycleYear(entry: { date: string; referenceNo?: string }): number {
  const match = (entry.referenceNo || '').match(DIVIDEND_REFERENCE_RE);
  if (match) return Number(match[1]) + 1;
  return getCycleYearForDate(entry.date);
}

export function dividendPayoutReference(year: number): string {
  return `DIV-PAY-${year}`;
}

export function dividendDeductionReference(year: number): string {
  return `DIV-DED-${year}`;
}
