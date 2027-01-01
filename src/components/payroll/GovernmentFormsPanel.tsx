import React, { useMemo, useState } from 'react';
import { Printer, CheckCircle2, AlertTriangle, FileText } from 'lucide-react';
import { buildGovernmentForms } from '../../services/payrollEngine';
import { formatCurrency } from '../../utils/formatters';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../common/Card';
import type { PayrollEntry, PayrollRun } from '../../types';
import { cn } from '../../utils/cn';

export interface GovernmentFormsPanelProps {
  run: PayrollRun;
  entries: PayrollEntry[];
  offices: string[];
  currency: string;
  organizationName: string;
}

export const GovernmentFormsPanel: React.FC<GovernmentFormsPanelProps> = ({
  run,
  entries,
  offices,
  currency,
  organizationName,
}) => {
  const [selectedOffice, setSelectedOffice] = useState<string>('ALL');
  const [activeForm, setActiveForm] = useState<'obr' | 'dv' | 'jev'>('obr');

  const forms = useMemo(
    () => buildGovernmentForms(run, entries, selectedOffice),
    [run, entries, selectedOffice]
  );

  return (
    <div className="space-y-4" data-testid="government-forms-panel">
      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="forms-office-select" className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
            Office / Fund:
          </label>
          <select
            id="forms-office-select"
            value={selectedOffice}
            onChange={(e) => setSelectedOffice(e.target.value)}
            data-testid="forms-office-select"
            className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
          >
            <option value="ALL">All Offices (Consolidated)</option>
            {offices.map((off) => (
              <option key={off} value={off}>
                {off}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-lg bg-zinc-100 dark:bg-zinc-800 p-0.5 text-xs">
            {[
              { id: 'obr' as const, label: 'ObR (Annex A)' },
              { id: 'dv' as const, label: 'DV (Annex B)' },
              { id: 'jev' as const, label: 'JEV (Accounting)' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveForm(tab.id)}
                data-testid={`gov-form-tab-${tab.id}`}
                className={cn(
                  'px-3 py-1 rounded-md font-medium transition-colors cursor-pointer',
                  activeForm === tab.id
                    ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 shadow-2xs font-semibold'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900'
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={() => window.print()}
          icon={<Printer className="w-3.5 h-3.5" />}
        >
          Print / Save PDF
        </Button>
      </div>

      {/* Form 1: ObR (Annex A - Obligation Request) */}
      {activeForm === 'obr' && (
        <Card className="border-zinc-200 dark:border-zinc-800" data-testid="obr-form-card">
          <CardHeader className="border-b border-zinc-200/80 dark:border-zinc-800 pb-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-zinc-500">
                  Republic of the Philippines · Province of Misamis Oriental
                </p>
                <CardTitle className="text-base mt-0.5">
                  OBLIGATION REQUEST (ObR) — {organizationName}
                </CardTitle>
                <CardDescription>
                  Annex A · {forms.officeLabel} · {forms.periodLabel}
                </CardDescription>
              </div>
              <Badge variant="zinc" size="sm">Annex A</Badge>
            </div>
          </CardHeader>
          <CardContent className="pt-4 space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800">
              <div>
                <span className="text-zinc-500 block">Payee</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">{forms.payeeSummary}</span>
              </div>
              <div>
                <span className="text-zinc-500 block">Office / Responsibility Center</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">{forms.officeLabel}</span>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-zinc-50 dark:bg-zinc-950 border-b border-zinc-200 dark:border-zinc-800 text-[11px] uppercase text-zinc-500">
                    <th className="py-2 px-3">Account Code</th>
                    <th className="py-2 px-3">Particulars</th>
                    <th className="py-2 px-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
                  {forms.obrLines.map((line) => (
                    <tr key={line.accountCode}>
                      <td className="py-2 px-3 font-mono text-zinc-600 dark:text-zinc-400">{line.accountCode}</td>
                      <td className="py-2 px-3 text-zinc-900 dark:text-zinc-100">{line.label}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
                        {formatCurrency(line.amount, currency)}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-emerald-50/60 dark:bg-emerald-950/20 font-bold">
                    <td className="py-2.5 px-3" colSpan={2}>
                      TOTAL OBLIGATION REQUESTED (Salaries + Allowances + Govt Shares)
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-800 dark:text-emerald-300">
                      {formatCurrency(forms.obrTotal, currency)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Form 2: DV (Annex B - Disbursement Voucher) */}
      {activeForm === 'dv' && (
        <Card className="border-zinc-200 dark:border-zinc-800" data-testid="dv-form-card">
          <CardHeader className="border-b border-zinc-200/80 dark:border-zinc-800 pb-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-zinc-500">
                  Republic of the Philippines · Province of Misamis Oriental
                </p>
                <CardTitle className="text-base mt-0.5">
                  DISBURSEMENT VOUCHER (DV) — {organizationName}
                </CardTitle>
                <CardDescription>
                  Annex B · Mode of Payment: Land Bank of the Philippines (ATM / Check)
                </CardDescription>
              </div>
              <Badge variant="zinc" size="sm">Annex B</Badge>
            </div>
          </CardHeader>
          <CardContent className="pt-4 space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800">
              <div>
                <span className="text-zinc-500 block">Payee</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  LAND BANK OF THE PHILIPPINES ({forms.payeeSummary})
                </span>
              </div>
              <div>
                <span className="text-zinc-500 block">Office</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">{forms.officeLabel}</span>
              </div>
            </div>

            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <span className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5" />
                  Explanation
                </span>
                <p className="text-sm text-zinc-900 dark:text-zinc-100">{forms.dvExplanation}</p>
              </div>
              <div className="text-left sm:text-right shrink-0">
                <span className="text-[11px] uppercase tracking-wider text-zinc-500 block">
                  Net Amount Payable
                </span>
                <span className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(forms.dvNetAmount, currency)}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Form 3: JEV (Journal Entry Voucher) */}
      {activeForm === 'jev' && (
        <Card className="border-zinc-200 dark:border-zinc-800" data-testid="jev-form-card">
          <CardHeader className="border-b border-zinc-200/80 dark:border-zinc-800 pb-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-zinc-500">
                  LGU Accounting · General Fund
                </p>
                <CardTitle className="text-base mt-0.5">
                  JOURNAL ENTRY VOUCHER (JEV) — {forms.officeLabel}
                </CardTitle>
                <CardDescription>
                  To record payroll obligations, remittances, and net disbursement for {forms.periodLabel}
                </CardDescription>
              </div>
              {forms.isBalanced ? (
                <Badge variant="emerald" size="sm" dot>
                  <CheckCircle2 className="w-3 h-3 mr-1 inline" />
                  Balanced (Dr = Cr)
                </Badge>
              ) : (
                <Badge variant="rose" size="sm">
                  <AlertTriangle className="w-3 h-3 mr-1 inline" />
                  Unbalanced
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="pt-4 text-xs">
            <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-zinc-50 dark:bg-zinc-950 border-b border-zinc-200 dark:border-zinc-800 text-[11px] uppercase text-zinc-500">
                    <th className="py-2 px-3">Accounts &amp; Explanation</th>
                    <th className="py-2 px-3">Account Code</th>
                    <th className="py-2 px-3 text-right">Debit</th>
                    <th className="py-2 px-3 text-right">Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
                  {forms.jevLines.map((line, idx) => (
                    <tr key={`${line.accountCode}-${idx}`}>
                      <td className="py-2 px-3 whitespace-pre text-zinc-900 dark:text-zinc-100">
                        {line.accountName}
                      </td>
                      <td className="py-2 px-3 font-mono text-zinc-500">{line.accountCode}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                        {line.debit > 0 ? formatCurrency(line.debit, currency) : ''}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                        {line.credit > 0 ? formatCurrency(line.credit, currency) : ''}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-zinc-100/80 dark:bg-zinc-800/80 font-bold">
                    <td className="py-2.5 px-3" colSpan={2}>
                      TOTAL
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatCurrency(forms.jevTotalDebit, currency)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatCurrency(forms.jevTotalCredit, currency)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
};
