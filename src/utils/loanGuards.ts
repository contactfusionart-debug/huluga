import type { FundEntry, Loan, LoanPayment } from '../types';

export const MIN_LOAN_EDIT_REASON_LENGTH = 5;
export const MIN_LOAN_VOID_REASON_LENGTH = 10;
export const LOAN_VOID_CONFIRMATION_WORD = 'VOID';

export function validateLoanEditReason(reason: string): string | null {
  const trimmed = reason.trim();
  if (!trimmed) return 'An edit reason is required.';
  if (trimmed.length < MIN_LOAN_EDIT_REASON_LENGTH) {
    return `Edit reason must be at least ${MIN_LOAN_EDIT_REASON_LENGTH} characters.`;
  }
  return null;
}

export function validateLoanVoidReason(reason: string): string | null {
  const trimmed = reason.trim();
  if (!trimmed) return 'A void reason is required.';
  if (trimmed.length < MIN_LOAN_VOID_REASON_LENGTH) {
    return `Void reason must be at least ${MIN_LOAN_VOID_REASON_LENGTH} characters.`;
  }
  return null;
}

export function isLoanVoidConfirmationValid(input: string): boolean {
  return input.trim().toUpperCase() === LOAN_VOID_CONFIRMATION_WORD;
}

/**
 * Rate and start date may only change before any payment has been recorded.
 * Once repayments exist, changing terms would retroactively break prior splits.
 */
export function canEditLoanTerms(loan: Loan): boolean {
  return (loan.principalPaid || 0) <= 0 && (loan.interestPaid || 0) <= 0;
}

export function getLoanVoidBlockReason(loan: Loan): string | null {
  if (loan.voided) {
    return 'This loan is already voided.';
  }
  if ((loan.principalPaid || 0) > 0 || (loan.interestPaid || 0) > 0) {
    return 'This loan has recorded repayments. Void the recorded payments in the Loan Payment Ledger before voiding the loan.';
  }
  return null;
}

/**
 * The active payment recorded last. Every split depends on the payments entered
 * before it, so entry order decides, not the (possibly backdated) payment date.
 */
export function getLatestActivePayment(payments: LoanPayment[]): LoanPayment | undefined {
  let latest: LoanPayment | undefined;
  for (const payment of payments) {
    if (payment.voided) continue;
    if (!latest) {
      latest = payment;
      continue;
    }
    const byEntry = (payment.recordedAt || '').localeCompare(latest.recordedAt || '');
    const order = byEntry || payment.paymentDate.localeCompare(latest.paymentDate);
    // Ties go to the later row: local payments are stored in entry order.
    if (order >= 0) latest = payment;
  }
  return latest;
}

/** Pass every payment on the same loan so only the newest one can be undone. */
export function getLoanPaymentVoidBlockReason(
  payment: LoanPayment,
  loanPayments: LoanPayment[] = [],
  loan?: Loan | null
): string | null {
  if (payment.voided) {
    return 'This payment is already voided.';
  }
  if (loan?.voided) {
    return 'This loan is voided, so its payments are locked.';
  }
  const latest = getLatestActivePayment(loanPayments.filter((p) => p.loanId === payment.loanId));
  if (latest && latest.id !== payment.id) {
    return 'A newer payment exists on this loan, and its interest was worked out from this one. Void the newest payment first.';
  }
  return null;
}

export interface LedgerRowMatch {
  entry?: FundEntry;
  /** Set when several rows fit and picking one would be a guess. */
  problem?: string;
}

function matchLedgerRow(
  entries: FundEntry[],
  loan: Loan,
  target: {
    type: FundEntry['type'];
    amount: number;
    date: string;
    references: string[];
    label: string;
  }
): LedgerRowMatch {
  const borrowerName = loan.borrowerName?.trim().toLowerCase();
  const candidates = entries.filter(
    (e) =>
      !e.voided &&
      e.type === target.type &&
      Math.abs((e.amount || 0) - target.amount) < 0.01 &&
      (e.memberId
        ? e.memberId === loan.borrowerId
        : Boolean(borrowerName) && e.memberName?.trim().toLowerCase() === borrowerName)
  );
  if (candidates.length <= 1) return { entry: candidates[0] };

  // The app's own reference is unique per record, so it wins over a typed one.
  for (const reference of [...target.references].reverse()) {
    const byReference = candidates.filter((e) => e.referenceNo === reference);
    if (byReference.length === 1) return { entry: byReference[0] };
  }
  const byDate = candidates.filter((e) => e.date === target.date);
  if (byDate.length === 1) return { entry: byDate[0] };

  return {
    problem: `${candidates.length} ledger rows could belong to this ${target.label}. In the fund ledger, edit the right row and set its reference to ${target.references[target.references.length - 1]}, then try again.`,
  };
}

export function matchRepaymentLedgerRow(
  entries: FundEntry[],
  payment: LoanPayment,
  loan: Loan
): LedgerRowMatch {
  return matchLedgerRow(entries, loan, {
    type: 'loan_repayment',
    amount: payment.amount,
    date: payment.paymentDate,
    references: [payment.referenceNo, `PAY-${payment.id.slice(-4).toUpperCase()}`].filter(
      (ref): ref is string => Boolean(ref)
    ),
    label: 'payment',
  });
}

export function matchDisbursementLedgerRow(entries: FundEntry[], loan: Loan): LedgerRowMatch {
  return matchLedgerRow(entries, loan, {
    type: 'loan_disbursement',
    amount: loan.principalAmount,
    date: loan.startDate,
    references: [`DISB-${loan.id.slice(-4).toUpperCase()}`],
    label: 'loan',
  });
}
