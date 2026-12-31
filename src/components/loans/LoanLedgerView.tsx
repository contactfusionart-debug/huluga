import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Loader2, Receipt, Ban, Eye, EyeOff } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { EmptyState } from '../common/EmptyState';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableFooter,
} from '../common/Table';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { VoidLoanPaymentModal } from './VoidLoanPaymentModal';
import { PaymentReceiptModal } from '../common/PaymentReceiptModal';
import type { PaymentReceiptData } from '../../utils/receiptGenerator';
import { calculateLoanSummary } from '../../services/interestEngine';
import type { Loan, LoanPayment } from '../../types';
import { cn } from '../../utils/cn';

export interface LoanLedgerViewProps {
  isOpen: boolean;
  onClose: () => void;
  loan: Loan | null;
}

export const LoanLedgerView: React.FC<LoanLedgerViewProps> = ({
  isOpen,
  onClose,
  loan,
}) => {
  const { isTreasurer } = useAuth();
  const { getPayments, loans, settings, members } = useData();
  const [allPayments, setAllPayments] = useState<LoanPayment[]>([]);
  const [showVoided, setShowVoided] = useState<boolean>(false);
  const [voidingPayment, setVoidingPayment] = useState<LoanPayment | null>(null);
  const [activeReceipt, setActiveReceipt] = useState<PaymentReceiptData | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const liveLoan = useMemo(() => {
    if (!loan) return null;
    return loans.find((item) => item.id === loan.id) || loan;
  }, [loans, loan]);

  const loadPayments = useCallback(() => {
    if (!isOpen || !loan) return Promise.resolve();
    setIsLoading(true);
    setError(null);
    return getPayments(loan.id, { includeVoided: true })
      .then((data) => {
        const sorted = [...data].sort(
          (a, b) => new Date(b.paymentDate).getTime() - new Date(a.paymentDate).getTime()
        );
        setAllPayments(sorted);
        setIsLoading(false);
      })
      .catch((err) => {
        setError(err?.message || 'Failed to load payment history.');
        setIsLoading(false);
      });
  }, [isOpen, loan, getPayments]);

  useEffect(() => {
    if (isOpen && loan) {
      loadPayments();
    } else {
      setAllPayments([]);
      setShowVoided(false);
      setVoidingPayment(null);
      setIsLoading(false);
      setError(null);
    }
  }, [isOpen, loan, loadPayments]);

  const activePayments = useMemo(
    () => allPayments.filter((p) => !p.voided),
    [allPayments]
  );
  const voidedPayments = useMemo(
    () => allPayments.filter((p) => p.voided),
    [allPayments]
  );
  const displayedPayments = useMemo(
    () => (showVoided ? allPayments : activePayments),
    [showVoided, allPayments, activePayments]
  );

  // Aggregated repayment totals (active payments only; voided rows never count)
  const totals = useMemo(() => {
    return activePayments.reduce(
      (acc, p) => ({
        totalAmount: acc.totalAmount + (p.amount || 0),
        interestPortion: acc.interestPortion + (p.interestPortion || 0),
        principalPortion: acc.principalPortion + (p.principalPortion || 0),
      }),
      { totalAmount: 0, interestPortion: 0, principalPortion: 0 }
    );
  }, [activePayments]);

  if (!liveLoan) return null;
  const activeLoan = liveLoan;

  return (
    <>
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Loan Payment Ledger"
      description={`Repayment transaction history for loan ${activeLoan.id} (${activeLoan.borrowerName}).`}
      size="xl"
    >
      <div className="space-y-5" data-testid="loan-ledger-modal">
        {/* Borrower & Loan Metadata Header */}
        <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {activeLoan.borrowerName}
                </span>
                <span className="text-xs font-mono text-zinc-400">ID: {activeLoan.id}</span>
                {activeLoan.voided ? (
                  <Badge variant="zinc" size="sm" dot>
                    Voided
                  </Badge>
                ) : activeLoan.status === 'paid' ? (
                  <Badge variant="emerald" size="sm" dot>
                    Fully Paid
                  </Badge>
                ) : (
                  <Badge variant="amber" size="sm" dot>
                    Active Loan
                  </Badge>
                )}
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                Started {formatDate(activeLoan.startDate)} • Original Principal:{' '}
                <span className="font-mono tabular-nums font-semibold text-zinc-800 dark:text-zinc-200">
                  {formatCurrency(activeLoan.principalAmount)}
                </span>
              </p>
            </div>

            {/* Quick summary stats */}
            <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
              <div className="text-right">
                <span className="text-[10px] uppercase tracking-wider text-zinc-400 block font-sans">
                  Total Repaid
                </span>
                <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  {formatCurrency(totals.totalAmount)}
                </span>
              </div>
              <div className="h-7 w-px bg-zinc-200 dark:bg-zinc-800" />
              <div className="text-right">
                <span className="text-[10px] uppercase tracking-wider text-amber-600 dark:text-amber-400 block font-sans">
                  Interest Paid
                </span>
                <span className="text-sm font-bold text-amber-700 dark:text-amber-400">
                  {formatCurrency(totals.interestPortion)}
                </span>
              </div>
              <div className="h-7 w-px bg-zinc-200 dark:bg-zinc-800" />
              <div className="text-right">
                <span className="text-[10px] uppercase tracking-wider text-emerald-600 dark:text-emerald-400 block font-sans">
                  Principal Paid
                </span>
                <span className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(totals.principalPortion)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {voidedPayments.length > 0 && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {showVoided ? 'Voided payments are shown for audit only.' : ''}
            </span>
            <button
              type="button"
              onClick={() => setShowVoided((prev) => !prev)}
              data-testid="toggle-voided-payments"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100"
            >
              {showVoided ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {showVoided ? 'Hide' : 'Show'} voided ({voidedPayments.length})
            </button>
          </div>
        )}

        {/* Ledger Content: Loading, Error, Table, or Empty State */}
        {isLoading ? (
          <div className="py-12 flex flex-col items-center justify-center text-zinc-400">
            <Loader2 className="w-6 h-6 animate-spin mb-2" />
            <p className="text-xs">Loading payment transactions...</p>
          </div>
        ) : error ? (
          <div className="p-4 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 text-xs">
            {error}
          </div>
        ) : displayedPayments.length === 0 ? (
          <EmptyState
            icon={<Receipt className="w-6 h-6" />}
            title="No payments recorded yet"
            description="No repayments have been logged for this loan so far. Payments recorded by the treasurer will appear here in chronological order."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Payment Date</TableHead>
                <TableHead>Reference #</TableHead>
                <TableHead className="text-right">Total Amount</TableHead>
                <TableHead className="text-right">Interest Portion</TableHead>
                <TableHead className="text-right">Principal Portion</TableHead>
                <TableHead>Recorded By</TableHead>
                <TableHead>Notes</TableHead>
                {isTreasurer && <TableHead className="text-right">Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {displayedPayments.map((p) => (
                <TableRow
                  key={p.id}
                  data-testid={`payment-row-${p.id}`}
                  className={cn(p.voided && 'opacity-60 bg-zinc-50/60 dark:bg-zinc-900/40')}
                >
                  <TableCell className="font-medium whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <span>{formatDate(p.paymentDate)}</span>
                      {p.voided && (
                        <Badge variant="zinc" size="sm">
                          Voided
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="font-mono text-xs text-zinc-500 whitespace-nowrap">
                    {p.referenceNo || '—'}
                  </TableCell>
                  <TableCell
                    className={cn(
                      'text-right font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100 whitespace-nowrap',
                      p.voided && 'line-through text-zinc-400'
                    )}
                  >
                    {formatCurrency(p.amount)}
                  </TableCell>
                  <TableCell
                    className={cn(
                      'text-right font-mono tabular-nums text-amber-700 dark:text-amber-400 whitespace-nowrap',
                      p.voided && 'line-through text-zinc-400'
                    )}
                  >
                    {formatCurrency(p.interestPortion)}
                  </TableCell>
                  <TableCell
                    className={cn(
                      'text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap',
                      p.voided && 'line-through text-zinc-400'
                    )}
                  >
                    {formatCurrency(p.principalPortion)}
                  </TableCell>
                  <TableCell className="text-xs text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                    {p.recordedBy}
                  </TableCell>
                  <TableCell className="text-xs text-zinc-500 max-w-[200px]">
                    <span className="block truncate">{p.notes || '—'}</span>
                    {p.voided && p.voidReason && (
                      <span className="block truncate text-[11px] text-rose-600 dark:text-rose-400">
                        Voided{p.voidedBy ? ` by ${p.voidedBy}` : ''} · {p.voidReason}
                      </span>
                    )}
                  </TableCell>
                  {isTreasurer && (
                    <TableCell className="text-right whitespace-nowrap">
                      {p.voided || activeLoan.voided ? (
                        <span className="text-[11px] text-zinc-400">—</span>
                      ) : (
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              const borrower = members.find((m) => m.id === activeLoan.borrowerId);
                              const summary = calculateLoanSummary(activeLoan);
                              setActiveReceipt({
                                receiptNumber: p.referenceNo || p.id.slice(0, 8).toUpperCase(),
                                organizationName: settings?.organizationName || 'Huluga Community Fund',
                                currency: settings?.currencySymbol || '₱',
                                date: p.paymentDate,
                                memberName: activeLoan.borrowerName,
                                isNonMember: Boolean(borrower?.isNonMember),
                                categoryLabel: 'Loan Repayment',
                                amount: p.amount,
                                interestPortion: p.interestPortion,
                                principalPortion: p.principalPortion,
                                remainingBalance: summary.totalPayoffAmount,
                                referenceNo: p.referenceNo,
                                notes: p.notes,
                                recordedBy: p.recordedBy,
                              });
                            }}
                            aria-label={`View receipt for payment ${p.id}`}
                            title="Download PNG or copy Messenger receipt"
                            data-testid={`receipt-payment-${p.id}`}
                            className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                          >
                            <Receipt className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setVoidingPayment(p)}
                            aria-label={`Void payment ${p.id}`}
                            title="Void this payment and reverse its loan + ledger impact"
                            data-testid={`void-payment-${p.id}`}
                            className="p-1.5 rounded-md text-zinc-400 hover:text-rose-700 hover:bg-rose-50 dark:hover:text-rose-400 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                          >
                            <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={2} className="font-semibold uppercase tracking-wider text-xs">
                  Total ({activePayments.length} payment{activePayments.length === 1 ? '' : 's'})
                </TableCell>
                <TableCell className="text-right font-mono tabular-nums font-bold text-zinc-900 dark:text-zinc-100">
                  {formatCurrency(totals.totalAmount)}
                </TableCell>
                <TableCell className="text-right font-mono tabular-nums font-bold text-amber-700 dark:text-amber-400">
                  {formatCurrency(totals.interestPortion)}
                </TableCell>
                <TableCell className="text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(totals.principalPortion)}
                </TableCell>
                <TableCell colSpan={isTreasurer ? 3 : 2} />
              </TableRow>
            </TableFooter>
          </Table>
        )}

        {/* Modal Footer */}
        <div className="flex items-center justify-end pt-3 border-t border-zinc-200 dark:border-zinc-800">
          <Button variant="secondary" size="md" onClick={onClose} data-testid="close-ledger-button">
            Close Ledger
          </Button>
        </div>
      </div>
    </Modal>

    <VoidLoanPaymentModal
      payment={voidingPayment}
      loan={activeLoan}
      loanPayments={allPayments}
      onClose={() => setVoidingPayment(null)}
      onVoided={loadPayments}
    />

    <PaymentReceiptModal
      isOpen={Boolean(activeReceipt)}
      onClose={() => setActiveReceipt(null)}
      receipt={activeReceipt}
    />
    </>
  );
};
