import React, { useMemo, useState } from 'react';
import { Download, Search, Banknote, History, FileSpreadsheet } from 'lucide-react';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { calculateLoanSummary } from '../../services/interestEngine';
import { formatCurrency, formatDate, toISODateString } from '../../utils/formatters';
import { addMoney, roundMoney } from '../../utils/money';
import type { Loan } from '../../types';
import { cn } from '../../utils/cn';

export interface CoopStatementOfAccountTableProps {
  orgName: string;
  loans: Loan[];
  isTreasurer: boolean;
  onRecordPayment?: (loan: Loan) => void;
  onViewLedger?: (loan: Loan) => void;
}

interface SoaRow {
  loan: Loan;
  begPrincipal: number;
  begInterest: number;
  amortPrincipal: number;
  amortInterest: number;
  amortTotal: number;
  duePrincipal: number;
  dueInterest: number;
  dueTotal: number;
  isPaid: boolean;
}

function escapeHtml(val: string): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtNum(n: number): string {
  if (!n) return '-';
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export const CoopStatementOfAccountTable: React.FC<CoopStatementOfAccountTableProps> = ({
  orgName,
  loans,
  isTreasurer,
  onRecordPayment,
  onViewLedger,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'paid'>('all');

  const allRows = useMemo<SoaRow[]>(() => {
    return loans
      .filter((l) => !l.voided)
      .map((loan) => {
        const summary = calculateLoanSummary(loan);
        const begPrincipal = roundMoney(loan.principalAmount || 0);
        const begInterest = roundMoney(summary.totalInterestIncurred);
        const amortPrincipal = roundMoney(loan.principalPaid || 0);
        const amortInterest = roundMoney(loan.interestPaid || 0);
        const amortTotal = addMoney(amortPrincipal, amortInterest);
        const duePrincipal = roundMoney(summary.remainingPrincipal);
        const dueInterest = roundMoney(summary.unpaidInterest);
        const dueTotal = addMoney(duePrincipal, dueInterest);
        const isPaid = loan.status === 'paid' || summary.isFullyPaid;
        return {
          loan,
          begPrincipal,
          begInterest,
          amortPrincipal,
          amortInterest,
          amortTotal,
          duePrincipal,
          dueInterest,
          dueTotal,
          isPaid,
        };
      })
      .sort((a, b) =>
        a.loan.borrowerName.localeCompare(b.loan.borrowerName) ||
        a.loan.startDate.localeCompare(b.loan.startDate)
      );
  }, [loans]);

  const loanTypes = useMemo(() => {
    const set = new Set<string>();
    allRows.forEach((r) => {
      if (r.loan.loanType) set.add(r.loan.loanType);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [allRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRows.filter((r) => {
      if (statusFilter === 'active' && r.isPaid) return false;
      if (statusFilter === 'paid' && !r.isPaid) return false;
      if (typeFilter !== 'all' && (r.loan.loanType || '') !== typeFilter) return false;
      if (!q) return true;
      return (
        r.loan.borrowerName.toLowerCase().includes(q) ||
        (r.loan.applicationNo || '').toLowerCase().includes(q) ||
        (r.loan.loanType || '').toLowerCase().includes(q) ||
        (r.loan.notes || '').toLowerCase().includes(q)
      );
    });
  }, [allRows, search, typeFilter, statusFilter]);

  const totals = useMemo(() => {
    return filteredRows.reduce(
      (acc, r) => ({
        begPrincipal: addMoney(acc.begPrincipal, r.begPrincipal),
        begInterest: addMoney(acc.begInterest, r.begInterest),
        amortPrincipal: addMoney(acc.amortPrincipal, r.amortPrincipal),
        amortInterest: addMoney(acc.amortInterest, r.amortInterest),
        amortTotal: addMoney(acc.amortTotal, r.amortTotal),
        duePrincipal: addMoney(acc.duePrincipal, r.duePrincipal),
        dueInterest: addMoney(acc.dueInterest, r.dueInterest),
        dueTotal: addMoney(acc.dueTotal, r.dueTotal),
      }),
      {
        begPrincipal: 0,
        begInterest: 0,
        amortPrincipal: 0,
        amortInterest: 0,
        amortTotal: 0,
        duePrincipal: 0,
        dueInterest: 0,
        dueTotal: 0,
      }
    );
  }, [filteredRows]);

  const handleExportExcel = () => {
    const today = toISODateString(new Date());
    const bodyRows = filteredRows
      .map(
        (r, idx) => `<tr>
          <td>${idx + 1}</td>
          <td>${escapeHtml(r.loan.borrowerName)}</td>
          <td>${escapeHtml(r.loan.startDate)}</td>
          <td>${escapeHtml(r.loan.loanType || '')}</td>
          <td>${escapeHtml(r.loan.applicationNo || '')}</td>
          <td style="text-align:right">${fmtNum(r.begPrincipal)}</td>
          <td style="text-align:right">${fmtNum(r.begInterest)}</td>
          <td style="text-align:right">${fmtNum(r.amortPrincipal)}</td>
          <td style="text-align:right">${fmtNum(r.amortInterest)}</td>
          <td style="text-align:right;font-weight:bold">${fmtNum(r.amortTotal)}</td>
          <td style="text-align:right">${fmtNum(r.duePrincipal)}</td>
          <td style="text-align:right">${fmtNum(r.dueInterest)}</td>
          <td style="text-align:right;font-weight:bold">${fmtNum(r.dueTotal)}</td>
          <td>${escapeHtml(r.loan.dueDate || '')}</td>
        </tr>`
      )
      .join('\n');

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8" />
<style>
  body { font-family: Arial, sans-serif; font-size: 11px; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #d4d4d8; padding: 4px 6px; }
  th { background: #f4f4f5; font-weight: bold; text-align: center; }
  .totals { background: #ecfdf5; font-weight: bold; }
</style></head><body>
<table>
  <tr><td colspan="14" style="font-size:14px;font-weight:bold;text-align:center;border:none">${escapeHtml(orgName.toUpperCase())}</td></tr>
  <tr><td colspan="14" style="font-size:11px;font-weight:bold;text-align:center;border:none;padding-bottom:8px">STATEMENT OF ACCOUNT — AS OF ${escapeHtml(today)}</td></tr>
  <tr>
    <th>#</th><th>Name</th><th>Date Granted</th><th>Loan Type</th><th>App #</th>
    <th>Principal</th><th>Scheduled Int.</th>
    <th>Amort. Principal</th><th>Amort. Interest</th><th>Amort. Total</th>
    <th>Balance Due Principal</th><th>Balance Due Interest</th><th>Total Due</th><th>Due Date</th>
  </tr>
  ${bodyRows}
  <tr class="totals">
    <td colspan="5">TOTAL (${filteredRows.length} loans)</td>
    <td style="text-align:right">${fmtNum(totals.begPrincipal)}</td>
    <td style="text-align:right">${fmtNum(totals.begInterest)}</td>
    <td style="text-align:right">${fmtNum(totals.amortPrincipal)}</td>
    <td style="text-align:right">${fmtNum(totals.amortInterest)}</td>
    <td style="text-align:right">${fmtNum(totals.amortTotal)}</td>
    <td style="text-align:right">${fmtNum(totals.duePrincipal)}</td>
    <td style="text-align:right">${fmtNum(totals.dueInterest)}</td>
    <td style="text-align:right">${fmtNum(totals.dueTotal)}</td>
    <td></td>
  </tr>
</table></body></html>`;

    const blob = new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${orgName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-statement-of-account-${today}.xls`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section
      data-testid="coop-soa-table"
      className="rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xs overflow-hidden"
    >
      <div className="p-4 sm:p-5 border-b border-zinc-200/80 dark:border-zinc-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              Cooperative Statement of Account
            </h2>
            <Badge variant="emerald" size="sm">
              {filteredRows.length} loan{filteredRows.length === 1 ? '' : 's'}
            </Badge>
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            Beginning principal &amp; scheduled interest, amortization paid, and remaining balance due per contract.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-56">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Borrower, App #, type..."
              data-testid="soa-search-input"
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
            />
          </div>

          <select
            aria-label="Filter by loan type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-800 dark:text-zinc-100"
          >
            <option value="all">All types</option>
            {loanTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'paid')}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-800 dark:text-zinc-100"
          >
            <option value="all">All statuses</option>
            <option value="active">Active due</option>
            <option value="paid">Paid off</option>
          </select>

          <Button
            variant="outline"
            size="sm"
            onClick={handleExportExcel}
            icon={<Download className="w-3.5 h-3.5" />}
            data-testid="export-soa-excel"
          >
            Export Excel
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead>
            <tr className="bg-zinc-50 dark:bg-zinc-950/60 border-b border-zinc-200 dark:border-zinc-800 text-[11px] text-zinc-500 dark:text-zinc-400">
              <th className="py-2.5 px-3 text-left font-semibold whitespace-nowrap">Borrower</th>
              <th className="py-2.5 px-2.5 text-left font-semibold whitespace-nowrap">Granted / Type</th>
              <th className="py-2.5 px-2.5 text-right font-semibold whitespace-nowrap">Principal</th>
              <th className="py-2.5 px-2.5 text-right font-semibold whitespace-nowrap">Sched. Int.</th>
              <th className="py-2.5 px-2.5 text-right font-semibold whitespace-nowrap">Paid Prin.</th>
              <th className="py-2.5 px-2.5 text-right font-semibold whitespace-nowrap">Paid Int.</th>
              <th className="py-2.5 px-2.5 text-right font-semibold whitespace-nowrap text-zinc-800 dark:text-zinc-200">Due Prin.</th>
              <th className="py-2.5 px-2.5 text-right font-semibold whitespace-nowrap text-amber-700 dark:text-amber-400">Due Int.</th>
              <th className="py-2.5 px-3 text-right font-semibold whitespace-nowrap text-emerald-700 dark:text-emerald-400">Total Due</th>
              <th className="py-2.5 px-2.5 text-left font-semibold whitespace-nowrap">Due Date</th>
              <th className="py-2.5 px-3 text-right font-semibold whitespace-nowrap">Actions</th>
            </tr>
            <tr className="bg-emerald-50/70 dark:bg-emerald-950/20 border-b border-emerald-200/70 dark:border-emerald-900/50 font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
              <td colSpan={2} className="py-2 px-3 font-sans text-[11px] uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                Summary Totals ({filteredRows.length})
              </td>
              <td className="py-2 px-2.5 text-right">{formatCurrency(totals.begPrincipal)}</td>
              <td className="py-2 px-2.5 text-right">{formatCurrency(totals.begInterest)}</td>
              <td className="py-2 px-2.5 text-right">{formatCurrency(totals.amortPrincipal)}</td>
              <td className="py-2 px-2.5 text-right">{formatCurrency(totals.amortInterest)}</td>
              <td className="py-2 px-2.5 text-right">{formatCurrency(totals.duePrincipal)}</td>
              <td className="py-2 px-2.5 text-right text-amber-700 dark:text-amber-400">{formatCurrency(totals.dueInterest)}</td>
              <td className="py-2 px-3 text-right text-emerald-800 dark:text-emerald-300">{formatCurrency(totals.dueTotal)}</td>
              <td colSpan={2} />
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {filteredRows.map((r) => (
              <tr
                key={r.loan.id}
                className={cn(
                  'hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40 transition-colors',
                  r.isPaid && 'bg-zinc-50/40 dark:bg-zinc-900/30 text-zinc-500'
                )}
              >
                <td className="py-2.5 px-3 whitespace-nowrap">
                  <div className="font-medium text-zinc-900 dark:text-zinc-100">{r.loan.borrowerName}</div>
                  {r.loan.applicationNo && (
                    <div className="text-[10px] font-mono text-zinc-400">App #{r.loan.applicationNo}</div>
                  )}
                </td>
                <td className="py-2.5 px-2.5 whitespace-nowrap">
                  <div className="flex items-center gap-1.5">
                    {r.loan.loanType && (
                      <Badge variant="zinc" size="sm" className="capitalize">
                        {r.loan.loanType}
                      </Badge>
                    )}
                    {r.isPaid && (
                      <Badge variant="emerald" size="sm">
                        Paid
                      </Badge>
                    )}
                  </div>
                  <div className="text-[10px] text-zinc-400 mt-0.5">{formatDate(r.loan.startDate)}</div>
                </td>
                <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">{formatCurrency(r.begPrincipal)}</td>
                <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-zinc-600 dark:text-zinc-400">{formatCurrency(r.begInterest)}</td>
                <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {r.amortPrincipal > 0 ? formatCurrency(r.amortPrincipal) : '—'}
                </td>
                <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                  {r.amortInterest > 0 ? formatCurrency(r.amortInterest) : '—'}
                </td>
                <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                  {formatCurrency(r.duePrincipal)}
                </td>
                <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                  {formatCurrency(r.dueInterest)}
                </td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-zinc-950 dark:text-zinc-50">
                  {formatCurrency(r.dueTotal)}
                </td>
                <td className="py-2.5 px-2.5 whitespace-nowrap text-zinc-500 dark:text-zinc-400">
                  {r.loan.dueDate ? formatDate(r.loan.dueDate) : '—'}
                </td>
                <td className="py-2.5 px-3 text-right whitespace-nowrap">
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onViewLedger?.(r.loan)}
                      title="View payment ledger"
                      className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                    >
                      <History className="w-3.5 h-3.5" />
                    </button>
                    {isTreasurer && !r.isPaid && (
                      <button
                        type="button"
                        onClick={() => onRecordPayment?.(r.loan)}
                        title="Record amortization payment"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
                      >
                        <Banknote className="w-3 h-3" />
                        Pay
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};
