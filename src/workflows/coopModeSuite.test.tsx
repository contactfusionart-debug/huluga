// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext';
import { DataProvider } from '../context/DataContext';
import { ToastProvider } from '../context/ToastContext';
import { LocalStorageAdapter, STORAGE_KEYS } from '../services/localStorageAdapter';
import { calculateCoopSurplusDistribution } from '../services/coopSurplusEngine';
import { getDueItemsForMonth } from '../utils/dueCalendar';
import { buildMonthlyFinancialReport } from '../utils/monthlyReport';
import { DashboardPage } from '../pages/DashboardPage';
import { MembersPage } from '../pages/MembersPage';
import { AnalyticsPage } from '../pages/AnalyticsPage';
import { DividendsPage } from '../pages/DividendsPage';
import { DueCalendarPage } from '../pages/DueCalendarPage';
import { RecordPaymentModal } from '../components/loans/RecordPaymentModal';
import { LoanApplicationModal } from '../components/loans/LoanApplicationModal';
import type { AppSettings, FundEntry, Loan, UserProfile } from '../types';

function seedCoopStorage() {
  localStorage.clear();
  const groupId = '00000000-0000-0000-0000-000000000001';

  const members: UserProfile[] = [
    {
      id: 'treas-coop-1',
      groupId,
      username: 'treasurer',
      fullName: 'Maria Coop Treasurer',
      role: 'treasurer',
      joinedDate: '2025-01-01',
      status: 'active',
    },
    {
      id: 'mem-coop-1',
      groupId,
      username: 'juan',
      fullName: 'Juan Dela Cruz',
      role: 'member',
      joinedDate: '2025-01-10',
      status: 'active',
    },
    {
      id: 'mem-coop-2',
      groupId,
      username: 'elena',
      fullName: 'Elena Santos',
      role: 'member',
      joinedDate: '2025-02-01',
      status: 'active',
    },
  ];

  const fundEntries: FundEntry[] = [
    {
      id: 'fe-1',
      groupId,
      type: 'contribution',
      category: 'coop_initial_share',
      amount: 10000,
      direction: 'inflow',
      memberId: 'mem-coop-1',
      memberName: 'Juan Dela Cruz',
      recordedBy: 'Maria Coop Treasurer',
      description: 'Initial Share Capital',
      date: '2025-01-10',
    },
    {
      id: 'fe-2',
      groupId,
      type: 'contribution',
      category: 'coop_cbu',
      amount: 2000,
      direction: 'inflow',
      memberId: 'mem-coop-1',
      memberName: 'Juan Dela Cruz',
      recordedBy: 'Maria Coop Treasurer',
      description: 'CBU Deposit',
      date: '2025-03-01',
    },
    {
      id: 'fe-3',
      groupId,
      type: 'deposit',
      category: 'coop_savings_deposit',
      amount: 8000,
      direction: 'inflow',
      memberId: 'mem-coop-1',
      memberName: 'Juan Dela Cruz',
      recordedBy: 'Maria Coop Treasurer',
      description: 'Savings Deposit',
      date: '2025-04-01',
    },
    {
      id: 'fe-4',
      groupId,
      type: 'withdrawal',
      category: 'coop_savings_withdrawal',
      amount: 1500,
      direction: 'outflow',
      memberId: 'mem-coop-1',
      memberName: 'Juan Dela Cruz',
      recordedBy: 'Maria Coop Treasurer',
      description: 'Savings Withdrawal',
      date: '2025-05-01',
    },
    {
      id: 'fe-5',
      groupId,
      type: 'contribution',
      category: 'coop_initial_share',
      amount: 4000,
      direction: 'inflow',
      memberId: 'mem-coop-2',
      memberName: 'Elena Santos',
      recordedBy: 'Maria Coop Treasurer',
      description: 'Initial Share Capital',
      date: '2025-02-01',
    },
  ];

  const loans: Loan[] = [
    {
      id: 'loan-coop-active-current',
      groupId,
      borrowerId: 'mem-coop-1',
      borrowerName: 'Juan Dela Cruz',
      principalAmount: 100000,
      monthlyInterestRate: 0,
      interestMode: 'fixed',
      scheduledInterest: 40000,
      loanType: 'regular',
      applicationNo: '2026-001',
      startDate: '2026-01-15',
      dueDate: '2028-01-15',
      status: 'active',
      principalPaid: 20000,
      interestPaid: 10000,
    },
    {
      id: 'loan-coop-past-maturity',
      groupId,
      borrowerId: 'mem-coop-2',
      borrowerName: 'Elena Santos',
      principalAmount: 20000,
      monthlyInterestRate: 0,
      interestMode: 'fixed',
      scheduledInterest: 5000,
      loanType: 'midyear',
      applicationNo: '2025-088',
      startDate: '2025-05-01',
      dueDate: '2026-05-15',
      status: 'active',
      principalPaid: 5000,
      interestPaid: 2500,
    },
  ];

  const settings: AppSettings = {
    organizationName: 'NECCO Cooperative',
    groupType: 'coop',
    currencySymbol: '₱',
    defaultMonthlyInterestRate: 2.0,
    shareValue: 100,
    memberLoanLimit: 500000,
    activeGroupId: groupId,
    groups: [
      {
        id: groupId,
        name: 'NECCO Cooperative',
        groupType: 'coop',
        currencySymbol: '₱',
        shareValue: 100,
        defaultMonthlyInterestRate: 2.0,
        memberLoanLimit: 500000,
      },
    ],
  };

  localStorage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(members));
  localStorage.setItem(STORAGE_KEYS.FUNDS, JSON.stringify(fundEntries));
  localStorage.setItem(STORAGE_KEYS.LOANS, JSON.stringify(loans));
  localStorage.setItem(STORAGE_KEYS.APPLICATIONS, JSON.stringify([]));
  localStorage.setItem(STORAGE_KEYS.PAYMENTS, JSON.stringify([]));
  localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
  localStorage.setItem('huluga_current_user', JSON.stringify(members[0]));

  return { members, fundEntries, loans, settings };
}

function renderWithCoopProviders(ui: React.ReactElement) {
  const adapter = new LocalStorageAdapter(window.localStorage);
  return render(
    <MemoryRouter>
      <ToastProvider>
        <AuthProvider>
          <DataProvider initialAdapter={adapter} initialSource="local">
            {ui}
          </DataProvider>
        </AuthProvider>
      </ToastProvider>
    </MemoryRouter>
  );
}

describe('Cooperative Mode Complete Suite', () => {
  beforeEach(() => {
    seedCoopStorage();
  });

  it('computes CDA RA 9520 Net Surplus, Statutory Reserves, ISC and Patronage Refund accurately', () => {
    const { members, fundEntries, loans } = seedCoopStorage();
    // Loan interest paid: Juan = 10,000, Elena = 2,500 => Total = 12,500
    // Share capital: Juan = 12,000 (75%), Elena = 4,000 (25%) => Total = 16,000
    const summary = calculateCoopSurplusDistribution({
      members,
      fundEntries,
      loans,
      policy: {
        netSurplus: 100000,
        reserveFundPercent: 10,
        cetfPercent: 10,
        optionalFundPercent: 10,
        iscSharePercent: 70,
      },
    });

    expect(summary.totalStatutoryReserves).toBe(30000);
    expect(summary.netDistributableSurplus).toBe(70000);
    expect(summary.iscPool).toBe(49000);
    expect(summary.patronagePool).toBe(21000);

    const juan = summary.memberRows.find((r) => r.memberId === 'mem-coop-1')!;
    const elena = summary.memberRows.find((r) => r.memberId === 'mem-coop-2')!;

    // Juan: 75% of 49,000 ISC = 36,750; 80% of 21,000 Patronage = 16,800 => 53,550
    expect(juan.iscAmount).toBe(36750);
    expect(juan.patronageRefund).toBe(16800);
    expect(juan.totalPayout).toBe(53550);

    // Elena: 25% of 49,000 ISC = 12,250; 20% of 21,000 Patronage = 4,200 => 16,450
    expect(elena.iscAmount).toBe(12250);
    expect(elena.patronageRefund).toBe(4200);
    expect(elena.totalPayout).toBe(16450);
  });

  it('plots fixed-schedule Coop loans by dueDate on Due Calendar without falsely marking them paid', () => {
    const { members, fundEntries, loans, settings } = seedCoopStorage();
    // May 2026 has Elena's midyear loan maturing on 2026-05-15 (past due as of 2027-01-01)
    const items = getDueItemsForMonth({
      year: 2026,
      month: 4, // May (0-indexed)
      loans,
      members,
      fundEntries,
      settings,
      today: new Date(2027, 0, 1),
    });

    expect(items).toHaveLength(1);
    expect(items[0].memberName).toBe('Elena Santos');
    expect(items[0].status).toBe('overdue');
    // 15,000 remaining principal + 2,500 unpaid interest = 17,500
    expect(items[0].amountDue).toBe(17500);
  });

  it('counts only past-maturity fixed loans as overdue in Monthly Financial Report', () => {
    const { members, fundEntries, loans, settings } = seedCoopStorage();
    const report = buildMonthlyFinancialReport({
      monthKey: '2027-01',
      fundEntries,
      loans,
      members,
      settings,
    });

    expect(report.isCoop).toBe(true);
    expect(report.paidShareCapital).toBe(16000);
    expect(report.coopNetSavings).toBe(6500);
    expect(report.coopTotalMemberEquity).toBe(22500);
    // Juan matures in 2028 (current), Elena matured in May 2026 (past maturity)
    expect(report.overdueLoans).toHaveLength(1);
    expect(report.overdueLoans[0].borrowerName).toBe('Elena Santos');
  });

  it('renders Coop Executive Cockpit on Dashboard with Share Capital, Net Savings and Past Maturity KPIs', async () => {
    renderWithCoopProviders(<DashboardPage />);
    expect(await screen.findByTestId('coop-executive-cockpit')).toBeTruthy();
    expect(screen.getByTestId('coop-kpi-share-capital').textContent).toContain('16,000.00');
    expect(screen.getByTestId('coop-kpi-net-savings').textContent).toContain('6,500.00');
    expect(screen.getByTestId('coop-kpi-past-maturity').textContent).toContain('1');
  });

  it('allows direct Principal + Interest split amortization in RecordPaymentModal for fixed Coop loans', async () => {
    const { loans } = seedCoopStorage();
    const fixedLoan = loans[0]; // Remaining Principal 80,000, Unpaid Interest 30,000

    renderWithCoopProviders(
      <RecordPaymentModal isOpen={true} onClose={() => {}} loan={fixedLoan} />
    );

    expect(await screen.findByTestId('coop-split-amortization-section')).toBeTruthy();
    fireEvent.change(screen.getByTestId('split-principal-input'), { target: { value: '5000' } });
    fireEvent.change(screen.getByTestId('split-interest-input'), { target: { value: '1200' } });

    fireEvent.click(screen.getByTestId('submit-payment-button'));

    await waitFor(() => {
      const savedPayments = JSON.parse(localStorage.getItem(STORAGE_KEYS.PAYMENTS) || '[]');
      expect(savedPayments).toHaveLength(1);
      expect(savedPayments[0].principalPortion).toBe(5000);
      expect(savedPayments[0].interestPortion).toBe(1200);
      expect(savedPayments[0].amount).toBe(6200);
    });
  });

  it('registers a new Coop fixed-schedule loan with Loan Type, Scheduled Interest, App # and Due Date', async () => {
    renderWithCoopProviders(
      <LoanApplicationModal isOpen={true} onClose={() => {}} defaultDisburseNow={true} />
    );

    expect(await screen.findByTestId('coop-loan-schedule-section')).toBeTruthy();
    fireEvent.change(screen.getByTestId('borrower-select'), { target: { value: 'mem-coop-1' } });
    fireEvent.change(screen.getByTestId('loan-amount-input'), { target: { value: '50000' } });
    fireEvent.change(screen.getByTestId('coop-loan-type-select'), { target: { value: 'appliance' } });
    fireEvent.change(screen.getByTestId('coop-scheduled-interest-input'), { target: { value: '7500' } });
    fireEvent.change(screen.getByTestId('coop-application-no-input'), { target: { value: '2027-099' } });
    fireEvent.change(screen.getByTestId('coop-due-date-input'), { target: { value: '2028-12-31' } });
    fireEvent.change(screen.getByTestId('loan-purpose-input'), {
      target: { value: 'Refrigerator purchase via coop appliance loan' },
    });

    fireEvent.click(screen.getByTestId('submit-loan-application-button'));
    expect(await screen.findByTestId('loan-confirm-panel')).toBeTruthy();
    fireEvent.click(screen.getByTestId('confirm-loan-submit'));

    await waitFor(() => {
      const savedLoans: Loan[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.LOANS) || '[]');
      const created = savedLoans.find((l) => l.applicationNo === '2027-099');
      expect(created).toBeDefined();
      expect(created?.interestMode).toBe('fixed');
      expect(created?.scheduledInterest).toBe(7500);
      expect(created?.loanType).toBe('appliance');
      expect(created?.dueDate).toBe('2028-12-31');
    });
  });

  it('defaults MembersPage to list view with Share Capital & Net Savings columns and renders Coop Analytics & Surplus views', async () => {
    const { unmount } = renderWithCoopProviders(<MembersPage />);
    expect(await screen.findByTestId('members-list')).toBeTruthy();
    expect(screen.getByText('Share Capital')).toBeTruthy();
    expect(screen.getByText('Net Savings')).toBeTruthy();
    unmount();

    const a = renderWithCoopProviders(<AnalyticsPage />);
    expect(await screen.findByTestId('coop-analytics-section')).toBeTruthy();
    expect(screen.getByTestId('analytics-stat-health').textContent).toContain('1 loan(s) past maturity date');
    a.unmount();

    const d = renderWithCoopProviders(<DividendsPage />);
    expect(await screen.findByTestId('coop-surplus-distribution-view')).toBeTruthy();
    d.unmount();

    const c = renderWithCoopProviders(<DueCalendarPage initialDate={new Date(2027, 0, 1)} />);
    fireEvent.click(await screen.findByTestId('calendar-view-tab-batch'));
    expect(await screen.findByTestId('coop-batch-payroll-sheet')).toBeTruthy();
    c.unmount();
  });
});
