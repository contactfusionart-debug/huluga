import { addMoney, roundMoney, subtractMoney, sumMoney } from '../utils/money';
import type {
  PayrollCutoff,
  PayrollDeductionsMap,
  PayrollEmployee,
  PayrollEntry,
  PayrollKind,
  PayrollRun,
} from '../types';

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
  periodLabel: string;
  payeeSummary: string;
  // ObR (Obligation Request) — Gross Obligation (Salaries + PERA/RATA + Govt Shares)
  obrLines: Array<{ accountCode: string; label: string; amount: number }>;
  obrTotal: number;
  // DV (Disbursement Voucher) — Net Cash Disbursed to LandBank / Employees
  dvExplanation: string;
  dvNetAmount: number;
  // JEV (Journal Entry Voucher) — Balanced Debits & Credits
  jevLines: GovernmentJevLine[];
  jevTotalDebit: number;
  jevTotalCredit: number;
  isBalanced: boolean;
}

/**
 * Generates LGU Naawan ObR (Annex A), DV (Annex B), and balanced JEV entries
 * matching GAM / NGAS account codes from the manual Excel sheets.
 */
export function buildGovernmentForms(
  run: PayrollRun,
  entries: PayrollEntry[],
  officeFilter: string
): GovernmentPayrollForms {
  const scoped =
    officeFilter === 'ALL'
      ? entries
      : entries.filter((e) => e.office.toLowerCase() === officeFilter.toLowerCase());

  const { grandTotals, remittances } = summarizePayrollEntries(scoped);
  const firstEmp = scoped[0]?.employeeName || 'LGU Employees';
  const payeeSummary =
    scoped.length > 1 ? `${firstEmp.toUpperCase()}, et al. (${scoped.length})` : firstEmp.toUpperCase();
  const officeLabel = officeFilter === 'ALL' ? 'All Offices (Consolidated)' : `${officeFilter} Office`;

  const isCasual = officeFilter.toLowerCase() === 'casual';
  const salaryCode = isCasual ? '5-01-01-020' : '5-01-01-010';
  const salaryName = isCasual ? 'Salaries & Wages - Casual' : 'Salaries & Wages - Regular';

  const obrLines: Array<{ accountCode: string; label: string; amount: number }> = [];
  if (grandTotals.amountEarned > 0) {
    obrLines.push({ accountCode: salaryCode, label: salaryName, amount: grandTotals.amountEarned });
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
      accountName: '   Cash in Bank - LCCA (Net Payroll Disbursed)',
      accountCode: '1-01-02-010',
      debit: 0,
      credit: grandTotals.netReceived,
    });
  }

  const jevTotalDebit = sumMoney(jevLines.map((l) => l.debit));
  const jevTotalCredit = sumMoney(jevLines.map((l) => l.credit));

  return {
    officeLabel,
    periodLabel: run.periodLabel,
    payeeSummary,
    obrLines,
    obrTotal,
    dvExplanation: `Payment of salaries and allowances of ${officeLabel} personnel for the period ${run.periodLabel}`,
    dvNetAmount: grandTotals.netReceived,
    jevLines,
    jevTotalDebit,
    jevTotalCredit,
    isBalanced: Math.abs(jevTotalDebit - jevTotalCredit) < 0.01,
  };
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
