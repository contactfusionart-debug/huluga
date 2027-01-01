import React, { useMemo, useState } from 'react';
import { Printer, Download, ReceiptText, Landmark, Search, AlertCircle } from 'lucide-react';
import {
  DEDUCTION_FIELDS,
  buildLandBankAdvice,
  buildLandBankAdviceCsv,
  buildLandBankAdviceExcelHtml,
  filterEntriesByFundScope,
} from '../../services/payrollEngine';
import { useToast } from '../../context/ToastContext';
import { downloadFile } from '../../utils/exportUtils';
import { formatCurrency } from '../../utils/formatters';
import { addMoney } from '../../utils/money';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../common/Card';
import type { PayrollEmployee, PayrollEntry, PayrollRun, PayrollSignatories } from '../../types';
import { cn } from '../../utils/cn';

export interface PayslipsAndBankPanelProps {
  run: PayrollRun;
  entries: PayrollEntry[];
  employees: PayrollEmployee[];
  offices: string[];
  currency: string;
  signatories: PayrollSignatories;
  initialSubView?: 'payslips' | 'lbp';
  focusedEntryId?: string | null;
  onClearFocus?: () => void;
}

export const PayslipsAndBankPanel: React.FC<PayslipsAndBankPanelProps> = ({
  run,
  entries,
  employees,
  offices,
  currency,
  signatories,
  initialSubView = 'payslips',
  focusedEntryId,
  onClearFocus,
}) => {
  const { showToast } = useToast();
  const [subView, setSubView] = useState<'payslips' | 'lbp'>(initialSubView);
  const [scope, setScope] = useState<string>('ALL');
  const [search, setSearch] = useState<string>('');

  const hasLdc = useMemo(
    () =>
      entries.some((e) =>
        ['local', 'devolved', 'casual'].includes((e.office || '').toLowerCase())
      ),
    [entries]
  );

  const visiblePayslips = useMemo(() => {
    if (focusedEntryId) {
      const single = entries.filter((e) => e.id === focusedEntryId);
      if (single.length > 0) return single;
    }
    const scoped = filterEntriesByFundScope(entries, scope);
    const q = search.trim().toLowerCase();
    if (!q) return scoped;
    return scoped.filter(
      (e) =>
        e.employeeName.toLowerCase().includes(q) ||
        (e.position || '').toLowerCase().includes(q) ||
        e.office.toLowerCase().includes(q)
    );
  }, [entries, focusedEntryId, scope, search]);

  const lbpAdvice = useMemo(
    () => buildLandBankAdvice(entries, employees, scope),
    [entries, employees, scope]
  );

  const handleExportLbpExcel = () => {
    const html = buildLandBankAdviceExcelHtml(run, lbpAdvice, signatories);
    downloadFile(
      html,
      `lbp-atm-advice-${run.periodKey}-${scope.toLowerCase()}.xls`,
      'application/vnd.ms-excel'
    );
    showToast(`Exported LandBank ATM Advice (.xls) for ${lbpAdvice.scopeLabel}.`, 'success');
  };

  const handleExportLbpCsv = () => {
    const csv = buildLandBankAdviceCsv(lbpAdvice);
    downloadFile(
      csv,
      `lbp-atm-advice-${run.periodKey}-${scope.toLowerCase()}.csv`,
      'text/csv;charset=utf-8'
    );
    showToast(`Exported LandBank ATM Advice (.csv) for ${lbpAdvice.scopeLabel}.`, 'success');
  };

  return (
    <div className="space-y-4" data-testid="payslips-and-bank-panel">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-zinc-100 dark:bg-zinc-800 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setSubView('payslips')}
              data-testid="subview-payslips-btn"
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1 rounded-md font-medium cursor-pointer transition-colors',
                subView === 'payslips'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 font-semibold shadow-2xs'
                  : 'text-zinc-600 dark:text-zinc-400'
              )}
            >
              <ReceiptText className="w-3.5 h-3.5" />
              Printable Payslips ({visiblePayslips.length})
            </button>
            <button
              type="button"
              onClick={() => setSubView('lbp')}
              data-testid="subview-lbp-btn"
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1 rounded-md font-medium cursor-pointer transition-colors',
                subView === 'lbp'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 font-semibold shadow-2xs'
                  : 'text-zinc-600 dark:text-zinc-400'
              )}
            >
              <Landmark className="w-3.5 h-3.5" />
              LandBank ATM Advice
            </button>
          </div>

          <select
            value={scope}
            onChange={(e) => {
              setScope(e.target.value);
              onClearFocus?.();
            }}
            data-testid="payslip-scope-select"
            className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
          >
            <option value="ALL">All Offices ({entries.length})</option>
            {hasLdc && <option value="LDC">LDC Consolidated (Local + Devolved + Casual)</option>}
            {offices.map((o) => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>

          {subView === 'payslips' && !focusedEntryId && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Filter employee..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
          )}

          {focusedEntryId && subView === 'payslips' && (
            <Button variant="outline" size="sm" onClick={onClearFocus}>
              Show All Employees
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {subView === 'lbp' && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportLbpCsv}
                data-testid="export-lbp-csv-btn"
                icon={<Download className="w-3.5 h-3.5" />}
              >
                Export CSV
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportLbpExcel}
                data-testid="export-lbp-excel-btn"
                icon={<Download className="w-3.5 h-3.5" />}
              >
                Export Excel (.xls)
              </Button>
            </>
          )}
          <Button
            variant="primary"
            size="sm"
            onClick={() => window.print()}
            icon={<Printer className="w-3.5 h-3.5" />}
          >
            {subView === 'payslips'
              ? `Print ${visiblePayslips.length === 1 ? 'Payslip' : `${visiblePayslips.length} Payslips`}`
              : 'Print Bank Advice'}
          </Button>
        </div>
      </div>

      {/* Sub-view A: Printable Payslips Grid */}
      {subView === 'payslips' ? (
        <div
          className="grid grid-cols-1 lg:grid-cols-2 gap-4 print:grid-cols-2"
          data-testid="payslips-grid"
        >
          {visiblePayslips.map((row) => {
            const gross = addMoney(row.amountEarned, row.pera, row.rata);
            const govtShares = addMoney(row.phicGs, row.gsisGs, row.gsisEcc, row.pagibigGs);
            const dedLines: Array<{ label: string; amount: number }> = [];
            if (row.withholdingTax > 0) dedLines.push({ label: 'Withholding Tax (BIR)', amount: row.withholdingTax });
            if (row.pagibigPs > 0) dedLines.push({ label: 'Pag-IBIG Premium (PS)', amount: row.pagibigPs });
            if (row.phicPs > 0) dedLines.push({ label: 'PhilHealth (PS)', amount: row.phicPs });
            if (row.gsisPs > 0) dedLines.push({ label: 'GSIS Life & Retirement (PS)', amount: row.gsisPs });
            for (const f of DEDUCTION_FIELDS) {
              const val = Number(row.deductions?.[f.key] || 0);
              if (val > 0) dedLines.push({ label: f.label, amount: val });
            }

            return (
              <div
                key={row.id}
                data-testid={`payslip-card-${row.id}`}
                className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3 text-xs break-inside-avoid print:border-zinc-400"
              >
                <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-zinc-200 dark:border-zinc-800">
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                      {signatories.lguName} · {signatories.municipality}
                    </p>
                    <h4 className="text-sm font-bold text-zinc-950 dark:text-zinc-50 mt-0.5">
                      {row.employeeName}
                    </h4>
                    <p className="text-[11px] text-zinc-500">
                      {row.position || 'Employee'} · Office: <strong>{row.office}</strong>
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <Badge variant="emerald" size="sm">PAYSLIP</Badge>
                    <p className="text-[11px] font-mono text-zinc-500 mt-1">{run.periodLabel}</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  {/* Earnings */}
                  <div className="space-y-1">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                      Earnings
                    </p>
                    <div className="flex justify-between">
                      <span className="text-zinc-600 dark:text-zinc-400">Basic Pay Earned</span>
                      <span className="font-mono tabular-nums">{formatCurrency(row.amountEarned, currency)}</span>
                    </div>
                    {row.pera > 0 && (
                      <div className="flex justify-between">
                        <span className="text-zinc-600 dark:text-zinc-400">PERA</span>
                        <span className="font-mono tabular-nums">{formatCurrency(row.pera, currency)}</span>
                      </div>
                    )}
                    {row.rata > 0 && (
                      <div className="flex justify-between">
                        <span className="text-zinc-600 dark:text-zinc-400">RATA</span>
                        <span className="font-mono tabular-nums">{formatCurrency(row.rata, currency)}</span>
                      </div>
                    )}
                    <div className="flex justify-between pt-1 border-t border-zinc-200/80 dark:border-zinc-800 font-semibold">
                      <span>Gross Pay</span>
                      <span className="font-mono tabular-nums">{formatCurrency(gross, currency)}</span>
                    </div>
                  </div>

                  {/* Deductions */}
                  <div className="space-y-1">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                      Deductions
                    </p>
                    {dedLines.length === 0 ? (
                      <p className="text-zinc-400 italic">No deductions</p>
                    ) : (
                      dedLines.map((d) => (
                        <div key={d.label} className="flex justify-between gap-2">
                          <span className="text-zinc-600 dark:text-zinc-400 truncate">{d.label}</span>
                          <span className="font-mono tabular-nums shrink-0">{formatCurrency(d.amount, currency)}</span>
                        </div>
                      ))
                    )}
                    <div className="flex justify-between pt-1 border-t border-zinc-200/80 dark:border-zinc-800 font-semibold text-amber-700 dark:text-amber-400">
                      <span>Total Deductions</span>
                      <span className="font-mono tabular-nums">{formatCurrency(row.totalDeductions, currency)}</span>
                    </div>
                  </div>
                </div>

                {/* Net Take Home */}
                <div className="rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/60 px-3 py-2 flex items-center justify-between">
                  <div>
                    <span className="text-[10px] uppercase tracking-wider font-semibold text-emerald-800 dark:text-emerald-300 block">
                      Net Amount Received
                    </span>
                    {govtShares > 0 && (
                      <span className="text-[10px] text-zinc-500">
                        Employer Govt Shares (memo): {formatCurrency(govtShares, currency)}
                      </span>
                    )}
                  </div>
                  <span className="text-base font-bold font-mono tabular-nums text-emerald-800 dark:text-emerald-300">
                    {formatCurrency(row.netReceived, currency)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Sub-view B: LandBank (LBP) ATM Payroll Advice */
        <Card className="border-zinc-200 dark:border-zinc-800" data-testid="lbp-advice-card">
          <CardHeader className="border-b border-zinc-200/80 dark:border-zinc-800 pb-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-zinc-500">
                  {signatories.lguName} · {signatories.municipality}
                </p>
                <CardTitle className="text-base mt-0.5">
                  ATM PAYROLL CREDIT ADVICE — {signatories.bankName}
                </CardTitle>
                <CardDescription>
                  Branch: {signatories.bankBranch} · Scope: {lbpAdvice.scopeLabel} · Period: {run.periodLabel}
                </CardDescription>
              </div>
              <div className="text-right">
                <span className="text-[11px] uppercase text-zinc-500 block">Total Credit Amount</span>
                <span className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(lbpAdvice.grandTotal, currency)}
                </span>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-4 space-y-4 text-xs">
            {lbpAdvice.missingAccountCount > 0 && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/20 px-3 py-2 text-amber-800 dark:text-amber-300 print:hidden">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>
                  {lbpAdvice.missingAccountCount} employee{lbpAdvice.missingAccountCount === 1 ? '' : 's'} have no LBP Account # recorded yet — add them anytime in the <strong>Roster</strong> tab.
                </span>
              </div>
            )}

            <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-zinc-50 dark:bg-zinc-950 border-b border-zinc-200 dark:border-zinc-800 text-[11px] uppercase text-zinc-500">
                    <th className="py-2 px-3">#</th>
                    <th className="py-2 px-3">Employee Name</th>
                    <th className="py-2 px-3">Office</th>
                    <th className="py-2 px-3">LBP Account No.</th>
                    <th className="py-2 px-3 text-right">Net Amount to Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
                  {lbpAdvice.rows.map((r, idx) => (
                    <tr key={r.entryId}>
                      <td className="py-1.5 px-3 font-mono text-zinc-400">{idx + 1}</td>
                      <td className="py-1.5 px-3 font-medium text-zinc-900 dark:text-zinc-100">{r.employeeName}</td>
                      <td className="py-1.5 px-3 text-zinc-500">{r.office}</td>
                      <td className="py-1.5 px-3 font-mono text-zinc-700 dark:text-zinc-300">
                        {r.lbpAccountNo || <span className="text-zinc-400 italic">Not set</span>}
                      </td>
                      <td className="py-1.5 px-3 text-right font-mono tabular-nums font-semibold">
                        {formatCurrency(r.netReceived, currency)}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-emerald-50/60 dark:bg-emerald-950/20 font-bold">
                    <td className="py-2.5 px-3" colSpan={4}>
                      GRAND TOTAL ({lbpAdvice.rows.length} personnel)
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-800 dark:text-emerald-300">
                      {formatCurrency(lbpAdvice.grandTotal, currency)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3.5 text-center space-y-4">
                <p className="text-[11px] font-semibold uppercase text-zinc-500 text-left">Certified Correct:</p>
                <div className="pt-4 border-t border-dashed border-zinc-300 dark:border-zinc-700">
                  <p className="font-bold text-zinc-950 dark:text-zinc-50">{signatories.treasurerName}</p>
                  <p className="text-[11px] text-zinc-500">{signatories.treasurerTitle}</p>
                </div>
              </div>
              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3.5 text-center space-y-4">
                <p className="text-[11px] font-semibold uppercase text-zinc-500 text-left">Approved for Credit:</p>
                <div className="pt-4 border-t border-dashed border-zinc-300 dark:border-zinc-700">
                  <p className="font-bold text-zinc-950 dark:text-zinc-50">
                    {scope === 'SB' ? signatories.viceMayorName : signatories.mayorName}
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    {scope === 'SB' ? signatories.viceMayorTitle : signatories.mayorTitle}
                  </p>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
};
