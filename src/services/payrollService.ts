import { getSharedSupabaseClient, isSupabaseConfigured } from './supabaseAdapter';
import {
  getDefaultPayrollSignatories,
  recalculatePayrollEntry,
  sanitizeDeductions,
} from './payrollEngine';
import type {
  PayrollEmployee,
  PayrollEntry,
  PayrollRun,
  PayrollRecurringDeductions,
  PayrollSignatories,
} from '../types';

const LS_KEYS = {
  EMPLOYEES: 'huluga_payroll_employees',
  RUNS: 'huluga_payroll_runs',
  ENTRIES: 'huluga_payroll_entries',
  SIGNATORIES: 'huluga_payroll_signatories',
} as const;

function mapEmployeeFromDb(row: any): PayrollEmployee {
  return {
    id: row.id,
    groupId: row.group_id,
    memberId: row.member_id ?? undefined,
    employeeNo: Number(row.employee_no || 0),
    fullName: row.full_name,
    position: row.position ?? '',
    office: row.office || 'Local',
    monthlySalary: Number(row.monthly_salary || 0),
    pera: Number(row.pera ?? 2000),
    rata: Number(row.rata ?? 0),
    withholdingTax: Number(row.withholding_tax ?? 0),
    pagibigPs: Number(row.pagibig_ps ?? 0),
    pagibigGs: Number(row.pagibig_gs ?? 0),
    gsisExempt: Boolean(row.gsis_exempt),
    phicExempt: Boolean(row.phic_exempt),
    lbpAccountNo: row.lbp_account_no ?? '',
    tin: row.tin ?? '',
    gsisBpNo: row.gsis_bp_no ?? '',
    pagibigMid: row.pagibig_mid ?? '',
    philhealthNo: row.philhealth_no ?? '',
    recurringDeductions: (row.recurring_deductions || {}) as PayrollRecurringDeductions,
    status: row.status === 'inactive' ? 'inactive' : 'active',
  };
}

function mapSignatoriesFromDb(row: any, groupId: string): PayrollSignatories {
  const def = getDefaultPayrollSignatories(groupId);
  if (!row) return def;
  return {
    groupId: row.group_id || groupId,
    lguName: row.lgu_name || def.lguName,
    province: row.province || def.province,
    municipality: row.municipality || def.municipality,
    bankName: row.bank_name || def.bankName,
    bankBranch: row.bank_branch || def.bankBranch,
    mayorName: row.mayor_name || def.mayorName,
    mayorTitle: row.mayor_title || def.mayorTitle,
    viceMayorName: row.vice_mayor_name || def.viceMayorName,
    viceMayorTitle: row.vice_mayor_title || def.viceMayorTitle,
    budgetOfficerName: row.budget_officer_name || def.budgetOfficerName,
    budgetOfficerTitle: row.budget_officer_title || def.budgetOfficerTitle,
    accountantName: row.accountant_name || def.accountantName,
    accountantTitle: row.accountant_title || def.accountantTitle,
    treasurerName: row.treasurer_name || def.treasurerName,
    treasurerTitle: row.treasurer_title || def.treasurerTitle,
    preparedByName: row.prepared_by_name || def.preparedByName,
    preparedByTitle: row.prepared_by_title || def.preparedByTitle,
  };
}

function mapRunFromDb(row: any): PayrollRun {
  return {
    id: row.id,
    groupId: row.group_id,
    periodKey: row.period_key,
    periodLabel: row.period_label,
    payrollKind: row.payroll_kind || 'semi_monthly',
    cutoff: row.cutoff || '1-15',
    payDate: row.pay_date,
    status: row.status === 'finalized' ? 'finalized' : 'draft',
    neccoSyncedAt: row.necco_synced_at ?? undefined,
    neccoSyncedBy: row.necco_synced_by ?? undefined,
    notes: row.notes ?? undefined,
    createdBy: row.created_by ?? undefined,
    createdAt: row.created_at ?? undefined,
  };
}

function mapEntryFromDb(row: any): PayrollEntry {
  return recalculatePayrollEntry({
    id: row.id,
    groupId: row.group_id,
    runId: row.run_id,
    employeeId: row.employee_id ?? undefined,
    memberId: row.member_id ?? undefined,
    employeeNo: Number(row.employee_no || 0),
    employeeName: row.employee_name,
    position: row.position ?? '',
    office: row.office || 'Local',
    monthlySalary: Number(row.monthly_salary || 0),
    amountEarned: Number(row.amount_earned || 0),
    pera: Number(row.pera || 0),
    rata: Number(row.rata || 0),
    withholdingTax: Number(row.withholding_tax || 0),
    phicPs: Number(row.phic_ps || 0),
    phicGs: Number(row.phic_gs || 0),
    gsisPs: Number(row.gsis_ps || 0),
    gsisGs: Number(row.gsis_gs || 0),
    gsisEcc: Number(row.gsis_ecc || 0),
    pagibigPs: Number(row.pagibig_ps || 0),
    pagibigGs: Number(row.pagibig_gs || 0),
    deductions: sanitizeDeductions(row.deductions),
    neccoDeduction: Number(row.necco_deduction || 0),
    totalDeductions: Number(row.total_deductions || 0),
    netReceived: Number(row.net_received || 0),
    neccoPosted: Boolean(row.necco_posted),
  });
}

function readLocal<T>(key: string): T[] {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch {
    return [];
  }
}

function writeLocal<T>(key: string, rows: T[]) {
  window.localStorage.setItem(key, JSON.stringify(rows));
}

function requireClient() {
  const client = getSharedSupabaseClient();
  if (!client) throw new Error('Supabase client is not configured.');
  return client;
}

function useRemote(dataSource: 'local' | 'supabase'): boolean {
  return dataSource === 'supabase' && isSupabaseConfigured();
}

export async function fetchPayrollEmployees(
  groupId: string,
  dataSource: 'local' | 'supabase'
): Promise<PayrollEmployee[]> {
  if (!groupId) return [];
  if (useRemote(dataSource)) {
    const client = requireClient();
    const { data, error } = await client
      .from('payroll_employees')
      .select('*')
      .eq('group_id', groupId)
      .order('office', { ascending: true })
      .order('employee_no', { ascending: true });
    if (error) throw new Error(error.message);
    return (data || []).map(mapEmployeeFromDb);
  }
  return readLocal<PayrollEmployee>(LS_KEYS.EMPLOYEES).filter((e) => e.groupId === groupId);
}

export async function savePayrollEmployee(
  employee: Omit<PayrollEmployee, 'id'> & { id?: string },
  dataSource: 'local' | 'supabase'
): Promise<PayrollEmployee> {
  if (useRemote(dataSource)) {
    const client = requireClient();
    const payload = {
      group_id: employee.groupId,
      member_id: employee.memberId || null,
      employee_no: employee.employeeNo,
      full_name: employee.fullName.trim(),
      position: employee.position?.trim() || null,
      office: employee.office || 'Local',
      monthly_salary: employee.monthlySalary,
      pera: employee.pera,
      rata: employee.rata,
      withholding_tax: employee.withholdingTax,
      pagibig_ps: employee.pagibigPs,
      pagibig_gs: employee.pagibigGs,
      gsis_exempt: Boolean(employee.gsisExempt),
      phic_exempt: Boolean(employee.phicExempt),
      lbp_account_no: employee.lbpAccountNo?.trim() || null,
      tin: employee.tin?.trim() || null,
      gsis_bp_no: employee.gsisBpNo?.trim() || null,
      pagibig_mid: employee.pagibigMid?.trim() || null,
      philhealth_no: employee.philhealthNo?.trim() || null,
      recurring_deductions: employee.recurringDeductions || {},
      status: employee.status || 'active',
      updated_at: new Date().toISOString(),
    };
    if (employee.id) {
      const { data, error } = await client
        .from('payroll_employees')
        .update(payload)
        .eq('id', employee.id)
        .select()
        .single();
      if (error) throw new Error(error.message);
      return mapEmployeeFromDb(data);
    }
    const { data, error } = await client
      .from('payroll_employees')
      .insert(payload)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return mapEmployeeFromDb(data);
  }

  const all = readLocal<PayrollEmployee>(LS_KEYS.EMPLOYEES);
  if (employee.id) {
    const updated: PayrollEmployee = { ...employee, id: employee.id };
    writeLocal(
      LS_KEYS.EMPLOYEES,
      all.map((e) => (e.id === employee.id ? updated : e))
    );
    return updated;
  }
  const created: PayrollEmployee = {
    ...employee,
    id: `pemp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  };
  writeLocal(LS_KEYS.EMPLOYEES, [...all, created]);
  return created;
}

export async function deletePayrollEmployee(
  id: string,
  dataSource: 'local' | 'supabase'
): Promise<void> {
  if (useRemote(dataSource)) {
    const client = requireClient();
    const { error } = await client.from('payroll_employees').delete().eq('id', id);
    if (error) throw new Error(error.message);
    return;
  }
  const all = readLocal<PayrollEmployee>(LS_KEYS.EMPLOYEES);
  writeLocal(
    LS_KEYS.EMPLOYEES,
    all.filter((e) => e.id !== id)
  );
}

export async function fetchPayrollRuns(
  groupId: string,
  dataSource: 'local' | 'supabase'
): Promise<PayrollRun[]> {
  if (!groupId) return [];
  if (useRemote(dataSource)) {
    const client = requireClient();
    const { data, error } = await client
      .from('payroll_runs')
      .select('*')
      .eq('group_id', groupId)
      .order('pay_date', { ascending: false })
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data || []).map(mapRunFromDb);
  }
  return readLocal<PayrollRun>(LS_KEYS.RUNS)
    .filter((r) => r.groupId === groupId)
    .sort((a, b) => b.payDate.localeCompare(a.payDate));
}

export async function createPayrollRunWithEntries(
  runInput: Omit<PayrollRun, 'id'>,
  entriesInput: Omit<PayrollEntry, 'id' | 'runId'>[],
  dataSource: 'local' | 'supabase'
): Promise<{ run: PayrollRun; entries: PayrollEntry[] }> {
  if (useRemote(dataSource)) {
    const client = requireClient();
    const { data: runData, error: runErr } = await client
      .from('payroll_runs')
      .insert({
        group_id: runInput.groupId,
        period_key: runInput.periodKey,
        period_label: runInput.periodLabel,
        payroll_kind: runInput.payrollKind,
        cutoff: runInput.cutoff,
        pay_date: runInput.payDate,
        status: runInput.status || 'draft',
        notes: runInput.notes || null,
        created_by: runInput.createdBy || null,
      })
      .select()
      .single();
    if (runErr) throw new Error(runErr.message);
    const createdRun = mapRunFromDb(runData);

    const dbRows = entriesInput.map((e) => {
      const calc = recalculatePayrollEntry({ ...e, id: '', runId: createdRun.id });
      return {
        group_id: createdRun.groupId,
        run_id: createdRun.id,
        employee_id: calc.employeeId || null,
        member_id: calc.memberId || null,
        employee_no: calc.employeeNo,
        employee_name: calc.employeeName,
        position: calc.position || null,
        office: calc.office,
        monthly_salary: calc.monthlySalary,
        amount_earned: calc.amountEarned,
        pera: calc.pera,
        rata: calc.rata,
        withholding_tax: calc.withholdingTax,
        phic_ps: calc.phicPs,
        phic_gs: calc.phicGs,
        gsis_ps: calc.gsisPs,
        gsis_gs: calc.gsisGs,
        gsis_ecc: calc.gsisEcc,
        pagibig_ps: calc.pagibigPs,
        pagibig_gs: calc.pagibigGs,
        deductions: calc.deductions,
        necco_deduction: calc.neccoDeduction,
        total_deductions: calc.totalDeductions,
        net_received: calc.netReceived,
        necco_posted: false,
      };
    });

    if (dbRows.length === 0) {
      return { run: createdRun, entries: [] };
    }

    const { data: entryData, error: entErr } = await client
      .from('payroll_entries')
      .insert(dbRows)
      .select();
    if (entErr) throw new Error(entErr.message);
    return { run: createdRun, entries: (entryData || []).map(mapEntryFromDb) };
  }

  const runId = `prun-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const createdRun: PayrollRun = {
    ...runInput,
    id: runId,
    createdAt: new Date().toISOString(),
  };
  const createdEntries: PayrollEntry[] = entriesInput.map((e, i) =>
    recalculatePayrollEntry({
      ...e,
      id: `pent-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 5)}`,
      runId,
    })
  );

  writeLocal(LS_KEYS.RUNS, [createdRun, ...readLocal<PayrollRun>(LS_KEYS.RUNS)]);
  writeLocal(LS_KEYS.ENTRIES, [...readLocal<PayrollEntry>(LS_KEYS.ENTRIES), ...createdEntries]);
  return { run: createdRun, entries: createdEntries };
}

export async function fetchPayrollEntries(
  runId: string,
  dataSource: 'local' | 'supabase'
): Promise<PayrollEntry[]> {
  if (!runId) return [];
  if (useRemote(dataSource)) {
    const client = requireClient();
    const { data, error } = await client
      .from('payroll_entries')
      .select('*')
      .eq('run_id', runId)
      .order('office', { ascending: true })
      .order('employee_no', { ascending: true });
    if (error) throw new Error(error.message);
    return (data || []).map(mapEntryFromDb);
  }
  return readLocal<PayrollEntry>(LS_KEYS.ENTRIES).filter((e) => e.runId === runId);
}

export async function updatePayrollEntryRow(
  entry: PayrollEntry,
  dataSource: 'local' | 'supabase'
): Promise<PayrollEntry> {
  const calc = recalculatePayrollEntry(entry);
  if (useRemote(dataSource)) {
    const client = requireClient();
    const { data, error } = await client
      .from('payroll_entries')
      .update({
        member_id: calc.memberId || null,
        amount_earned: calc.amountEarned,
        pera: calc.pera,
        rata: calc.rata,
        withholding_tax: calc.withholdingTax,
        phic_ps: calc.phicPs,
        phic_gs: calc.phicGs,
        gsis_ps: calc.gsisPs,
        gsis_gs: calc.gsisGs,
        gsis_ecc: calc.gsisEcc,
        pagibig_ps: calc.pagibigPs,
        pagibig_gs: calc.pagibigGs,
        deductions: calc.deductions,
        necco_deduction: calc.neccoDeduction,
        total_deductions: calc.totalDeductions,
        net_received: calc.netReceived,
        necco_posted: Boolean(calc.neccoPosted),
      })
      .eq('id', calc.id)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return mapEntryFromDb(data);
  }

  const all = readLocal<PayrollEntry>(LS_KEYS.ENTRIES);
  writeLocal(
    LS_KEYS.ENTRIES,
    all.map((e) => (e.id === calc.id ? calc : e))
  );
  return calc;
}

export async function updatePayrollRunStatus(
  runId: string,
  patch: Partial<Pick<PayrollRun, 'status' | 'neccoSyncedAt' | 'neccoSyncedBy' | 'notes'>>,
  dataSource: 'local' | 'supabase'
): Promise<void> {
  if (useRemote(dataSource)) {
    const client = requireClient();
    const dbPatch: Record<string, unknown> = {};
    if (patch.status !== undefined) dbPatch.status = patch.status;
    if (patch.neccoSyncedAt !== undefined) dbPatch.necco_synced_at = patch.neccoSyncedAt;
    if (patch.neccoSyncedBy !== undefined) dbPatch.necco_synced_by = patch.neccoSyncedBy;
    if (patch.notes !== undefined) dbPatch.notes = patch.notes;
    const { error } = await client.from('payroll_runs').update(dbPatch).eq('id', runId);
    if (error) throw new Error(error.message);
    return;
  }

  const all = readLocal<PayrollRun>(LS_KEYS.RUNS);
  writeLocal(
    LS_KEYS.RUNS,
    all.map((r) => (r.id === runId ? { ...r, ...patch } : r))
  );
}

export async function bulkUpdatePayrollEntries(
  updatedEntries: PayrollEntry[],
  dataSource: 'local' | 'supabase'
): Promise<PayrollEntry[]> {
  if (updatedEntries.length === 0) return [];
  const recalculated = updatedEntries.map((e) => recalculatePayrollEntry(e));

  if (useRemote(dataSource)) {
    const results: PayrollEntry[] = [];
    for (const row of recalculated) {
      const saved = await updatePayrollEntryRow(row, dataSource);
      results.push(saved);
    }
    return results;
  }

  const byId = new Map(recalculated.map((r) => [r.id, r]));
  const all = readLocal<PayrollEntry>(LS_KEYS.ENTRIES);
  writeLocal(
    LS_KEYS.ENTRIES,
    all.map((e) => byId.get(e.id) || e)
  );
  return recalculated;
}

export async function fetchPayrollSignatories(
  groupId: string,
  dataSource: 'local' | 'supabase'
): Promise<PayrollSignatories> {
  const fallback = getDefaultPayrollSignatories(groupId);
  if (!groupId) return fallback;
  if (useRemote(dataSource)) {
    const client = requireClient();
    const { data, error } = await client
      .from('payroll_signatories')
      .select('*')
      .eq('group_id', groupId)
      .maybeSingle();
    if (error) return fallback;
    return mapSignatoriesFromDb(data, groupId);
  }
  const all = readLocal<PayrollSignatories>(LS_KEYS.SIGNATORIES);
  return all.find((s) => s.groupId === groupId) || fallback;
}

export async function savePayrollSignatories(
  signatories: PayrollSignatories,
  dataSource: 'local' | 'supabase'
): Promise<PayrollSignatories> {
  if (useRemote(dataSource)) {
    const client = requireClient();
    const { data, error } = await client
      .from('payroll_signatories')
      .upsert(
        {
          group_id: signatories.groupId,
          lgu_name: signatories.lguName,
          province: signatories.province,
          municipality: signatories.municipality,
          bank_name: signatories.bankName,
          bank_branch: signatories.bankBranch,
          mayor_name: signatories.mayorName,
          mayor_title: signatories.mayorTitle,
          vice_mayor_name: signatories.viceMayorName,
          vice_mayor_title: signatories.viceMayorTitle,
          budget_officer_name: signatories.budgetOfficerName,
          budget_officer_title: signatories.budgetOfficerTitle,
          accountant_name: signatories.accountantName,
          accountant_title: signatories.accountantTitle,
          treasurer_name: signatories.treasurerName,
          treasurer_title: signatories.treasurerTitle,
          prepared_by_name: signatories.preparedByName,
          prepared_by_title: signatories.preparedByTitle,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'group_id' }
      )
      .select()
      .single();
    if (error) throw new Error(error.message);
    return mapSignatoriesFromDb(data, signatories.groupId);
  }

  const all = readLocal<PayrollSignatories>(LS_KEYS.SIGNATORIES);
  const exists = all.some((s) => s.groupId === signatories.groupId);
  writeLocal(
    LS_KEYS.SIGNATORIES,
    exists
      ? all.map((s) => (s.groupId === signatories.groupId ? signatories : s))
      : [...all, signatories]
  );
  return signatories;
}
