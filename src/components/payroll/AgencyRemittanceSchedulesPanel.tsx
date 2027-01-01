import React, { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import {
  AGENCY_SCHEDULE_TABS,
  buildAgencyEmployeeSchedule,
  buildAgencyScheduleExcelHtml,
  summarizePayrollEntries,
  type AgencyScheduleKey,
} from '../../services/payrollEngine';
import { useToast } from '../../context/ToastContext';
import { downloadFile } from '../../utils/exportUtils';
import { formatCurrency } from '../../utils/formatters';
import { Button } from '../common/Button';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../common/Card';
import type { PayrollEmployee, PayrollEntry, PayrollRun, PayrollSignatories } from '../../types';
import { cn } from '../../utils/cn';

export interface AgencyRemittanceSchedulesPanelProps {
  run: PayrollRun;
  entries: PayrollEntry[];
  employees: PayrollEmployee[];
  currency: string;
  signatories: PayrollSignatories;
}

export const AgencyRemittanceSchedulesPanel: React.FC<AgencyRemittanceSchedulesPanelProps> = ({
  run,
  entries,
  employees,
  currency,
  signatories,
}) => {
  const { showToast } = useToast();
  const fullRunSummary = useMemo(() => summarizePayrollEntries(entries), [entries]);

  const availableAgencies = useMemo(() => {
    return AGENCY_SCHEDULE_TABS.filter((tab) => {
      const report = buildAgencyEmployeeSchedule(entries, employees, tab.key);
      return report.rows.length > 0;
    });
  }, [entries, employees]);

  const [selectedAgency, setSelectedAgency] = useState<AgencyScheduleKey>(
    () => availableAgencies[0]?.key || 'gsis'
  );

  const activeKey: AgencyScheduleKey = availableAgencies.some((a) => a.key === selectedAgency)
    ? selectedAgency
    : availableAgencies[0]?.key || 'gsis';

  const schedule = useMemo(
    () => buildAgencyEmployeeSchedule(entries, employees, activeKey),
    [entries, employees, activeKey]
  );

  const handleExportSchedule = () => {
    const html = buildAgencyScheduleExcelHtml(run, schedule, signatories);
    downloadFile(
      html,
      `remittance-${schedule.agencyKey}-${run.periodKey}.xls`,
      'application/vnd.ms-excel'
    );
    showToast(`Exported ${schedule.agencyTitle} (.xls).`, 'success');
  };

  return (
    <div className="space-y-5" data-testid="payroll-remittances-tab">
      {/* Per-Employee Agency Schedule (Interactive) */}
      <Card className="border-zinc-200/80 dark:border-zinc-800" data-testid="agency-schedule-card">
        <CardHeader className="pb-3 border-b border-zinc-200/70 dark:border-zinc-800">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <CardTitle className="text-sm">Per-Employee Agency Remittance Schedules</CardTitle>
              <CardDescription>
                Pick any agency or bank to view and export its exact employee-level remittance billing list for {run.periodLabel}
              </CardDescription>
            </div>
            <div className="flex items-center gap-2 print:hidden">
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportSchedule}
                disabled={schedule.rows.length === 0}
                data-testid="export-agency-schedule-btn"
                icon={<Download className="w-3.5 h-3.5" />}
              >
                Export Excel (.xls)
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => window.print()}
                disabled={schedule.rows.length === 0}
                icon={<Printer className="w-3.5 h-3.5" />}
              >
                Print Schedule
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 pt-3 print:hidden">
            {availableAgencies.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setSelectedAgency(tab.key)}
                data-testid={`agency-pill-${tab.key}`}
                className={cn(
                  'px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer',
                  activeKey === tab.key
                    ? 'bg-emerald-700 text-white border-emerald-700 dark:bg-emerald-600 dark:border-emerald-600'
                    : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:border-zinc-400'
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </CardHeader>

        <CardContent className="pt-4">
          {schedule.rows.length === 0 ? (
            <p className="text-xs text-zinc-500 py-4 text-center">
              No deductions recorded for this agency in {run.periodLabel}.
            </p>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {schedule.agencyTitle} ({schedule.rows.length} employees)
                </span>
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                  Total Remittance: {formatCurrency(schedule.grandTotal, currency)}
                </span>
              </div>

              <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-zinc-50 dark:bg-zinc-950 border-b border-zinc-200 dark:border-zinc-800 text-[11px] uppercase text-zinc-500">
                      <th className="py-2 px-2.5">#</th>
                      <th className="py-2 px-2.5">Employee</th>
                      <th className="py-2 px-2">Office</th>
                      <th className="py-2 px-2">{schedule.idColumnLabel}</th>
                      {schedule.totalEmployeeShare > 0 && <th className="py-2 px-2 text-right">PS</th>}
                      {schedule.totalGovtShare > 0 && <th className="py-2 px-2 text-right">GS</th>}
                      {schedule.totalEcc > 0 && <th className="py-2 px-2 text-right">ECC</th>}
                      {schedule.totalLoans > 0 && <th className="py-2 px-2 text-right">Loans / Ded.</th>}
                      {schedule.totalLoans > 0 && <th className="py-2 px-2">Details</th>}
                      <th className="py-2 px-2.5 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
                    {schedule.rows.map((row, idx) => (
                      <tr key={row.entryId}>
                        <td className="py-1.5 px-2.5 font-mono text-zinc-400">{idx + 1}</td>
                        <td className="py-1.5 px-2.5 font-medium text-zinc-900 dark:text-zinc-100">
                          {row.employeeName}
                        </td>
                        <td className="py-1.5 px-2 text-zinc-500">{row.office}</td>
                        <td className="py-1.5 px-2 font-mono text-zinc-500">{row.idNumber || '—'}</td>
                        {schedule.totalEmployeeShare > 0 && (
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                            {formatCurrency(row.employeeShare, currency)}
                          </td>
                        )}
                        {schedule.totalGovtShare > 0 && (
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums text-zinc-500">
                            {formatCurrency(row.govtShare, currency)}
                          </td>
                        )}
                        {schedule.totalEcc > 0 && (
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums text-zinc-500">
                            {formatCurrency(row.ecc, currency)}
                          </td>
                        )}
                        {schedule.totalLoans > 0 && (
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                            {formatCurrency(row.loansTotal, currency)}
                          </td>
                        )}
                        {schedule.totalLoans > 0 && (
                          <td className="py-1.5 px-2 text-[11px] text-zinc-500">
                            {row.loanBreakdown.map((l) => `${l.label} ${formatCurrency(l.amount, currency)}`).join(' · ')}
                          </td>
                        )}
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums font-semibold text-zinc-950 dark:text-zinc-50">
                          {formatCurrency(row.totalRemittance, currency)}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-zinc-100/80 dark:bg-zinc-800/70 font-bold">
                      <td className="py-2 px-2.5" colSpan={4}>
                        TOTAL ({schedule.rows.length} employees)
                      </td>
                      {schedule.totalEmployeeShare > 0 && (
                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                          {formatCurrency(schedule.totalEmployeeShare, currency)}
                        </td>
                      )}
                      {schedule.totalGovtShare > 0 && (
                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                          {formatCurrency(schedule.totalGovtShare, currency)}
                        </td>
                      )}
                      {schedule.totalEcc > 0 && (
                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                          {formatCurrency(schedule.totalEcc, currency)}
                        </td>
                      )}
                      {schedule.totalLoans > 0 && (
                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                          {formatCurrency(schedule.totalLoans, currency)}
                        </td>
                      )}
                      {schedule.totalLoans > 0 && <td />}
                      <td className="py-2 px-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatCurrency(schedule.grandTotal, currency)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Consolidated Summary Table */}
      <Card className="border-zinc-200/80 dark:border-zinc-800 print:hidden">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Consolidated Remittance Summary</CardTitle>
          <CardDescription>All payroll deductions and employer government shares for {run.periodLabel}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[11px] uppercase text-zinc-500">
                  <th className="py-2 pr-3">Agency / Payable</th>
                  <th className="py-2 px-2">Account Code</th>
                  <th className="py-2 px-2 text-right">Employees</th>
                  <th className="py-2 px-2 text-right">Employee Share</th>
                  <th className="py-2 px-2 text-right">Govt Share</th>
                  <th className="py-2 pl-2 text-right">Total Remittance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
                {fullRunSummary.remittances.map((rem) => (
                  <tr
                    key={rem.key}
                    className={rem.key === 'necco' ? 'bg-emerald-50/40 dark:bg-emerald-950/15' : ''}
                  >
                    <td className="py-2 pr-3 font-medium text-zinc-900 dark:text-zinc-100">{rem.label}</td>
                    <td className="py-2 px-2 font-mono text-zinc-500">{rem.jevCode}</td>
                    <td className="py-2 px-2 text-right font-mono">{rem.employeeCount}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums">
                      {formatCurrency(rem.employeeShare, currency)}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-zinc-500">
                      {rem.govtShare > 0 ? formatCurrency(rem.govtShare, currency) : '—'}
                    </td>
                    <td className="py-2 pl-2 text-right font-mono tabular-nums font-semibold text-zinc-950 dark:text-zinc-50">
                      {formatCurrency(rem.totalRemittance, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Office Grand Totals */}
      <Card className="border-zinc-200/80 dark:border-zinc-800 print:hidden">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Totals by Office (Grand Total Sheet)</CardTitle>
          <CardDescription>Per-office gross pay, deductions, NECCO deduction, and net payroll disbursed</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[11px] uppercase text-zinc-500">
                  <th className="py-2 pr-3">Office</th>
                  <th className="py-2 px-2 text-right">Personnel</th>
                  <th className="py-2 px-2 text-right">Gross Pay</th>
                  <th className="py-2 px-2 text-right">Deductions</th>
                  <th className="py-2 px-2 text-right">NECCO</th>
                  <th className="py-2 pl-2 text-right">Net Received</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
                {fullRunSummary.officeTotals.map((o) => (
                  <tr key={o.office}>
                    <td className="py-2 pr-3 font-semibold text-zinc-900 dark:text-zinc-100">{o.office}</td>
                    <td className="py-2 px-2 text-right font-mono">{o.employeeCount}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums">
                      {formatCurrency(o.grossEarnings, currency)}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                      {formatCurrency(o.totalEmployeeDeductions, currency)}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatCurrency(o.neccoTotal, currency)}
                    </td>
                    <td className="py-2 pl-2 text-right font-mono tabular-nums font-bold">
                      {formatCurrency(o.netReceived, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
