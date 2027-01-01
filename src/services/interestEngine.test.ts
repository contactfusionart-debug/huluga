import { describe, it, expect } from 'vitest';
import {
  calculateMonthsElapsed,
  calculateLoanSummary,
  allocatePayment,
} from './interestEngine';
import type { Loan, LoanPayment } from '../types';
import { formatCurrency, formatDate, formatPercent } from '../utils/formatters';

describe('interestEngine', () => {
  describe('calculateMonthsElapsed', () => {
    it('returns minimum 1 month when loan starts today', () => {
      const start = '2026-01-15';
      const asOf = new Date('2026-01-15T10:00:00Z');
      expect(calculateMonthsElapsed(start, asOf)).toBe(1);
    });

    it('returns 1 month during the first month before next monthly milestone', () => {
      const start = '2026-01-15';
      const asOf = new Date('2026-02-10T10:00:00Z');
      expect(calculateMonthsElapsed(start, asOf)).toBe(1);
    });

    it('returns 1 month exactly on the 1-month milestone', () => {
      const start = '2026-01-15';
      const asOf = new Date('2026-02-15T10:00:00Z');
      expect(calculateMonthsElapsed(start, asOf)).toBe(1);
    });

    it('returns 1 month after passing the 1-month milestone before reaching month 2', () => {
      const start = '2026-01-15';
      const asOf = new Date('2026-02-16T10:00:00Z');
      expect(calculateMonthsElapsed(start, asOf)).toBe(1);
    });

    it('returns 3 months elapsed after exactly 3 calendar months', () => {
      const start = '2026-01-15';
      const asOf = new Date('2026-04-15T10:00:00Z');
      expect(calculateMonthsElapsed(start, asOf)).toBe(3);
    });

    it('returns 12 months across a full year', () => {
      const start = '2025-06-10';
      const asOf = new Date('2026-06-10T10:00:00Z');
      expect(calculateMonthsElapsed(start, asOf)).toBe(12);
    });

    it('returns 0 when asOfDate is prior to the loan startDate', () => {
      const start = '2026-05-01';
      const asOf = new Date('2026-04-15T10:00:00Z');
      expect(calculateMonthsElapsed(start, asOf)).toBe(0);
    });

    it('handles month-end dates gracefully (e.g. Jan 31 to Feb 28)', () => {
      const start = '2026-01-31';
      const asOf = new Date('2026-02-28T12:00:00Z');
      expect(calculateMonthsElapsed(start, asOf)).toBe(1);
    });
  });

  describe('calculateLoanSummary', () => {
    it('calculates 1 month accrued interest on ₱10,000 principal at 5%', () => {
      const loan: Loan = {
        id: 'loan-1',
        borrowerId: 'user-1',
        borrowerName: 'Juan dela Cruz',
        principalAmount: 10000,
        monthlyInterestRate: 5.0,
        startDate: '2026-01-15',
        status: 'active',
        principalPaid: 0,
        interestPaid: 0,
      };

      const asOf = new Date('2026-02-15T12:00:00Z');
      const summary = calculateLoanSummary(loan, asOf);

      expect(summary.principalAmount).toBe(10000);
      expect(summary.monthlyInterestRate).toBe(5.0);
      expect(summary.monthlyInterestAmount).toBe(500);
      expect(summary.monthsElapsed).toBe(1);
      expect(summary.totalInterestIncurred).toBe(500);
      expect(summary.totalInterestPaid).toBe(0);
      expect(summary.unpaidInterest).toBe(500);
      expect(summary.remainingPrincipal).toBe(10000);
      expect(summary.totalPayoffAmount).toBe(10500);
      expect(summary.isFullyPaid).toBe(false);
    });

    it('calculates 3 months accrued interest on ₱20,000 principal at 5%', () => {
      const loan: Loan = {
        id: 'loan-2',
        borrowerId: 'user-2',
        borrowerName: 'Maria Santos',
        principalAmount: 20000,
        monthlyInterestRate: 5.0,
        startDate: '2026-01-15',
        status: 'active',
        principalPaid: 0,
        interestPaid: 0,
      };

      const asOf = new Date('2026-04-15T12:00:00Z');
      const summary = calculateLoanSummary(loan, asOf);

      expect(summary.monthlyInterestAmount).toBe(1000);
      expect(summary.monthsElapsed).toBe(3);
      expect(summary.totalInterestIncurred).toBe(3000);
      expect(summary.totalInterestPaid).toBe(0);
      expect(summary.unpaidInterest).toBe(3000);
      expect(summary.remainingPrincipal).toBe(20000);
      expect(summary.totalPayoffAmount).toBe(23000);
      expect(summary.isFullyPaid).toBe(false);
    });

    it('properly subtracts partial interest payments', () => {
      const loan: Loan = {
        id: 'loan-3',
        borrowerId: 'user-3',
        borrowerName: 'Pedro Penduko',
        principalAmount: 20000,
        monthlyInterestRate: 5.0,
        startDate: '2026-01-15',
        status: 'active',
        principalPaid: 0,
        interestPaid: 1000, // ₱1,000 paid out of ₱3,000 accrued
      };

      const asOf = new Date('2026-04-15T12:00:00Z');
      const summary = calculateLoanSummary(loan, asOf);

      expect(summary.totalInterestIncurred).toBe(3000);
      expect(summary.totalInterestPaid).toBe(1000);
      expect(summary.unpaidInterest).toBe(2000);
      expect(summary.remainingPrincipal).toBe(20000);
      expect(summary.totalPayoffAmount).toBe(22000);
      expect(summary.isFullyPaid).toBe(false);
    });

    it('properly accounts for principal repayments', () => {
      const loan: Loan = {
        id: 'loan-4',
        borrowerId: 'user-4',
        borrowerName: 'Ana Reyes',
        principalAmount: 20000,
        monthlyInterestRate: 5.0,
        startDate: '2026-01-15',
        status: 'active',
        principalPaid: 8000, // ₱8,000 paid off principal
        interestPaid: 3000,  // all interest paid up to month 3
      };

      const asOf = new Date('2026-04-15T12:00:00Z');
      const summary = calculateLoanSummary(loan, asOf);

      expect(summary.totalInterestIncurred).toBe(3000);
      expect(summary.unpaidInterest).toBe(0);
      expect(summary.remainingPrincipal).toBe(12000);
      expect(summary.totalPayoffAmount).toBe(12000);
      expect(summary.isFullyPaid).toBe(false);
    });

    it('flags loan as fully paid when remaining principal and unpaid interest are both zero', () => {
      const loan: Loan = {
        id: 'loan-5',
        borrowerId: 'user-5',
        borrowerName: 'Lito Lapid',
        principalAmount: 10000,
        monthlyInterestRate: 5.0,
        startDate: '2026-01-15',
        status: 'paid',
        principalPaid: 10000,
        interestPaid: 500,
        lastPaymentDate: '2026-02-15',
      };

      const asOf = new Date('2026-05-15T12:00:00Z');
      const summary = calculateLoanSummary(loan, asOf);

      expect(summary.remainingPrincipal).toBe(0);
      expect(summary.unpaidInterest).toBe(0);
      expect(summary.totalPayoffAmount).toBe(0);
      expect(summary.isFullyPaid).toBe(true);
    });

    it('freezes calculation at startDate when paid loan has no lastPaymentDate', () => {
      const loan: Loan = {
        id: 'loan-5b',
        borrowerId: 'user-5',
        borrowerName: 'Lito Lapid',
        principalAmount: 10000,
        monthlyInterestRate: 5.0,
        startDate: '2026-01-15',
        status: 'paid',
        principalPaid: 10000,
        interestPaid: 500,
        // lastPaymentDate intentionally omitted
      };

      const asOf = new Date('2027-01-15T12:00:00Z'); // 1 year later
      const summary = calculateLoanSummary(loan, asOf);

      expect(summary.monthsElapsed).toBe(1); // Frozen at startDate, not 12+ months
      expect(summary.totalInterestIncurred).toBe(500);
      expect(summary.remainingPrincipal).toBe(0);
      expect(summary.unpaidInterest).toBe(0);
      expect(summary.totalPayoffAmount).toBe(0);
      expect(summary.isFullyPaid).toBe(true);
    });

    it('supports custom interest rates', () => {
      const loan: Loan = {
        id: 'loan-6',
        borrowerId: 'user-6',
        borrowerName: 'Carla Gomez',
        principalAmount: 10000,
        monthlyInterestRate: 3.5,
        startDate: '2026-01-01',
        status: 'active',
        principalPaid: 0,
        interestPaid: 0,
      };

      const asOf = new Date('2026-02-01T12:00:00Z');
      const summary = calculateLoanSummary(loan, asOf);

      expect(summary.monthlyInterestAmount).toBe(350);
      expect(summary.totalInterestIncurred).toBe(350);
      expect(summary.totalPayoffAmount).toBe(10350);
    });

    it('recalculates monthly interest based on updated remaining principal after principal paydown', () => {
      // Borrowed ₱10,000 at 10% on Jan 15. Paid ₱4,000 on Feb 15:
      // ₱1,000 covered month 1 interest, ₱3,000 reduced principal to ₱7,000.
      const loan: Loan = {
        id: 'loan-7',
        borrowerId: 'user-7',
        borrowerName: 'Marco Polo',
        principalAmount: 10000,
        monthlyInterestRate: 10.0,
        startDate: '2026-01-15',
        status: 'active',
        principalPaid: 3000,
        interestPaid: 1000,
        lastPaymentDate: '2026-02-15',
      };

      // Right after payment on Feb 15: new monthly interest is 10% of ₱7,000 = ₱700
      const atPayment = calculateLoanSummary(loan, new Date('2026-02-15T12:00:00Z'));
      expect(atPayment.remainingPrincipal).toBe(7000);
      expect(atPayment.monthlyInterestAmount).toBe(700);
      expect(atPayment.unpaidInterest).toBe(0);

      // Next month (Mar 15): 1 new month accrues at the new ₱700 monthly interest
      const nextMonth = calculateLoanSummary(loan, new Date('2026-03-15T12:00:00Z'));
      expect(nextMonth.monthlyInterestAmount).toBe(700);
      expect(nextMonth.unpaidInterest).toBe(700);
      expect(nextMonth.totalPayoffAmount).toBe(7700);
    });

    it('preserves remaining unpaid interest after a partial interest-only payment following principal paydown', () => {
      const loan: Loan = {
        id: 'loan-8',
        borrowerId: 'user-8',
        borrowerName: 'Elena Cruz',
        principalAmount: 10000,
        monthlyInterestRate: 5.0,
        startDate: '2026-01-01',
        status: 'active',
        principalPaid: 2000,
        interestPaid: 900, // 500 (month 1) on Feb 05 + 400 partial interest on Apr 05
        lastPaymentDate: '2026-04-05',
      };

      const payments: LoanPayment[] = [
        {
          id: 'p1',
          loanId: 'loan-8',
          borrowerId: 'user-8',
          recordedBy: 'treasurer',
          amount: 2500,
          interestPortion: 500,
          principalPortion: 2000,
          paymentDate: '2026-02-05',
        },
        {
          id: 'p2',
          loanId: 'loan-8',
          borrowerId: 'user-8',
          recordedBy: 'treasurer',
          amount: 400,
          interestPortion: 400,
          principalPortion: 0,
          paymentDate: '2026-04-05',
        },
      ];

      // On Apr 06 (3 months elapsed): 1 month at ₱500 (₱500) + 2 months at ₱400 (₱800) = ₱1,300 incurred; ₱900 paid => ₱400 unpaid
      const summary = calculateLoanSummary(loan, new Date('2026-04-06T12:00:00'), payments);
      expect(summary.totalInterestIncurred).toBe(1300);
      expect(summary.unpaidInterest).toBe(400);
      expect(summary.remainingPrincipal).toBe(8000);
      expect(summary.totalPayoffAmount).toBe(8400);
    });
  });

  describe('allocatePayment', () => {
    it('allocates payment to interest first when payment is less than unpaid interest', () => {
      const allocation = allocatePayment(300, 500, 10000);
      expect(allocation).toEqual({
        interestPortion: 300,
        principalPortion: 0,
        excessAmount: 0,
      });
    });

    it('allocates payment exactly to unpaid interest when equal', () => {
      const allocation = allocatePayment(500, 500, 10000);
      expect(allocation).toEqual({
        interestPortion: 500,
        principalPortion: 0,
        excessAmount: 0,
      });
    });

    it('allocates interest first, then remaining amount to principal', () => {
      const allocation = allocatePayment(1500, 500, 10000);
      expect(allocation).toEqual({
        interestPortion: 500,
        principalPortion: 1000,
        excessAmount: 0,
      });
    });

    it('allocates exact payoff and zeroes excess amount', () => {
      const allocation = allocatePayment(10500, 500, 10000);
      expect(allocation).toEqual({
        interestPortion: 500,
        principalPortion: 10000,
        excessAmount: 0,
      });
    });

    it('calculates excess amount when payment exceeds total payoff', () => {
      const allocation = allocatePayment(12000, 500, 10000);
      expect(allocation).toEqual({
        interestPortion: 500,
        principalPortion: 10000,
        excessAmount: 1500,
      });
    });

    it('handles zero or negative payment amounts safely', () => {
      const allocation = allocatePayment(0, 500, 10000);
      expect(allocation).toEqual({
        interestPortion: 0,
        principalPortion: 0,
        excessAmount: 0,
      });
    });

    it('allocates entirely to principal when unpaid interest is zero', () => {
      const allocation = allocatePayment(2000, 0, 10000);
      expect(allocation).toEqual({
        interestPortion: 0,
        principalPortion: 2000,
        excessAmount: 0,
      });
    });
  });
});

describe('formatters', () => {
  describe('formatCurrency', () => {
    it('formats Philippine Peso by default with commas and decimals', () => {
      expect(formatCurrency(12500)).toBe('₱12,500.00');
      expect(formatCurrency(0)).toBe('₱0.00');
      expect(formatCurrency(999.5)).toBe('₱999.50');
    });

    it('supports custom currency symbols', () => {
      expect(formatCurrency(5000, '$')).toBe('$5,000.00');
      expect(formatCurrency(100, '€')).toBe('€100.00');
    });

    it('formats negative amounts properly', () => {
      expect(formatCurrency(-500)).toBe('-₱500.00');
    });
  });

  describe('formatDate', () => {
    it('formats ISO date strings to human-readable month, day, year', () => {
      expect(formatDate('2026-11-11')).toBe('Nov 11, 2026');
      expect(formatDate('2026-01-05')).toBe('Jan 5, 2026');
    });
  });

  describe('formatPercent', () => {
    it('formats percentages with one decimal place by default', () => {
      expect(formatPercent(5)).toBe('5.0%');
      expect(formatPercent(5.0)).toBe('5.0%');
      expect(formatPercent(5.5)).toBe('5.5%');
      expect(formatPercent(12.25)).toBe('12.25%');
    });
  });
});

describe('allocatePayment centavo conservation', () => {
  it('always splits the payment exactly across interest, principal and excess', () => {
    const cases: Array<[number, number, number]> = [
      [1000, 333.33, 10000],
      [999.99, 0.01, 5000],
      [1234.56, 1234.55, 10000],
      [10000, 0, 0],
      [0.01, 0.01, 0],
      [7777.77, 7777.76, 7777.77],
      [5000, 10000, 20000],
    ];

    for (const [payment, unpaidInterest, remainingPrincipal] of cases) {
      const allocation = allocatePayment(payment, unpaidInterest, remainingPrincipal);
      const partsInCents =
        Math.round(allocation.interestPortion * 100) +
        Math.round(allocation.principalPortion * 100) +
        Math.round(allocation.excessAmount * 100);
      expect(partsInCents).toBe(Math.round(payment * 100));
      expect(allocation.interestPortion).toBeGreaterThanOrEqual(0);
      expect(allocation.principalPortion).toBeGreaterThanOrEqual(0);
      expect(allocation.excessAmount).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('Cooperative fixed-schedule loans', () => {
  it('uses scheduledInterest instead of accruing monthly percentage interest', () => {
    const loan: Loan = {
      id: 'coop-loan-1',
      borrowerId: 'm-1',
      borrowerName: 'Fely C. Acera',
      principalAmount: 123500,
      monthlyInterestRate: 0,
      interestMode: 'fixed',
      scheduledInterest: 74100,
      loanType: 'regular',
      applicationNo: '202505344',
      dueDate: '2027-03-15',
      startDate: '2025-04-09',
      status: 'active',
      principalPaid: 0,
      interestPaid: 0,
    };

    const summary = calculateLoanSummary(loan, new Date('2027-01-01T00:00:00'));
    expect(summary.totalInterestIncurred).toBe(74100);
    expect(summary.unpaidInterest).toBe(74100);
    expect(summary.monthlyInterestAmount).toBe(0);
    expect(summary.remainingPrincipal).toBe(123500);
    expect(summary.totalPayoffAmount).toBe(197600);
    expect(summary.isFullyPaid).toBe(false);
  });

  it('tracks zero-interest midyear loans and partial amortization cleanly', () => {
    const loan: Loan = {
      id: 'coop-loan-2',
      borrowerId: 'm-2',
      borrowerName: 'Carren Joy E. Acut',
      principalAmount: 45090,
      monthlyInterestRate: 0,
      interestMode: 'fixed',
      scheduledInterest: 15000,
      loanType: 'regular',
      startDate: '2025-11-27',
      status: 'active',
      principalPaid: 6168,
      interestPaid: 1250,
    };

    const summary = calculateLoanSummary(loan, new Date('2027-01-01T00:00:00'));
    expect(summary.remainingPrincipal).toBe(38922);
    expect(summary.unpaidInterest).toBe(13750);
    expect(summary.totalPayoffAmount).toBe(52672);
    expect(summary.isFullyPaid).toBe(false);
  });
});
