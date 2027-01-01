import React, { useState, useMemo } from 'react';
import {
  Search,
  ArrowDownLeft,
  ArrowUpRight,
  Filter,
  Pencil,
  Ban,
  RotateCcw,
  Eye,
  EyeOff,
  Receipt,
} from 'lucide-react';
import { useData } from '../../context/DataContext';
import { PaymentReceiptModal } from '../common/PaymentReceiptModal';
import type { PaymentReceiptData } from '../../utils/receiptGenerator';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../common/Table';
import { Badge, type BadgeVariant } from '../common/Badge';
import { EmptyState } from '../common/EmptyState';
import {
  formatCurrency,
  formatDate,
  DEFAULT_SHARE_VALUE,
  calculateShares,
  formatShares,
} from '../../utils/formatters';
import type { FundEntry, FundEntryType } from '../../types';
import { getCoopCategoryBadge } from '../../services/coopAccounting';
import { getEntryAuditTrail } from '../../utils/fundEntryGuards';
import { cn } from '../../utils/cn';

export type LedgerFilterTab = 'all' | 'inflow' | 'outflow';

export interface FundLedgerTableProps {
  entries?: FundEntry[];
  className?: string;
  onRecordClick?: () => void;
  showRecordButton?: boolean;
  /** Treasurer-only: correct description/date/reference on a posted row. */
  onEditEntry?: (entry: FundEntry) => void;
  /** Treasurer-only: void (soft delete) a posted row with an audit trail. */
  onVoidEntry?: (entry: FundEntry) => void;
  /** Treasurer-only: restore (unvoid) a voided row while keeping the audit trail. */
  onRestoreEntry?: (entry: FundEntry) => void;
}

const TYPE_CONFIG: Record<
  FundEntryType,
  { label: string; variant: BadgeVariant }
> = {
  contribution: { label: 'Contribution', variant: 'emerald' },
  deposit: { label: 'Deposit', variant: 'sky' },
  withdrawal: { label: 'Withdrawal', variant: 'rose' },
  loan_repayment: { label: 'Loan Repayment', variant: 'indigo' },
  loan_disbursement: { label: 'Disbursement', variant: 'rose' },
  expense: { label: 'Expense', variant: 'amber' },
  adjustment: { label: 'Adjustment', variant: 'zinc' },
};

export const FundLedgerTable: React.FC<FundLedgerTableProps> = ({
  entries: propEntries,
  className,
  onRecordClick,
  showRecordButton = false,
  onEditEntry,
  onVoidEntry,
  onRestoreEntry,
}) => {
  const { fundEntries, voidedFundEntries = [], settings } = useData();
  const shareValue = settings?.shareValue || DEFAULT_SHARE_VALUE;
  const currency = settings?.currencySymbol || '₱';

  // When the page supplies entries (tests, previews) we respect that list and
  // do not pull voided rows from context.
  const usingContextData = !propEntries;
  const activeEntries = propEntries ?? fundEntries;

  const [activeTab, setActiveTab] = useState<LedgerFilterTab>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [showVoided, setShowVoided] = useState(false);
  const [activeReceipt, setActiveReceipt] = useState<PaymentReceiptData | null>(null);

  const allEntries = useMemo(() => {
    if (usingContextData && showVoided) {
      return [...activeEntries, ...voidedFundEntries];
    }
    return activeEntries;
  }, [usingContextData, showVoided, activeEntries, voidedFundEntries]);

  const canManage = Boolean(onEditEntry || onVoidEntry || onRestoreEntry);

  // Counts for tabs (active rows only; voided rows never count towards money)
  const inflowCount = useMemo(
    () => activeEntries.filter((e) => e.direction === 'inflow').length,
    [activeEntries]
  );
  const outflowCount = useMemo(
    () => activeEntries.filter((e) => e.direction === 'outflow').length,
    [activeEntries]
  );

  // Filter and search
  const filteredEntries = useMemo(() => {
    let result = [...allEntries];

    // Direction filter
    if (activeTab === 'inflow') {
      result = result.filter((e) => e.direction === 'inflow');
    } else if (activeTab === 'outflow') {
      result = result.filter((e) => e.direction === 'outflow');
    }

    // Search query
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      result = result.filter((e) => {
        const desc = (e.description || '').toLowerCase();
        const ref = (e.referenceNo || '').toLowerCase();
        const member = (e.memberName || '').toLowerCase();
        const recordedBy = (e.recordedBy || '').toLowerCase();
        const type = (e.type || '').toLowerCase();
        return (
          desc.includes(q) ||
          ref.includes(q) ||
          member.includes(q) ||
          recordedBy.includes(q) ||
          type.includes(q)
        );
      });
    }

    // Date sort
    result.sort((a, b) => {
      const dateA = new Date(a.date).getTime() || 0;
      const dateB = new Date(b.date).getTime() || 0;
      return sortOrder === 'desc' ? dateB - dateA : dateA - dateB;
    });

    return result;
  }, [allEntries, activeTab, searchQuery, sortOrder]);

  return (
    <div className={cn('space-y-4', className)} data-testid="fund-ledger-table-container">
      {/* Controls Bar: Filter Tabs & Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Filter Tabs */}
        <div
          className="flex items-center gap-1 p-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100/70 dark:bg-zinc-800/40 w-fit"
          role="tablist"
          aria-label="Transaction Ledger Filters"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'all'}
            onClick={() => setActiveTab('all')}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all select-none',
              activeTab === 'all'
                ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 shadow-xs font-semibold'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100'
            )}
          >
            <span>All</span>
            <span className="font-mono text-[11px] tabular-nums text-zinc-400 dark:text-zinc-500">
              {activeEntries.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'inflow'}
            onClick={() => setActiveTab('inflow')}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all select-none',
              activeTab === 'inflow'
                ? 'bg-white dark:bg-zinc-900 text-emerald-700 dark:text-emerald-400 shadow-xs font-semibold'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-emerald-700 dark:hover:text-emerald-400'
            )}
          >
            <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Inflows (+)</span>
            <span className="font-mono text-[11px] tabular-nums text-zinc-400 dark:text-zinc-500">
              {inflowCount}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'outflow'}
            onClick={() => setActiveTab('outflow')}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all select-none',
              activeTab === 'outflow'
                ? 'bg-white dark:bg-zinc-900 text-rose-700 dark:text-rose-400 shadow-xs font-semibold'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-rose-700 dark:hover:text-rose-400'
            )}
          >
            <ArrowUpRight className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
            <span>Outflows (-)</span>
            <span className="font-mono text-[11px] tabular-nums text-zinc-400 dark:text-zinc-500">
              {outflowCount}
            </span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full lg:w-auto">
          {/* Voided audit toggle */}
          {usingContextData && voidedFundEntries.length > 0 && (
            <button
              type="button"
              onClick={() => setShowVoided((value) => !value)}
              aria-pressed={showVoided}
              data-testid="toggle-voided-entries"
              className={cn(
                'inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap',
                showVoided
                  ? 'border-zinc-400 bg-zinc-100 text-zinc-900 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100'
                  : 'border-zinc-200 bg-white text-zinc-600 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              )}
            >
              {showVoided ? (
                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {showVoided ? 'Hide' : 'Show'} voided ({voidedFundEntries.length})
            </button>
          )}

          {/* Search Input */}
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="text"
              placeholder="Search reference, description, or member..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-2 text-xs text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                aria-label="Clear search"
              >
                ×
              </button>
            )}
          </div>
        </div>
      </div>

      {showVoided && usingContextData && (
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
          Voided rows are shown for audit only. They are excluded from every balance,
          statistic and export total.
        </p>
      )}

      {/* Ledger Table */}
      {filteredEntries.length === 0 ? (
        <EmptyState
          icon={<Filter className="w-6 h-6" />}
          title="No transactions found"
          description={
            searchQuery
              ? `No transactions match "${searchQuery}". Try a different keyword.`
              : `No ${activeTab === 'all' ? '' : activeTab + ' '}fund transactions recorded yet.`
          }
          action={
            showRecordButton && onRecordClick
              ? {
                  label: 'Record Fund Entry',
                  onClick: onRecordClick,
                }
              : undefined
          }
        />
      ) : (
        <Table data-testid="fund-ledger-table">
          <TableHeader>
            <TableRow>
              <TableHead
                className="cursor-pointer select-none"
                onClick={() => setSortOrder(sortOrder === 'desc' ? 'asc' : 'desc')}
                title="Click to toggle date sort order"
              >
                Date {sortOrder === 'desc' ? '↓' : '↑'}
              </TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Description</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Related Member</TableHead>
              <TableHead>Reference / Recorded By</TableHead>
              {canManage && <TableHead className="text-right">Actions</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredEntries.map((entry) => {
              const typeMeta = TYPE_CONFIG[entry.type] ?? {
                label: entry.type,
                variant: 'zinc' as BadgeVariant,
              };
              const isInflow = entry.direction === 'inflow';

              return (
                <TableRow
                  key={entry.id}
                  data-testid={`ledger-row-${entry.id}`}
                  className={cn(entry.voided && 'opacity-60 bg-zinc-50/60 dark:bg-zinc-900/40')}
                >
                  <TableCell className="font-mono text-xs whitespace-nowrap">
                    {formatDate(entry.date)}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={typeMeta.variant} size="sm">
                        {getCoopCategoryBadge(entry.category) || typeMeta.label}
                      </Badge>
                      {entry.voided && (
                        <Badge variant="zinc" size="sm">
                          Voided
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="max-w-xs">
                    <span
                      className={cn(
                        'block truncate font-medium text-zinc-800 dark:text-zinc-200',
                        entry.voided && 'line-through text-zinc-400 dark:text-zinc-500'
                      )}
                      title={entry.description}
                    >
                      {entry.description}
                    </span>
                    {(() => {
                      const trail = getEntryAuditTrail(entry);
                      if (trail.length > 0) {
                        // Show newest events first so the latest state is on top while
                        // preserving every prior void/restore/edit record.
                        const ordered = [...trail].reverse();
                        return (
                          <div className="mt-0.5 space-y-0.5" data-testid={`audit-trail-${entry.id}`}>
                            {ordered.map((evt, idx) => {
                              const label =
                                evt.action === 'void'
                                  ? 'Voided'
                                  : evt.action === 'restore'
                                    ? 'Restored'
                                    : 'Edited';
                              const tone =
                                evt.action === 'void'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : evt.action === 'restore'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-amber-600 dark:text-amber-400';
                              return (
                                <span
                                  key={`${evt.action}-${evt.at}-${idx}`}
                                  className={cn('block truncate text-[11px] font-normal', tone)}
                                  title={`${label} by ${evt.by} · ${evt.reason}`}
                                >
                                  {label} by {evt.by} · {evt.reason}
                                </span>
                              );
                            })}
                          </div>
                        );
                      }
                      if (entry.voided) {
                        return (
                          <span
                            className="mt-0.5 block truncate text-[11px] font-normal text-rose-600 dark:text-rose-400"
                            title={entry.voidReason}
                          >
                            Voided{entry.voidedBy ? ` by ${entry.voidedBy}` : ''}
                            {entry.voidReason ? ` · ${entry.voidReason}` : ''}
                          </span>
                        );
                      }
                      if (entry.editedAt) {
                        return (
                          <span
                            className="mt-0.5 block truncate text-[11px] font-normal text-amber-600 dark:text-amber-400"
                            title={entry.editReason}
                          >
                            Edited{entry.editedBy ? ` by ${entry.editedBy}` : ''}
                            {entry.editReason ? ` · ${entry.editReason}` : ''}
                          </span>
                        );
                      }
                      return null;
                    })()}
                  </TableCell>
                  <TableCell className="text-right font-mono tabular-nums whitespace-nowrap font-medium">
                    <div className="flex flex-col items-end">
                      <span
                        className={cn(
                          isInflow
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400',
                          entry.voided && 'line-through text-zinc-400 dark:text-zinc-500'
                        )}
                      >
                        {isInflow ? '+' : '-'}
                        {formatCurrency(entry.amount, currency)}
                      </span>
                      {entry.type === 'contribution' && (
                        <span className="text-[11px] font-normal text-zinc-500 dark:text-zinc-400">
                          {formatShares(entry.sharesCount ?? calculateShares(entry.amount, shareValue))}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-xs whitespace-nowrap">
                    {entry.memberName ? (
                      <span className="font-medium text-zinc-900 dark:text-zinc-100">
                        {entry.memberName}
                      </span>
                    ) : (
                      <span className="text-zinc-400 dark:text-zinc-500 italic">
                        General Fund
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                    <span className="block">{entry.referenceNo || '—'}</span>
                    <span className="block text-[10px] font-sans text-zinc-400 dark:text-zinc-500">
                      by {entry.recordedBy}
                    </span>
                  </TableCell>
                  {canManage && (
                    <TableCell className="text-right whitespace-nowrap">
                      {entry.voided ? (
                        onRestoreEntry ? (
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => onRestoreEntry(entry)}
                              aria-label={`Restore entry ${entry.description}`}
                              title="Unvoid (restore) this entry while keeping both audit records"
                              data-testid={`restore-entry-${entry.id}`}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/50 transition-colors"
                            >
                              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                              Restore
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                            No actions
                          </span>
                        )
                      ) : (
                        <div className="flex items-center justify-end gap-1">
                          {isInflow && (
                            <button
                              type="button"
                              onClick={() =>
                                setActiveReceipt({
                                  receiptNumber: entry.referenceNo || entry.id.slice(0, 8).toUpperCase(),
                                  organizationName: settings?.organizationName || 'Huluga Community Fund',
                                  currency,
                                  date: entry.date,
                                  memberName: entry.memberName || 'General Fund',
                                  categoryLabel: TYPE_CONFIG[entry.type]?.label || entry.type,
                                  amount: entry.amount,
                                  interestPortion: entry.interestPortion,
                                  principalPortion: entry.principalPortion,
                                  sharesCount: entry.sharesCount,
                                  referenceNo: entry.referenceNo,
                                  notes: entry.description,
                                  recordedBy: entry.recordedBy,
                                })
                              }
                              aria-label={`View receipt for ${entry.description}`}
                              title="Download PNG or copy Messenger receipt"
                              data-testid={`receipt-entry-${entry.id}`}
                              className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/50 transition-colors cursor-pointer"
                            >
                              <Receipt className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                          {onEditEntry && (
                            <button
                              type="button"
                              onClick={() => onEditEntry(entry)}
                              aria-label={`Edit entry ${entry.description}`}
                              title="Edit description, date or reference (amount is locked)"
                              data-testid={`edit-entry-${entry.id}`}
                              className="p-1.5 rounded-md text-zinc-400 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:text-emerald-400 dark:hover:bg-emerald-950/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/50 transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                          {onVoidEntry && (
                            <button
                              type="button"
                              onClick={() => onVoidEntry(entry)}
                              aria-label={`Void entry ${entry.description}`}
                              title="Void (soft delete) with a recorded reason and audit trail"
                              data-testid={`void-entry-${entry.id}`}
                              className="p-1.5 rounded-md text-zinc-400 hover:text-rose-700 hover:bg-rose-50 dark:hover:text-rose-400 dark:hover:bg-rose-950/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/50 transition-colors"
                            >
                              <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <PaymentReceiptModal
        isOpen={Boolean(activeReceipt)}
        onClose={() => setActiveReceipt(null)}
        receipt={activeReceipt}
      />
    </div>
  );
};
