// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  buildCoopReconciliation,
  buildCoopReconciliationExcelHtml,
} from '../services/coopAccounting';
import { getShareEnrollmentWindowStatus, isShareEnrollmentWindowOpen } from '../utils/shareWindow';
import { Sidebar } from '../components/layout/Sidebar';
import { FundsPage } from '../pages/FundsPage';
import { MyGroupsPage } from '../pages/MyGroupsPage';
import { AuthContext } from '../context/AuthContext';
import { DataContext } from '../context/DataContext';
import { ToastProvider } from '../context/ToastContext';
import type { FundEntry, UserProfile } from '../types';

vi.mock('../services/supabaseAdapter', () => ({
  isSupabaseConfigured: () => false,
  getSharedSupabaseClient: () => null,
}));

describe('Cooperative (Coop) Group Type & NECCO Reconciliation', () => {
  const members: UserProfile[] = [
    {
      id: 'm-nancy',
      username: 'nancy',
      fullName: 'Nancy J. Canoy',
      role: 'member',
      status: 'active',
      joinedDate: '2019-10-28',
    },
    {
      id: 'm-aldy',
      username: 'aldy',
      fullName: 'Aldy S. Bacadon',
      role: 'member',
      status: 'active',
      joinedDate: '2019-11-01',
    },
    {
      id: 'm-evelia',
      username: 'evelia',
      fullName: 'Evelia G. Largo',
      role: 'member',
      status: 'active',
      joinedDate: '2019-11-11',
    },
  ];

  const entries: FundEntry[] = [
    // Nancy J. Canoy: 5,000 initial + 788.12 subs + 35.91 cbu = 5,824.03 total
    {
      id: 'e1',
      type: 'contribution',
      direction: 'inflow',
      amount: 5000,
      category: 'coop_initial_share',
      memberId: 'm-nancy',
      memberName: 'Nancy J. Canoy',
      recordedBy: 'tr-1',
      description: 'Initial Share',
      date: '2019-10-28',
    },
    {
      id: 'e2',
      type: 'contribution',
      direction: 'inflow',
      amount: 788.12,
      category: 'coop_subs_capital',
      memberId: 'm-nancy',
      memberName: 'Nancy J. Canoy',
      recordedBy: 'tr-1',
      description: 'Subs Capital',
      date: '2025-12-31',
    },
    {
      id: 'e3',
      type: 'contribution',
      direction: 'inflow',
      amount: 35.91,
      category: 'coop_cbu',
      memberId: 'm-nancy',
      memberName: 'Nancy J. Canoy',
      recordedBy: 'tr-1',
      description: 'CBU 2024',
      date: '2025-12-31',
    },
    // Aldy S. Bacadon: 50,000 initial + 2,737.78 subs + 423.50 cbu = 53,161.28; savings 100k - 90k = 10k; total 63,161.28
    {
      id: 'e4',
      type: 'contribution',
      direction: 'inflow',
      amount: 50000,
      category: 'coop_initial_share',
      memberId: 'm-aldy',
      memberName: 'Aldy S. Bacadon',
      recordedBy: 'tr-1',
      description: 'Initial Share',
      date: '2019-11-01',
    },
    {
      id: 'e5',
      type: 'contribution',
      direction: 'inflow',
      amount: 2737.78,
      category: 'coop_subs_capital',
      memberId: 'm-aldy',
      memberName: 'Aldy S. Bacadon',
      recordedBy: 'tr-1',
      description: 'Subs Capital',
      date: '2025-12-31',
    },
    {
      id: 'e6',
      type: 'contribution',
      direction: 'inflow',
      amount: 423.5,
      category: 'coop_cbu',
      memberId: 'm-aldy',
      memberName: 'Aldy S. Bacadon',
      recordedBy: 'tr-1',
      description: 'CBU 2024',
      date: '2025-12-31',
    },
    {
      id: 'e7',
      type: 'deposit',
      direction: 'inflow',
      amount: 100000,
      category: 'coop_savings_deposit',
      memberId: 'm-aldy',
      memberName: 'Aldy S. Bacadon',
      recordedBy: 'tr-1',
      description: 'Savings Deposit',
      date: '2025-06-01',
    },
    {
      id: 'e8',
      type: 'withdrawal',
      direction: 'outflow',
      amount: 90000,
      category: 'coop_savings_withdrawal',
      memberId: 'm-aldy',
      memberName: 'Aldy S. Bacadon',
      recordedBy: 'tr-1',
      description: 'Savings Withdrawal',
      date: '2025-09-01',
    },
    // Evelia G. Largo: 45,000 initial + 10,348.99 subs + 178.28 cbu = 55,527.27; savings 20k - 45k = -25k; total 30,527.27
    {
      id: 'e9',
      type: 'contribution',
      direction: 'inflow',
      amount: 45000,
      category: 'coop_initial_share',
      memberId: 'm-evelia',
      memberName: 'Evelia G. Largo',
      recordedBy: 'tr-1',
      description: 'Initial Share',
      date: '2019-11-11',
    },
    {
      id: 'e10',
      type: 'contribution',
      direction: 'inflow',
      amount: 10348.99,
      category: 'coop_subs_capital',
      memberId: 'm-evelia',
      memberName: 'Evelia G. Largo',
      recordedBy: 'tr-1',
      description: 'Subs Capital',
      date: '2025-12-31',
    },
    {
      id: 'e11',
      type: 'contribution',
      direction: 'inflow',
      amount: 178.28,
      category: 'coop_cbu',
      memberId: 'm-evelia',
      memberName: 'Evelia G. Largo',
      recordedBy: 'tr-1',
      description: 'CBU 2024',
      date: '2025-12-31',
    },
    {
      id: 'e12',
      type: 'deposit',
      direction: 'inflow',
      amount: 20000,
      category: 'coop_savings_deposit',
      memberId: 'm-evelia',
      memberName: 'Evelia G. Largo',
      recordedBy: 'tr-1',
      description: 'Savings Deposit',
      date: '2025-05-01',
    },
    {
      id: 'e13',
      type: 'withdrawal',
      direction: 'outflow',
      amount: 45000,
      category: 'coop_savings_withdrawal',
      memberId: 'm-evelia',
      memberName: 'Evelia G. Largo',
      recordedBy: 'tr-1',
      description: 'Savings Withdrawal',
      date: '2025-10-01',
    },
  ];

  it('reconciles Cooperative Share Capital, Subs, CBU, and Savings to the exact centavo (NECCO formulas)', () => {
    const summary = buildCoopReconciliation(members, entries);

    const nancy = summary.rows.find((r) => r.memberId === 'm-nancy')!;
    expect(nancy.totalShare).toBe(5824.03);
    expect(nancy.netSavings).toBe(0);
    expect(nancy.totalEquity).toBe(5824.03);

    const aldy = summary.rows.find((r) => r.memberId === 'm-aldy')!;
    expect(aldy.totalShare).toBe(53161.28);
    expect(aldy.netSavings).toBe(10000);
    expect(aldy.totalEquity).toBe(63161.28);

    const evelia = summary.rows.find((r) => r.memberId === 'm-evelia')!;
    expect(evelia.totalShare).toBe(55527.27);
    expect(evelia.netSavings).toBe(-25000);
    expect(evelia.totalEquity).toBe(30527.27);

    expect(summary.totalInitialShare).toBe(100000);
    expect(summary.totalSubsCapital).toBe(13874.89);
    expect(summary.totalCbu).toBe(637.69);
    expect(summary.totalShareCapital).toBe(114512.58);
    expect(summary.totalSavingsDeposited).toBe(120000);
    expect(summary.totalSavingsWithdrawn).toBe(135000);
    expect(summary.totalNetSavings).toBe(-15000);
    expect(summary.grandTotalEquity).toBe(99512.58);

    const xls = buildCoopReconciliationExcelHtml('NECCO', '2026-12-31', summary);
    expect(xls).toContain('NECCO');
    expect(xls).toContain('CAPITAL SHARE &amp; SAVINGS AS OF 2026-12-31');
    expect(xls).toContain('Aldy S. Bacadon');
    expect(xls).toContain('99,512.58');
  });

  it('keeps share contributions open year-round for Coop groups while preserving Dec 15-31 for Huluga', () => {
    const june15 = new Date('2026-06-15T12:00:00+08:00');
    expect(isShareEnrollmentWindowOpen(june15, 'huluga')).toBe(false);
    expect(isShareEnrollmentWindowOpen(june15, 'coop')).toBe(true);
    expect(getShareEnrollmentWindowStatus(june15, 'coop').statusLabel).toContain('year-round');
  });

  it('hides Committed Shares in Sidebar, displays Coop Reconciliation Sheet in FundsPage, and records Subs Capital & Savings', async () => {
    const mockAddFundEntry = vi.fn().mockResolvedValue({ id: 'new-e1' });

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
      fundEntries: entries,
      voidedFundEntries: [],
      shareRequests: [],
      loans: [],
      applications: [],
      members,
      settings: {
        organizationName: 'NECCO',
        groupType: 'coop',
        currencySymbol: '₱',
        defaultMonthlyInterestRate: 2,
        shareValue: 1000,
        activeGroupId: 'group-necco',
        groups: [
          {
            id: 'group-necco',
            name: 'NECCO',
            groupType: 'coop',
            shareValue: 1000,
            defaultMonthlyInterestRate: 2,
            currencySymbol: '₱',
            ownerAuthUserId: 'tr-1',
          },
        ],
      },
      dataSource: 'local',
      isLoading: false,
      error: null,
      addFundEntry: mockAddFundEntry,
      updateSettings: vi.fn(),
      refreshData: vi.fn(),
    };

    render(
      <MemoryRouter initialEntries={['/shares']}>
        <ToastProvider>
          <AuthContext.Provider value={authValue}>
            <DataContext.Provider value={dataValue}>
              <Sidebar />
              <FundsPage />
            </DataContext.Provider>
          </AuthContext.Provider>
        </ToastProvider>
      </MemoryRouter>
    );

    // Sidebar hides Huluga Committed Shares and uses Coop-native labels
    expect(screen.queryByText('Committed Shares')).toBeNull();
    expect(screen.getByText('Capital & Savings')).toBeDefined();
    expect(screen.getByText('Coop Overview')).toBeDefined();
    expect(screen.getByText('Loans & SOA')).toBeDefined();
    expect(screen.getByText('Payroll & Maturities')).toBeDefined();

    // FundsPage renders Coop summary strip + NECCO reconciliation sheet (not Huluga committed card)
    expect(screen.getByTestId('coop-capital-savings-card')).toBeDefined();
    expect(screen.queryByTestId('committed-capital-accounting-card')).toBeNull();
    expect(screen.getByTestId('coop-reconciliation-sheet')).toBeDefined();
    expect(screen.getByTestId('coop-row-m-aldy').textContent).toContain('63,161.28');

    // Open Coop Transaction modal and post a Subs Capital entry with centavos
    fireEvent.click(screen.getByTestId('coop-add-share-btn'));
    fireEvent.click(screen.getByTestId('coop-cat-coop_subs_capital'));
    fireEvent.change(screen.getByTestId('coop-tx-member-select'), {
      target: { value: 'm-nancy' },
    });
    fireEvent.change(screen.getByTestId('coop-tx-amount-input'), {
      target: { value: '232.50' },
    });
    fireEvent.click(screen.getByTestId('coop-tx-submit-btn'));

    await waitFor(() => {
      expect(mockAddFundEntry).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'contribution',
          direction: 'inflow',
          amount: 232.5,
          category: 'coop_subs_capital',
          memberId: 'm-nancy',
          memberName: 'Nancy J. Canoy',
        })
      );
    });
  });

  it('allows setting a group to Cooperative (Coop) type in MyGroupsPage', async () => {
    const mockUpdateSettings = vi.fn().mockResolvedValue(undefined);
    const mockRefreshData = vi.fn().mockResolvedValue(undefined);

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
      loans: [],
      applications: [],
      members: [],
      settings: {
        organizationName: 'NECCO',
        groupType: 'huluga',
        currencySymbol: '₱',
        defaultMonthlyInterestRate: 10,
        shareValue: 2000,
        activeGroupId: 'group-1',
        groups: [
          {
            id: 'group-1',
            name: 'NECCO',
            groupType: 'huluga',
            shareValue: 2000,
            defaultMonthlyInterestRate: 10,
            currencySymbol: '₱',
            ownerAuthUserId: 'tr-1',
          },
        ],
      },
      dataSource: 'local',
      isLoading: false,
      error: null,
      updateSettings: mockUpdateSettings,
      refreshData: mockRefreshData,
      enrollMember: vi.fn(),
    };

    render(
      <MemoryRouter initialEntries={['/my-groups']}>
        <ToastProvider>
          <AuthContext.Provider value={authValue}>
            <DataContext.Provider value={dataValue}>
              <MyGroupsPage />
            </DataContext.Provider>
          </AuthContext.Provider>
        </ToastProvider>
      </MemoryRouter>
    );

    const typeSelect = screen.getByTestId('group-type-select-group-1') as HTMLSelectElement;
    expect(typeSelect.value).toBe('huluga');

    fireEvent.change(typeSelect, { target: { value: 'coop' } });
    expect(screen.getByTestId('group-type-badge-group-1').textContent).toContain('Cooperative');

    fireEvent.click(screen.getByTestId('save-group-btn-group-1'));

    await waitFor(() => {
      expect(mockUpdateSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          groups: expect.arrayContaining([
            expect.objectContaining({ id: 'group-1', groupType: 'coop' }),
          ]),
        })
      );
    });
  });
});
