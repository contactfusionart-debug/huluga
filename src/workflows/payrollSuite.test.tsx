// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  buildEntriesFromEmployees,
  buildGeneralPayrollExcelHtml,
  buildGovernmentForms,
  computeStatutoryAmounts,
  recalculatePayrollEntry,
  summarizePayrollEntries,
} from '../services/payrollEngine';
import { PayrollPage } from '../pages/PayrollPage';
import { Sidebar } from '../components/layout/Sidebar';
import { AuthContext } from '../context/AuthContext';
import { DataContext } from '../context/DataContext';
import { ToastProvider } from '../context/ToastContext';
import type { Loan, PayrollEmployee, PayrollRun, UserProfile } from '../types';

vi.mock('../services/supabaseAdapter', () => ({
  isSupabaseConfigured: () => false,
  getSharedSupabaseClient: () => null,
}));

describe('LGU General Payroll, ObR/DV/JEV & NECCO Coop Sync', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('computes exact LGU Naawan 1-15 and 16-31 statutory formulas (including PHIC ₱2,500 cap & Govt Shares excluded from Net)', () => {
    // 1-15 cutoff: Salary/2 + PERA - W/Tax - Pag-IBIG PS - loans/NECCO (Pag-IBIG GS is employer-paid)
    const stat1 = computeStatutoryAmounts({
      monthlySalary: 72923,
      cutoff: '1-15',
      payrollKind: 'semi_monthly',
      pera: 2000,
      withholdingTax: 9226.86,
      pagibigPs: 1200,
      pagibigGs: 200,
    });
    expect(stat1.amountEarned).toBe(36461.5);
    expect(stat1.pera).toBe(2000);
    expect(stat1.rata).toBe(0);
    expect(stat1.phicPs).toBe(0);
    expect(stat1.gsisPs).toBe(0);
    expect(stat1.pagibigGs).toBe(200);

    // 16-31 cutoff for Mayor (₱106,049 > ₱100k PHIC ceiling -> capped at ₱2,500 PS / ₱2,500 GS)
    const statMayor = computeStatutoryAmounts({
      monthlySalary: 106049,
      cutoff: '16-31',
      payrollKind: 'semi_monthly',
      rata: 15000,
    });
    expect(statMayor.amountEarned).toBe(53024.5);
    expect(statMayor.rata).toBe(15000);
    expect(statMayor.phicPs).toBe(2500);
    expect(statMayor.phicGs).toBe(2500);
    expect(statMayor.gsisPs).toBe(9544.41); // 9%
    expect(statMayor.gsisGs).toBe(12725.88); // 12%
    expect(statMayor.gsisEcc).toBe(100);

    // GSIS & PHIC exempt employee (e.g. senior official)
    const statExempt = computeStatutoryAmounts({
      monthlySalary: 72923,
      cutoff: '16-31',
      payrollKind: 'semi_monthly',
      rata: 12750,
      gsisExempt: true,
      phicExempt: true,
    });
    expect(statExempt.phicPs).toBe(0);
    expect(statExempt.phicGs).toBe(0);
    expect(statExempt.gsisPs).toBe(0);
    expect(statExempt.gsisGs).toBe(0);
    expect(statExempt.gsisEcc).toBe(0);

    // PEI bonus run defaults to ₱5,000 flat
    const statPei = computeStatutoryAmounts({
      monthlySalary: 28810,
      cutoff: 'bonus',
      payrollKind: 'pei',
    });
    expect(statPei.amountEarned).toBe(5000);
    expect(statPei.gsisPs).toBe(0);

    // Verify Govt Shares are NOT subtracted from Net Received
    const entry = recalculatePayrollEntry({
      id: 'e-1',
      groupId: 'g-necco',
      runId: 'r-1',
      employeeNo: 1,
      employeeName: 'Dennis L. Roa',
      position: 'Municipal Mayor',
      office: 'Local',
      monthlySalary: 106049,
      amountEarned: statMayor.amountEarned,
      pera: 0,
      rata: 15000,
      withholdingTax: 0,
      phicPs: statMayor.phicPs,
      phicGs: statMayor.phicGs,
      gsisPs: statMayor.gsisPs,
      gsisGs: statMayor.gsisGs,
      gsisEcc: statMayor.gsisEcc,
      pagibigPs: 0,
      pagibigGs: 0,
      deductions: { gsis_mpl: 13671.24, fvb: 13451.69 },
      neccoDeduction: 0,
      totalDeductions: 0,
      netReceived: 0,
      neccoPosted: false,
    });
    expect(entry.totalDeductions).toBe(39167.34);
    expect(entry.netReceived).toBe(28857.16);
  });

  it('builds balanced GAM/NGAS ObR, DV, and JEV forms for both 1-15 and 16-31 payroll runs', () => {
    const employees: PayrollEmployee[] = [
      {
        id: 'emp-1',
        groupId: 'g-necco',
        memberId: 'm-era',
        employeeNo: 1,
        fullName: 'Era Mae V. Macalong',
        position: 'SB Member',
        office: 'SB',
        monthlySalary: 72923,
        pera: 2000,
        rata: 12750,
        withholdingTax: 9226.86,
        pagibigPs: 1200,
        pagibigGs: 200,
        gsisExempt: false,
        phicExempt: false,
        recurringDeductions: {
          cutoff1to15: { gsis_mpl: 12321.84, pagibig_mpl: 3500, necco: 3315, fvb: 6390.73 },
          cutoff16to31: { gsis_mpl: 4577.06, necco: 3315, fvb: 27000 },
        },
        status: 'active',
      },
      {
        id: 'emp-2',
        groupId: 'g-necco',
        memberId: 'm-rose',
        employeeNo: 1,
        fullName: 'Rose Ann D. Macarandan',
        position: 'Casual',
        office: 'Casual',
        monthlySalary: 11449,
        pera: 2000,
        rata: 0,
        withholdingTax: 0,
        pagibigPs: 200,
        pagibigGs: 200,
        gsisExempt: false,
        phicExempt: false,
        recurringDeductions: {
          cutoff1to15: { necco: 2667 },
          cutoff16to31: { necco: 900 },
        },
        status: 'active',
      },
    ];

    const run1: PayrollRun = {
      id: 'run-dec-1',
      groupId: 'g-necco',
      periodKey: '2026-12-1-15',
      periodLabel: 'DECEMBER 01-15, 2026',
      payrollKind: 'semi_monthly',
      cutoff: '1-15',
      payDate: '2026-12-15',
      status: 'finalized',
    };
    const entries1 = buildEntriesFromEmployees(employees, run1).map((e, i) => ({
      ...e,
      id: `e1-${i}`,
    }));

    const forms1 = buildGovernmentForms(run1, entries1, 'ALL');
    expect(forms1.isBalanced).toBe(true);
    expect(forms1.jevTotalDebit).toBe(forms1.jevTotalCredit);
    expect(forms1.obrTotal).toBe(forms1.jevTotalDebit);
    expect(forms1.dvNetAmount).toBe(summarizePayrollEntries(entries1).grandTotals.netReceived);

    const run2: PayrollRun = {
      id: 'run-dec-2',
      groupId: 'g-necco',
      periodKey: '2026-12-16-31',
      periodLabel: 'DECEMBER 16-31, 2026',
      payrollKind: 'semi_monthly',
      cutoff: '16-31',
      payDate: '2026-12-31',
      status: 'finalized',
    };
    const entries2 = buildEntriesFromEmployees(employees, run2).map((e, i) => ({
      ...e,
      id: `e2-${i}`,
    }));

    const formsCasual = buildGovernmentForms(run2, entries2, 'Casual');
    expect(formsCasual.isBalanced).toBe(true);
    expect(formsCasual.jevTotalDebit).toBe(formsCasual.jevTotalCredit);
    // Casual office uses 5-01-01-020 Salaries & Wages - Casual
    expect(formsCasual.obrLines.some((l) => l.accountCode === '5-01-01-020')).toBe(true);

    const xlsHtml = buildGeneralPayrollExcelHtml(run2, entries2, 'All Offices', 'NECCO');
    expect(xlsHtml).toContain('Era Mae V. Macalong');
    expect(xlsHtml).toContain('PHIC PS');
    expect(xlsHtml).toContain('NECCO');
  });

  it('organizes Sidebar with Payroll primary and Cooperative (Sub-Feature) in Coop Mode, while hiding General Payroll in Huluga Mode', () => {
    const authValue: any = {
      currentUser: {
        id: 'tr-1',
        authUserId: 'tr-1',
        fullName: 'Evelia Largo',
        username: 'gangging53',
        role: 'treasurer',
        status: 'active',
        joinedDate: '2019-11-11',
      },
      isAuthenticated: true,
      isTreasurer: true,
      isSuperAdmin: false,
    };

    const coopData: any = {
      fundEntries: [],
      shareRequests: [],
      loans: [],
      applications: [],
      members: [],
      settings: {
        organizationName: 'NECCO',
        groupType: 'coop',
        currencySymbol: '₱',
        defaultMonthlyInterestRate: 2,
        shareValue: 1000,
        activeGroupId: 'g-necco',
      },
    };

    const { unmount } = render(
      <MemoryRouter initialEntries={['/payroll']}>
        <AuthContext.Provider value={authValue}>
          <DataContext.Provider value={coopData}>
            <Sidebar />
          </DataContext.Provider>
        </AuthContext.Provider>
      </MemoryRouter>
    );

    expect(screen.getByTestId('sidebar-section-payroll').textContent).toBe('Payroll');
    expect(screen.getByTestId('sidebar-section-coop').textContent).toBe('Cooperative (Sub-Feature)');
    expect(screen.getByText('General Payroll')).toBeDefined();
    expect(screen.getByText('Coop Overview')).toBeDefined();
    unmount();

    const hulugaData: any = {
      ...coopData,
      settings: {
        organizationName: 'DPES Beauties',
        groupType: 'huluga',
        currencySymbol: '₱',
        defaultMonthlyInterestRate: 10,
        shareValue: 5000,
        activeGroupId: 'g-dpes',
      },
    };

    render(
      <MemoryRouter initialEntries={['/']}>
        <AuthContext.Provider value={authValue}>
          <DataContext.Provider value={hulugaData}>
            <Sidebar />
          </DataContext.Provider>
        </AuthContext.Provider>
      </MemoryRouter>
    );

    expect(screen.queryByText('General Payroll')).toBeNull();
    expect(screen.queryByTestId('sidebar-section-payroll')).toBeNull();
    expect(screen.getByText('Committed Shares')).toBeDefined();
  });

  it('runs end-to-end PayrollPage workflow: add employee, generate 1-15 run, inspect ObR/DV/JEV, and sync NECCO deduction to Coop loan', async () => {
    const mockRecordPayment = vi.fn().mockResolvedValue({ id: 'pay-1' });
    const mockAddFundEntry = vi.fn().mockResolvedValue({ id: 'fe-1' });

    const members: UserProfile[] = [
      {
        id: 'm-era',
        username: 'era',
        fullName: 'Era Mae V. Macalong',
        role: 'member',
        status: 'active',
        joinedDate: '2020-01-10',
      },
    ];

    const loans: Loan[] = [
      {
        id: 'loan-era-1',
        borrowerId: 'm-era',
        borrowerName: 'Era Mae V. Macalong',
        principalAmount: 50000,
        monthlyInterestRate: 2,
        interestMode: 'fixed',
        scheduledInterest: 6000,
        startDate: '2026-06-01',
        dueDate: '2027-06-01',
        status: 'active',
        principalPaid: 0,
        interestPaid: 0,
        loanType: 'Regular Loan',
        applicationNo: 'RL-2026-01',
      },
    ];

    const authValue: any = {
      currentUser: {
        id: 'tr-1',
        authUserId: 'tr-1',
        fullName: 'Evelia Largo',
        username: 'gangging53',
        role: 'treasurer',
        status: 'active',
        joinedDate: '2019-11-11',
      },
      isAuthenticated: true,
      isTreasurer: true,
      isSuperAdmin: false,
    };

    const dataValue: any = {
      fundEntries: [],
      voidedFundEntries: [],
      shareRequests: [],
      loans,
      applications: [],
      members,
      settings: {
        organizationName: 'NECCO',
        groupType: 'coop',
        currencySymbol: '₱',
        defaultMonthlyInterestRate: 2,
        shareValue: 1000,
        activeGroupId: 'g-necco',
      },
      dataSource: 'local',
      isLoading: false,
      error: null,
      recordPayment: mockRecordPayment,
      addFundEntry: mockAddFundEntry,
      updateSettings: vi.fn(),
      refreshData: vi.fn(),
    };

    render(
      <MemoryRouter initialEntries={['/payroll']}>
        <ToastProvider>
          <AuthContext.Provider value={authValue}>
            <DataContext.Provider value={dataValue}>
              <PayrollPage />
            </DataContext.Provider>
          </AuthContext.Provider>
        </ToastProvider>
      </MemoryRouter>
    );

    // 1. Add employee in Roster tab
    await waitFor(() => {
      expect(screen.getByTestId('payroll-tab-employees')).toBeDefined();
    });
    fireEvent.click(screen.getByTestId('payroll-tab-employees'));
    fireEvent.click(screen.getByTestId('add-payroll-employee-btn'));

    fireEvent.change(screen.getByTestId('payroll-emp-name-input'), {
      target: { value: 'Era Mae V. Macalong' },
    });
    fireEvent.change(screen.getByTestId('payroll-emp-salary-input'), {
      target: { value: '72923' },
    });

    // Set 1-15 recurring NECCO deduction (NECCO input inside Recurring Deductions grid)
    const neccoLabel = screen.getByText('NECCO');
    const neccoInputs = neccoLabel.parentElement!.querySelectorAll('input');
    fireEvent.change(neccoInputs[0], { target: { value: '3315' } });

    fireEvent.click(screen.getByTestId('save-payroll-emp-btn'));

    await waitFor(() => {
      expect(screen.getByText('Era Mae V. Macalong')).toBeDefined();
    });

    // 2. Generate a new 1-15 Payroll Run
    fireEvent.click(screen.getByTestId('new-payroll-run-btn'));
    fireEvent.click(screen.getByTestId('confirm-new-run-btn'));

    // Switch to General Payroll tab & verify NECCO KPI shows ₱3,315.00
    await waitFor(() => {
      expect(screen.getByTestId('payroll-kpi-necco').textContent).toContain('3,315.00');
    });

    // 3. Inspect ObR / DV / JEV tabs
    fireEvent.click(screen.getByTestId('payroll-tab-forms'));
    expect(screen.getByTestId('obr-form-card')).toBeDefined();
    fireEvent.click(screen.getByTestId('gov-form-tab-dv'));
    expect(screen.getByTestId('dv-form-card')).toBeDefined();
    fireEvent.click(screen.getByTestId('gov-form-tab-jev'));
    expect(screen.getByTestId('jev-form-card').textContent).toContain('Balanced (Dr = Cr)');

    // 4. Sync NECCO Deduction to Cooperative Loan Ledger
    fireEvent.click(screen.getByTestId('payroll-tab-necco_sync'));
    expect(screen.getByTestId('payroll-necco-sync-panel')).toBeDefined();
    fireEvent.click(screen.getByTestId('sync-necco-deductions-btn'));

    await waitFor(() => {
      expect(mockRecordPayment).toHaveBeenCalledWith(
        expect.objectContaining({
          loanId: 'loan-era-1',
          borrowerId: 'm-era',
          amount: 3315,
        })
      );
    });

    await waitFor(() => {
      expect(screen.getByText('Posted')).toBeDefined();
    });
  });
});
