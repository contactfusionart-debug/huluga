import { addMoney, roundMoney, subtractMoney, sumMoney } from '../utils/money';
import type {
  PayrollCutoff,
  PayrollDeductionsMap,
  PayrollEmployee,
  PayrollEntry,
  PayrollKind,
  PayrollRun,
  PayrollSignatories,
} from '../types';

export function getDefaultPayrollSignatories(groupId: string): PayrollSignatories {
  return {
    groupId,
    lguName: 'LOCAL GOVERNMENT OF NAAWAN',
    province: 'Province of Misamis Oriental',
    municipality: 'Naawan, Misamis Oriental',
    bankName: 'LAND BANK OF THE PHILIPPINES',
    bankBranch: 'Cagayan de Oro City',
    mayorName: 'DENNIS L. ROA',
    mayorTitle: 'Municipal Mayor',
    viceMayorName: 'ALLAN B. ROA',
    viceMayorTitle: 'Municipal Vice Mayor',
    budgetOfficerName: 'EVELIA G. LARGO',
    budgetOfficerTitle: 'Municipal Budget Officer',
    accountantName: 'SEIGRED SHANE G. CAUDOR',
    accountantTitle: 'Municipal Accountant',
    treasurerName: 'SUSAN B. RAMOS',
    treasurerTitle: 'Municipal Treasurer',
    preparedByName: 'EVELIA G. LARGO',
    preparedByTitle: 'Payroll Officer / MBO',
  };
}

export const LDC_OFFICES = ['local', 'devolved', 'casual'] as const;

export function filterEntriesByFundScope(
  entries: PayrollEntry[],
  scope: string
): PayrollEntry[] {
  if (!scope || scope === 'ALL') return entries;
  if (scope === 'LDC') {
    return entries.filter((e) =>
      (LDC_OFFICES as readonly string[]).includes((e.office || '').toLowerCase())
    );
  }
  return entries.filter((e) => (e.office || '').toLowerCase() === scope.toLowerCase());
}

export const PAYROLL_OFFICES = [
  'SB',
  'Local',
  'Devolved',
  'Casual',
  'SEF',
  'RHU-SLH',
  'DSWD',
  'MMO',
] as const;

export const DEDUCTION_FIELDS: Array<{
  key: keyof PayrollDeductionsMap;
  label: string;
  shortLabel: string;
  agency: 'GSIS' | 'PAG-IBIG' | 'COOP' | 'BANKS';
  jevCode: string;
}> = [
  { key: 'gsis_conso', label: 'GSIS Conso Loan', shortLabel: 'Conso', agency: 'GSIS', jevCode: '2-02-01-020' },
  { key: 'gsis_policy', label: 'GSIS Policy Loan', shortLabel: 'Policy', agency: 'GSIS', jevCode: '2-02-01-020' },
  { key: 'gsis_cpl', label: 'GSIS CPL', shortLabel: 'CPL', agency: 'GSIS', jevCode: '2-02-01-020' },
  { key: 'gsis_mpl_lite', label: 'GSIS MPL Lite', shortLabel: 'MPL Lite', agency: 'GSIS', jevCode: '2-02-01-020' },
  { key: 'gsis_mpl', label: 'GSIS MPL', shortLabel: 'MPL', agency: 'GSIS', jevCode: '2-02-01-020' },
  { key: 'gsis_emergency', label: 'GSIS Emergency Loan', shortLabel: 'Emrgy', agency: 'GSIS', jevCode: '2-02-01-020' },
  { key: 'gsis_gsl', label: 'GSIS GSL', shortLabel: 'GSL', agency: 'GSIS', jevCode: '2-02-01-020' },
  { key: 'gsis_housing', label: 'GSIS Housing Loan', shortLabel: 'Housing', agency: 'GSIS', jevCode: '2-02-01-020' },
  { key: 'gsis_gfal', label: 'GSIS GFAL', shortLabel: 'GFAL', agency: 'GSIS', jevCode: '2-02-01-020' },
  { key: 'pagibig_mpl', label: 'Pag-IBIG MPL', shortLabel: 'HDMF MPL', agency: 'PAG-IBIG', jevCode: '2-02-01-030' },
  { key: 'necco', label: 'NECCO Cooperative', shortLabel: 'NECCO', agency: 'COOP', jevCode: '2-99-99-990' },
  { key: 'fvb', label: 'First Valley Bank (FVB)', shortLabel: 'FVB', agency: 'BANKS', jevCode: '2-99-99-990' },
  { key: 'bdo', label: 'BDO', shortLabel: 'BDO', agency: 'BANKS', jevCode: '2-99-99-990' },
  { key: 'dbp', label: 'DBP', shortLabel: 'DBP', agency: 'BANKS', jevCode: '2-99-99-990' },
  { key: 'lbp', label: 'LandBank (LBP)', shortLabel: 'LBP', agency: 'BANKS', jevCode: '2-99-99-990' },
  { key: 'producers', label: 'Producers Bank', shortLabel: 'Producers', agency: 'BANKS', jevCode: '2-99-99-990' },
  { key: 'msu_iit', label: 'MSU-IIT NMPC', shortLabel: 'MSU-IIT', agency: 'BANKS', jevCode: '2-99-99-990' },
  { key: 'tagum', label: 'Tagum Coop', shortLabel: 'Tagum', agency: 'BANKS', jevCode: '2-99-99-990' },
  { key: 'mccb', label: 'MCCB', shortLabel: 'MCCB', agency: 'BANKS', jevCode: '2-99-99-990' },
  { key: 'ncrb', label: 'NCRB', shortLabel: 'NCRB', agency: 'BANKS', jevCode: '2-99-99-990' },
];

export function sanitizeDeductions(raw?: Partial<PayrollDeductionsMap> | null): PayrollDeductionsMap {
  const clean: PayrollDeductionsMap = {};
  if (!raw) return clean;
  for (const field of DEDUCTION_FIELDS) {
    const val = Number((raw as any)[field.key] || 0);
    if (Number.isFinite(val) && val > 0) {
      clean[field.key] = roundMoney(val);
    }
  }
  return clean;
}

export function sumDeductionsMap(map?: PayrollDeductionsMap | null): number {
  if (!map) return 0;
  return sumMoney(Object.values(map).map((v) => Number(v) || 0));
}

/**
 * Computes LGU Naawan Philippine statutory deductions & earned pay:
 * - 1-15 Cutoff: Salary/2 + PERA, Withholding Tax, Pag-IBIG PS/GS, GSIS/Bank/NECCO loans
 * - 16-31 Cutoff: Salary/2 + RATA, PhilHealth 5% split (2.5% PS / 2.5% GS, capped at ₱5,000 total),
 *   GSIS 9% PS / 12% GS / ₱100 ECC, GSIS/Bank/NECCO loans
 * - Bonus runs (Midyear / Year-End / PEI / PRAISE): no statutory premiums unless manually entered
 */
export function computeStatutoryAmounts(input: {
  monthlySalary: number;
  cutoff: PayrollCutoff;
  payrollKind: PayrollKind;
  pera?: number;
  rata?: number;
  withholdingTax?: number;
  pagibigPs?: number;
  pagibigGs?: number;
  gsisExempt?: boolean;
  phicExempt?: boolean;
}) {
  const salary = Math.max(0, roundMoney(input.monthlySalary || 0));

  if (input.cutoff === 'bonus' || input.payrollKind !== 'semi_monthly') {
    const bonusBase =
      input.payrollKind === 'pei'
        ? 5000
        : input.payrollKind === 'praise'
          ? 0
          : salary;
    return {
      amountEarned: roundMoney(bonusBase),
      pera: 0,
      rata: 0,
      withholdingTax: 0,
      phicPs: 0,
      phicGs: 0,
      gsisPs: 0,
      gsisGs: 0,
      gsisEcc: 0,
      pagibigPs: 0,
      pagibigGs: 0,
    };
  }

  const halfSalary = roundMoney(salary / 2);

  if (input.cutoff === '1-15') {
    return {
      amountEarned: halfSalary,
      pera: roundMoney(input.pera ?? 2000),
      rata: 0,
      withholdingTax: roundMoney(input.withholdingTax ?? 0),
      phicPs: 0,
      phicGs: 0,
      gsisPs: 0,
      gsisGs: 0,
      gsisEcc: 0,
      pagibigPs: roundMoney(input.pagibigPs ?? 0),
      pagibigGs: roundMoney(input.pagibigGs ?? 0),
    };
  }

  // 16-31 Cutoff: PHIC (5% total, capped at ₱5,000 -> ₱2,500 PS / ₱2,500 GS) + GSIS (9% PS / 12% GS / ₱100 ECC)
  const phicTotal = input.phicExempt
    ? 0
    : Math.min(5000, roundMoney(salary * 0.05));
  const phicPs = input.phicExempt ? 0 : Math.floor(phicTotal * 50) / 100;
  const phicGs = input.phicExempt ? 0 : roundMoney(phicTotal - phicPs);

  const gsisPs = input.gsisExempt ? 0 : roundMoney(salary * 0.09);
  const gsisGs = input.gsisExempt ? 0 : roundMoney(salary * 0.12);
  const gsisEcc = input.gsisExempt ? 0 : 100;

  return {
    amountEarned: halfSalary,
    pera: 0,
    rata: roundMoney(input.rata ?? 0),
    withholdingTax: 0,
    phicPs,
    phicGs,
    gsisPs,
    gsisGs,
    gsisEcc,
    pagibigPs: 0,
    pagibigGs: 0,
  };
}

/**
 * Recalculates total employee deductions, NECCO deduction, and Net Amount Received
 * using LGU Naawan's exact formula (Govt Shares are employer-paid and never deducted from Net).
 */
export function recalculatePayrollEntry(entry: PayrollEntry): PayrollEntry {
  const deductions = sanitizeDeductions(entry.deductions);
  const gross = addMoney(entry.amountEarned || 0, entry.pera || 0, entry.rata || 0);
  const otherDedSum = sumDeductionsMap(deductions);
  const totalDeductions = addMoney(
    entry.withholdingTax || 0,
    entry.phicPs || 0,
    entry.gsisPs || 0,
    entry.pagibigPs || 0,
    otherDedSum
  );
  const netReceived = subtractMoney(gross, totalDeductions);
  const neccoDeduction = roundMoney(deductions.necco || 0);

  return {
    ...entry,
    deductions,
    neccoDeduction,
    totalDeductions,
    netReceived,
  };
}

/**
 * Generates PayrollEntry rows for a new payroll run from active employees' saved templates.
 */
export function buildEntriesFromEmployees(
  employees: PayrollEmployee[],
  run: Pick<PayrollRun, 'id' | 'groupId' | 'cutoff' | 'payrollKind'>
): Omit<PayrollEntry, 'id'>[] {
  const active = employees
    .filter((e) => e.status !== 'inactive')
    .sort((a, b) => a.office.localeCompare(b.office) || a.employeeNo - b.employeeNo);

  return active.map((emp) => {
    const stat = computeStatutoryAmounts({
      monthlySalary: emp.monthlySalary,
      cutoff: run.cutoff,
      payrollKind: run.payrollKind,
      pera: emp.pera,
      rata: emp.rata,
      withholdingTax: emp.withholdingTax,
      pagibigPs: emp.pagibigPs,
      pagibigGs: emp.pagibigGs,
      gsisExempt: emp.gsisExempt,
      phicExempt: emp.phicExempt,
    });

    const templateMap: PayrollDeductionsMap =
      run.cutoff === '1-15'
        ? sanitizeDeductions(emp.recurringDeductions?.cutoff1to15 ?? (emp.recurringDeductions as any))
        : run.cutoff === '16-31'
          ? sanitizeDeductions(emp.recurringDeductions?.cutoff16to31)
          : {};

    const draft: PayrollEntry = {
      id: '',
      groupId: run.groupId,
      runId: run.id,
      employeeId: emp.id,
      memberId: emp.memberId,
      employeeNo: emp.employeeNo,
      employeeName: emp.fullName,
      position: emp.position,
      office: emp.office,
      monthlySalary: emp.monthlySalary,
      amountEarned: stat.amountEarned,
      pera: stat.pera,
      rata: stat.rata,
      withholdingTax: stat.withholdingTax,
      phicPs: stat.phicPs,
      phicGs: stat.phicGs,
      gsisPs: stat.gsisPs,
      gsisGs: stat.gsisGs,
      gsisEcc: stat.gsisEcc,
      pagibigPs: stat.pagibigPs,
      pagibigGs: stat.pagibigGs,
      deductions: templateMap,
      neccoDeduction: 0,
      totalDeductions: 0,
      netReceived: 0,
      neccoPosted: false,
    };

    const computed = recalculatePayrollEntry(draft);
    const { id: _ignore, ...rest } = computed;
    return rest;
  });
}

export interface AgencyRemittanceLine {
  key: string;
  agency: string;
  label: string;
  jevCode: string;
  employeeShare: number;
  govtShare: number;
  totalRemittance: number;
  employeeCount: number;
}

export interface PayrollOfficeTotals {
  office: string;
  employeeCount: number;
  grossEarnings: number;
  amountEarned: number;
  pera: number;
  rata: number;
  withholdingTax: number;
  phicPs: number;
  phicGs: number;
  gsisPs: number;
  gsisGs: number;
  gsisEcc: number;
  pagibigPs: number;
  pagibigGs: number;
  neccoTotal: number;
  totalEmployeeDeductions: number;
  totalGovtShares: number;
  netReceived: number;
}

export function summarizePayrollEntries(entries: PayrollEntry[]) {
  const byOfficeMap = new Map<string, PayrollEntry[]>();
  for (const e of entries) {
    const office = e.office || 'Local';
    const list = byOfficeMap.get(office) || [];
    list.push(e);
    byOfficeMap.set(office, list);
  }

  const calcTotals = (office: string, rows: PayrollEntry[]): PayrollOfficeTotals => {
    const amountEarned = sumMoney(rows.map((r) => r.amountEarned || 0));
    const pera = sumMoney(rows.map((r) => r.pera || 0));
    const rata = sumMoney(rows.map((r) => r.rata || 0));
    const grossEarnings = addMoney(amountEarned, pera, rata);
    const withholdingTax = sumMoney(rows.map((r) => r.withholdingTax || 0));
    const phicPs = sumMoney(rows.map((r) => r.phicPs || 0));
    const phicGs = sumMoney(rows.map((r) => r.phicGs || 0));
    const gsisPs = sumMoney(rows.map((r) => r.gsisPs || 0));
    const gsisGs = sumMoney(rows.map((r) => r.gsisGs || 0));
    const gsisEcc = sumMoney(rows.map((r) => r.gsisEcc || 0));
    const pagibigPs = sumMoney(rows.map((r) => r.pagibigPs || 0));
    const pagibigGs = sumMoney(rows.map((r) => r.pagibigGs || 0));
    const neccoTotal = sumMoney(rows.map((r) => r.neccoDeduction || r.deductions?.necco || 0));
    const totalEmployeeDeductions = sumMoney(rows.map((r) => r.totalDeductions || 0));
    const totalGovtShares = addMoney(phicGs, gsisGs, gsisEcc, pagibigGs);
    const netReceived = sumMoney(rows.map((r) => r.netReceived || 0));

    return {
      office,
      employeeCount: rows.length,
      grossEarnings,
      amountEarned,
      pera,
      rata,
      withholdingTax,
      phicPs,
      phicGs,
      gsisPs,
      gsisGs,
      gsisEcc,
      pagibigPs,
      pagibigGs,
      neccoTotal,
      totalEmployeeDeductions,
      totalGovtShares,
      netReceived,
    };
  };

  const officeTotals = Array.from(byOfficeMap.entries())
    .map(([office, rows]) => calcTotals(office, rows))
    .sort((a, b) => a.office.localeCompare(b.office));

  const grandTotals = calcTotals('ALL OFFICES', entries);

  // Agency Remittance Summary
  const remittances: AgencyRemittanceLine[] = [];

  if (grandTotals.withholdingTax > 0) {
    remittances.push({
      key: 'bir_tax',
      agency: 'BIR',
      label: 'Withholding Tax (Due to BIR)',
      jevCode: '2-02-01-010',
      employeeShare: grandTotals.withholdingTax,
      govtShare: 0,
      totalRemittance: grandTotals.withholdingTax,
      employeeCount: entries.filter((e) => (e.withholdingTax || 0) > 0).length,
    });
  }

  if (grandTotals.gsisPs > 0 || grandTotals.gsisGs > 0 || grandTotals.gsisEcc > 0) {
    remittances.push({
      key: 'gsis_premium',
      agency: 'GSIS',
      label: 'GSIS Life & Retirement Premiums + ECC',
      jevCode: '2-02-01-020',
      employeeShare: grandTotals.gsisPs,
      govtShare: addMoney(grandTotals.gsisGs, grandTotals.gsisEcc),
      totalRemittance: addMoney(grandTotals.gsisPs, grandTotals.gsisGs, grandTotals.gsisEcc),
      employeeCount: entries.filter((e) => (e.gsisPs || 0) > 0).length,
    });
  }

  if (grandTotals.pagibigPs > 0 || grandTotals.pagibigGs > 0) {
    remittances.push({
      key: 'pagibig_premium',
      agency: 'PAG-IBIG',
      label: 'Pag-IBIG Premiums (PS + GS)',
      jevCode: '2-02-01-030',
      employeeShare: grandTotals.pagibigPs,
      govtShare: grandTotals.pagibigGs,
      totalRemittance: addMoney(grandTotals.pagibigPs, grandTotals.pagibigGs),
      employeeCount: entries.filter((e) => (e.pagibigPs || 0) > 0 || (e.pagibigGs || 0) > 0).length,
    });
  }

  if (grandTotals.phicPs > 0 || grandTotals.phicGs > 0) {
    remittances.push({
      key: 'phic_premium',
      agency: 'PhilHealth',
      label: 'PhilHealth Contributions (PS + GS)',
      jevCode: '2-02-01-040',
      employeeShare: grandTotals.phicPs,
      govtShare: grandTotals.phicGs,
      totalRemittance: addMoney(grandTotals.phicPs, grandTotals.phicGs),
      employeeCount: entries.filter((e) => (e.phicPs || 0) > 0).length,
    });
  }

  for (const field of DEDUCTION_FIELDS) {
    const matching = entries.filter((e) => Number(e.deductions?.[field.key] || 0) > 0);
    if (matching.length === 0) continue;
    const sum = sumMoney(matching.map((e) => Number(e.deductions?.[field.key] || 0)));
    remittances.push({
      key: field.key,
      agency: field.agency,
      label: field.label,
      jevCode: field.jevCode,
      employeeShare: sum,
      govtShare: 0,
      totalRemittance: sum,
      employeeCount: matching.length,
    });
  }

  return { officeTotals, grandTotals, remittances };
}

export interface GovernmentJevLine {
  accountName: string;
  accountCode: string;
  debit: number;
  credit: number;
}

export interface GovernmentPayrollForms {
  officeLabel: string;
  fundGroup: string;
  periodLabel: string;
  payeeSummary: string;
  approverRole: 'mayor' | 'vice_mayor';
  // ObR (Obligation Request) — Gross Obligation (Salaries + PERA/RATA + Govt Shares)
  obrLines: Array<{ accountCode: string; label: string; amount: number }>;
  obrTotal: number;
  // DV (Disbursement Voucher) — Net Cash Disbursed to LandBank / Employees
  dvExplanation: string;
  dvOfficeBreakdown: Array<{ office: string; employeeCount: number; netAmount: number }>;
  dvNetAmount: number;
  // JEV (Journal Entry Voucher) — Balanced Debits & Credits
  jevLines: GovernmentJevLine[];
  jevTotalDebit: number;
  jevTotalCredit: number;
  isBalanced: boolean;
}

/**
 * Generates LGU Naawan ObR (Annex A), DV (Annex B), and balanced JEV entries
 * matching GAM / NGAS account codes from the manual Excel sheets, including
 * consolidated LDC (Local + Devolved + Casual) and SB fund vouchers.
 */
export function buildGovernmentForms(
  run: PayrollRun,
  entries: PayrollEntry[],
  officeFilter: string
): GovernmentPayrollForms {
  const scoped = filterEntriesByFundScope(entries, officeFilter);

  const { grandTotals, officeTotals, remittances } = summarizePayrollEntries(scoped);
  const firstEmp = scoped[0]?.employeeName || 'LGU Employees';
  const payeeSummary =
    scoped.length > 1 ? `${firstEmp.toUpperCase()}, et al. (${scoped.length})` : firstEmp.toUpperCase();

  const upperFilter = (officeFilter || 'ALL').toUpperCase();
  const approverRole: 'mayor' | 'vice_mayor' = upperFilter === 'SB' ? 'vice_mayor' : 'mayor';
  const officeLabel =
    upperFilter === 'ALL'
      ? 'All Offices (Consolidated)'
      : upperFilter === 'LDC'
        ? 'Local, Devolved & Casual (LDC)'
        : upperFilter === 'SB'
          ? 'Sangguniang Bayan (SB)'
          : upperFilter === 'SEF'
            ? 'Special Education Fund (SEF)'
            : `${officeFilter} Office`;

  // Split Regular vs Casual salaries accurately for LDC / Consolidated / Casual
  const casualRows = scoped.filter((e) => (e.office || '').toLowerCase() === 'casual');
  const regularRows = scoped.filter((e) => (e.office || '').toLowerCase() !== 'casual');
  const regularEarned = sumMoney(regularRows.map((r) => r.amountEarned || 0));
  const casualEarned = sumMoney(casualRows.map((r) => r.amountEarned || 0));

  const obrLines: Array<{ accountCode: string; label: string; amount: number }> = [];
  if (regularEarned > 0) {
    obrLines.push({
      accountCode: '5-01-01-010',
      label: 'Salaries & Wages - Regular',
      amount: regularEarned,
    });
  }
  if (casualEarned > 0) {
    obrLines.push({
      accountCode: '5-01-01-020',
      label: 'Salaries & Wages - Casual',
      amount: casualEarned,
    });
  }
  if (grandTotals.pera > 0) {
    obrLines.push({ accountCode: '5-01-02-010', label: 'Personal Economic Relief Allowance (PERA)', amount: grandTotals.pera });
  }
  if (grandTotals.rata > 0) {
    obrLines.push({ accountCode: '5-01-02-020', label: 'Representation & Transportation Allowance (RATA)', amount: grandTotals.rata });
  }
  if (grandTotals.gsisGs > 0) {
    obrLines.push({ accountCode: '5-01-03-010', label: 'Retirement & Life Insurance Premiums (GSIS GS)', amount: grandTotals.gsisGs });
  }
  if (grandTotals.pagibigGs > 0) {
    obrLines.push({ accountCode: '5-01-03-020', label: 'Pag-IBIG Contributions (Govt Share)', amount: grandTotals.pagibigGs });
  }
  if (grandTotals.phicGs > 0) {
    obrLines.push({ accountCode: '5-01-03-030', label: 'PhilHealth Contributions (Govt Share)', amount: grandTotals.phicGs });
  }
  if (grandTotals.gsisEcc > 0) {
    obrLines.push({ accountCode: '5-01-03-040', label: 'Employees Compensation Insurance Premiums (ECC)', amount: grandTotals.gsisEcc });
  }

  const obrTotal = sumMoney(obrLines.map((l) => l.amount));

  // Build balanced JEV lines
  const jevLines: GovernmentJevLine[] = [
    ...obrLines.map((l) => ({
      accountName: l.label,
      accountCode: l.accountCode,
      debit: l.amount,
      credit: 0,
    })),
    ...remittances.map((r) => ({
      accountName: `   ${r.label}`,
      accountCode: r.jevCode,
      debit: 0,
      credit: r.totalRemittance,
    })),
  ];

  if (grandTotals.netReceived !== 0) {
    jevLines.push({
      accountName: '   Cash in Bank - LC, Savings Account (Net Payroll Disbursed)',
      accountCode: '1-01-02-020',
      debit: 0,
      credit: grandTotals.netReceived,
    });
  }

  const jevTotalDebit = sumMoney(jevLines.map((l) => l.debit));
  const jevTotalCredit = sumMoney(jevLines.map((l) => l.credit));

  const dvExplanation =
    upperFilter === 'LDC'
      ? `Payment of salaries/wages of Local, Devolved and Casual employees for the period ${run.periodLabel}`
      : upperFilter === 'SB'
        ? `Payment of salaries of Sangguniang Bayan officials and employees for the period ${run.periodLabel}`
        : `Payment of salaries and allowances of ${officeLabel} personnel for the period ${run.periodLabel}`;

  const dvOfficeBreakdown = officeTotals.map((o) => ({
    office: o.office,
    employeeCount: o.employeeCount,
    netAmount: o.netReceived,
  }));

  return {
    officeLabel,
    fundGroup: upperFilter,
    periodLabel: run.periodLabel,
    payeeSummary,
    approverRole,
    obrLines,
    obrTotal,
    dvExplanation,
    dvOfficeBreakdown,
    dvNetAmount: grandTotals.netReceived,
    jevLines,
    jevTotalDebit,
    jevTotalCredit,
    isBalanced: Math.abs(jevTotalDebit - jevTotalCredit) < 0.01,
  };
}

// --- Clone Previous Cutoff ---

export function cloneEntriesFromPreviousRun(
  sourceEntries: PayrollEntry[],
  targetRun: Pick<PayrollRun, 'id' | 'groupId' | 'cutoff' | 'payrollKind'>
): Omit<PayrollEntry, 'id'>[] {
  return sourceEntries
    .slice()
    .sort((a, b) => a.office.localeCompare(b.office) || a.employeeNo - b.employeeNo)
    .map((src) => {
      const cloned: PayrollEntry = recalculatePayrollEntry({
        ...src,
        id: '',
        groupId: targetRun.groupId,
        runId: targetRun.id,
        deductions: sanitizeDeductions(src.deductions),
        neccoPosted: false,
      });
      const { id: _ignore, ...rest } = cloned;
      return rest;
    });
}

// --- Per-Employee Agency Remittance Schedules ---

export type AgencyScheduleKey =
  | 'bir'
  | 'gsis'
  | 'pagibig'
  | 'philhealth'
  | 'necco'
  | 'lbp'
  | 'bdo'
  | 'fvb'
  | 'tagum'
  | 'producers'
  | 'msu_iit'
  | 'mccb'
  | 'ncrb'
  | 'dbp';

export interface AgencyScheduleRow {
  entryId: string;
  employeeNo: number;
  employeeName: string;
  position: string;
  office: string;
  idNumber: string;
  employeeShare: number;
  govtShare: number;
  ecc: number;
  loansTotal: number;
  loanBreakdown: Array<{ label: string; amount: number }>;
  totalRemittance: number;
}

export interface AgencyScheduleReport {
  agencyKey: AgencyScheduleKey;
  agencyTitle: string;
  idColumnLabel: string;
  rows: AgencyScheduleRow[];
  totalEmployeeShare: number;
  totalGovtShare: number;
  totalEcc: number;
  totalLoans: number;
  grandTotal: number;
}

const GSIS_LOAN_KEYS: Array<keyof PayrollDeductionsMap> = [
  'gsis_conso',
  'gsis_policy',
  'gsis_cpl',
  'gsis_mpl_lite',
  'gsis_mpl',
  'gsis_emergency',
  'gsis_gsl',
  'gsis_housing',
  'gsis_gfal',
];

export const AGENCY_SCHEDULE_TABS: Array<{ key: AgencyScheduleKey; label: string }> = [
  { key: 'gsis', label: 'GSIS' },
  { key: 'pagibig', label: 'Pag-IBIG' },
  { key: 'philhealth', label: 'PhilHealth' },
  { key: 'bir', label: 'BIR W/Tax' },
  { key: 'necco', label: 'NECCO Coop' },
  { key: 'lbp', label: 'LandBank' },
  { key: 'bdo', label: 'BDO' },
  { key: 'fvb', label: 'FVB' },
  { key: 'tagum', label: 'Tagum Coop' },
  { key: 'producers', label: 'Producers' },
  { key: 'msu_iit', label: 'MSU-IIT' },
  { key: 'mccb', label: 'MCCB' },
  { key: 'ncrb', label: 'NCRB' },
  { key: 'dbp', label: 'DBP' },
];

export function buildAgencyEmployeeSchedule(
  entries: PayrollEntry[],
  employees: PayrollEmployee[],
  agencyKey: AgencyScheduleKey
): AgencyScheduleReport {
  const empById = new Map<string, PayrollEmployee>();
  const empByName = new Map<string, PayrollEmployee>();
  for (const emp of employees) {
    empById.set(emp.id, emp);
    empByName.set(emp.fullName.trim().toLowerCase(), emp);
  }

  const getEmp = (entry: PayrollEntry) =>
    (entry.employeeId ? empById.get(entry.employeeId) : undefined) ||
    empByName.get(entry.employeeName.trim().toLowerCase());

  const rows: AgencyScheduleRow[] = [];
  let agencyTitle = agencyKey.toUpperCase();
  let idColumnLabel = 'ID / Account No.';

  if (agencyKey === 'bir') {
    agencyTitle = 'BIR — Withholding Tax Schedule';
    idColumnLabel = 'TIN';
  } else if (agencyKey === 'gsis') {
    agencyTitle = 'GSIS — Life & Retirement Premiums, ECC & Loans';
    idColumnLabel = 'GSIS BP No.';
  } else if (agencyKey === 'pagibig') {
    agencyTitle = 'Pag-IBIG (HDMF) — Contributions & MPL Schedule';
    idColumnLabel = 'Pag-IBIG MID';
  } else if (agencyKey === 'philhealth') {
    agencyTitle = 'PhilHealth — Premium Contributions Schedule';
    idColumnLabel = 'PhilHealth No.';
  } else {
    const field = DEDUCTION_FIELDS.find((f) => f.key === agencyKey);
    agencyTitle = `${field?.label || agencyKey.toUpperCase()} — Remittance Schedule`;
    idColumnLabel = 'Employee / Ref';
  }

  for (const entry of entries) {
    const emp = getEmp(entry);
    let employeeShare = 0;
    let govtShare = 0;
    let ecc = 0;
    let loansTotal = 0;
    const loanBreakdown: Array<{ label: string; amount: number }> = [];
    let idNumber = '';

    if (agencyKey === 'bir') {
      employeeShare = roundMoney(entry.withholdingTax || 0);
      idNumber = emp?.tin || '';
    } else if (agencyKey === 'gsis') {
      employeeShare = roundMoney(entry.gsisPs || 0);
      govtShare = roundMoney(entry.gsisGs || 0);
      ecc = roundMoney(entry.gsisEcc || 0);
      idNumber = emp?.gsisBpNo || '';
      for (const k of GSIS_LOAN_KEYS) {
        const val = roundMoney(Number(entry.deductions?.[k] || 0));
        if (val > 0) {
          const def = DEDUCTION_FIELDS.find((f) => f.key === k);
          loanBreakdown.push({ label: def?.shortLabel || k, amount: val });
        }
      }
      loansTotal = sumMoney(loanBreakdown.map((l) => l.amount));
    } else if (agencyKey === 'pagibig') {
      employeeShare = roundMoney(entry.pagibigPs || 0);
      govtShare = roundMoney(entry.pagibigGs || 0);
      loansTotal = roundMoney(Number(entry.deductions?.pagibig_mpl || 0));
      if (loansTotal > 0) loanBreakdown.push({ label: 'MPL', amount: loansTotal });
      idNumber = emp?.pagibigMid || '';
    } else if (agencyKey === 'philhealth') {
      employeeShare = roundMoney(entry.phicPs || 0);
      govtShare = roundMoney(entry.phicGs || 0);
      idNumber = emp?.philhealthNo || '';
    } else {
      const val = roundMoney(Number(entry.deductions?.[agencyKey] || 0));
      loansTotal = val;
      if (val > 0) {
        const def = DEDUCTION_FIELDS.find((f) => f.key === agencyKey);
        loanBreakdown.push({ label: def?.shortLabel || agencyKey, amount: val });
      }
      idNumber = emp?.lbpAccountNo || '';
    }

    const totalRemittance = addMoney(employeeShare, govtShare, ecc, loansTotal);
    if (totalRemittance <= 0) continue;

    rows.push({
      entryId: entry.id,
      employeeNo: entry.employeeNo,
      employeeName: entry.employeeName,
      position: entry.position || '',
      office: entry.office,
      idNumber,
      employeeShare,
      govtShare,
      ecc,
      loansTotal,
      loanBreakdown,
      totalRemittance,
    });
  }

  return {
    agencyKey,
    agencyTitle,
    idColumnLabel,
    rows,
    totalEmployeeShare: sumMoney(rows.map((r) => r.employeeShare)),
    totalGovtShare: sumMoney(rows.map((r) => r.govtShare)),
    totalEcc: sumMoney(rows.map((r) => r.ecc)),
    totalLoans: sumMoney(rows.map((r) => r.loansTotal)),
    grandTotal: sumMoney(rows.map((r) => r.totalRemittance)),
  };
}

export function buildAgencyScheduleExcelHtml(
  run: PayrollRun,
  report: AgencyScheduleReport,
  signatories: PayrollSignatories
): string {
  const esc = (s: string) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  const rowsHtml = report.rows
    .map(
      (r, idx) => `<tr>
      <td>${idx + 1}</td>
      <td>${esc(r.employeeName)}</td>
      <td>${esc(r.office)}</td>
      <td>${esc(r.idNumber || '—')}</td>
      <td>${r.employeeShare.toFixed(2)}</td>
      <td>${r.govtShare.toFixed(2)}</td>
      <td>${r.ecc.toFixed(2)}</td>
      <td>${r.loansTotal.toFixed(2)}</td>
      <td>${esc(r.loanBreakdown.map((l) => `${l.label}: ${l.amount.toFixed(2)}`).join(', '))}</td>
      <td><strong>${r.totalRemittance.toFixed(2)}</strong></td>
    </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>${esc(report.agencyTitle)} - ${esc(run.periodLabel)}</title></head>
<body>
  <h3>${esc(signatories.lguName)} — ${esc(report.agencyTitle)}</h3>
  <p>Period: <strong>${esc(run.periodLabel)}</strong> | Employees: ${report.rows.length} | Total Remittance: <strong>${report.grandTotal.toFixed(2)}</strong></p>
  <table border="1" cellspacing="0" cellpadding="5">
    <thead>
      <tr>
        <th>#</th>
        <th>Employee Name</th>
        <th>Office</th>
        <th>${esc(report.idColumnLabel)}</th>
        <th>Employee Share (PS)</th>
        <th>Govt Share (GS)</th>
        <th>ECC</th>
        <th>Loans / Deduction</th>
        <th>Loan Details</th>
        <th>Total Remittance</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
      <tr>
        <td colspan="4"><strong>GRAND TOTAL</strong></td>
        <td><strong>${report.totalEmployeeShare.toFixed(2)}</strong></td>
        <td><strong>${report.totalGovtShare.toFixed(2)}</strong></td>
        <td><strong>${report.totalEcc.toFixed(2)}</strong></td>
        <td><strong>${report.totalLoans.toFixed(2)}</strong></td>
        <td></td>
        <td><strong>${report.grandTotal.toFixed(2)}</strong></td>
      </tr>
    </tbody>
  </table>
</body>
</html>`;
}

// --- LandBank (LBP) ATM Payroll Advice ---

export interface LandBankAdviceRow {
  entryId: string;
  employeeNo: number;
  employeeName: string;
  position: string;
  office: string;
  lbpAccountNo: string;
  netReceived: number;
}

export interface LandBankAdviceReport {
  scopeLabel: string;
  rows: LandBankAdviceRow[];
  missingAccountCount: number;
  grandTotal: number;
}

export function buildLandBankAdvice(
  entries: PayrollEntry[],
  employees: PayrollEmployee[],
  scope: string
): LandBankAdviceReport {
  const empById = new Map<string, PayrollEmployee>();
  const empByName = new Map<string, PayrollEmployee>();
  for (const emp of employees) {
    empById.set(emp.id, emp);
    empByName.set(emp.fullName.trim().toLowerCase(), emp);
  }

  const scoped = filterEntriesByFundScope(entries, scope);
  const rows: LandBankAdviceRow[] = scoped.map((entry) => {
    const emp =
      (entry.employeeId ? empById.get(entry.employeeId) : undefined) ||
      empByName.get(entry.employeeName.trim().toLowerCase());
    return {
      entryId: entry.id,
      employeeNo: entry.employeeNo,
      employeeName: entry.employeeName,
      position: entry.position || '',
      office: entry.office,
      lbpAccountNo: (emp?.lbpAccountNo || '').trim(),
      netReceived: roundMoney(entry.netReceived || 0),
    };
  });

  const upper = (scope || 'ALL').toUpperCase();
  const scopeLabel =
    upper === 'ALL'
      ? 'All Offices (Consolidated)'
      : upper === 'LDC'
        ? 'Local, Devolved & Casual (LDC)'
        : upper === 'SB'
          ? 'Sangguniang Bayan (SB)'
          : scope;

  return {
    scopeLabel,
    rows,
    missingAccountCount: rows.filter((r) => !r.lbpAccountNo).length,
    grandTotal: sumMoney(rows.map((r) => r.netReceived)),
  };
}

export function buildLandBankAdviceCsv(report: LandBankAdviceReport): string {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [
    ['No.', 'Employee Name', 'Office', 'LBP Account No.', 'Net Amount Received'].map(esc).join(','),
    ...report.rows.map((r, i) =>
      [i + 1, r.employeeName, r.office, r.lbpAccountNo || '', r.netReceived.toFixed(2)].map(esc).join(',')
    ),
    ['', 'TOTAL', '', '', report.grandTotal.toFixed(2)].map(esc).join(','),
  ];
  return lines.join('\r\n');
}

export function buildLandBankAdviceExcelHtml(
  run: PayrollRun,
  report: LandBankAdviceReport,
  signatories: PayrollSignatories
): string {
  const esc = (s: string) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  const body = report.rows
    .map(
      (r, idx) => `<tr>
      <td>${idx + 1}</td>
      <td>${esc(r.employeeName)}</td>
      <td>${esc(r.office)}</td>
      <td>${esc(r.lbpAccountNo || '—')}</td>
      <td>${r.netReceived.toFixed(2)}</td>
    </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>LBP ATM Advice - ${esc(run.periodLabel)}</title></head>
<body>
  <h2>${esc(signatories.lguName)} — ATM PAYROLL CREDIT ADVICE</h2>
  <p>Depository Bank: <strong>${esc(signatories.bankName)} (${esc(signatories.bankBranch)})</strong></p>
  <p>Fund / Office: <strong>${esc(report.scopeLabel)}</strong> | Period: <strong>${esc(run.periodLabel)}</strong> | Pay Date: ${esc(run.payDate)}</p>
  <table border="1" cellspacing="0" cellpadding="5">
    <thead>
      <tr><th>#</th><th>Employee Name</th><th>Office</th><th>LBP Account No.</th><th>Net Amount to Credit</th></tr>
    </thead>
    <tbody>
      ${body}
      <tr><td colspan="4"><strong>GRAND TOTAL (${report.rows.length} personnel)</strong></td><td><strong>${report.grandTotal.toFixed(2)}</strong></td></tr>
    </tbody>
  </table>
  <br/>
  <p>Certified Correct: <strong>${esc(signatories.treasurerName)}</strong> (${esc(signatories.treasurerTitle)}) &nbsp;&nbsp;|&nbsp;&nbsp; Approved: <strong>${esc(signatories.mayorName)}</strong> (${esc(signatories.mayorTitle)})</p>
</body>
</html>`;
}

// --- Bulk Deduction Paste Parser ---

export type BulkDeductionTargetField = keyof PayrollDeductionsMap | 'withholdingTax' | 'pagibigPs';

export interface BulkDeductionPreviewItem {
  rawLine: string;
  rawName: string;
  amount: number;
  entry?: PayrollEntry;
  oldAmount: number;
  oldNet: number;
  newNet: number;
}

function normTokens(str: string): string[] {
  return str
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1);
}

export function getEntryDeductionFieldValue(
  entry: PayrollEntry,
  field: BulkDeductionTargetField
): number {
  if (field === 'withholdingTax') return roundMoney(entry.withholdingTax || 0);
  if (field === 'pagibigPs') return roundMoney(entry.pagibigPs || 0);
  return roundMoney(Number(entry.deductions?.[field] || 0));
}

export function applyEntryDeductionFieldValue(
  entry: PayrollEntry,
  field: BulkDeductionTargetField,
  amount: number
): PayrollEntry {
  const cleanVal = Math.max(0, roundMoney(amount || 0));
  if (field === 'withholdingTax') {
    return recalculatePayrollEntry({ ...entry, withholdingTax: cleanVal });
  }
  if (field === 'pagibigPs') {
    return recalculatePayrollEntry({ ...entry, pagibigPs: cleanVal });
  }
  const nextDeds = { ...(entry.deductions || {}) };
  if (cleanVal > 0) nextDeds[field] = cleanVal;
  else delete nextDeds[field];
  return recalculatePayrollEntry({ ...entry, deductions: sanitizeDeductions(nextDeds) });
}

export function parseBulkDeductionPaste(
  rawText: string,
  entries: PayrollEntry[],
  field: BulkDeductionTargetField
): BulkDeductionPreviewItem[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const items: BulkDeductionPreviewItem[] = [];

  for (const line of lines) {
    // Supports tab-separated (Excel copy-paste), comma-separated, or "Name  1234.50"
    let rawName = '';
    let rawAmt = '';
    if (line.includes('\t')) {
      const parts = line.split('\t').map((p) => p.trim()).filter(Boolean);
      rawAmt = parts[parts.length - 1] || '';
      rawName = parts.slice(0, -1).join(' ');
    } else if (line.includes(',')) {
      const lastComma = line.lastIndexOf(',');
      rawName = line.slice(0, lastComma).trim();
      rawAmt = line.slice(lastComma + 1).trim();
    } else {
      const m = line.match(/^(.*?)\s+([₱P]?\s*[\d,]+(?:\.\d+)?)$/);
      if (m) {
        rawName = m[1].trim();
        rawAmt = m[2].trim();
      } else {
        continue;
      }
    }

    const cleanedAmt = rawAmt.replace(/[₱P,\s]/g, '');
    const amount = roundMoney(parseFloat(cleanedAmt));
    if (!rawName || !Number.isFinite(amount) || amount < 0) continue;

    // Fuzzy match against entries
    const needle = rawName.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    const needleTokens = normTokens(rawName);

    let matched = entries.find(
      (e) =>
        e.employeeName.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim() ===
        needle
    );
    if (!matched && needleTokens.length >= 2) {
      let bestScore = 0;
      for (const e of entries) {
        const empTokens = normTokens(e.employeeName);
        const hits = needleTokens.filter((t) => empTokens.includes(t)).length;
        const score = hits / Math.max(needleTokens.length, 1);
        if (hits >= 2 && score > bestScore) {
          bestScore = score;
          matched = e;
        }
      }
    }

    if (matched) {
      const oldAmount = getEntryDeductionFieldValue(matched, field);
      const updated = applyEntryDeductionFieldValue(matched, field, amount);
      items.push({
        rawLine: line,
        rawName,
        amount,
        entry: matched,
        oldAmount,
        oldNet: matched.netReceived,
        newNet: updated.netReceived,
      });
    } else {
      items.push({
        rawLine: line,
        rawName,
        amount,
        entry: undefined,
        oldAmount: 0,
        oldNet: 0,
        newNet: 0,
      });
    }
  }

  return items;
}

export function buildGeneralPayrollExcelHtml(
  run: PayrollRun,
  entries: PayrollEntry[],
  officeLabel: string,
  organizationName: string
): string {
  const esc = (s: string) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  const activeDedFields = DEDUCTION_FIELDS.filter((f) =>
    entries.some((e) => Number(e.deductions?.[f.key] || 0) > 0)
  );
  const { grandTotals } = summarizePayrollEntries(entries);

  const headerCells = [
    'No.',
    'Name',
    'Position',
    'Office',
    'Monthly Salary',
    'Amount Earned',
    run.cutoff === '1-15' ? 'PERA' : run.cutoff === '16-31' ? 'RATA' : 'Allowance',
    ...(run.cutoff === '1-15' ? ['W/Tax', 'Pag-IBIG PS', 'Pag-IBIG GS'] : []),
    ...(run.cutoff === '16-31' ? ['PHIC PS', 'PHIC GS', 'GSIS PS', 'GSIS GS', 'ECC'] : []),
    ...activeDedFields.map((f) => f.shortLabel),
    'Total Deductions',
    'Net Amount Received',
  ]
    .map((h) => `<th>${esc(h)}</th>`)
    .join('');

  const bodyRows = entries
    .map((e, idx) => {
      const allowance = run.cutoff === '1-15' ? e.pera : run.cutoff === '16-31' ? e.rata : 0;
      const cells = [
        e.employeeNo || idx + 1,
        esc(e.employeeName),
        esc(e.position || ''),
        esc(e.office),
        e.monthlySalary.toFixed(2),
        e.amountEarned.toFixed(2),
        allowance.toFixed(2),
        ...(run.cutoff === '1-15'
          ? [e.withholdingTax.toFixed(2), e.pagibigPs.toFixed(2), e.pagibigGs.toFixed(2)]
          : []),
        ...(run.cutoff === '16-31'
          ? [
              e.phicPs.toFixed(2),
              e.phicGs.toFixed(2),
              e.gsisPs.toFixed(2),
              e.gsisGs.toFixed(2),
              e.gsisEcc.toFixed(2),
            ]
          : []),
        ...activeDedFields.map((f) => Number(e.deductions?.[f.key] || 0).toFixed(2)),
        e.totalDeductions.toFixed(2),
        e.netReceived.toFixed(2),
      ];
      return `<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>General Payroll - ${esc(run.periodLabel)}</title></head>
<body>
  <h2>GENERAL PAYROLL — ${esc(organizationName)} (${esc(officeLabel)})</h2>
  <p>Period: <strong>${esc(run.periodLabel)}</strong> | Total Net Received: <strong>${grandTotals.netReceived.toFixed(2)}</strong></p>
  <table border="1" cellspacing="0" cellpadding="5">
    <thead><tr>${headerCells}</tr></thead>
    <tbody>${bodyRows}</tbody>
  </table>
</body>
</html>`;
}
