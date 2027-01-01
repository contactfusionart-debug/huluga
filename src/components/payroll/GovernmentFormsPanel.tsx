import React, { useMemo, useState } from 'react';
import { Printer, CheckCircle2, AlertTriangle, FileText, Settings2 } from 'lucide-react';
import { buildGovernmentForms } from '../../services/payrollEngine';
import { savePayrollSignatories } from '../../services/payrollService';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { formatCurrency } from '../../utils/formatters';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { Modal } from '../common/Modal';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../common/Card';
import type { PayrollEntry, PayrollRun, PayrollSignatories } from '../../types';
import { cn } from '../../utils/cn';

export interface GovernmentFormsPanelProps {
  run: PayrollRun;
  entries: PayrollEntry[];
  offices: string[];
  currency: string;
  organizationName: string;
  signatories: PayrollSignatories;
  onSignatoriesSaved: (updated: PayrollSignatories) => void;
}

export const GovernmentFormsPanel: React.FC<GovernmentFormsPanelProps> = ({
  run,
  entries,
  offices,
  currency,
  signatories,
  onSignatoriesSaved,
}) => {
  const { dataSource } = useData();
  const { showToast } = useToast();

  const hasLdc = useMemo(
    () =>
      entries.some((e) =>
        ['local', 'devolved', 'casual'].includes((e.office || '').toLowerCase())
      ),
    [entries]
  );

  const [selectedOffice, setSelectedOffice] = useState<string>(hasLdc ? 'LDC' : 'ALL');
  const [activeForm, setActiveForm] = useState<'obr' | 'dv' | 'jev'>('obr');
  const [isSignatoryModalOpen, setIsSignatoryModalOpen] = useState(false);
  const [sigDraft, setSigDraft] = useState<PayrollSignatories>(signatories);
  const [isSavingSig, setIsSavingSig] = useState(false);

  const forms = useMemo(
    () => buildGovernmentForms(run, entries, selectedOffice),
    [run, entries, selectedOffice]
  );

  const approverName =
    forms.approverRole === 'vice_mayor' ? signatories.viceMayorName : signatories.mayorName;
  const approverTitle =
    forms.approverRole === 'vice_mayor' ? signatories.viceMayorTitle : signatories.mayorTitle;

  const openSignatories = () => {
    setSigDraft(signatories);
    setIsSignatoryModalOpen(true);
  };

  const handleSaveSignatories = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingSig(true);
    try {
      const saved = await savePayrollSignatories(sigDraft, dataSource);
      onSignatoriesSaved(saved);
      setIsSignatoryModalOpen(false);
      showToast('Updated LGU official signatories for ObR, DV, JEV & Bank Advice.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Could not save signatories.', 'error');
    } finally {
      setIsSavingSig(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="government-forms-panel">
      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor="forms-office-select"
            className="text-xs font-medium text-zinc-600 dark:text-zinc-400"
          >
            Voucher / Fund Scope:
          </label>
          <select
            id="forms-office-select"
            value={selectedOffice}
            onChange={(e) => setSelectedOffice(e.target.value)}
            data-testid="forms-office-select"
            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
          >
            {hasLdc && <option value="LDC">LDC Consolidated (Local + Devolved + Casual)</option>}
            <option value="ALL">All Offices (Grand Consolidated)</option>
            {offices.map((off) => (
              <option key={off} value={off}>
                {off === 'SB' ? 'SB (Sangguniang Bayan)' : off}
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

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={openSignatories}
            data-testid="edit-signatories-btn"
            icon={<Settings2 className="w-3.5 h-3.5" />}
          >
            Signatories
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => window.print()}
            icon={<Printer className="w-3.5 h-3.5" />}
          >
            Print / Save PDF
          </Button>
        </div>
      </div>

      {/* Form 1: ObR (Annex A - Obligation Request) */}
      {activeForm === 'obr' && (
        <Card className="border-zinc-200 dark:border-zinc-800" data-testid="obr-form-card">
          <CardHeader className="border-b border-zinc-200/80 dark:border-zinc-800 pb-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-zinc-500">
                  Republic of the Philippines · {signatories.province}
                </p>
                <CardTitle className="text-base mt-0.5">
                  OBLIGATION REQUEST (ObR) — {signatories.lguName}
                </CardTitle>
                <CardDescription>
                  Annex A · {signatories.municipality} · {forms.officeLabel} · {forms.periodLabel}
                </CardDescription>
              </div>
              <Badge variant="zinc" size="sm">Annex A</Badge>
            </div>
          </CardHeader>
          <CardContent className="pt-4 space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800">
              <div>
                <span className="text-zinc-500 block">Payee</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">{forms.payeeSummary}</span>
              </div>
              <div>
                <span className="text-zinc-500 block">Office / Responsibility Center</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">{forms.officeLabel}</span>
              </div>
              <div>
                <span className="text-zinc-500 block">Address</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">{signatories.municipality}</span>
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

            {/* Official ObR Signatory Boxes A & B */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2" data-testid="obr-signatories">
              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3.5 space-y-5">
                <div>
                  <p className="text-[11px] font-semibold uppercase text-zinc-500">A. Certified</p>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    Charges to appropriation/allotment necessary, lawful and under my direct supervision; supporting documents valid, proper and legal.
                  </p>
                </div>
                <div className="pt-4 border-t border-dashed border-zinc-300 dark:border-zinc-700 text-center">
                  <p className="font-bold text-zinc-950 dark:text-zinc-50">{approverName}</p>
                  <p className="text-[11px] text-zinc-500">{approverTitle}</p>
                </div>
              </div>
              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3.5 space-y-5">
                <div>
                  <p className="text-[11px] font-semibold uppercase text-zinc-500">B. Certified</p>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    Existence of available appropriation.
                  </p>
                </div>
                <div className="pt-4 border-t border-dashed border-zinc-300 dark:border-zinc-700 text-center">
                  <p className="font-bold text-zinc-950 dark:text-zinc-50">{signatories.budgetOfficerName}</p>
                  <p className="text-[11px] text-zinc-500">{signatories.budgetOfficerTitle}</p>
                </div>
              </div>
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
                  Republic of the Philippines · {signatories.province}
                </p>
                <CardTitle className="text-base mt-0.5">
                  DISBURSEMENT VOUCHER (DV) — {signatories.lguName}
                </CardTitle>
                <CardDescription>
                  Annex B · Mode of Payment: {signatories.bankName} (ATM / Check)
                </CardDescription>
              </div>
              <Badge variant="zinc" size="sm">Annex B</Badge>
            </div>
          </CardHeader>
          <CardContent className="pt-4 space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800">
              <div>
                <span className="text-zinc-500 block">Payee</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {signatories.bankName}
                </span>
                <span className="text-[11px] text-zinc-500 block">{forms.payeeSummary}</span>
              </div>
              <div>
                <span className="text-zinc-500 block">Office / Fund Group</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">{forms.officeLabel}</span>
              </div>
              <div>
                <span className="text-zinc-500 block">Bank Branch / Address</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">{signatories.bankBranch}</span>
              </div>
            </div>

            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1">
                  <span className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5" />
                    Explanation
                  </span>
                  <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    {forms.dvExplanation}
                  </p>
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

              {forms.dvOfficeBreakdown.length > 1 && (
                <div
                  className="pt-3 border-t border-zinc-200/80 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-3 gap-2"
                  data-testid="dv-office-breakdown"
                >
                  {forms.dvOfficeBreakdown.map((o) => (
                    <div
                      key={o.office}
                      className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200/70 dark:border-zinc-800"
                    >
                      <span className="font-medium text-zinc-700 dark:text-zinc-300">
                        {o.office} ({o.employeeCount})
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-zinc-950 dark:text-zinc-50">
                        {formatCurrency(o.netAmount, currency)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Official DV Signatory Boxes (Accountant, Treasurer, Mayor/Vice Mayor, Bank) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1" data-testid="dv-signatories">
              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3.5 space-y-4">
                <div>
                  <p className="text-[11px] font-semibold uppercase text-zinc-500">A. Certified</p>
                  <p className="text-[11px] text-zinc-500">
                    Allotment obligated for the purpose as indicated above; supporting documents complete.
                  </p>
                </div>
                <div className="pt-4 border-t border-dashed border-zinc-300 dark:border-zinc-700 text-center">
                  <p className="font-bold text-zinc-950 dark:text-zinc-50">{signatories.accountantName}</p>
                  <p className="text-[11px] text-zinc-500">{signatories.accountantTitle}</p>
                </div>
              </div>
              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3.5 space-y-4">
                <div>
                  <p className="text-[11px] font-semibold uppercase text-zinc-500">B. Certified</p>
                  <p className="text-[11px] text-zinc-500">Funds Available.</p>
                </div>
                <div className="pt-4 border-t border-dashed border-zinc-300 dark:border-zinc-700 text-center">
                  <p className="font-bold text-zinc-950 dark:text-zinc-50">{signatories.treasurerName}</p>
                  <p className="text-[11px] text-zinc-500">{signatories.treasurerTitle}</p>
                </div>
              </div>
              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3.5 space-y-4">
                <div>
                  <p className="text-[11px] font-semibold uppercase text-zinc-500">C. Approved for Payment</p>
                </div>
                <div className="pt-4 border-t border-dashed border-zinc-300 dark:border-zinc-700 text-center">
                  <p className="font-bold text-zinc-950 dark:text-zinc-50">{approverName}</p>
                  <p className="text-[11px] text-zinc-500">{approverTitle}</p>
                </div>
              </div>
              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3.5 space-y-4">
                <div>
                  <p className="text-[11px] font-semibold uppercase text-zinc-500">D. Received Payment</p>
                  <p className="text-[11px] text-zinc-500">Check / ADA No.: _______________ &nbsp; Date: ___________</p>
                </div>
                <div className="pt-4 border-t border-dashed border-zinc-300 dark:border-zinc-700 text-center">
                  <p className="font-bold text-zinc-950 dark:text-zinc-50">{signatories.bankName}</p>
                  <p className="text-[11px] text-zinc-500">{signatories.bankBranch}</p>
                </div>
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
                  {signatories.lguName} · {signatories.municipality} · General Fund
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
          <CardContent className="pt-4 space-y-4 text-xs">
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3.5 text-center space-y-4">
                <p className="text-[11px] font-semibold uppercase text-zinc-500 text-left">Prepared by:</p>
                <div className="pt-4 border-t border-dashed border-zinc-300 dark:border-zinc-700">
                  <p className="font-bold text-zinc-950 dark:text-zinc-50">{signatories.preparedByName}</p>
                  <p className="text-[11px] text-zinc-500">{signatories.preparedByTitle}</p>
                </div>
              </div>
              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3.5 text-center space-y-4">
                <p className="text-[11px] font-semibold uppercase text-zinc-500 text-left">Approved by:</p>
                <div className="pt-4 border-t border-dashed border-zinc-300 dark:border-zinc-700">
                  <p className="font-bold text-zinc-950 dark:text-zinc-50">{signatories.accountantName}</p>
                  <p className="text-[11px] text-zinc-500">{signatories.accountantTitle}</p>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Edit LGU Signatories Modal */}
      <Modal
        isOpen={isSignatoryModalOpen}
        onClose={() => !isSignatoryModalOpen || (!isSavingSig && setIsSignatoryModalOpen(false))}
        title="Official LGU Payroll Signatories"
        description="Printed on ObR (Annex A), DV (Annex B), JEV, Agency Schedules, and LandBank ATM Advice."
        size="lg"
      >
        <form onSubmit={handleSaveSignatories} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">LGU / Entity Name</label>
              <input
                type="text"
                value={sigDraft.lguName}
                onChange={(e) => setSigDraft({ ...sigDraft, lguName: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Province</label>
              <input
                type="text"
                value={sigDraft.province}
                onChange={(e) => setSigDraft({ ...sigDraft, province: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Depository Bank</label>
              <input
                type="text"
                value={sigDraft.bankName}
                onChange={(e) => setSigDraft({ ...sigDraft, bankName: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Bank Branch</label>
              <input
                type="text"
                value={sigDraft.bankBranch}
                onChange={(e) => setSigDraft({ ...sigDraft, bankBranch: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <div>
              <label className="block font-medium mb-1">Municipal Mayor (Approves LDC / General)</label>
              <input
                type="text"
                value={sigDraft.mayorName}
                onChange={(e) => setSigDraft({ ...sigDraft, mayorName: e.target.value })}
                data-testid="sig-mayor-input"
                className="w-full px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Municipal Vice Mayor (Approves SB)</label>
              <input
                type="text"
                value={sigDraft.viceMayorName}
                onChange={(e) => setSigDraft({ ...sigDraft, viceMayorName: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Municipal Budget Officer (ObR Box B)</label>
              <input
                type="text"
                value={sigDraft.budgetOfficerName}
                onChange={(e) => setSigDraft({ ...sigDraft, budgetOfficerName: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Municipal Accountant (DV Box A / JEV)</label>
              <input
                type="text"
                value={sigDraft.accountantName}
                onChange={(e) => setSigDraft({ ...sigDraft, accountantName: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Municipal Treasurer (DV Box B / LBP Advice)</label>
              <input
                type="text"
                value={sigDraft.treasurerName}
                onChange={(e) => setSigDraft({ ...sigDraft, treasurerName: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Prepared By (Payroll Officer)</label>
              <input
                type="text"
                value={sigDraft.preparedByName}
                onChange={(e) => setSigDraft({ ...sigDraft, preparedByName: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <Button type="button" variant="outline" size="sm" onClick={() => setIsSignatoryModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={isSavingSig} data-testid="save-signatories-btn">
              Save Signatories
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
