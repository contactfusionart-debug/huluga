import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  Check,
  Receipt,
  CalendarDays,
  CheckCircle2,
  MessageSquare,
  ListChecks,
} from 'lucide-react';
import { useData } from '../context/DataContext';
import { useToast } from '../context/ToastContext';
import { PageHeader } from '../components/common/PageHeader';
import { Button } from '../components/common/Button';
import { RecordPaymentModal } from '../components/loans/RecordPaymentModal';
import { BatchCollectionSheet } from '../components/calendar/BatchCollectionSheet';
import { CoopBatchPayrollSheet } from '../components/calendar/CoopBatchPayrollSheet';
import {
  buildMonthCalendarGrid,
  findNextDueDate,
  formatPersonalDueReminder,
  getDueItemsForMonth,
  type CalendarDueItem,
  type DueItemKind,
  type DueItemStatus,
} from '../utils/dueCalendar';
import { formatCurrency, formatPercent, formatShares, toISODateString } from '../utils/formatters';
import { sumMoney } from '../utils/money';
import type { Loan } from '../types';
import { cn } from '../utils/cn';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const STATUS_STYLE: Record<DueItemStatus, { label: string; textClass: string }> = {
  overdue: {
    label: 'Overdue',
    textClass: 'text-rose-700 dark:text-rose-400',
  },
  due_today: {
    label: 'Due today',
    textClass: 'text-amber-700 dark:text-amber-400',
  },
  upcoming: {
    label: 'Upcoming',
    textClass: 'text-zinc-600 dark:text-zinc-400',
  },
  paid: {
    label: 'Paid',
    textClass: 'text-emerald-700 dark:text-emerald-400',
  },
};

function formatLongDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatShortDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatCompactMoney(amount: number, currency: string): string {
  if (amount >= 1000) {
    const k = amount / 1000;
    return `${currency}${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `${currency}${Math.round(amount)}`;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export interface DueCalendarPageProps {
  /** Optional reference date override (used in tests for deterministic month/day assertions). */
  initialDate?: Date;
}

export const DueCalendarPage: React.FC<DueCalendarPageProps> = ({ initialDate }) => {
  const { loans, members, fundEntries, settings } = useData();
  const { showToast } = useToast();

  const today = useMemo(() => initialDate ?? new Date(), [initialDate]);
  const todayKey = useMemo(() => toISODateString(today), [today]);

  const [viewYear, setViewYear] = useState<number>(() => today.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(() => today.getMonth());
  const [selectedDate, setSelectedDate] = useState<string>(() => todayKey);
  const [activeView, setActiveView] = useState<'calendar' | 'batch'>('calendar');
  const [kindFilter, setKindFilter] = useState<'all' | DueItemKind>('all');
  const [copiedDay, setCopiedDay] = useState<boolean>(false);
  const [selectedLoanForPayment, setSelectedLoanForPayment] = useState<Loan | null>(null);

  const reminderStorageKey = `huluga_reminded_${settings?.activeGroupId || 'default'}`;
  const [remindedMap, setRemindedMap] = useState<Record<string, string>>(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem(reminderStorageKey);
        if (raw) return JSON.parse(raw);
      }
    } catch {
      // ignore storage read errors
    }
    return {};
  });

  const persistReminded = (next: Record<string, string>) => {
    setRemindedMap(next);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(reminderStorageKey, JSON.stringify(next));
      }
    } catch {
      // ignore storage write errors
    }
  };

  const toggleReminded = (itemId: string) => {
    const next = { ...remindedMap };
    if (next[itemId]) delete next[itemId];
    else next[itemId] = new Date().toISOString();
    persistReminded(next);
  };

  const handleCopyPersonalReminder = async (item: CalendarDueItem) => {
    const text = formatPersonalDueReminder(item, { organizationName: orgName, currency });
    const ok = await copyText(text);
    if (ok) {
      if (!remindedMap[item.id]) {
        persistReminded({ ...remindedMap, [item.id]: new Date().toISOString() });
      }
      showToast(`Reminder for ${item.memberName} copied and marked as reminded.`, 'success');
    } else {
      showToast('Could not copy reminder automatically.', 'error');
    }
  };

  const currency = settings?.currencySymbol || '₱';
  const orgName = settings?.organizationName || 'Huluga Community Fund';
  const defaultRate = settings?.defaultMonthlyInterestRate ?? 10;
  const isCoopGroup = settings?.groupType === 'coop';

  const allMonthItems = useMemo(
    () =>
      getDueItemsForMonth({
        year: viewYear,
        month: viewMonth,
        loans,
        members,
        fundEntries,
        settings,
        today,
      }),
    [viewYear, viewMonth, loans, members, fundEntries, settings, today]
  );

  const filteredMonthItems = useMemo(() => {
    if (kindFilter === 'all') return allMonthItems;
    return allMonthItems.filter((item) => item.kind === kindFilter);
  }, [allMonthItems, kindFilter]);

  const itemsByDate = useMemo(() => {
    const map = new Map<string, CalendarDueItem[]>();
    for (const item of filteredMonthItems) {
      const list = map.get(item.date);
      if (list) list.push(item);
      else map.set(item.date, [item]);
    }
    return map;
  }, [filteredMonthItems]);

  const calendarCells = useMemo(
    () => buildMonthCalendarGrid(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const selectedDayItems = useMemo(
    () => itemsByDate.get(selectedDate) ?? [],
    [itemsByDate, selectedDate]
  );

  const dueDatesInMonth = useMemo(
    () => Array.from(itemsByDate.keys()).sort(),
    [itemsByDate]
  );

  const nextDueDateSuggestion = useMemo(() => {
    if (allMonthItems.length > 0) return null;
    return findNextDueDate({ loans, members, fundEntries, settings, today });
  }, [allMonthItems.length, loans, members, fundEntries, settings, today]);

  const monthSummary = useMemo(() => {
    const unpaidItems = filteredMonthItems.filter((i) => i.status !== 'paid');
    const overdueOrToday = unpaidItems.filter(
      (i) => i.status === 'overdue' || i.status === 'due_today'
    );
    const totalUnpaidAmount = sumMoney(unpaidItems.map((i) => i.amountDue));
    const overdueOrTodayAmount = sumMoney(overdueOrToday.map((i) => i.amountDue));
    const selectedUnpaidAmount = sumMoney(
      selectedDayItems.filter((i) => i.status !== 'paid').map((i) => i.amountDue)
    );

    return {
      totalDueCount: unpaidItems.length,
      totalUnpaidAmount,
      overdueOrTodayCount: overdueOrToday.length,
      overdueOrTodayAmount,
      selectedUnpaidAmount,
      loanCount: allMonthItems.filter((i) => i.kind === 'loan').length,
      committedCount: allMonthItems.filter((i) => i.kind === 'committed_share').length,
    };
  }, [filteredMonthItems, selectedDayItems, allMonthItems]);

  const jumpToDate = (dateKey: string) => {
    const [y, m] = dateKey.split('-').map(Number);
    if (Number.isFinite(y) && Number.isFinite(m)) {
      setViewYear(y);
      setViewMonth(m - 1);
    }
    setSelectedDate(dateKey);
  };

  const goToPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goToNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const goToToday = () => {
    setViewYear(today.getFullYear());
    setViewMonth(today.getMonth());
    setSelectedDate(todayKey);
  };

  const handleCopyDayReminders = async () => {
    const unpaid = selectedDayItems.filter((i) => i.status !== 'paid');
    const targetList = unpaid.length > 0 ? unpaid : selectedDayItems;
    if (targetList.length === 0) return;

    const total = sumMoney(targetList.map((i) => i.amountDue));
    const lines = [
      `${orgName} — Dues for ${formatShortDate(selectedDate)}`,
      '',
      ...targetList.map((item, idx) => {
        const tag = item.kind === 'loan' ? 'Loan interest' : 'Committed share interest';
        const nm = item.isNonMember ? ' (Non-member)' : '';
        return `${idx + 1}. ${item.memberName}${nm} — ${formatCurrency(item.amountDue, currency)} (${tag}, ${STATUS_STYLE[item.status].label})`;
      }),
      '',
      `Total due: ${formatCurrency(total, currency)} (${targetList.length} ${targetList.length === 1 ? 'item' : 'items'})`,
    ];

    const ok = await copyText(lines.join('\n'));
    if (ok) {
      setCopiedDay(true);
      showToast('Day due list copied for group chat.', 'success');
      window.setTimeout(() => setCopiedDay(false), 2500);
    } else {
      showToast('Could not copy due list automatically.', 'error');
    }
  };

  const describeItem = (item: CalendarDueItem): string => {
    if (item.kind === 'loan' && item.loan) {
      if (item.loan.interestMode === 'fixed') {
        return item.subtitle;
      }
      const bal = formatCurrency(item.remainingPrincipal ?? item.loan.principalAmount, currency);
      return `Loan interest on ${bal} balance at ${formatPercent(item.loan.monthlyInterestRate)} monthly`;
    }
    const shares = formatShares(item.sharesCount ?? 0);
    return `Committed share interest (${shares} at ${formatPercent(defaultRate)} monthly)`;
  };

  return (
    <div className="space-y-5" data-testid="due-calendar-page">
      <PageHeader
        title={isCoopGroup ? 'Payroll Collections & Loan Maturities' : 'Due Calendar'}
        description={
          isCoopGroup
            ? 'Track cooperative loan maturity dates or batch-post payroll deductions (Principal + Interest + Subs Capital).'
            : 'Select any date to inspect dues, copy polite member reminders, or batch-post collections.'
        }
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="rounded-xl"
              onClick={goToToday}
              data-testid="calendar-today-btn"
            >
              Today
            </Button>
            {activeView === 'calendar' && (
              <Button
                variant="primary"
                size="sm"
                className="rounded-xl"
                disabled={selectedDayItems.length === 0}
                onClick={handleCopyDayReminders}
                data-testid="copy-day-reminders-btn"
                icon={
                  copiedDay ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <ClipboardCopy className="w-3.5 h-3.5" />
                  )
                }
              >
                {copiedDay ? 'Copied' : 'Copy day dues'}
              </Button>
            )}
          </div>
        }
      />

      {/* Organized View Switcher: Calendar & Reminders vs Batch Collection Sheet */}
      <div
        className="inline-flex items-center p-1 rounded-xl bg-zinc-100 dark:bg-zinc-850 border border-zinc-200/80 dark:border-zinc-800"
        role="tablist"
        aria-label="Due calendar views"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeView === 'calendar'}
          onClick={() => setActiveView('calendar')}
          data-testid="calendar-view-tab-calendar"
          className={cn(
            'inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 cursor-pointer',
            activeView === 'calendar'
              ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 font-semibold shadow-2xs'
              : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
          )}
        >
          <CalendarDays className="w-3.5 h-3.5 stroke-[1.7]" aria-hidden="true" />
          {isCoopGroup ? 'Maturity Calendar' : 'Calendar & Reminders'}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeView === 'batch'}
          onClick={() => setActiveView('batch')}
          data-testid="calendar-view-tab-batch"
          className={cn(
            'inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 cursor-pointer',
            activeView === 'batch'
              ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 font-semibold shadow-2xs'
              : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
          )}
        >
          <ListChecks className="w-3.5 h-3.5 stroke-[1.7]" aria-hidden="true" />
          {isCoopGroup ? 'Batch Payroll Sheet' : 'Batch Collection Sheet'}
        </button>
      </div>

      {activeView === 'batch' ? (
        isCoopGroup ? (
          <CoopBatchPayrollSheet
            selectedDate={selectedDate}
            currency={currency}
            organizationName={orgName}
          />
        ) : (
          <BatchCollectionSheet
            monthLabel={`${MONTH_NAMES[viewMonth]} ${viewYear}`}
            monthItems={allMonthItems}
            selectedDate={selectedDate}
            currency={currency}
            organizationName={orgName}
          />
        )
      ) : (
      <>

      {nextDueDateSuggestion && (
        <div
          data-testid="jump-to-next-due-banner"
          className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-sm"
        >
          <p className="text-amber-950 dark:text-amber-200 text-xs sm:text-sm">
            No dues fall in {MONTH_NAMES[viewMonth]} {viewYear}. Next scheduled dues start on{' '}
            <strong className="font-semibold">{formatShortDate(nextDueDateSuggestion)}</strong>.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => jumpToDate(nextDueDateSuggestion)}
            data-testid="jump-to-next-due-btn"
            className="shrink-0 bg-white dark:bg-zinc-900 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-200"
          >
            Jump to {formatShortDate(nextDueDateSuggestion)}
          </Button>
        </div>
      )}

      {/* Unified Split Ledger Workspace (No nested cards, hairline divided) */}
      <section
        aria-label="Monthly due schedule"
        className="rounded-2xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-subtle overflow-hidden"
      >
        {/* Top Toolbar: Month navigation, inline month figures, and due-type filter */}
        <div className="px-4 sm:px-6 py-4 border-b border-zinc-200/80 dark:border-zinc-800 flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center justify-between sm:justify-start gap-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={goToPrevMonth}
                aria-label="Previous month"
                data-testid="calendar-prev-month"
                className="w-8 h-8 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 flex items-center justify-center text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={goToNextMonth}
                aria-label="Next month"
                data-testid="calendar-next-month"
                className="w-8 h-8 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 flex items-center justify-center text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div>
              <h2
                className="text-base sm:text-lg font-semibold text-zinc-950 dark:text-zinc-50 leading-tight"
                data-testid="calendar-month-label"
              >
                {MONTH_NAMES[viewMonth]} {viewYear}
              </h2>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                <span data-testid="calendar-stat-month-due">
                  Month unpaid:{' '}
                  <strong className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                    {formatCurrency(monthSummary.totalUnpaidAmount, currency)}
                  </strong>
                </span>
                <span data-testid="calendar-stat-overdue">
                  Overdue / today:{' '}
                  <strong
                    className={cn(
                      'font-mono tabular-nums',
                      monthSummary.overdueOrTodayCount > 0
                        ? 'text-rose-700 dark:text-rose-400'
                        : 'text-zinc-900 dark:text-zinc-100'
                    )}
                  >
                    {formatCurrency(monthSummary.overdueOrTodayAmount, currency)}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          {/* Segmented Due Type Filter */}
          <div
            className="inline-flex items-center p-1 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200/70 dark:border-zinc-700/70 self-start"
            role="tablist"
            aria-label="Filter due types"
          >
            {(
              [
                { id: 'all', label: `All (${allMonthItems.length})` },
                { id: 'loan', label: `Loans (${monthSummary.loanCount})` },
                { id: 'committed_share', label: `Committed (${monthSummary.committedCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={kindFilter === tab.id}
                onClick={() => setKindFilter(tab.id)}
                data-testid={`calendar-filter-${tab.id}`}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 cursor-pointer',
                  kindFilter === tab.id
                    ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 font-semibold shadow-2xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Two-pane workspace: Calendar Matrix (left) + Selected Date Ledger (right) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 lg:divide-x divide-zinc-200/80 dark:divide-zinc-800">
          {/* Calendar Matrix */}
          <div className="lg:col-span-7 p-4 sm:p-5 space-y-3">
            <div className="grid grid-cols-7 gap-1 text-center">
              {WEEKDAYS.map((day) => (
                <div
                  key={day}
                  className="text-xs font-medium text-zinc-500 dark:text-zinc-400 py-1"
                >
                  {day}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1 sm:gap-1.5" data-testid="calendar-grid">
              {calendarCells.map((cell) => {
                const dayItems = itemsByDate.get(cell.dateKey) ?? [];
                const isSelected = cell.dateKey === selectedDate;
                const isToday = cell.dateKey === todayKey;

                const hasOverdue = dayItems.some((i) => i.status === 'overdue');
                const hasDueToday = dayItems.some((i) => i.status === 'due_today');
                const hasPaidOnly =
                  dayItems.length > 0 && dayItems.every((i) => i.status === 'paid');

                const unpaidTotal = sumMoney(
                  dayItems.filter((i) => i.status !== 'paid').map((i) => i.amountDue)
                );

                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    onClick={() => jumpToDate(cell.dateKey)}
                    data-testid={`calendar-day-${cell.dateKey}`}
                    aria-pressed={isSelected}
                    aria-label={`${formatShortDate(cell.dateKey)}${dayItems.length > 0 ? `, ${dayItems.length} dues` : ''}`}
                    className={cn(
                      'relative min-h-[58px] sm:min-h-[70px] p-1.5 sm:p-2 rounded-xl border text-left flex flex-col justify-between transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-zinc-900 cursor-pointer select-none',
                      !cell.inCurrentMonth && 'opacity-35',
                      isSelected
                        ? 'border-zinc-950 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-950'
                        : dayItems.length > 0
                          ? hasOverdue
                            ? 'border-rose-200 bg-rose-50/55 hover:bg-rose-50 dark:border-rose-900/60 dark:bg-rose-950/20 dark:hover:bg-rose-950/35'
                            : hasDueToday
                              ? 'border-amber-300 bg-amber-50/60 hover:bg-amber-50 dark:border-amber-800 dark:bg-amber-950/25 dark:hover:bg-amber-950/40'
                              : hasPaidOnly
                                ? 'border-emerald-200/80 bg-emerald-50/30 hover:bg-emerald-50/60 dark:border-emerald-900/50 dark:bg-emerald-950/15'
                                : 'border-zinc-200/90 bg-zinc-50/80 hover:bg-zinc-100/80 dark:border-zinc-700/80 dark:bg-zinc-800/50 dark:hover:bg-zinc-800'
                          : 'border-transparent hover:border-zinc-200 dark:hover:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/40'
                    )}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={cn(
                          'text-xs sm:text-sm font-mono tabular-nums leading-none',
                          isSelected
                            ? 'font-bold'
                            : isToday
                              ? 'font-bold text-emerald-700 dark:text-emerald-400 underline underline-offset-4'
                              : 'font-medium text-zinc-800 dark:text-zinc-200'
                        )}
                      >
                        {cell.dayNumber}
                      </span>

                      {dayItems.length > 0 && (
                        <span
                          className={cn(
                            'inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-md text-[10px] font-mono font-semibold leading-none',
                            isSelected
                              ? 'bg-emerald-400 text-zinc-950 dark:bg-emerald-600 dark:text-white'
                              : hasOverdue
                                ? 'bg-rose-600 text-white'
                                : hasDueToday
                                  ? 'bg-amber-600 text-white'
                                  : hasPaidOnly
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-zinc-900 text-white dark:bg-zinc-200 dark:text-zinc-950'
                          )}
                          data-testid={`calendar-day-count-${cell.dateKey}`}
                        >
                          {dayItems.length}
                        </span>
                      )}
                    </div>

                    {unpaidTotal > 0 ? (
                      <div
                        className={cn(
                          'text-[10px] sm:text-[11px] font-mono tabular-nums truncate mt-1',
                          isSelected
                            ? 'text-zinc-200 dark:text-zinc-700'
                            : hasOverdue
                              ? 'text-rose-800 dark:text-rose-300 font-medium'
                              : 'text-zinc-600 dark:text-zinc-300'
                        )}
                      >
                        {formatCompactMoney(unpaidTotal, currency)}
                      </div>
                    ) : hasPaidOnly ? (
                      <div
                        className={cn(
                          'text-[10px] font-medium truncate mt-1',
                          isSelected
                            ? 'text-emerald-300 dark:text-emerald-700'
                            : 'text-emerald-700 dark:text-emerald-400'
                        )}
                      >
                        Paid
                      </div>
                    ) : isToday ? (
                      <span
                        className={cn(
                          'text-[10px] font-medium',
                          isSelected
                            ? 'text-emerald-300 dark:text-emerald-700'
                            : 'text-emerald-700 dark:text-emerald-400'
                        )}
                      >
                        Today
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 pt-2 border-t border-zinc-100 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-rose-600" aria-hidden="true" />
                Overdue
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-amber-600" aria-hidden="true" />
                Due today
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-zinc-900 dark:bg-zinc-200" aria-hidden="true" />
                Upcoming
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600" aria-hidden="true" />
                Paid
              </span>
            </div>
          </div>

          {/* Selected Date Ledger Panel */}
          <div
            className="lg:col-span-5 flex flex-col border-t lg:border-t-0 border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/40 dark:bg-zinc-950/30"
            data-testid="selected-date-panel"
          >
            <div className="px-4 sm:px-5 py-4 border-b border-zinc-200/80 dark:border-zinc-800 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3
                  className="text-sm sm:text-base font-semibold text-zinc-950 dark:text-zinc-50"
                  data-testid="selected-date-heading"
                >
                  {formatLongDate(selectedDate)}
                </h3>
                <p
                  className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5"
                  data-testid="calendar-stat-selected"
                >
                  {selectedDayItems.length === 0
                    ? 'No dues scheduled on this date'
                    : `${selectedDayItems.length} ${selectedDayItems.length === 1 ? 'member due' : 'dues scheduled'}`}
                </p>
              </div>
              {selectedDayItems.length > 0 && (
                <div className="text-right shrink-0">
                  <div className="text-xs text-zinc-500 dark:text-zinc-400">Unpaid total</div>
                  <div className="text-base font-mono font-bold tabular-nums text-zinc-950 dark:text-zinc-50">
                    {formatCurrency(monthSummary.selectedUnpaidAmount, currency)}
                  </div>
                </div>
              )}
            </div>

            <div className="flex-1 p-4 sm:p-5">
              {selectedDayItems.length === 0 ? (
                <div className="py-6 space-y-5">
                  <div className="flex flex-col items-center text-center gap-2">
                    <span className="w-10 h-10 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 flex items-center justify-center">
                      {dueDatesInMonth.length > 0 ? (
                        <CalendarDays className="w-5 h-5" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                      )}
                    </span>
                    <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      Nothing due on this date
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-xs">
                      Click any numbered day on the calendar to inspect members with loan or committed-share dues.
                    </p>
                  </div>

                  {dueDatesInMonth.length > 0 && (
                    <div className="pt-4 border-t border-zinc-200/70 dark:border-zinc-800 space-y-2">
                      <p className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                        Collection dates in {MONTH_NAMES[viewMonth]}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {dueDatesInMonth.map((dk) => {
                          const count = itemsByDate.get(dk)?.length ?? 0;
                          return (
                            <button
                              key={dk}
                              type="button"
                              onClick={() => jumpToDate(dk)}
                              data-testid={`quick-due-date-${dk}`}
                              className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white hover:bg-zinc-100 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 cursor-pointer"
                            >
                              <span>{formatShortDate(dk)}</span>
                              <span className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                                {count}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <ul
                  className="divide-y divide-zinc-200/80 dark:divide-zinc-800"
                  data-testid="selected-date-due-list"
                >
                  {selectedDayItems.map((item) => {
                    const statusCfg = STATUS_STYLE[item.status];
                    const isLoan = item.kind === 'loan';
                    return (
                      <li
                        key={item.id}
                        data-testid={`due-item-${item.id}`}
                        className="py-3.5 first:pt-0 last:pb-0 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-baseline gap-2">
                              <span className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                                {item.memberName}
                              </span>
                              {item.isNonMember && (
                                <span className="text-[11px] font-medium text-amber-800 dark:text-amber-300 bg-amber-100/80 dark:bg-amber-950/60 px-1.5 py-0.5 rounded">
                                  Non-member
                                </span>
                              )}
                            </div>
                            {item.isNonMember && item.sponsorMemberName && (
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                Vouched by {item.sponsorMemberName}
                              </p>
                            )}
                            <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5 leading-relaxed">
                              {describeItem(item)}
                            </p>
                          </div>

                          <div className="text-right shrink-0">
                            <div
                              className={cn(
                                'text-sm font-mono font-bold tabular-nums',
                                item.status === 'paid'
                                  ? 'text-emerald-700 dark:text-emerald-400 line-through opacity-75'
                                  : item.status === 'overdue'
                                    ? 'text-rose-700 dark:text-rose-400'
                                    : 'text-zinc-950 dark:text-zinc-50'
                              )}
                            >
                              {formatCurrency(item.amountDue, currency)}
                            </div>
                            {item.paidAmount > 0 && item.status !== 'paid' && (
                              <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                                Paid {formatCurrency(item.paidAmount, currency)}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          <div className="flex items-center gap-2.5">
                            <span className={cn('text-xs font-medium', statusCfg.textClass)}>
                              {statusCfg.label}
                            </span>
                            {item.status !== 'paid' && (
                              <button
                                type="button"
                                onClick={() => toggleReminded(item.id)}
                                data-testid={`toggle-reminded-${item.id}`}
                                className={cn(
                                  'inline-flex items-center gap-1 text-xs transition-colors rounded px-1.5 py-0.5 cursor-pointer',
                                  remindedMap[item.id]
                                    ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 font-medium'
                                    : 'text-zinc-400 hover:text-zinc-700 dark:text-zinc-500 dark:hover:text-zinc-300'
                                )}
                              >
                                <Check className="w-3 h-3" aria-hidden="true" />
                                {remindedMap[item.id] ? 'Reminded' : 'Mark reminded'}
                              </button>
                            )}
                          </div>

                          {item.status !== 'paid' && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleCopyPersonalReminder(item)}
                                data-testid={`copy-reminder-${item.id}`}
                                title="Copy polite Messenger reminder"
                                className="inline-flex items-center gap-1 px-2 h-8 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
                              >
                                <MessageSquare className="w-3 h-3" aria-hidden="true" />
                                Remind
                              </button>
                              {isLoan && item.loan ? (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setSelectedLoanForPayment(item.loan!)}
                                  data-testid={`calendar-record-payment-${item.loan.id}`}
                                  icon={<Receipt className="w-3.5 h-3.5" />}
                                  className="rounded-lg text-xs h-8"
                                >
                                  Record payment
                                </Button>
                              ) : (
                                <Link
                                  to="/committed-shares"
                                  className="inline-flex items-center px-2.5 h-8 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                                >
                                  Collect interest
                                </Link>
                              )}
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      </section>
      </>
      )}

      {selectedLoanForPayment && (
        <RecordPaymentModal
          isOpen={Boolean(selectedLoanForPayment)}
          onClose={() => setSelectedLoanForPayment(null)}
          loan={selectedLoanForPayment}
        />
      )}
    </div>
  );
};
