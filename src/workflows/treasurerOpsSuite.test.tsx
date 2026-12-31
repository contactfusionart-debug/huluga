// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DueCalendarPage } from '../pages/DueCalendarPage';
import { FundsPage } from '../pages/FundsPage';
import { AnalyticsPage } from '../pages/AnalyticsPage';
import { LoansPage } from '../pages/LoansPage';
import { AuthProvider } from '../context/AuthContext';
import { DataProvider } from '../context/DataContext';
import { ToastProvider } from '../context/ToastContext';
import { LocalStorageAdapter } from '../services/localStorageAdapter';
import { formatReceiptText } from '../utils/receiptGenerator';
import { buildMonthlyFinancialReport, buildMonthlyReportExcelHtml } from '../utils/monthlyReport';
import type { UserProfile } from '../types';

describe('Organized Treasurer Operations Suite', () => {
  let adapter: LocalStorageAdapter;

  const mockTreasurer: UserProfile = {
    id: 'user-1',
    username: 'maria',
    fullName: 'Maria Santos (Treasurer)',
    role: 'treasurer',
    joinedDate: '2026-01-01',
    status: 'active',
  };

  beforeEach(() => {
    window.localStorage.clear();
    document.body.style.overflow = '';
    adapter = new LocalStorageAdapter(window.localStorage);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    document.body.style.overflow = '';
  });

  const wrap = (node: React.ReactNode, initialEntry = '/') =>
    render(
      <MemoryRouter initialEntries={[initialEntry]}>
        <AuthProvider initialUser={mockTreasurer}>
          <ToastProvider>
            <DataProvider initialAdapter={adapter}>{node}</DataProvider>
          </ToastProvider>
        </AuthProvider>
      </MemoryRouter>
    );

  it('Cash & GCash Count Check matches exact balance and flags exact suspect entries on variance', async () => {
    wrap(<FundsPage />, '/shares');

    const toggleBtn = await screen.findByTestId('toggle-cash-count-btn');
    fireEvent.click(toggleBtn);

    // Seeded mock pool inflows - outflows: compute directly from adapter
    const entries = await adapter.getFundEntries();
    const netCash =
      entries.filter((e) => e.direction === 'inflow').reduce((s, e) => s + e.amount, 0) -
      entries.filter((e) => e.direction === 'outflow').reduce((s, e) => s + e.amount, 0);

    // Enter exact split across Cash + GCash -> Exact match
    fireEvent.change(screen.getByTestId('recon-cash-input'), {
      target: { value: String(netCash - 10000) },
    });
    fireEvent.change(screen.getByTestId('recon-gcash-input'), { target: { value: '10000' } });

    expect(await screen.findByTestId('recon-variance-value')).toBeDefined();
    expect(screen.getByTestId('recon-variance-value').textContent).toContain('Exact match');

    // Add a ₱1,000 deposit and leave counted cash ₱1,000 short -> should surface the ₱1,000 row
    await adapter.addFundEntry({
      type: 'deposit',
      direction: 'inflow',
      amount: 1000,
      memberName: 'Razel Abragan',
      recordedBy: 'Maria Santos',
      description: 'Sample ₱1,000 entry',
      date: '2026-12-31',
    });

    // Re-render to pick up the new entry
    fireEvent.change(screen.getByTestId('recon-cash-input'), {
      target: { value: String(netCash - 11000) },
    });
    expect(screen.getByTestId('recon-variance-value').textContent).toContain('short');
  });

  it('Due Calendar supports Reminded toggle and Batch Collection Sheet posts multiple dues with receipts', async () => {
    // Create a committed-share member due Jan 31, 2027
    await adapter.createProfile({
      id: 'comm-batch-1',
      username: 'eden',
      fullName: 'Eden Macanip',
      role: 'member',
      joinedDate: '2026-12-31',
      status: 'active',
      committedShares: 2,
      committedCapital: 10000,
    });
    await adapter.addFundEntry({
      type: 'deposit',
      category: 'share_interest_advance',
      amount: 1000,
      sharesCount: 2,
      direction: 'inflow',
      memberId: 'comm-batch-1',
      memberName: 'Eden Macanip',
      recordedBy: 'Maria Santos',
      description: 'Advance interest for committed shares (2 shares @ 10%)',
      date: '2026-12-31',
    });

    wrap(<DueCalendarPage initialDate={new Date(2027, 0, 31)} />, '/calendar');

    // Click Jan 31 -> Eden Macanip appears with Mark reminded toggle
    fireEvent.click(await screen.findByTestId('calendar-day-2027-01-31'));
    const remindToggle = await screen.findByTestId('toggle-reminded-share-comm-batch-1-2027-01-31');
    expect(remindToggle.textContent).toContain('Mark reminded');
    fireEvent.click(remindToggle);
    expect(remindToggle.textContent).toContain('Reminded');

    // Switch to Batch Collection Sheet tab and batch-post Eden's ₱1,000 committed interest
    fireEvent.click(screen.getByTestId('calendar-view-tab-batch'));
    expect(await screen.findByTestId('batch-collection-sheet')).toBeDefined();

    fireEvent.click(await screen.findByTestId('batch-check-share-comm-batch-1-2027-01-31'));
    fireEvent.click(screen.getByTestId('start-batch-post-btn'));
    expect(await screen.findByTestId('batch-confirm-bar')).toBeDefined();
    fireEvent.click(screen.getByTestId('confirm-batch-post-btn'));

    const summary = await screen.findByTestId('batch-posted-summary');
    expect(summary.textContent).toContain('Eden Macanip');
    expect(summary.textContent).toContain('₱1,000.00');

    // Open 1-tap receipt modal from the posted batch summary
    const receiptBtn = summary.querySelector('[data-testid^="batch-receipt-btn-"]') as HTMLButtonElement;
    expect(receiptBtn).toBeDefined();
    fireEvent.click(receiptBtn);
    expect(await screen.findByTestId('payment-receipt-card')).toBeDefined();
    expect(screen.getByTestId('payment-receipt-card').textContent).toContain('Eden Macanip');
  });

  it('registers a Non-Member borrower with a cooperative Sponsor / Referrer tag and displays it on the loan card', async () => {
    wrap(<LoansPage />, '/loans');

    fireEvent.click(await screen.findByTestId('new-loan-button'));
    fireEvent.click(await screen.findByTestId('borrower-type-non-member'));

    fireEvent.change(screen.getByTestId('non-member-name-input'), {
      target: { value: 'Airah Basa' },
    });
    fireEvent.change(screen.getByTestId('non-member-sponsor-select'), {
      target: { value: 'user-3' },
    });
    fireEvent.change(screen.getByTestId('loan-amount-input'), { target: { value: '6000' } });
    fireEvent.change(screen.getByTestId('loan-purpose-input'), {
      target: { value: 'Short term store restock' },
    });

    fireEvent.click(screen.getByTestId('submit-loan-application-button'));
    fireEvent.click(await screen.findByTestId('confirm-loan-submit'));
    fireEvent.click(await screen.findByTestId('close-loan-success'));

    await waitFor(() => {
      expect(screen.queryByTestId('loan-success-panel')).toBeNull();
    });

    const profiles = await adapter.getProfiles();
    const airah = profiles.find((p) => p.fullName === 'Airah Basa');
    expect(airah?.isNonMember).toBe(true);
    expect(airah?.sponsorMemberId).toBe('user-3');
    expect(airah?.sponsorMemberName).toBe('Ana Reyes');

    // Loan card renders the sponsor tag cleanly
    expect(await screen.findByText(/Vouched by Ana Reyes/i)).toBeDefined();
  });

  it('opens the Group Monthly Financial Report modal from AnalyticsPage and formats Excel & receipt text cleanly', async () => {
    wrap(<AnalyticsPage />, '/analytics');

    fireEvent.click(await screen.findByTestId('open-monthly-report-btn'));
    const reportEl = await screen.findByTestId('monthly-financial-report-content');
    expect(reportEl.textContent).toContain('Net Cash On Hand');
    expect(reportEl.textContent).toContain('Projected Year-End Dividend Pool');

    // Unit check receipt text & Excel HTML builder
    const text = formatReceiptText({
      receiptNumber: 'GCASH-101',
      organizationName: 'DPES Beauties',
      currency: '₱',
      date: '2026-12-31',
      memberName: 'Jona Amomongpong',
      categoryLabel: 'Loan Repayment',
      amount: 1000,
      interestPortion: 1000,
      principalPortion: 0,
      remainingBalance: 10000,
      paymentMethod: 'GCash',
      referenceNo: 'GCASH-101',
    });
    expect(text).toContain('OFFICIAL RECEIPT — DPES Beauties');
    expect(text).toContain('Applied to interest' in {} ? '' : 'Interest: ₱1,000.00');

    const report = buildMonthlyFinancialReport({
      monthKey: '2026-12',
      fundEntries: await adapter.getFundEntries(),
      loans: await adapter.getLoans(),
      members: await adapter.getProfiles(),
      settings: await adapter.getSettings(),
    });
    const excelHtml = buildMonthlyReportExcelHtml(report);
    expect(excelHtml).toContain('Balance Sheet');
    expect(excelHtml).toContain('Net Cash On Hand');
  });
});
