import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  Plus,
  Users,
  Landmark,
  FileText,
  ArrowRightLeft,
  Pencil,
  CheckCircle2,
  Search,
  Download,
  Wallet,
  Building2,
  ReceiptText,
  SlidersHorizontal,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { useToast } from '../context/ToastContext';
import {
  DEDUCTION_FIELDS,
  buildEntriesFromEmployees,
  buildGeneralPayrollExcelHtml,
  cloneEntriesFromPreviousRun,
  getDefaultPayrollSignatories,
  recalculatePayrollEntry,
  sanitizeDeductions,
  summarizePayrollEntries,
} from '../services/payrollEngine';
import {
  createPayrollRunWithEntries,
  fetchPayrollEmployees,
  fetchPayrollEntries,
  fetchPayrollRuns,
  fetchPayrollSignatories,
  updatePayrollEntryRow,
  updatePayrollRunStatus,
} from '../services/payrollService';
import { downloadFile } from '../utils/exportUtils';
import { formatCurrency, toISODateString } from '../utils/formatters';
import { PageHeader } from '../components/common/PageHeader';
import { Card, CardContent } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { Modal } from '../components/common/Modal';
import { EmptyState } from '../components/common/EmptyState';
import { GovernmentFormsPanel } from '../components/payroll/GovernmentFormsPanel';
import { PayrollNeccoSyncPanel } from '../components/payroll/PayrollNeccoSyncPanel';
import { PayrollEmployeesTab } from '../components/payroll/PayrollEmployeesTab';
import { PayslipsAndBankPanel } from '../components/payroll/PayslipsAndBankPanel';
import { AgencyRemittanceSchedulesPanel } from '../components/payroll/AgencyRemittanceSchedulesPanel';
import { BulkDeductionUpdateModal } from '../components/payroll/BulkDeductionUpdateModal';
import type {
  PayrollCutoff,
  PayrollDeductionsMap,
  PayrollEmployee,
  PayrollEntry,
  PayrollKind,
  PayrollRun,
  PayrollSignatories,
} from '../types';
import { cn } from '../utils/cn';

type PayrollTab = 'general' | 'payslips' | 'remittances' | 'forms' | 'necco_sync' | 'employees';

export const PayrollPage: React.FC = () => {
  const { currentUser } = useAuth();
  const { settings, dataSource } = useData();
  const { showToast } = useToast();

  const groupId = settings?.activeGroupId || '00000000-0000-0000-0000-000000000001';
  const currency = settings?.currencySymbol || '₱';
  const orgName = settings?.organizationName || 'LGU Naawan';

  const [activeTab, setActiveTab] = useState<PayrollTab>('general');
  const [employees, setEmployees] = useState<PayrollEmployee[]>([]);
  const [runs, setRuns] = useState<PayrollRun[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string>('');
  const [entries, setEntries] = useState<PayrollEntry[]>([]);
  const [signatories, setSignatories] = useState<PayrollSignatories>(() =>
    getDefaultPayrollSignatories(groupId)
  );
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const [officeFilter, setOfficeFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [focusedPayslipEntryId, setFocusedPayslipEntryId] = useState<string | null>(null);
  const [isBulkUpdateOpen, setIsBulkUpdateOpen] = useState<boolean>(false);

  // Create New Run Modal
  const [isNewRunOpen, setIsNewRunOpen] = useState(false);
  const [newRunSource, setNewRunSource] = useState<'roster' | 'clone'>('roster');
  const [cloneSourceRunId, setCloneSourceRunId] = useState<string>('');
  const [newRunKind, setNewRunKind] = useState<PayrollKind>('semi_monthly');
  const [newRunCutoff, setNewRunCutoff] = useState<PayrollCutoff>('1-15');
  const [newRunMonth, setNewRunMonth] = useState<string>(() => toISODateString(new Date()).slice(0, 7));
  const [newRunPayDate, setNewRunPayDate] = useState<string>(() => toISODateString(new Date()));
  const [isCreatingRun, setIsCreatingRun] = useState(false);

  // Edit Entry Modal
  const [editingEntry, setEditingEntry] = useState<PayrollEntry | null>(null);
  const [isSavingEntry, setIsSavingEntry] = useState(false);

  const loadBase = useCallback(async () => {
    setIsLoading(true);
    try {
      const [emps, runList, sigs] = await Promise.all([
        fetchPayrollEmployees(groupId, dataSource),
        fetchPayrollRuns(groupId, dataSource),
        fetchPayrollSignatories(groupId, dataSource),
      ]);
      setEmployees(emps);
      setRuns(runList);
      setSignatories(sigs);
      setSelectedRunId((prev) =>
        prev && runList.some((r) => r.id === prev) ? prev : runList[0]?.id || ''
      );
      if (runList.length > 0) {
        setCloneSourceRunId((prev) => prev || runList[0].id);
      }
    } catch (err: any) {
      showToast(err?.message || 'Could not load payroll data.', 'error');
    } finally {
      setIsLoading(false);
    }
  }, [groupId, dataSource, showToast]);

  useEffect(() => {
    void loadBase();
  }, [loadBase]);

  const loadRunEntries = useCallback(async () => {
    if (!selectedRunId) {
      setEntries([]);
      return;
    }
    try {
      const rows = await fetchPayrollEntries(selectedRunId, dataSource);
      setEntries(rows);
    } catch (err: any) {
      showToast(err?.message || 'Could not load payroll entries.', 'error');
    }
  }, [selectedRunId, dataSource, showToast]);

  useEffect(() => {
    void loadRunEntries();
  }, [loadRunEntries]);

  const selectedRun = useMemo(
    () => runs.find((r) => r.id === selectedRunId) || null,
    [runs, selectedRunId]
  );

  const officesInRun = useMemo(() => {
    const set = new Set<string>();
    entries.forEach((e) => set.add(e.office));
    return Array.from(set).sort();
  }, [entries]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((e) => {
      if (officeFilter !== 'ALL' && e.office !== officeFilter) return false;
      if (!q) return true;
      return (
        e.employeeName.toLowerCase().includes(q) ||
        (e.position || '').toLowerCase().includes(q) ||
        e.office.toLowerCase().includes(q)
      );
    });
  }, [entries, officeFilter, searchQuery]);

  const summary = useMemo(() => summarizePayrollEntries(filteredEntries), [filteredEntries]);
  const fullRunSummary = useMemo(() => summarizePayrollEntries(entries), [entries]);

  const handleCreateRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsCreatingRun(true);
    try {
      const [yStr, mStr] = newRunMonth.split('-');
      const monthDt = new Date(Number(yStr) || 2027, (Number(mStr) || 1) - 1, 1);
      const monthName = monthDt.toLocaleDateString('en-US', { month: 'long' }).toUpperCase();
      const yearNum = monthDt.getFullYear();

      const cutoff: PayrollCutoff = newRunKind === 'semi_monthly' ? newRunCutoff : 'bonus';
      const periodKey =
        newRunKind === 'semi_monthly'
          ? `${newRunMonth}-${cutoff}`
          : `${yearNum}-${newRunKind}`;
      const periodLabel =
        newRunKind === 'semi_monthly'
          ? `${monthName} ${cutoff === '1-15' ? '01-15' : '16-31'}, ${yearNum}`
          : `${newRunKind.toUpperCase()} BONUS ${yearNum}`;

      let generated: Omit<PayrollEntry, 'id'>[] = [];
      if (newRunSource === 'clone' && cloneSourceRunId) {
        const sourceRows = await fetchPayrollEntries(cloneSourceRunId, dataSource);
        generated = cloneEntriesFromPreviousRun(sourceRows, {
          id: '',
          groupId,
          cutoff,
          payrollKind: newRunKind,
        });
      } else {
        generated = buildEntriesFromEmployees(employees, {
          id: '',
          groupId,
          cutoff,
          payrollKind: newRunKind,
        });
      }

      const { run, entries: createdEntries } = await createPayrollRunWithEntries(
        {
          groupId,
          periodKey,
          periodLabel,
          payrollKind: newRunKind,
          cutoff,
          payDate: newRunPayDate,
          status: 'draft',
          createdBy: currentUser?.fullName || currentUser?.username || 'Treasurer',
        },
        generated,
        dataSource
      );

      setRuns((prev) => [run, ...prev]);
      setSelectedRunId(run.id);
      setEntries(createdEntries);
      setIsNewRunOpen(false);
      showToast(
        newRunSource === 'clone'
          ? `Cloned previous cutoff into "${periodLabel}" (${createdEntries.length} employee rows).`
          : `Created payroll run "${periodLabel}" with ${createdEntries.length} employee rows.`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Failed to create payroll run.', 'error');
    } finally {
      setIsCreatingRun(false);
    }
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEntry) return;
    setIsSavingEntry(true);
    try {
      const updated = await updatePayrollEntryRow(editingEntry, dataSource);
      setEntries((prev) => prev.map((row) => (row.id === updated.id ? updated : row)));
      setEditingEntry(null);
      showToast(`Updated payroll line for ${updated.employeeName}.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to update payroll row.', 'error');
    } finally {
      setIsSavingEntry(false);
    }
  };

  const handleToggleFinalize = async () => {
    if (!selectedRun) return;
    const nextStatus = selectedRun.status === 'finalized' ? 'draft' : 'finalized';
    try {
      await updatePayrollRunStatus(selectedRun.id, { status: nextStatus }, dataSource);
      setRuns((prev) =>
        prev.map((r) => (r.id === selectedRun.id ? { ...r, status: nextStatus } : r))
      );
      showToast(
        nextStatus === 'finalized' ? 'Payroll run marked Finalized.' : 'Payroll run reopened as Draft.',
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Could not update payroll status.', 'error');
    }
  };

  const handleExportExcel = () => {
    if (!selectedRun) return;
    const html = buildGeneralPayrollExcelHtml(
      selectedRun,
      filteredEntries,
      officeFilter === 'ALL' ? 'All Offices' : officeFilter,
      orgName
    );
    downloadFile(
      html,
      `general-payroll-${selectedRun.periodKey}-${officeFilter.toLowerCase()}.xls`,
      'application/vnd.ms-excel'
    );
    showToast(`Exported General Payroll (.xls) for ${selectedRun.periodLabel}.`, 'success');
  };

  const activeEditPreview = useMemo(
    () => (editingEntry ? recalculatePayrollEntry(editingEntry) : null),
    [editingEntry]
  );

  const setEditDeduction = (key: keyof PayrollDeductionsMap, value: string) => {
    if (!editingEntry) return;
    const num = parseFloat(value);
    const next = { ...(editingEntry.deductions || {}) };
    if (Number.isFinite(num) && num > 0) next[key] = num;
    else delete next[key];
    setEditingEntry({ ...editingEntry, deductions: sanitizeDeductions(next) });
  };

  return (
    <div className="space-y-5" data-testid="payroll-page">
      <PageHeader
        title="General Payroll & Remittances"
        description="Semi-monthly LGU payroll (1–15 & 16–31), bonus runs, agency remittances, ObR/DV/JEV forms, and 1-click NECCO Coop sync."
        badge={<Badge variant="emerald" size="sm">LGU Payroll</Badge>}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {selectedRun && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleExportExcel}
                  data-testid="export-payroll-excel-btn"
                  icon={<Download className="w-3.5 h-3.5" />}
                >
                  Export Excel (.xls)
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleToggleFinalize}
                  icon={<CheckCircle2 className="w-3.5 h-3.5" />}
                >
                  {selectedRun.status === 'finalized' ? 'Reopen Draft' : 'Finalize Run'}
                </Button>
              </>
            )}
            <Button
              variant="primary"
              size="sm"
              onClick={() => setIsNewRunOpen(true)}
              data-testid="new-payroll-run-btn"
              icon={<Plus className="w-3.5 h-3.5" />}
            >
              New Payroll Run
            </Button>
          </div>
        }
      />

      {/* Run Selector + Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <label htmlFor="payroll-run-select" className="text-xs font-medium text-zinc-500">
            Payroll Period:
          </label>
          {runs.length > 0 ? (
            <select
              id="payroll-run-select"
              value={selectedRunId}
              onChange={(e) => setSelectedRunId(e.target.value)}
              data-testid="payroll-run-select"
              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
            >
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.periodLabel} ({r.cutoff === 'bonus' ? r.payrollKind.toUpperCase() : `Cutoff ${r.cutoff}`})
                </option>
              ))}
            </select>
          ) : (
            <span className="text-xs text-zinc-500">No payroll runs created yet</span>
          )}
          {selectedRun && (
            <>
              <Badge variant={selectedRun.status === 'finalized' ? 'emerald' : 'amber'} size="sm">
                {selectedRun.status === 'finalized' ? 'Finalized' : 'Draft'}
              </Badge>
              {selectedRun.neccoSyncedAt && (
                <Badge variant="sky" size="sm">NECCO Synced</Badge>
              )}
            </>
          )}
        </div>

        <div className="text-xs text-zinc-500 font-mono">
          {employees.length} roster employees · {entries.length} rows in run
        </div>
      </div>

      {/* 4 Run Summary KPI Cards */}
      {selectedRun && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Card className="border-zinc-200/80 dark:border-zinc-800" data-testid="payroll-kpi-gross">
            <CardContent className="p-4 space-y-1">
              <span className="text-xs text-zinc-500 flex items-center gap-1.5">
                <Wallet className="w-3.5 h-3.5 text-zinc-500" />
                Gross Payroll
              </span>
              <p className="text-xl font-bold font-mono tabular-nums text-zinc-950 dark:text-zinc-50">
                {formatCurrency(fullRunSummary.grandTotals.grossEarnings, currency)}
              </p>
              <p className="text-[11px] text-zinc-500 font-mono">
                Govt Shares: +{formatCurrency(fullRunSummary.grandTotals.totalGovtShares, currency)}
              </p>
            </CardContent>
          </Card>

          <Card className="border-zinc-200/80 dark:border-zinc-800" data-testid="payroll-kpi-deductions">
            <CardContent className="p-4 space-y-1">
              <span className="text-xs text-zinc-500 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-amber-600" />
                Employee Deductions
              </span>
              <p className="text-xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
                {formatCurrency(fullRunSummary.grandTotals.totalEmployeeDeductions, currency)}
              </p>
              <p className="text-[11px] text-zinc-500">
                {fullRunSummary.remittances.length} remittance categories
              </p>
            </CardContent>
          </Card>

          <Card className="border-emerald-200/80 dark:border-emerald-900/60" data-testid="payroll-kpi-necco">
            <CardContent className="p-4 space-y-1">
              <span className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5 font-medium">
                <Landmark className="w-3.5 h-3.5" />
                NECCO Deduction
              </span>
              <p className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatCurrency(fullRunSummary.grandTotals.neccoTotal, currency)}
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('necco_sync')}
                className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                Open NECCO Sync →
              </button>
            </CardContent>
          </Card>

          <Card className="border-zinc-200/80 dark:border-zinc-800" data-testid="payroll-kpi-net">
            <CardContent className="p-4 space-y-1">
              <span className="text-xs text-zinc-500 flex items-center gap-1.5">
                <FileSpreadsheet className="w-3.5 h-3.5 text-sky-600" />
                Net Disbursed (DV)
              </span>
              <p className="text-xl font-bold font-mono tabular-nums text-zinc-950 dark:text-zinc-50">
                {formatCurrency(fullRunSummary.grandTotals.netReceived, currency)}
              </p>
              <p className="text-[11px] text-zinc-500">
                Across {fullRunSummary.officeTotals.length} offices
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* 6 Organized Payroll Tabs */}
      <div
        className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 print:hidden"
        role="tablist"
      >
        {[
          { id: 'general' as const, label: 'General Payroll', icon: FileSpreadsheet },
          { id: 'payslips' as const, label: 'Payslips & LBP', icon: ReceiptText },
          { id: 'remittances' as const, label: 'Remittances', icon: Building2 },
          { id: 'forms' as const, label: 'ObR / DV / JEV', icon: FileText },
          { id: 'necco_sync' as const, label: 'NECCO Coop Sync', icon: ArrowRightLeft },
          { id: 'employees' as const, label: `Roster (${employees.length})`, icon: Users },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setActiveTab(tab.id);
                if (tab.id !== 'payslips') setFocusedPayslipEntryId(null);
              }}
              data-testid={`payroll-tab-${tab.id}`}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer',
                active
                  ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 font-semibold shadow-2xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              )}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {isLoading ? (
        <div className="p-8 text-center text-xs text-zinc-500">Loading payroll workspace…</div>
      ) : activeTab === 'employees' ? (
        <PayrollEmployeesTab
          groupId={groupId}
          employees={employees}
          currency={currency}
          onChanged={loadBase}
        />
      ) : !selectedRun ? (
        <EmptyState
          icon={<FileSpreadsheet className="w-6 h-6" />}
          title="Create your first Payroll Run"
          description="Generate a 1–15, 16–31, or bonus payroll run directly from your employee roster."
          action={{ label: 'New Payroll Run', onClick: () => setIsNewRunOpen(true) }}
        />
      ) : activeTab === 'payslips' ? (
        <PayslipsAndBankPanel
          run={selectedRun}
          entries={entries}
          employees={employees}
          offices={officesInRun}
          currency={currency}
          signatories={signatories}
          focusedEntryId={focusedPayslipEntryId}
          onClearFocus={() => setFocusedPayslipEntryId(null)}
        />
      ) : activeTab === 'forms' ? (
        <GovernmentFormsPanel
          run={selectedRun}
          entries={entries}
          offices={officesInRun}
          currency={currency}
          organizationName={orgName}
          signatories={signatories}
          onSignatoriesSaved={setSignatories}
        />
      ) : activeTab === 'necco_sync' ? (
        <PayrollNeccoSyncPanel
          run={selectedRun}
          entries={entries}
          currency={currency}
          onSynced={async () => {
            await loadBase();
            await loadRunEntries();
          }}
        />
      ) : activeTab === 'remittances' ? (
        <AgencyRemittanceSchedulesPanel
          run={selectedRun}
          entries={entries}
          employees={employees}
          currency={currency}
          signatories={signatories}
        />
      ) : (
        /* General Payroll Tab */
        <div className="space-y-3" data-testid="payroll-general-tab">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {['ALL', ...officesInRun].map((off) => (
                <button
                  key={off}
                  type="button"
                  onClick={() => setOfficeFilter(off)}
                  className={cn(
                    'px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer',
                    officeFilter === off
                      ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900'
                      : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300'
                  )}
                >
                  {off === 'ALL' ? `All (${entries.length})` : `${off} (${entries.filter((e) => e.office === off).length})`}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsBulkUpdateOpen(true)}
                data-testid="open-bulk-deductions-btn"
                icon={<SlidersHorizontal className="w-3.5 h-3.5" />}
              >
                Bulk Update Deductions
              </Button>
              <div className="relative flex-1 sm:w-56">
                <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search employee..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-950/50 text-[11px] font-semibold uppercase text-zinc-500">
                    <th className="py-2.5 px-3">#</th>
                    <th className="py-2.5 px-3">Employee &amp; Position</th>
                    <th className="py-2.5 px-2">Office</th>
                    <th className="py-2.5 px-2 text-right">Earned</th>
                    <th className="py-2.5 px-2 text-right">
                      {selectedRun.cutoff === '1-15' ? 'PERA' : selectedRun.cutoff === '16-31' ? 'RATA' : 'Bonus'}
                    </th>
                    <th className="py-2.5 px-2 text-right">
                      {selectedRun.cutoff === '1-15' ? 'W/Tax & HDMF' : 'PHIC & GSIS'}
                    </th>
                    <th className="py-2.5 px-2 text-right">NECCO</th>
                    <th className="py-2.5 px-2 text-right">Total Ded.</th>
                    <th className="py-2.5 px-3 text-right">Net Received</th>
                    <th className="py-2.5 px-2 text-right">Edit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
                  {filteredEntries.map((row, idx) => {
                    const statutory =
                      selectedRun.cutoff === '1-15'
                        ? row.withholdingTax + row.pagibigPs
                        : row.phicPs + row.gsisPs;
                    return (
                      <tr key={row.id} className="hover:bg-zinc-50/60 dark:hover:bg-zinc-800/30">
                        <td className="py-2 px-3 font-mono text-zinc-400">{row.employeeNo || idx + 1}</td>
                        <td className="py-2 px-3">
                          <div className="font-semibold text-zinc-900 dark:text-zinc-100">{row.employeeName}</div>
                          <div className="text-[11px] text-zinc-500">{row.position || '—'}</div>
                        </td>
                        <td className="py-2 px-2">
                          <Badge variant="zinc" size="sm">{row.office}</Badge>
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums">
                          {formatCurrency(row.amountEarned, currency)}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                          {formatCurrency(
                            selectedRun.cutoff === '1-15' ? row.pera : selectedRun.cutoff === '16-31' ? row.rata : 0,
                            currency
                          )}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                          {formatCurrency(statutory, currency)}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                          {row.neccoDeduction > 0 ? formatCurrency(row.neccoDeduction, currency) : '—'}
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                          {formatCurrency(row.totalDeductions, currency)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-zinc-950 dark:text-zinc-50">
                          {formatCurrency(row.netReceived, currency)}
                        </td>
                        <td className="py-2 px-2 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setFocusedPayslipEntryId(row.id);
                                setActiveTab('payslips');
                              }}
                              data-testid={`payslip-row-${row.id}`}
                              icon={<ReceiptText className="w-3 h-3" />}
                            >
                              Slip
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setEditingEntry(row)}
                              data-testid={`edit-payroll-row-${row.id}`}
                              icon={<Pencil className="w-3 h-3" />}
                            >
                              Edit
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  <tr className="bg-zinc-100/80 dark:bg-zinc-800/70 font-bold">
                    <td className="py-2.5 px-3" colSpan={3}>
                      TOTAL ({filteredEntries.length} employees)
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                      {formatCurrency(summary.grandTotals.amountEarned, currency)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                      {formatCurrency(
                        selectedRun.cutoff === '1-15'
                          ? summary.grandTotals.pera
                          : selectedRun.cutoff === '16-31'
                            ? summary.grandTotals.rata
                            : 0,
                        currency
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                      {formatCurrency(
                        selectedRun.cutoff === '1-15'
                          ? summary.grandTotals.withholdingTax + summary.grandTotals.pagibigPs
                          : summary.grandTotals.phicPs + summary.grandTotals.gsisPs,
                        currency
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatCurrency(summary.grandTotals.neccoTotal, currency)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                      {formatCurrency(summary.grandTotals.totalEmployeeDeductions, currency)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatCurrency(summary.grandTotals.netReceived, currency)}
                    </td>
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* New Payroll Run Modal */}
      <Modal
        isOpen={isNewRunOpen}
        onClose={() => !isCreatingRun && setIsNewRunOpen(false)}
        title="Generate New Payroll Run"
        description="Clone exact deductions from a prior cutoff or generate fresh rows from your employee roster templates."
        size="md"
      >
        <form onSubmit={handleCreateRun} className="space-y-4 text-xs">
          {runs.length > 0 && (
            <div className="space-y-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950 p-3">
              <label className="block font-semibold text-zinc-800 dark:text-zinc-200">
                Starting Data Source
              </label>
              <div className="flex flex-wrap gap-3">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="runSource"
                    checked={newRunSource === 'roster'}
                    onChange={() => setNewRunSource('roster')}
                    data-testid="run-source-roster"
                  />
                  <span>Roster Templates ({employees.filter((e) => e.status !== 'inactive').length} active)</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="runSource"
                    checked={newRunSource === 'clone'}
                    onChange={() => {
                      setNewRunSource('clone');
                      const matching = runs.find((r) => r.cutoff === newRunCutoff) || runs[0];
                      if (matching) setCloneSourceRunId(matching.id);
                    }}
                    data-testid="run-source-clone"
                  />
                  <span>Clone Previous Cutoff</span>
                </label>
              </div>
              {newRunSource === 'clone' && (
                <select
                  value={cloneSourceRunId}
                  onChange={(e) => setCloneSourceRunId(e.target.value)}
                  data-testid="clone-source-run-select"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                >
                  {runs.map((r) => (
                    <option key={r.id} value={r.id}>
                      Clone: {r.periodLabel} ({r.cutoff})
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Payroll Type</label>
              <select
                value={newRunKind}
                onChange={(e) => setNewRunKind(e.target.value as PayrollKind)}
                data-testid="new-run-kind-select"
                className="w-full px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="semi_monthly">Semi-Monthly General Payroll</option>
                <option value="midyear">Midyear Bonus</option>
                <option value="yearend">Year-End Bonus</option>
                <option value="pei">PEI (₱5,000)</option>
                <option value="praise">PRAISE Bonus</option>
              </select>
            </div>

            {newRunKind === 'semi_monthly' && (
              <div>
                <label className="block font-medium mb-1">Cutoff Period</label>
                <select
                  value={newRunCutoff}
                  onChange={(e) => setNewRunCutoff(e.target.value as PayrollCutoff)}
                  data-testid="new-run-cutoff-select"
                  className="w-full px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                >
                  <option value="1-15">1–15 (Salary/2 + PERA + W/Tax + Pag-IBIG)</option>
                  <option value="16-31">16–31 (Salary/2 + RATA + PHIC + GSIS)</option>
                </select>
              </div>
            )}

            <div>
              <label className="block font-medium mb-1">Payroll Month</label>
              <input
                type="month"
                value={newRunMonth}
                onChange={(e) => setNewRunMonth(e.target.value)}
                className="w-full px-3 py-2 font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>

            <div>
              <label className="block font-medium mb-1">Pay / Posting Date</label>
              <input
                type="date"
                value={newRunPayDate}
                onChange={(e) => setNewRunPayDate(e.target.value)}
                className="w-full px-3 py-2 font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <Button type="button" variant="outline" size="sm" onClick={() => setIsNewRunOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={isCreatingRun} data-testid="confirm-new-run-btn">
              Generate Payroll
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Single Payroll Row Modal */}
      <Modal
        isOpen={Boolean(editingEntry)}
        onClose={() => !isSavingEntry && setEditingEntry(null)}
        title={editingEntry ? `Edit Payroll — ${editingEntry.employeeName}` : 'Edit Payroll Row'}
        description={editingEntry ? `${editingEntry.office} · ${editingEntry.position || 'Employee'}` : ''}
        size="lg"
      >
        {editingEntry && activeEditPreview && (
          <form onSubmit={handleSaveEntry} className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
              <div>
                <span className="text-[11px] text-zinc-500 block">Earned + Allowance</span>
                <span className="font-mono font-bold text-sm">
                  {formatCurrency(
                    activeEditPreview.amountEarned + activeEditPreview.pera + activeEditPreview.rata,
                    currency
                  )}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-zinc-500 block">NECCO Deduction</span>
                <span className="font-mono font-bold text-sm text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(activeEditPreview.neccoDeduction, currency)}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-zinc-500 block">Total Deductions</span>
                <span className="font-mono font-bold text-sm text-amber-700 dark:text-amber-400">
                  {formatCurrency(activeEditPreview.totalDeductions, currency)}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-zinc-500 block">Net Received</span>
                <span className="font-mono font-bold text-sm text-zinc-950 dark:text-zinc-50">
                  {formatCurrency(activeEditPreview.netReceived, currency)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Amount Earned</label>
                <input
                  type="number"
                  step="any"
                  value={editingEntry.amountEarned}
                  onChange={(e) => setEditingEntry({ ...editingEntry, amountEarned: Number(e.target.value) || 0 })}
                  className="w-full px-2 py-1.5 font-mono rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">PERA / RATA</label>
                <input
                  type="number"
                  step="any"
                  value={selectedRun?.cutoff === '16-31' ? editingEntry.rata : editingEntry.pera}
                  onChange={(e) =>
                    selectedRun?.cutoff === '16-31'
                      ? setEditingEntry({ ...editingEntry, rata: Number(e.target.value) || 0 })
                      : setEditingEntry({ ...editingEntry, pera: Number(e.target.value) || 0 })
                  }
                  className="w-full px-2 py-1.5 font-mono rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Withholding Tax</label>
                <input
                  type="number"
                  step="any"
                  value={editingEntry.withholdingTax}
                  onChange={(e) => setEditingEntry({ ...editingEntry, withholdingTax: Number(e.target.value) || 0 })}
                  className="w-full px-2 py-1.5 font-mono rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Pag-IBIG PS</label>
                <input
                  type="number"
                  step="any"
                  value={editingEntry.pagibigPs}
                  onChange={(e) => setEditingEntry({ ...editingEntry, pagibigPs: Number(e.target.value) || 0 })}
                  className="w-full px-2 py-1.5 font-mono rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">PhilHealth PS</label>
                <input
                  type="number"
                  step="any"
                  value={editingEntry.phicPs}
                  onChange={(e) => setEditingEntry({ ...editingEntry, phicPs: Number(e.target.value) || 0 })}
                  className="w-full px-2 py-1.5 font-mono rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">GSIS PS (9%)</label>
                <input
                  type="number"
                  step="any"
                  value={editingEntry.gsisPs}
                  onChange={(e) => setEditingEntry({ ...editingEntry, gsisPs: Number(e.target.value) || 0 })}
                  className="w-full px-2 py-1.5 font-mono rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">GSIS GS (12%)</label>
                <input
                  type="number"
                  step="any"
                  value={editingEntry.gsisGs}
                  onChange={(e) => setEditingEntry({ ...editingEntry, gsisGs: Number(e.target.value) || 0 })}
                  className="w-full px-2 py-1.5 font-mono rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">ECC</label>
                <input
                  type="number"
                  step="any"
                  value={editingEntry.gsisEcc}
                  onChange={(e) => setEditingEntry({ ...editingEntry, gsisEcc: Number(e.target.value) || 0 })}
                  className="w-full px-2 py-1.5 font-mono rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
            </div>

            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3 space-y-2">
              <p className="font-semibold text-zinc-800 dark:text-zinc-200">
                Loans, NECCO Cooperative &amp; Bank Deductions
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-h-52 overflow-y-auto pr-1">
                {DEDUCTION_FIELDS.map((f) => (
                  <div key={f.key}>
                    <label
                      className={cn(
                        'block text-[11px] mb-0.5',
                        f.key === 'necco'
                          ? 'font-bold text-emerald-700 dark:text-emerald-400'
                          : 'text-zinc-500'
                      )}
                    >
                      {f.shortLabel}
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={editingEntry.deductions?.[f.key] ?? ''}
                      onChange={(e) => setEditDeduction(f.key, e.target.value)}
                      data-testid={`edit-ded-${f.key}`}
                      className="w-full px-2 py-1 font-mono text-right rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditingEntry(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" isLoading={isSavingEntry} data-testid="save-payroll-entry-btn">
                Save Row
              </Button>
            </div>
          </form>
        )}
      </Modal>
      {/* Bulk Deduction Update Modal */}
      <BulkDeductionUpdateModal
        isOpen={isBulkUpdateOpen}
        onClose={() => setIsBulkUpdateOpen(false)}
        entries={entries}
        offices={officesInRun}
        currency={currency}
        onApplied={(updated) => {
          const map = new Map(updated.map((u) => [u.id, u]));
          setEntries((prev) => prev.map((row) => map.get(row.id) || row));
        }}
      />
    </div>
  );
};
