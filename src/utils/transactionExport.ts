import type { FundEntry } from '../types';
import { convertToCSV } from './exportUtils';
import { toISODateString } from './formatters';

/** Human-friendly labels for fund ledger entry types. */
export const TRANSACTION_TYPE_LABELS: Record<FundEntry['type'], string> = {
  contribution: 'Share contribution',
  deposit: 'Deposit',
  withdrawal: 'Savings withdrawal',
  loan_disbursement: 'Loan disbursement',
  loan_repayment: 'Loan repayment',
  expense: 'Expense',
  adjustment: 'Adjustment',
};

export function getTransactionTypeLabel(type: FundEntry['type'] | string): string {
  return TRANSACTION_TYPE_LABELS[type as FundEntry['type']] || String(type).replace(/_/g, ' ');
}

/**
 * Fund ledger entries record money from the cooperative's point of view: a loan
 * disbursement leaves the fund but lands in the member's hands. Member-facing
 * statements need the opposite sign for those rows.
 */
export function getMemberFlow(entry: FundEntry): 'inflow' | 'outflow' {
  switch (entry.type) {
    case 'loan_disbursement':
    case 'withdrawal':
      return 'inflow'; // member received the proceeds
    case 'contribution':
    case 'deposit':
    case 'loan_repayment':
      return 'outflow'; // member paid into the cooperative
    default:
      return entry.direction;
  }
}

/**
 * Flattens ledger entries into spreadsheet-friendly rows, oldest first, so the
 * export reads like a statement. Amounts stay numeric so Excel can total them.
 */
export function toTransactionExportRows(entries: FundEntry[]): Array<Record<string, string | number>> {
  return [...entries]
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
    .map((entry) => ({
      Date: entry.date,
      Type: getTransactionTypeLabel(entry.type),
      Description: entry.description || '',
      Reference: entry.referenceNo || '',
      'Fund Flow': entry.direction === 'inflow' ? 'Inflow' : 'Outflow',
      'Member Flow': getMemberFlow(entry) === 'inflow' ? 'Inflow' : 'Outflow',
      Amount: Math.round((entry.amount || 0) * 100) / 100,
      Shares: typeof entry.sharesCount === 'number' ? entry.sharesCount : '',
      Member: entry.memberName || '',
      'Recorded By': entry.recordedBy || '',
    }));
}

export function buildTransactionsCsv(entries: FundEntry[]): string {
  return convertToCSV(toTransactionExportRows(entries));
}

export interface TransactionExportMeta {
  memberName?: string;
  organizationName?: string;
  generatedAt?: string;
}

export function buildTransactionsJson(entries: FundEntry[], meta: TransactionExportMeta = {}): string {
  const rows = toTransactionExportRows(entries);
  const inflow = rows
    .filter((row) => row['Member Flow'] === 'Inflow')
    .reduce((sum, row) => sum + Number(row.Amount || 0), 0);
  const outflow = rows
    .filter((row) => row['Member Flow'] === 'Outflow')
    .reduce((sum, row) => sum + Number(row.Amount || 0), 0);

  return JSON.stringify(
    {
      exportType: 'huluga-transactions',
      generatedAt: meta.generatedAt || new Date().toISOString(),
      organizationName: meta.organizationName || 'Huluga Community Fund',
      memberName: meta.memberName || null,
      transactionCount: rows.length,
      totals: {
        inflow: Math.round(inflow * 100) / 100,
        outflow: Math.round(outflow * 100) / 100,
        net: Math.round((inflow - outflow) * 100) / 100,
      },
      transactions: rows,
    },
    null,
    2
  );
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'member'
  );
}

/** Builds a dated, filesystem-safe export filename such as `huluga-juan-dela-cruz-transactions-2026-12-16.csv`. */
export function buildTransactionFileName(
  memberName: string,
  extension: 'csv' | 'json',
  date: Date = new Date()
): string {
  return `huluga-${slugify(memberName)}-transactions-${toISODateString(date)}.${extension}`;
}
