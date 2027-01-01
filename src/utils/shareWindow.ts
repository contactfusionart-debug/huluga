/**
 * Annual Member Share Contribution Window: December 15 to December 31 (inclusive).
 * Evaluated in the cooperative's local calendar (Asia/Manila by default, falling back to local Date).
 */
export interface ShareEnrollmentWindowStatus {
  isOpen: boolean;
  startMonthDay: string;
  endMonthDay: string;
  daysRemaining: number;
  statusLabel: string;
}

function getMonthAndDay(date: Date, timeZone = 'Asia/Manila'): { month: number; day: number; year: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
    }).formatToParts(date);

    const month = Number(parts.find((p) => p.type === 'month')?.value);
    const day = Number(parts.find((p) => p.type === 'day')?.value);
    const year = Number(parts.find((p) => p.type === 'year')?.value);

    if (Number.isFinite(month) && Number.isFinite(day) && Number.isFinite(year)) {
      return { month, day, year };
    }
  } catch {
    // Fallback to local clock if Intl timeZone is unavailable
  }

  return {
    month: date.getMonth() + 1,
    day: date.getDate(),
    year: date.getFullYear(),
  };
}

import type { GroupType } from '../types';

export function isShareEnrollmentWindowOpen(date: Date = new Date(), groupType?: GroupType): boolean {
  if (groupType === 'coop') return true;
  const { month, day } = getMonthAndDay(date);
  return month === 12 && day >= 15 && day <= 31;
}

export function getShareEnrollmentWindowStatus(
  date: Date = new Date(),
  groupType?: GroupType
): ShareEnrollmentWindowStatus {
  if (groupType === 'coop') {
    return {
      isOpen: true,
      startMonthDay: 'Jan 1',
      endMonthDay: 'Dec 31',
      daysRemaining: 365,
      statusLabel: 'Open year-round (Cooperative)',
    };
  }
  const { month, day } = getMonthAndDay(date);
  const isOpen = month === 12 && day >= 15 && day <= 31;
  const daysRemaining = isOpen ? 31 - day + 1 : 0;

  return {
    isOpen,
    startMonthDay: 'Dec 15',
    endMonthDay: 'Dec 31',
    daysRemaining,
    statusLabel: isOpen
      ? `Open through Dec 31 (${daysRemaining} ${daysRemaining === 1 ? 'day' : 'days'} left)`
      : 'Opens Dec 15 – Dec 31',
  };
}
