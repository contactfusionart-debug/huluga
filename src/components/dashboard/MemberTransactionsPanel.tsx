import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  FileJson,
  History,
  ReceiptText,
} from 'lucide-react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../common/Card';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { EmptyState } from '../common/EmptyState';
import { useToast } from '../../context/ToastContext';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { cn } from '../../utils/cn';
import type { FundEntry } from '../../types';
import {
  buildTransactionFileName,
  buildTransactionsCsv,
  buildTransactionsJson,
  getMemberFlow,
  getTransactionTypeLabel,
} from '../../utils/transactionExport';
import { downloadFile } from '../../utils/exportUtils';

type TransactionFilter = 'all' | 'contributions' | 'loans' | 'repayments' | 'other';

const FILTER_TYPES: Record<Exclude<TransactionFilter, 'all'>, FundEntry['type'][]> = {
  contributions: ['contribution'],
  loans: ['loan_disbursement'],
  repayments: ['loan_repayment'],
  other: ['deposit', 'expense', 'adjustment'],
};

const FILTER_TABS: Array<{ id: TransactionFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'contributions', label: 'Share Capital' },
  { id: 'loans', label: 'Loan Proceeds' },
  { id: 'repayments', label: 'Repayments' },
  { id: 'other', label: 'Other' },
];

export interface MemberTransactionsPanelProps {
  entries: FundEntry[];
  currency: string;
  memberName?: string;
  organizationName?: string;
  className?: string;
}

/**
 * Member-facing financial transactions tab: filterable ledger rows, period
 * totals, and CSV/JSON exports of the member's own records.
 */
export const MemberTransactionsPanel: React.FC<MemberTransactionsPanelProps> = ({
  entries,
  currency,
  memberName = 'Member',
  organizationName = 'Huluga Community Fund',
  className,
}) => {
  const { showToast } = useToast();
  const [filter, setFilter] = useState<TransactionFilter>('all');
  const [year, setYear] = useState<string>('all');

  const years = useMemo(() => {
    const unique = Array.from(new Set(entries.map((entry) => entry.date.slice(0, 4))));
    return unique.sort((a, b) => b.localeCompare(a));
  }, [entries]);

  const visibleEntries = useMemo(() => {
    return entries
      .filter((entry) => (year === 'all' ? true : entry.date.startsWith(year)))
      .filter((entry) =>
        filter === 'all' ? true : FILTER_TYPES[filter].includes(entry.type)
      )
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  }, [entries, filter, year]);

  const totals = useMemo(() => {
    const inflow = visibleEntries
      .filter((entry) => getMemberFlow(entry) === 'inflow')
      .reduce((sum, entry) => sum + (entry.amount || 0), 0);
    const outflow = visibleEntries
      .filter((entry) => getMemberFlow(entry) === 'outflow')
      .reduce((sum, entry) => sum + (entry.amount || 0), 0);
    return {
      inflow: Math.round(inflow * 100) / 100,
      outflow: Math.round(outflow * 100) / 100,
      net: Math.round((inflow - outflow) * 100) / 100,
    };
  }, [visibleEntries]);

  const handleExport = (format: 'csv' | 'json') => {
    if (visibleEntries.length === 0) {
      showToast('There are no transactions to export for this filter.', 'info');
      return;
    }

    const filename = buildTransactionFileName(memberName, format);
    if (format === 'csv') {
      downloadFile(buildTransactionsCsv(visibleEntries), filename);
    } else {
      downloadFile(
        buildTransactionsJson(visibleEntries, {
          memberName,
          organizationName,
        }),
        filename,
        'application/json;charset=utf-8;'
      );
    }
    showToast(`Exported ${visibleEntries.length} transaction records as ${format.toUpperCase()}.`, 'success');
  };

  return (
    <Card className={className} data-testid="member-transactions-section">
      <CardHeader className="pb-4 border-b border-zinc-200/80 dark:border-zinc-800">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2">
              <ReceiptText className="w-4 h-4 text-zinc-400" />
              Financial Transactions
            </CardTitle>
            <CardDescription>
              Your complete share, loan, and repayment ledger with downloadable records
            </CardDescription>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              className="min-h-[38px] sm:min-h-0 rounded-xl"
              onClick={() => handleExport('csv')}
              icon={<Download className="w-3.5 h-3.5" />}
              data-testid="member-export-transactions-csv"
            >
              CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="min-h-[38px] sm:min-h-0 rounded-xl"
              onClick={() => handleExport('json')}
              icon={<FileJson className="w-3.5 h-3.5" />}
              data-testid="member-export-transactions-json"
            >
              JSON
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="pt-4 space-y-4">
        {/* Totals for the current filter */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3" data-testid="member-transaction-totals">
          <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-850/40 px-3 py-2.5">
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Money In</div>
            <div className="mt-0.5 font-mono text-sm sm:text-base font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
              {formatCurrency(totals.inflow, currency)}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-850/40 px-3 py-2.5">
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Money Out</div>
            <div className="mt-0.5 font-mono text-sm sm:text-base font-semibold tabular-nums text-rose-700 dark:text-rose-400">
              {formatCurrency(totals.outflow, currency)}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-850/40 px-3 py-2.5">
            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Net</div>
            <div
              className={cn(
                'mt-0.5 font-mono text-sm sm:text-base font-semibold tabular-nums',
                totals.net >= 0
                  ? 'text-zinc-950 dark:text-zinc-50'
                  : 'text-rose-700 dark:text-rose-400'
              )}
            >
              {formatCurrency(totals.net, currency)}
            </div>
          </div>
        </div>

        {/* Filter tabs + year selector */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div
            className="flex items-center gap-1 overflow-x-auto p-1 rounded-xl bg-zinc-100 dark:bg-zinc-850 border border-zinc-200/80 dark:border-zinc-800"
            role="tablist"
            aria-label="Filter financial transactions"
          >
            {FILTER_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filter === tab.id}
                onClick={() => setFilter(tab.id)}
                data-testid={`member-tx-filter-${tab.id}`}
                className={cn(
                  'min-h-[34px] px-3 rounded-lg text-xs font-medium whitespace-nowrap transition-all cursor-pointer',
                  filter === tab.id
                    ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 shadow-2xs font-semibold'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
          {years.length > 1 && (
            <label className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <span className="shrink-0">Year</span>
              <select
                value={year}
                onChange={(event) => setYear(event.target.value)}
                className="min-h-[34px] rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2 text-xs font-medium text-zinc-900 dark:text-zinc-100"
                data-testid="member-tx-year-filter"
              >
                <option value="all">All years</option>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {/* Transaction rows */}
        {visibleEntries.length === 0 ? (
          <div className="py-4">
            <EmptyState
              icon={<History className="w-5 h-5" />}
              title="No Transactions"
              description="No records match this filter yet. Your share and loan activity will appear here."
            />
          </div>
        ) : (
          <div
            className="max-h-[420px] overflow-y-auto divide-y divide-zinc-200/75 dark:divide-zinc-800"
            data-testid="member-transactions-list"
          >
            {visibleEntries.map((entry) => {
              const isInflow = getMemberFlow(entry) === 'inflow';
              return (
                <div
                  key={entry.id}
                  className="py-3 flex items-center justify-between gap-3 text-sm"
                  data-testid={`member-transaction-${entry.id}`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span
                      className={cn(
                        'w-9 h-9 rounded-full flex items-center justify-center shrink-0',
                        isInflow
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                          : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400'
                      )}
                      aria-hidden="true"
                    >
                      {isInflow ? (
                        <ArrowDownLeft className="w-4 h-4" />
                      ) : (
                        <ArrowUpRight className="w-4 h-4" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-medium text-zinc-950 dark:text-zinc-100 truncate">
                        {entry.description}
                      </div>
                      <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                        <Badge variant="zinc" size="sm" className="mr-1.5 align-middle">
                          {getTransactionTypeLabel(entry.type)}
                        </Badge>
                        {formatDate(entry.date)}
                        {entry.referenceNo ? ` · Ref: ${entry.referenceNo}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <span
                      className={cn(
                        'font-mono font-semibold tabular-nums',
                        isInflow
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-700 dark:text-rose-400'
                      )}
                    >
                      {isInflow ? '+' : '-'}
                      {formatCurrency(entry.amount || 0, currency)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
          Money in is loan proceeds released to you; money out covers share capital, advance
          interest, and loan repayments you paid. Showing {visibleEntries.length} of{' '}
          {entries.length} records — exports include the rows visible under the current filter.
        </p>
      </CardContent>
    </Card>
  );
};
