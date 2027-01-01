import { calculateLoanSummary, parseLocalDate } from '../services/interestEngine';
import { addMonthsToDate, calculateShareInterest } from '../services/shareInterestEngine';
import { DEFAULT_SHARE_VALUE, formatCurrency, formatPercent, formatShares, toISODateString } from './formatters';
import { roundMoney } from './money';
import type { AppSettings, FundEntry, Loan, UserProfile } from '../types';

export type DueItemKind = 'loan' | 'committed_share';
export type DueItemStatus = 'overdue' | 'due_today' | 'upcoming' | 'paid';

export interface CalendarDueItem {
  id: string;
  date: string; // YYYY-MM-DD
  kind: DueItemKind;
  memberId: string;
  memberName: string;
  isNonMember?: boolean;
  sponsorMemberName?: string;
  amountDue: number;
  paidAmount: number;
  totalCharge: number;
  status: DueItemStatus;
  subtitle: string;
  loanId?: string;
  loan?: Loan;
  remainingPrincipal?: number;
  sharesCount?: number;
}

export interface CalendarDayCell {
  dateKey: string; // YYYY-MM-DD
  dayNumber: number;
  inCurrentMonth: boolean;
}

export interface DueCalendarMonthInput {
  year: number;
  /** 0-indexed month (0 = January, 11 = December) */
  month: number;
  loans: Loan[];
  members: UserProfile[];
  fundEntries: FundEntry[];
  settings?: AppSettings;
  today?: Date;
}

const TOLERANCE = 0.005;

export function toDateKeyFromParts(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Builds a Sunday–Saturday calendar grid (35 or 42 cells) for the given year & 0-indexed month.
 */
export function buildMonthCalendarGrid(year: number, month: number): CalendarDayCell[] {
  const firstDayOfWeek = new Date(year, month, 1).getDay(); // 0 = Sun
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const totalCells = firstDayOfWeek + daysInMonth > 35 ? 42 : 35;

  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const d = new Date(year, month, 1 - firstDayOfWeek + i);
    cells.push({
      dateKey: toDateKeyFromParts(d.getFullYear(), d.getMonth(), d.getDate()),
      dayNumber: d.getDate(),
      inCurrentMonth: d.getMonth() === month && d.getFullYear() === year,
    });
  }
  return cells;
}

function resolveStatus(dueDate: string, todayKey: string, unpaidAmount: number): DueItemStatus {
  if (unpaidAmount <= TOLERANCE) return 'paid';
  if (dueDate < todayKey) return 'overdue';
  if (dueDate === todayKey) return 'due_today';
  return 'upcoming';
}

/**
 * Returns every loan interest due and committed-share monthly interest due
 * falling within the requested calendar month.
 */
export function getDueItemsForMonth({
  year,
  month,
  loans,
  members,
  fundEntries,
  settings,
  today = new Date(),
}: DueCalendarMonthInput): CalendarDueItem[] {
  const todayKey = toISODateString(today);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const monthStart = toDateKeyFromParts(year, month, 1);
  const monthEnd = toDateKeyFromParts(year, month, daysInMonth);

  const currency = settings?.currencySymbol || '₱';
  const shareValue = settings?.shareValue || DEFAULT_SHARE_VALUE;
  const monthlyRate = settings?.defaultMonthlyInterestRate ?? 10;

  const memberById = new Map<string, UserProfile>();
  for (const m of members) {
    memberById.set(m.id, m);
  }

  const items: CalendarDueItem[] = [];

  // 1. Active loan dues
  // - Fixed-schedule Coop loans: plotted on their maturity dueDate (remainingPrincipal + unpaidInterest)
  // - Monthly Huluga loans: recurring on monthly anniversary of startDate
  for (const loan of loans) {
    if (loan.status !== 'active' || loan.voided) continue;

    const summaryNow = calculateLoanSummary(loan, today);
    if (summaryNow.isFullyPaid || summaryNow.totalPayoffAmount <= TOLERANCE) continue;

    if (loan.interestMode === 'fixed') {
      const dueDate = loan.dueDate?.slice(0, 10);
      if (!dueDate || dueDate < monthStart || dueDate > monthEnd) continue;

      const borrower = memberById.get(loan.borrowerId);
      const amountDue = summaryNow.totalPayoffAmount;
      const status = resolveStatus(dueDate, todayKey, amountDue);
      const typeLabel = loan.loanType ? loan.loanType.trim() : 'Coop Loan';
      const appTag = loan.applicationNo ? ` #${loan.applicationNo}` : '';

      items.push({
        id: `loan-${loan.id}-${dueDate}`,
        date: dueDate,
        kind: 'loan',
        memberId: loan.borrowerId,
        memberName: loan.borrowerName || borrower?.fullName || 'Borrower',
        isNonMember: Boolean(borrower?.isNonMember),
        sponsorMemberName: borrower?.sponsorMemberName,
        amountDue,
        paidAmount: roundMoney((loan.principalPaid || 0) + (loan.interestPaid || 0)),
        totalCharge: roundMoney((loan.principalAmount || 0) + (loan.scheduledInterest || 0)),
        status,
        subtitle: `${typeLabel}${appTag} · Prin ${formatCurrency(summaryNow.remainingPrincipal, currency)} + Int ${formatCurrency(summaryNow.unpaidInterest, currency)}`,
        loanId: loan.id,
        loan,
        remainingPrincipal: summaryNow.remainingPrincipal,
      });
      continue;
    }

    if (!loan.startDate || summaryNow.remainingPrincipal <= 0) continue;

    const startKey = loan.startDate.slice(0, 10);
    if (startKey > monthEnd) continue;

    const startYear = Number(startKey.slice(0, 4));
    const startMonth = Number(startKey.slice(5, 7)) - 1;
    const monthDiff = (year - startYear) * 12 + (month - startMonth);

    // Monthly interest due dates begin 1 month after startDate (k >= 1)
    if (monthDiff < 1) continue;

    const dueDate = addMonthsToDate(startKey, monthDiff);
    if (dueDate < monthStart || dueDate > monthEnd) continue;

    const summaryAtDue = calculateLoanSummary(loan, parseLocalDate(dueDate));
    const prevDueDate = monthDiff > 1 ? addMonthsToDate(startKey, monthDiff - 1) : null;
    const prevIncurred = prevDueDate
      ? calculateLoanSummary(loan, parseLocalDate(prevDueDate)).totalInterestIncurred
      : 0;

    const cycleCharge = roundMoney(
      Math.max(summaryNow.monthlyInterestAmount, summaryAtDue.totalInterestIncurred - prevIncurred)
    );
    const interestPaid = roundMoney(loan.interestPaid || 0);
    const paidForCycle = roundMoney(
      Math.max(0, Math.min(cycleCharge, interestPaid - prevIncurred))
    );
    const unpaidForCycle = roundMoney(Math.max(0, cycleCharge - paidForCycle));

    const borrower = memberById.get(loan.borrowerId);
    const status = resolveStatus(dueDate, todayKey, unpaidForCycle);

    items.push({
      id: `loan-${loan.id}-${dueDate}`,
      date: dueDate,
      kind: 'loan',
      memberId: loan.borrowerId,
      memberName: loan.borrowerName || borrower?.fullName || 'Borrower',
      isNonMember: Boolean(borrower?.isNonMember),
      sponsorMemberName: borrower?.sponsorMemberName,
      amountDue: status === 'paid' ? cycleCharge : unpaidForCycle,
      paidAmount: paidForCycle,
      totalCharge: cycleCharge,
      status,
      subtitle: `Loan ${formatCurrency(summaryNow.remainingPrincipal, currency)} bal · ${formatPercent(loan.monthlyInterestRate)}/mo`,
      loanId: loan.id,
      loan,
      remainingPrincipal: summaryNow.remainingPrincipal,
    });
  }

  // 2. Committed share monthly interest dues
  const asOfForCommitted = monthEnd > todayKey ? monthEnd : todayKey;
  for (const member of members) {
    if (member.isNonMember) continue;
    if ((member.committedShares || 0) <= 0) continue;

    const account = calculateShareInterest({
      member,
      fundEntries,
      monthlyRate,
      shareValue,
      asOf: asOfForCommitted,
    });

    for (const charge of account.charges) {
      if (charge.dueDate < monthStart || charge.dueDate > monthEnd) continue;

      const status = resolveStatus(charge.dueDate, todayKey, charge.unpaid);
      items.push({
        id: `share-${member.id}-${charge.dueDate}`,
        date: charge.dueDate,
        kind: 'committed_share',
        memberId: member.id,
        memberName: member.fullName || member.username,
        isNonMember: false,
        amountDue: status === 'paid' ? charge.amount : charge.unpaid,
        paidAmount: charge.paid,
        totalCharge: charge.amount,
        status,
        subtitle: `Committed ${formatShares(account.activeShares)} (${formatCurrency(account.activeCapital, currency)}) · ${formatPercent(monthlyRate)}/mo`,
        sharesCount: account.activeShares,
      });
    }
  }

  const statusOrder: Record<DueItemStatus, number> = {
    overdue: 0,
    due_today: 1,
    upcoming: 2,
    paid: 3,
  };

  return items.sort((a, b) => {
    const dateDiff = a.date.localeCompare(b.date);
    if (dateDiff !== 0) return dateDiff;
    const statusDiff = statusOrder[a.status] - statusOrder[b.status];
    if (statusDiff !== 0) return statusDiff;
    return b.amountDue - a.amountDue || a.memberName.localeCompare(b.memberName);
  });
}

/**
 * Finds the earliest upcoming or overdue due date across active loans and committed shares,
 * useful for jumping straight to a month that has dues when the current month is empty.
 */
export function findNextDueDate({
  loans,
  members,
  fundEntries,
  settings,
  today = new Date(),
}: Omit<DueCalendarMonthInput, 'year' | 'month'>): string | null {
  const startYear = today.getFullYear();
  const startMonth = today.getMonth();

  for (let offset = 0; offset <= 3; offset++) {
    const d = new Date(startYear, startMonth + offset, 1);
    const monthItems = getDueItemsForMonth({
      year: d.getFullYear(),
      month: d.getMonth(),
      loans,
      members,
      fundEntries,
      settings,
      today,
    });
    const unpaid = monthItems.find((item) => item.status !== 'paid');
    if (unpaid) return unpaid.date;
    if (monthItems.length > 0 && offset === 0) return monthItems[0].date;
  }
  return null;
}

/**
 * Generates a courteous, personal Messenger/SMS payment reminder for a single due item.
 */
export function formatPersonalDueReminder(
  item: CalendarDueItem,
  options: { organizationName: string; currency: string }
): string {
  const firstName = item.memberName.trim().split(/\s+/)[0] || item.memberName;
  const amountText = formatCurrency(item.amountDue, options.currency);
  const dueLabel =
    item.kind === 'loan'
      ? item.loan?.interestMode === 'fixed'
        ? `${item.loan.loanType || 'cooperative'} loan balance`
        : 'monthly loan interest'
      : 'monthly committed-share interest';

  const [y, m, d] = item.date.split('-').map(Number);
  const prettyDate = new Date(y, (m || 1) - 1, d || 1).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  if (item.status === 'overdue') {
    return `Hi ${firstName}, gentle follow-up from ${options.organizationName}: your ${dueLabel} of ${amountText} (due ${prettyDate}) is currently past due. Please let us know when you can settle via Cash or GCash. Thank you!`;
  }
  if (item.status === 'due_today') {
    return `Hi ${firstName}, friendly reminder from ${options.organizationName}: your ${dueLabel} of ${amountText} is due today (${prettyDate}). Please send your payment via Cash or GCash when convenient. Thank you!`;
  }
  return `Hi ${firstName}, advance reminder from ${options.organizationName}: your ${dueLabel} of ${amountText} is coming up on ${prettyDate}. Thank you and have a great day!`;
}
