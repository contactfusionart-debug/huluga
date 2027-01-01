import React, { useMemo, useState } from 'react';
import { Download, Plus, Search, Table2 } from 'lucide-react';
import { useData } from '../../context/DataContext';
import { Button } from '../common/Button';
import {
  buildCoopReconciliation,
  buildCoopReconciliationExcelHtml,
  type CoopEntryCategory,
} from '../../services/coopAccounting';
import { formatCurrency, toISODateString } from '../../utils/formatters';

export interface CoopReconciliationSheetProps {
  onQuickRecord?: (memberId: string, category: CoopEntryCategory) => void;
}

export const CoopReconciliationSheet: React.FC<CoopReconciliationSheetProps> = ({
  onQuickRecord,
}) => {
  const { members, fundEntries, settings } = useData();
  const [search, setSearch] = useState('');
  const [onlyNonZero, setOnlyNonZero] = useState(false);

  const currency = settings.currencySymbol || '₱';
  const orgName = settings.organizationName || 'Credit Cooperative';

  const summary = useMemo(
    () => buildCoopReconciliation(members, fundEntries),
    [members, fundEntries]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return summary.rows.filter((r) => {
      if (onlyNonZero && r.totalEquity === 0 && r.totalShare === 0 && r.savingsDeposited === 0) {
        return false;
      }
      if (!q) return true;
      return r.memberName.toLowerCase().includes(q);
    });
  }, [summary.rows, search, onlyNonZero]);

  const exportExcel = () => {
    const today = toISODateString(new Date());
    const html = buildCoopReconciliationExcelHtml(orgName, today, summary);
    const blob = new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${orgName.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-share-savings-${today}.xls`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const fmtCell = (val: number) => {
    if (!val) return <span className="text-zinc-300 dark:text-zinc-700">—</span>;
    if (val < 0) {
      return (
        <span className="text-rose-600 dark:text-rose-400">
          ({formatCurrency(Math.abs(val), currency)})
        </span>
      );
    }
    return formatCurrency(val, currency);
  };

  return (
    <section
      data-testid="coop-reconciliation-sheet"
      className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden"
    >
      {/* Header bar */}
      <div className="p-4 border-b border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Table2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Capital Share &amp; Savings Reconciliation Sheet
            </h2>
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            Member-by-member Initial Share, Additional Share, Subs Capital, CBU, and Savings Deposits/Withdrawals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search member..."
              className="h-9 pl-8 pr-3 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
          <label className="inline-flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-400 cursor-pointer select-none px-2">
            <input
              type="checkbox"
              checked={onlyNonZero}
              onChange={(e) => setOnlyNonZero(e.target.checked)}
              className="rounded border-zinc-300 text-emerald-700 focus:ring-emerald-600"
            />
            With balances only
          </label>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={exportExcel}
            icon={<Download className="w-3.5 h-3.5" />}
            data-testid="coop-export-xls-btn"
          >
            Export Excel (.xls)
          </Button>
        </div>
      </div>

      {/* Scrollable spreadsheet table */}
      <div className="overflow-x-auto">
        <table className="w-full text-xs border-collapse">
          <thead>
            {/* Summary Totals Top Row (mirrors Row 4 of cooperative sheet) */}
            <tr
              data-testid="coop-summary-totals-row"
              className="bg-emerald-50/70 dark:bg-emerald-950/30 border-b border-emerald-200/80 dark:border-emerald-900/60 font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100"
            >
              <td colSpan={2} className="px-3 py-2 font-sans text-[11px] text-emerald-900 dark:text-emerald-300">
                TOTALS ({summary.rows.length} members)
              </td>
              <td className="px-2.5 py-2 text-right">{fmtCell(summary.totalInitialShare)}</td>
              <td className="px-2.5 py-2 text-right">{fmtCell(summary.totalAdditionalShare)}</td>
              <td className="px-2.5 py-2 text-right">{fmtCell(summary.totalSubsCapital)}</td>
              <td className="px-2.5 py-2 text-right">{fmtCell(summary.totalCbu)}</td>
              <td className="px-2.5 py-2 text-right text-emerald-800 dark:text-emerald-300">
                {fmtCell(summary.totalShareCapital)}
              </td>
              <td className="px-2.5 py-2 text-right">{fmtCell(summary.totalSavingsDeposited)}</td>
              <td className="px-2.5 py-2 text-right">{fmtCell(summary.totalSavingsWithdrawn)}</td>
              <td className="px-2.5 py-2 text-right text-sky-800 dark:text-sky-300">
                {fmtCell(summary.totalNetSavings)}
              </td>
              <td className="px-3 py-2 text-right font-bold text-emerald-900 dark:text-emerald-200">
                {fmtCell(summary.grandTotalEquity)}
              </td>
              {onQuickRecord && <td className="px-2 py-2" />}
            </tr>
            <tr className="bg-zinc-50 dark:bg-zinc-800/70 border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300">
              <th className="px-3 py-2.5 text-left whitespace-nowrap">Date</th>
              <th className="px-3 py-2.5 text-left whitespace-nowrap">Name</th>
              <th className="px-2.5 py-2.5 text-right whitespace-nowrap">Initial / Prior</th>
              <th className="px-2.5 py-2.5 text-right whitespace-nowrap">Addl. Share</th>
              <th className="px-2.5 py-2.5 text-right whitespace-nowrap">Subs Capital</th>
              <th className="px-2.5 py-2.5 text-right whitespace-nowrap">CBU</th>
              <th className="px-2.5 py-2.5 text-right whitespace-nowrap bg-emerald-50/40 dark:bg-emerald-950/20">
                Total Share
              </th>
              <th className="px-2.5 py-2.5 text-right whitespace-nowrap">Savings</th>
              <th className="px-2.5 py-2.5 text-right whitespace-nowrap">Withdrawn</th>
              <th className="px-2.5 py-2.5 text-right whitespace-nowrap bg-sky-50/40 dark:bg-sky-950/20">
                Net Savings
              </th>
              <th className="px-3 py-2.5 text-right whitespace-nowrap">Total</th>
              {onQuickRecord && <th className="px-2 py-2.5 text-right whitespace-nowrap">Post</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {filteredRows.length === 0 ? (
              <tr>
                <td
                  colSpan={onQuickRecord ? 12 : 11}
                  className="px-4 py-8 text-center text-zinc-500 dark:text-zinc-400"
                >
                  {summary.rows.length === 0
                    ? 'No cooperative members yet. Enroll members in My Groups or Members to populate the reconciliation sheet.'
                    : 'No members match your search filter.'}
                </td>
              </tr>
            ) : (
              filteredRows.map((r) => (
                <tr
                  key={r.memberId}
                  data-testid={`coop-row-${r.memberId}`}
                  className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40 transition-colors"
                >
                  <td className="px-3 py-2 font-mono text-[11px] text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                    {r.joinedDate || '—'}
                  </td>
                  <td className="px-3 py-2 font-medium text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                    {r.memberName}
                  </td>
                  <td className="px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                    {fmtCell(r.initialShare)}
                  </td>
                  <td className="px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                    {fmtCell(r.additionalShare)}
                  </td>
                  <td className="px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                    {fmtCell(r.subsCapital)}
                  </td>
                  <td className="px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                    {fmtCell(r.cbu)}
                  </td>
                  <td className="px-2.5 py-2 text-right font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100 bg-emerald-50/25 dark:bg-emerald-950/15 whitespace-nowrap">
                    {fmtCell(r.totalShare)}
                  </td>
                  <td className="px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                    {fmtCell(r.savingsDeposited)}
                  </td>
                  <td className="px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                    {fmtCell(r.savingsWithdrawn)}
                  </td>
                  <td className="px-2.5 py-2 text-right font-mono tabular-nums font-semibold bg-sky-50/25 dark:bg-sky-950/15 whitespace-nowrap">
                    {fmtCell(r.netSavings)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-zinc-950 dark:text-zinc-50 whitespace-nowrap">
                    {fmtCell(r.totalEquity)}
                  </td>
                  {onQuickRecord && (
                    <td className="px-2 py-2 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onQuickRecord(r.memberId, 'coop_subs_capital')}
                        title={`Post share or savings for ${r.memberName}`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-zinc-200 dark:border-zinc-700 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        Add
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
};
