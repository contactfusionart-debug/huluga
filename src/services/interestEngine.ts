import type { Loan, LoanPayment, LoanSummary, PaymentAllocation } from '../types';
import { addMoney, fromCentavos, percentOf, roundMoney, subtractMoney, toCentavos } from '../utils/money';

/**
 * Default monthly interest rate (5.0%)
 */
export const DEFAULT_MONTHLY_INTEREST_RATE = 5.0;

interface DateParts {
  year: number;
  month: number;
  day: number;
}

/**
 * Parses a Date or ISO date string ('YYYY-MM-DD') in local calendar time
 * to avoid UTC-to-local off-by-one-day shifts.
 */
export function parseLocalDate(d: Date | string): Date {
  const parts = parseDateParts(d);
  return new Date(parts.year, parts.month, parts.day);
}

function parseDateParts(d: Date | string): DateParts {
  if (typeof d === 'string') {
    const match = d.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      return {
        year: parseInt(match[1], 10),
        month: parseInt(match[2], 10) - 1, // 0-indexed month
        day: parseInt(match[3], 10),
      };
    }
    const parsed = new Date(d);
    return {
      year: parsed.getFullYear(),
      month: parsed.getMonth(),
      day: parsed.getDate(),
    };
  }
  return {
    year: d.getFullYear(),
    month: d.getMonth(),
    day: d.getDate(),
  };
}

/**
 * Computes calendar months elapsed between a loan's start date and an as-of date.
 * - Computes calendar months difference: (asOfYear - startYear) * 12 + (asOfMonth - startMonth).
 * - If asOfDay < startDay (or the last day of the as-of month for shorter months), adjusts by -1.
 * - Minimum returned is 1 if current date >= start date (since community lending accrues month 1 on cycle start).
 * - Returns 0 if asOfDate is earlier than startDate.
 */
export function calculateMonthsElapsed(startDateStr: string, asOfDate: Date = new Date()): number {
  if (!startDateStr) return 0;

  const start = parseDateParts(startDateStr);
  const asOf = parseDateParts(asOfDate);

  // If asOfDate is earlier than startDate, 0 months elapsed
  if (
    asOf.year < start.year ||
    (asOf.year === start.year && asOf.month < start.month) ||
    (asOf.year === start.year && asOf.month === start.month && asOf.day < start.day)
  ) {
    return 0;
  }

  let months = (asOf.year - start.year) * 12 + (asOf.month - start.month);

  // Days in as-of month (e.g. 28/29 for Feb, 30 for Apr)
  const lastDayOfAsOfMonth = new Date(asOf.year, asOf.month + 1, 0).getDate();
  const thresholdDay = Math.min(start.day, lastDayOfAsOfMonth);

  if (asOf.day < thresholdDay) {
    months -= 1;
  }

  // Minimum 1 month once a cycle has started
  return Math.max(1, months);
}

/**
 * Calculates a real-time financial snapshot for a loan based on its 5% fixed monthly interest rate.
 *
 * Rules:
 * - Principal balance = Principal Amount - Total Principal Paid
 * - Accrued Monthly Interest = monthsElapsed * (rate% * Principal Amount)
 * - Unpaid Accrued Interest = max(0, Total Interest Incurred - Total Interest Paid)
 * - Payoff Amount = Remaining Principal + Unpaid Accrued Interest
 */
export function calculateLoanSummary(
  loan: Loan,
  asOfDate: Date = new Date(),
  payments?: LoanPayment[]
): LoanSummary {
  const principalAmount = loan.principalAmount;
  const monthlyInterestRate = loan.monthlyInterestRate ?? DEFAULT_MONTHLY_INTEREST_RATE;

  // If loan is already marked paid, freeze calculation at payoff date (or loan start date if missing)
  const effectiveAsOf = loan.status === 'paid'
    ? parseLocalDate(loan.lastPaymentDate || loan.startDate)
    : asOfDate;

  const monthsElapsed = calculateMonthsElapsed(loan.startDate, effectiveAsOf);
  const totalInterestPaid = roundMoney(loan.interestPaid || 0);
  const principalPaid = roundMoney(loan.principalPaid || 0);

  const remainingPrincipal = loan.status === 'paid'
    ? 0
    : Math.max(0, subtractMoney(principalAmount, principalPaid));

  // Cooperative fixed-schedule loans carry a pre-computed interest amount
  // (scheduledInterest) rather than accruing monthly percentage interest.
  if (loan.interestMode === 'fixed') {
    const totalInterestIncurred = roundMoney(Math.max(0, loan.scheduledInterest ?? 0));
    const unpaidInterest = loan.status === 'paid'
      ? 0
      : Math.max(0, subtractMoney(totalInterestIncurred, totalInterestPaid));
    const totalPayoffAmount = loan.status === 'paid'
      ? 0
      : addMoney(remainingPrincipal, unpaidInterest);
    const isFullyPaid =
      loan.status === 'paid' || (remainingPrincipal === 0 && unpaidInterest === 0);

    return {
      principalAmount,
      monthlyInterestRate,
      monthlyInterestAmount: 0,
      monthsElapsed,
      totalInterestIncurred,
      totalInterestPaid,
      unpaidInterest,
      remainingPrincipal,
      totalPayoffAmount,
      isFullyPaid,
    };
  }

  // Monthly interest is always generated based on the current updated principal balance
  const monthlyInterestAmount = percentOf(remainingPrincipal, monthlyInterestRate);

  let totalInterestIncurred: number;
  const loanPayments = payments?.filter((p) => p.loanId === loan.id && p.principalPortion > 0);
  if (loanPayments && loanPayments.length > 0) {
    // Chronological period-by-period interest accrual across principal paydowns
    const sorted = [...loanPayments].sort((a, b) => a.paymentDate.localeCompare(b.paymentDate));
    let runningPrincipal = principalAmount;
    let prevMonths = 0;
    let accrued = 0;

    for (const p of sorted) {
      const monthsAtPayment = Math.min(
        monthsElapsed,
        calculateMonthsElapsed(loan.startDate, parseLocalDate(p.paymentDate))
      );
      const segMonths = Math.max(0, monthsAtPayment - prevMonths);
      const segRate = percentOf(runningPrincipal, monthlyInterestRate);
      accrued = addMoney(accrued, segMonths * segRate);
      runningPrincipal = Math.max(0, subtractMoney(runningPrincipal, p.principalPortion));
      prevMonths = monthsAtPayment;
    }

    const tailMonths = Math.max(0, monthsElapsed - prevMonths);
    const tailRate = percentOf(runningPrincipal, monthlyInterestRate);
    accrued = addMoney(accrued, tailMonths * tailRate);
    totalInterestIncurred = roundMoney(accrued);
  } else if (principalPaid > 0 && loan.lastPaymentDate) {
    // Once principal has been paid down, prior interest was settled at lastPaymentDate;
    // subsequent months accrue at the new monthly interest based on remainingPrincipal.
    const monthsAtLastPayment = calculateMonthsElapsed(
      loan.startDate,
      parseLocalDate(loan.lastPaymentDate)
    );
    const newMonths = Math.max(0, monthsElapsed - monthsAtLastPayment);
    totalInterestIncurred = addMoney(
      totalInterestPaid,
      newMonths * monthlyInterestAmount
    );
  } else {
    const originalMonthlyInterest = percentOf(principalAmount, monthlyInterestRate);
    totalInterestIncurred = roundMoney(monthsElapsed * originalMonthlyInterest);
  }

  const unpaidInterest = loan.status === 'paid'
    ? 0
    : Math.max(0, subtractMoney(totalInterestIncurred, totalInterestPaid));

  const totalPayoffAmount = loan.status === 'paid'
    ? 0
    : addMoney(remainingPrincipal, unpaidInterest);

  const isFullyPaid = loan.status === 'paid' || (remainingPrincipal === 0 && unpaidInterest === 0);

  return {
    principalAmount,
    monthlyInterestRate,
    monthlyInterestAmount,
    monthsElapsed,
    totalInterestIncurred,
    totalInterestPaid,
    unpaidInterest,
    remainingPrincipal,
    totalPayoffAmount,
    isFullyPaid,
  };
}

/**
 * Allocates a payment amount according to community lending priority:
 * 1. Covers any accrued unpaid monthly interest first.
 * 2. Remainder pays down principal.
 * 3. Any excess beyond the payoff amount is returned as excessAmount.
 */
export function allocatePayment(
  paymentAmount: number,
  unpaidInterest: number,
  remainingPrincipal: number
): PaymentAllocation {
  if (paymentAmount <= 0) {
    return {
      interestPortion: 0,
      principalPortion: 0,
      excessAmount: 0,
    };
  }

  // Work in integer centavos so every centavo of the payment is accounted for
  // across the three buckets (interest + principal + excess === payment).
  const paymentCents = Math.max(0, toCentavos(paymentAmount));
  const interestCents = Math.max(0, toCentavos(unpaidInterest));
  const principalCents = Math.max(0, toCentavos(remainingPrincipal));

  // 1. Cover unpaid interest first
  const interestPortionCents = Math.min(paymentCents, interestCents);

  // 2. Cover principal with any remaining payment
  const remainingAfterInterestCents = paymentCents - interestPortionCents;
  const principalPortionCents = Math.min(remainingAfterInterestCents, principalCents);

  // 3. Excess beyond total payoff
  const excessCents = remainingAfterInterestCents - principalPortionCents;

  return {
    interestPortion: fromCentavos(interestPortionCents),
    principalPortion: fromCentavos(principalPortionCents),
    excessAmount: fromCentavos(excessCents),
  };
}
