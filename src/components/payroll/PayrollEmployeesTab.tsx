import React, { useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Search, Users } from 'lucide-react';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { PAYROLL_OFFICES, DEDUCTION_FIELDS, sanitizeDeductions } from '../../services/payrollEngine';
import { savePayrollEmployee, deletePayrollEmployee } from '../../services/payrollService';
import { formatCurrency } from '../../utils/formatters';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { Modal } from '../common/Modal';
import { EmptyState } from '../common/EmptyState';
import type { PayrollDeductionsMap, PayrollEmployee } from '../../types';

export interface PayrollEmployeesTabProps {
  groupId: string;
  employees: PayrollEmployee[];
  currency: string;
  onChanged: () => Promise<void>;
}

export const PayrollEmployeesTab: React.FC<PayrollEmployeesTabProps> = ({
  groupId,
  employees,
  currency,
  onChanged,
}) => {
  const { members, dataSource } = useData();
  const { showToast } = useToast();

  const [officeFilter, setOfficeFilter] = useState<string>('ALL');
  const [search, setSearch] = useState<string>('');
  const [editing, setEditing] = useState<Partial<PayrollEmployee> | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const offices = useMemo(() => {
    const set = new Set<string>(PAYROLL_OFFICES);
    employees.forEach((e) => set.add(e.office));
    return Array.from(set);
  }, [employees]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (officeFilter !== 'ALL' && e.office !== officeFilter) return false;
      if (!q) return true;
      return (
        e.fullName.toLowerCase().includes(q) ||
        (e.position || '').toLowerCase().includes(q) ||
        e.office.toLowerCase().includes(q)
      );
    });
  }, [employees, officeFilter, search]);

  const openNew = () => {
    setEditing({
      groupId,
      employeeNo: employees.length + 1,
      fullName: '',
      position: '',
      office: 'Local',
      monthlySalary: 0,
      pera: 2000,
      rata: 0,
      withholdingTax: 0,
      pagibigPs: 200,
      pagibigGs: 200,
      gsisExempt: false,
      phicExempt: false,
      lbpAccountNo: '',
      tin: '',
      gsisBpNo: '',
      pagibigMid: '',
      philhealthNo: '',
      recurringDeductions: { cutoff1to15: {}, cutoff16to31: {} },
      status: 'active',
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.fullName?.trim()) {
      showToast('Employee full name is required.', 'error');
      return;
    }
    setIsSaving(true);
    try {
      await savePayrollEmployee(
        {
          id: editing.id,
          groupId,
          memberId: editing.memberId || undefined,
          employeeNo: Number(editing.employeeNo) || 0,
          fullName: editing.fullName.trim(),
          position: editing.position?.trim() || '',
          office: editing.office || 'Local',
          monthlySalary: Number(editing.monthlySalary) || 0,
          pera: Number(editing.pera) || 0,
          rata: Number(editing.rata) || 0,
          withholdingTax: Number(editing.withholdingTax) || 0,
          pagibigPs: Number(editing.pagibigPs) || 0,
          pagibigGs: Number(editing.pagibigGs) || 0,
          gsisExempt: Boolean(editing.gsisExempt),
          phicExempt: Boolean(editing.phicExempt),
          lbpAccountNo: editing.lbpAccountNo?.trim() || '',
          tin: editing.tin?.trim() || '',
          gsisBpNo: editing.gsisBpNo?.trim() || '',
          pagibigMid: editing.pagibigMid?.trim() || '',
          philhealthNo: editing.philhealthNo?.trim() || '',
          recurringDeductions: {
            cutoff1to15: sanitizeDeductions(editing.recurringDeductions?.cutoff1to15),
            cutoff16to31: sanitizeDeductions(editing.recurringDeductions?.cutoff16to31),
          },
          status: editing.status === 'inactive' ? 'inactive' : 'active',
        },
        dataSource
      );
      showToast(`Saved payroll profile for ${editing.fullName.trim()}.`, 'success');
      setEditing(null);
      await onChanged();
    } catch (err: any) {
      showToast(err?.message || 'Could not save employee.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (emp: PayrollEmployee) => {
    try {
      await deletePayrollEmployee(emp.id, dataSource);
      showToast(`Removed ${emp.fullName} from payroll roster.`, 'info');
      await onChanged();
    } catch (err: any) {
      showToast(err?.message || 'Could not remove employee.', 'error');
    }
  };

  const setRecurringField = (
    bucket: 'cutoff1to15' | 'cutoff16to31',
    key: keyof PayrollDeductionsMap,
    val: string
  ) => {
    if (!editing) return;
    const num = parseFloat(val);
    const prevBucket = { ...(editing.recurringDeductions?.[bucket] || {}) };
    if (Number.isFinite(num) && num > 0) prevBucket[key] = num;
    else delete prevBucket[key];
    setEditing({
      ...editing,
      recurringDeductions: {
        ...(editing.recurringDeductions || {}),
        [bucket]: prevBucket,
      },
    });
  };

  return (
    <div className="space-y-4" data-testid="payroll-employees-tab">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search employee or position..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
            />
          </div>
          <select
            value={officeFilter}
            onChange={(e) => setOfficeFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
          >
            <option value="ALL">All Offices ({employees.length})</option>
            {offices.map((o) => (
              <option key={o} value={o}>
                {o} ({employees.filter((e) => e.office === o).length})
              </option>
            ))}
          </select>
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={openNew}
          data-testid="add-payroll-employee-btn"
          icon={<Plus className="w-3.5 h-3.5" />}
        >
          Add Employee
        </Button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Users className="w-6 h-6" />}
          title="No payroll employees yet"
          description="Add employees with their monthly salary, office, and recurring deductions to generate semi-monthly payrolls in one click."
          action={{ label: 'Add Employee', onClick: openNew }}
        />
      ) : (
        <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-950/50 text-[11px] font-semibold uppercase text-zinc-500">
                  <th className="py-2.5 px-3">#</th>
                  <th className="py-2.5 px-3">Employee &amp; Position</th>
                  <th className="py-2.5 px-3">Office</th>
                  <th className="py-2.5 px-3 text-right">Monthly Salary</th>
                  <th className="py-2.5 px-3 text-right">PERA / RATA</th>
                  <th className="py-2.5 px-3 text-right">NECCO (1-15 / 16-31)</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
                {filtered.map((emp) => {
                  const n1 = emp.recurringDeductions?.cutoff1to15?.necco || 0;
                  const n2 = emp.recurringDeductions?.cutoff16to31?.necco || 0;
                  return (
                    <tr key={emp.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30">
                      <td className="py-2 px-3 font-mono text-zinc-400">{emp.employeeNo}</td>
                      <td className="py-2 px-3">
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100">{emp.fullName}</div>
                        <div className="text-[11px] text-zinc-500">{emp.position || '—'}</div>
                      </td>
                      <td className="py-2 px-3">
                        <Badge variant="zinc" size="sm">{emp.office}</Badge>
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">
                        {formatCurrency(emp.monthlySalary, currency)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
                        {formatCurrency(emp.pera, currency)}
                        {emp.rata > 0 ? ` / ${formatCurrency(emp.rata, currency)}` : ''}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {n1 > 0 || n2 > 0
                          ? `${formatCurrency(n1, currency)} / ${formatCurrency(n2, currency)}`
                          : '—'}
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setEditing(emp)}
                            icon={<Pencil className="w-3 h-3" />}
                          >
                            Edit
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleDelete(emp)}
                            icon={<Trash2 className="w-3 h-3 text-rose-500" />}
                            aria-label={`Remove ${emp.fullName}`}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Employee Modal */}
      <Modal
        isOpen={Boolean(editing)}
        onClose={() => !isSaving && setEditing(null)}
        title={editing?.id ? 'Edit Payroll Employee' : 'Add Payroll Employee'}
        description="Configure monthly salary, office group, statutory exemptions, and recurring deductions."
        size="lg"
      >
        {editing && (
          <form onSubmit={handleSave} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-medium mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={editing.fullName || ''}
                  onChange={(e) => setEditing({ ...editing, fullName: e.target.value })}
                  data-testid="payroll-emp-name-input"
                  className="w-full px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Office / Payroll Sheet</label>
                <select
                  value={editing.office || 'Local'}
                  onChange={(e) => setEditing({ ...editing, office: e.target.value })}
                  className="w-full px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                >
                  {PAYROLL_OFFICES.map((o) => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Position</label>
                <input
                  type="text"
                  value={editing.position || ''}
                  onChange={(e) => setEditing({ ...editing, position: e.target.value })}
                  className="w-full px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Monthly Salary ({currency})</label>
                <input
                  type="number"
                  step="any"
                  value={editing.monthlySalary ?? 0}
                  onChange={(e) => setEditing({ ...editing, monthlySalary: Number(e.target.value) || 0 })}
                  data-testid="payroll-emp-salary-input"
                  className="w-full px-3 py-1.5 font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Link to NECCO Member</label>
                <select
                  value={editing.memberId || ''}
                  onChange={(e) => setEditing({ ...editing, memberId: e.target.value || undefined })}
                  className="w-full px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                >
                  <option value="">Auto-match by name</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>{m.fullName}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">PERA (1-15)</label>
                <input
                  type="number"
                  step="any"
                  value={editing.pera ?? 2000}
                  onChange={(e) => setEditing({ ...editing, pera: Number(e.target.value) || 0 })}
                  className="w-full px-2 py-1.5 font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">RATA (16-31)</label>
                <input
                  type="number"
                  step="any"
                  value={editing.rata ?? 0}
                  onChange={(e) => setEditing({ ...editing, rata: Number(e.target.value) || 0 })}
                  className="w-full px-2 py-1.5 font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">W/Tax (1-15)</label>
                <input
                  type="number"
                  step="any"
                  value={editing.withholdingTax ?? 0}
                  onChange={(e) => setEditing({ ...editing, withholdingTax: Number(e.target.value) || 0 })}
                  className="w-full px-2 py-1.5 font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Pag-IBIG PS</label>
                <input
                  type="number"
                  step="any"
                  value={editing.pagibigPs ?? 200}
                  onChange={(e) => setEditing({ ...editing, pagibigPs: Number(e.target.value) || 0 })}
                  className="w-full px-2 py-1.5 font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Pag-IBIG GS</label>
                <input
                  type="number"
                  step="any"
                  value={editing.pagibigGs ?? 200}
                  onChange={(e) => setEditing({ ...editing, pagibigGs: Number(e.target.value) || 0 })}
                  className="w-full px-2 py-1.5 font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(editing.gsisExempt)}
                  onChange={(e) => setEditing({ ...editing, gsisExempt: e.target.checked })}
                />
                <span>GSIS Exempt (0% PS/GS/ECC)</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(editing.phicExempt)}
                  onChange={(e) => setEditing({ ...editing, phicExempt: e.target.checked })}
                />
                <span>PhilHealth Exempt</span>
              </label>
            </div>

            {/* Bank & Government IDs (for LBP ATM Advice & Agency Schedules) */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-1">
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">LBP Account No.</label>
                <input
                  type="text"
                  placeholder="ATM / Account #"
                  value={editing.lbpAccountNo || ''}
                  onChange={(e) => setEditing({ ...editing, lbpAccountNo: e.target.value })}
                  data-testid="payroll-emp-lbp-input"
                  className="w-full px-2 py-1.5 font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">TIN</label>
                <input
                  type="text"
                  placeholder="000-000-000"
                  value={editing.tin || ''}
                  onChange={(e) => setEditing({ ...editing, tin: e.target.value })}
                  className="w-full px-2 py-1.5 font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">GSIS BP No.</label>
                <input
                  type="text"
                  placeholder="BP Number"
                  value={editing.gsisBpNo || ''}
                  onChange={(e) => setEditing({ ...editing, gsisBpNo: e.target.value })}
                  className="w-full px-2 py-1.5 font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Pag-IBIG MID</label>
                <input
                  type="text"
                  placeholder="MID Number"
                  value={editing.pagibigMid || ''}
                  onChange={(e) => setEditing({ ...editing, pagibigMid: e.target.value })}
                  className="w-full px-2 py-1.5 font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">PhilHealth No.</label>
                <input
                  type="text"
                  placeholder="PHIC Number"
                  value={editing.philhealthNo || ''}
                  onChange={(e) => setEditing({ ...editing, philhealthNo: e.target.value })}
                  className="w-full px-2 py-1.5 font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                />
              </div>
            </div>

            {/* Key Recurring Deductions (NECCO + top banks/loans) */}
            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3 space-y-2">
              <p className="font-semibold text-zinc-800 dark:text-zinc-200">
                Recurring Deductions Template (1–15 vs 16–31)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                {DEDUCTION_FIELDS.map((f) => (
                  <div key={f.key} className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-zinc-600 dark:text-zinc-400 truncate">{f.shortLabel}</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        step="any"
                        placeholder="1-15"
                        value={editing.recurringDeductions?.cutoff1to15?.[f.key] ?? ''}
                        onChange={(e) => setRecurringField('cutoff1to15', f.key, e.target.value)}
                        className="w-20 px-1.5 py-1 text-right font-mono text-[11px] rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                      />
                      <input
                        type="number"
                        step="any"
                        placeholder="16-31"
                        value={editing.recurringDeductions?.cutoff16to31?.[f.key] ?? ''}
                        onChange={(e) => setRecurringField('cutoff16to31', f.key, e.target.value)}
                        className="w-20 px-1.5 py-1 text-right font-mono text-[11px] rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
              <Button type="button" variant="outline" size="sm" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" isLoading={isSaving} data-testid="save-payroll-emp-btn">
                Save Employee
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
