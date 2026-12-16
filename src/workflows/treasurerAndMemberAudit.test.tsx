// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../App';
import { AuthProvider } from '../context/AuthContext';
import { DataProvider } from '../context/DataContext';
import { ToastProvider } from '../context/ToastContext';
import { LocalStorageAdapter } from '../services/localStorageAdapter';
import { INITIAL_PROFILES } from '../services/mockData';
import { ApplicationReviewModal } from '../components/loans/ApplicationReviewModal';
import { AddFundModal } from '../components/funds/AddFundModal';
import type { LoanApplication } from '../types';

describe('End-to-End Treasurer & Member/Borrower Audit Suite', () => {
  const treasurer = INITIAL_PROFILES[0]; // Maria Santos (Treasurer)
  const memberJuan = INITIAL_PROFILES[1]; // Juan Dela Cruz (Member)

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    window.localStorage.clear();
  });

  it('Member/Borrower: views own dashboard, opens own loan payment ledger, and is blocked from treasurer routes', async () => {
    render(
      <App
        initialUser={memberJuan}
        useMemoryRouter
        initialEntries={['/shares']}
      />
    );

    // Redirected away from treasurer-only /shares back to Member Dashboard
    expect(await screen.findByTestId('member-dashboard')).toBeDefined();
    expect(screen.queryByTestId('treasurer-dashboard')).toBeNull();

    // Wait for Juan's active loan (loan-1) to hydrate and open payment ledger
    const viewLedgerBtn = await screen.findByTestId('member-view-ledger-loan-1');
    fireEvent.click(viewLedgerBtn);

    // LoanLedgerView opens showing Juan's recorded payment (PAY-001)
    expect(await screen.findByText('PAY-001')).toBeDefined();
  });

  it('Member/Borrower: dashboard exposes a financial transactions tab and data exports', async () => {
    const createObjectURL = vi
      .spyOn(URL, 'createObjectURL')
      .mockImplementation(() => 'blob:huluga-audit');
    const anchorClick = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    try {
      render(<App initialUser={memberJuan} useMemoryRouter initialEntries={['/']} />);

      expect(await screen.findByTestId('member-transactions-section')).toBeDefined();
      expect(screen.getByText('Financial Transactions')).toBeDefined();
      // The section renders before the ledger loads, so wait for the rows.
      expect(await screen.findByTestId('member-transactions-list')).toBeDefined();
      expect(
        screen.getAllByTestId(/^member-transaction-fund-/).length
      ).toBeGreaterThan(0);

      // Filtering switches the visible transaction set without breaking the tab.
      fireEvent.click(screen.getByTestId('member-tx-filter-contributions'));
      await waitFor(() => {
        expect(screen.getByTestId('member-transactions-list')).toBeDefined();
      });

      fireEvent.click(screen.getByTestId('member-export-transactions-csv'));
      fireEvent.click(screen.getByTestId('member-export-data-btn'));

      expect(createObjectURL).toHaveBeenCalledTimes(2);
    } finally {
      createObjectURL.mockRestore();
      anchorClick.mockRestore();
    }
  });

  it('Treasurer: ApplicationReviewModal displays dynamic monthly interest rate (e.g., 10.0%) instead of hardcoded 5%', async () => {
    const adapter = new LocalStorageAdapter();
    await adapter.resetToMockData();

    const customRateApp: LoanApplication = {
      id: 'app-10pct-audit',
      borrowerId: 'user-3',
      borrowerName: 'Ana Reyes',
      requestedAmount: 10000,
      purpose: 'Equipment upgrade',
      monthlyInterestRate: 10.0,
      status: 'pending',
      appliedDate: '2026-12-01',
    };

    render(
      <MemoryRouter>
        <ToastProvider>
          <AuthProvider initialUser={treasurer}>
            <DataProvider initialAdapter={adapter} initialSource="local">
              <ApplicationReviewModal
                application={customRateApp}
                isOpen={true}
                onClose={() => {}}
              />
            </DataProvider>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText(/Monthly Fixed Interest \(10\.0%\)/i)).toBeDefined();
    expect(screen.getByText(/₱1,000\.00/)).toBeDefined();
  });

  it('Treasurer: AddFundModal rejects payment amounts exceeding total loan payoff', async () => {
    const adapter = new LocalStorageAdapter();
    await adapter.resetToMockData();

    render(
      <MemoryRouter>
        <ToastProvider>
          <AuthProvider initialUser={treasurer}>
            <DataProvider initialAdapter={adapter} initialSource="local">
              <AddFundModal isOpen={true} onClose={() => {}} defaultType="partial" />
            </DataProvider>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>
    );

    await screen.findByTestId('fund-loan-select');
    const amountInput = screen.getByLabelText(/Amount \(₱\)/i);
    fireEvent.change(amountInput, { target: { value: '999999' } });
    fireEvent.submit(screen.getByTestId('add-fund-form'));

    await waitFor(() => {
      expect(screen.getByText(/Amount cannot exceed total payoff/i)).toBeDefined();
    });
  });

  it('Treasurer: DashboardPage renders clean peso symbol (₱) without mojibake', async () => {
    render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/']} />);

    expect(await screen.findByTestId('treasurer-dashboard')).toBeDefined();
    const fundPoolStat = await screen.findByTestId('stat-fund-pool');
    expect(fundPoolStat.textContent).toContain('₱');
    expect(fundPoolStat.textContent).not.toContain('â‚±');

    // Seeded books must satisfy every reconciliation invariant.
    const booksBanner = await screen.findByTestId('books-health-banner');
    expect(booksBanner.textContent).toContain('Books reconcile');
  });

  it('Member/Borrower & Treasurer: member submits Dec 15–31 share request, treasurer is notified and approves after payment verification', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-20T10:00:00+08:00'));

    // 1. Member submits a share request for 3 shares
    const { unmount } = render(
      <App initialUser={memberJuan} useMemoryRouter initialEntries={['/']} />
    );

    expect(await screen.findByTestId('member-dashboard')).toBeDefined();
    const rateEl = await screen.findByTestId('member-per-share-value');
    expect(rateEl.textContent).toContain('₱2,000.00 / share');

    // Initial verified paid share capital for Juan in mockData is ₱40,000.00 (20 shares)
    const capitalCard = await screen.findByTestId('member-stat-share-capital');
    await waitFor(() => {
      expect(capitalCard.textContent).toContain('₱40,000.00');
    });

    // Mobile bottom navigation and GoTyme-style balance privacy toggle work seamlessly
    expect(screen.getByTestId('mobile-bottom-nav')).toBeDefined();
    expect(screen.getByTestId('member-mobile-section-tabs')).toBeDefined();

    fireEvent.click(screen.getByTestId('toggle-balance-privacy'));
    expect(screen.getByTestId('member-stat-share-capital').textContent).toContain('₱ ••••••');
    fireEvent.click(screen.getByTestId('toggle-balance-privacy'));
    expect(screen.getByTestId('member-stat-share-capital').textContent).toContain('₱40,000.00');

    // Tap 'Add Shares' quick action to open the focused Add Shares sheet
    fireEvent.click(screen.getByTestId('member-open-add-shares-btn'));

    // Tap '+' twice from default 1 -> 3 shares -> +₱6,000.00, projected total ₱46,000.00
    fireEvent.click(await screen.findByTestId('member-shares-increment'));
    fireEvent.click(screen.getByTestId('member-shares-increment'));
    fireEvent.change(screen.getByTestId('member-shares-note-input'), {
      target: { value: 'GCASH-8899' },
    });

    expect(screen.getByTestId('member-shares-calculated-amount').textContent).toContain('+₱6,000.00');
    expect(screen.getByTestId('member-shares-projected-total').textContent).toContain('₱46,000.00');

    fireEvent.submit(screen.getByTestId('member-add-shares-form'));

    // Verified share capital MUST remain ₱40,000.00 until treasurer verifies & approves!
    expect(await screen.findByTestId('member-pending-shares-summary')).toBeDefined();
    expect(screen.getByTestId('member-pending-shares-summary').textContent).toContain(
      '+3 shares pending verification'
    );
    expect(screen.getByTestId('member-stat-share-capital').textContent).toContain('₱40,000.00');
    expect(screen.getByTestId('member-share-requests-list').textContent).toContain(
      'Pending Verification'
    );

    unmount();

    // 2. Treasurer opens dashboard, sees notification badge & verification panel, and approves
    const treasurerView = render(
      <App initialUser={treasurer} useMemoryRouter initialEntries={['/']} />
    );

    expect(await screen.findByTestId('treasurer-dashboard')).toBeDefined();
    expect(await screen.findByTestId('sidebar-pending-shares-badge')).toBeDefined();
    expect(screen.getByTestId('sidebar-pending-shares-badge').textContent).toBe('1');

    const verificationPanel = await screen.findByTestId('pending-share-requests-panel');
    expect(verificationPanel.textContent).toContain('Juan Dela Cruz');
    expect(verificationPanel.textContent).toContain('₱6,000.00');
    expect(verificationPanel.textContent).toContain('GCASH-8899');

    const approveBtn = screen.getByRole('button', { name: /verify & approve/i });
    fireEvent.click(approveBtn);

    // Final confirmation modal appears; clicking Go Back prevents accidental approval
    expect(await screen.findByTestId('share-review-confirm-modal')).toBeDefined();
    fireEvent.click(screen.getByTestId('cancel-share-review-confirm-btn'));
    await waitFor(() => {
      expect(screen.queryByTestId('share-review-confirm-modal')).toBeNull();
    });
    expect(screen.getByTestId('pending-share-requests-panel')).toBeDefined();

    // Re-click Verify & Approve and confirm in the final confirmation dialog
    fireEvent.click(screen.getByRole('button', { name: /verify & approve/i }));
    expect(await screen.findByTestId('share-review-confirm-modal')).toBeDefined();
    fireEvent.click(screen.getByTestId('confirm-share-review-btn'));

    await waitFor(() => {
      expect(screen.queryByTestId('pending-share-requests-panel')).toBeNull();
    });

    treasurerView.unmount();

    // 3. Member checks dashboard again -> share capital is now approved & credited (₱46,000.00)
    render(<App initialUser={memberJuan} useMemoryRouter initialEntries={['/']} />);

    await waitFor(() => {
      expect(screen.getByTestId('member-stat-share-capital').textContent).toContain('₱46,000.00');
    });
    expect(screen.queryByTestId('member-pending-shares-summary')).toBeNull();
    expect(screen.getByTestId('member-share-requests-list').textContent).toContain('Approved');
  });

  it('Member/Borrower: locks self-service share addition outside Dec 15–31', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-06-10T10:00:00+08:00'));

    render(<App initialUser={memberJuan} useMemoryRouter initialEntries={['/']} />);

    expect(await screen.findByTestId('member-dashboard')).toBeDefined();
    expect(await screen.findByTestId('member-shares-window-closed')).toBeDefined();
    expect(screen.queryByTestId('member-add-shares-form')).toBeNull();
  });

  it('Production Go-Live Readiness: Treasurer & Member dashboards render cleanly with zero ledger/loan rows (no NaN)', async () => {
    window.localStorage.setItem('huluga_profiles', JSON.stringify([treasurer, memberJuan]));
    window.localStorage.setItem('huluga_funds', JSON.stringify([]));
    window.localStorage.setItem('huluga_loans', JSON.stringify([]));
    window.localStorage.setItem('huluga_applications', JSON.stringify([]));
    window.localStorage.setItem('huluga_payments', JSON.stringify([]));
    window.localStorage.setItem('huluga_share_requests', JSON.stringify([]));

    const tView = render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/']} />);
    const pool = await screen.findByTestId('stat-fund-pool');
    expect(pool.textContent).toContain('₱0.00');
    expect(pool.textContent).not.toContain('NaN');
    tView.unmount();

    render(<App initialUser={memberJuan} useMemoryRouter initialEntries={['/']} />);
    const cap = await screen.findByTestId('member-stat-share-capital');
    expect(cap.textContent).toContain('₱0.00');
    expect(cap.textContent).not.toContain('NaN');
  });

  it('Cooperative Notice Board: Treasurer posts a payment notice, member sees it, and treasurer removes it', async () => {
    const tView = render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/']} />);

    expect(await screen.findByTestId('announcements-board')).toBeDefined();
    fireEvent.click(screen.getByTestId('open-announcement-form-btn'));
    fireEvent.change(screen.getByTestId('announcement-title-input'), {
      target: { value: 'Official GCash Number' },
    });
    fireEvent.change(screen.getByTestId('announcement-message-input'), {
      target: { value: 'Send share deposits to 0917-555-0199 (Maria Santos).' },
    });
    fireEvent.submit(screen.getByTestId('announcement-form'));

    expect(await screen.findByText('Official GCash Number')).toBeDefined();
    tView.unmount();

    // Member logs in and immediately sees the treasurer's notice
    const mView = render(<App initialUser={memberJuan} useMemoryRouter initialEntries={['/']} />);
    expect(await screen.findByText('Official GCash Number')).toBeDefined();
    expect(
      screen.getByText(/Send share deposits to 0917-555-0199/i)
    ).toBeDefined();
    mView.unmount();

    // Treasurer deletes the notice
    render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/']} />);
    const deleteBtn = await screen.findByLabelText(/Delete announcement Official GCash Number/i);
    fireEvent.click(deleteBtn);

    await waitFor(() => {
      expect(screen.queryByText('Official GCash Number')).toBeNull();
    });
  });

  it('Member Statement of Account (SOA): Member opens SOA modal and copies formatted summary', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(<App initialUser={memberJuan} useMemoryRouter initialEntries={['/']} />);

    const openBtn = await screen.findByTestId('member-open-statement-btn');
    fireEvent.click(openBtn);

    const soaContent = await screen.findByTestId('member-statement-modal-content');
    expect(soaContent.textContent).toContain('Juan Dela Cruz');
    expect(soaContent.textContent).toContain('₱40,000.00');

    fireEvent.click(screen.getByTestId('copy-statement-btn'));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    const copiedText = writeText.mock.calls[0][0] as string;
    expect(copiedText).toContain('STATEMENT OF ACCOUNT');
    expect(copiedText).toContain('Juan Dela Cruz');
    expect(copiedText).toContain('₱40,000.00');
  });

  it('Treasurer Payment Alerts: One-tap Copy Reminder formats polite Messenger/SMS reminder', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/']} />);

    const copyBtn = await screen.findByTestId('copy-reminder-loan-1');
    fireEvent.click(copyBtn);

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    const reminder = writeText.mock.calls[0][0] as string;
    expect(reminder).toContain('Juan Dela Cruz');
    expect(reminder).toContain('Huluga Community Fund');
    expect(reminder).toContain('₱');
  });

  it('Member Committed Share Request: requires 10% advance interest upfront and credits committed shares + deposit inflow on treasurer approval', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-20T10:00:00+08:00'));

    // Configure treasurer's live settings: ₱5,000/share and 10% monthly rate
    const adapter = new LocalStorageAdapter();
    await adapter.resetToMockData();
    await adapter.updateSettings({ shareValue: 5000, defaultMonthlyInterestRate: 10.0 });

    // 1. Member chooses "Commit Shares (10%)" for 2 shares (₱10,000 committed -> ₱1,000 advance interest)
    const mView = render(<App initialUser={memberJuan} useMemoryRouter initialEntries={['/']} />);
    expect(await screen.findByTestId('member-dashboard')).toBeDefined();

    fireEvent.click(screen.getByTestId('member-open-add-shares-btn'));
    fireEvent.click(await screen.findByTestId('member-share-mode-committed'));
    fireEvent.click(screen.getByTestId('member-shares-increment')); // 1 -> 2 shares
    fireEvent.change(screen.getByTestId('member-shares-note-input'), {
      target: { value: 'GCASH-ADV-1000' },
    });

    expect(screen.getByTestId('member-shares-advance-interest').textContent).toContain('₱1,000.00');
    fireEvent.submit(screen.getByTestId('member-add-shares-form'));

    expect(await screen.findByTestId('member-share-requests-list')).toBeDefined();
    expect(screen.getByTestId('member-share-requests-list').textContent).toContain('Commit +2 shares');
    expect(screen.getByTestId('member-share-requests-list').textContent).toContain('₱1,000.00');
    mView.unmount();

    // 2. Treasurer verifies advance interest payment and approves
    const tView = render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/']} />);
    const panel = await screen.findByTestId('pending-share-requests-panel');
    expect(panel.textContent).toContain('Commit +2 shares');
    expect(panel.textContent).toContain('10% Adv. Interest');
    expect(panel.textContent).toContain('₱1,000.00');
    expect(panel.textContent).toContain('GCASH-ADV-1000');

    // A pending committed request stores advance interest (not capital) in `amount`;
    // reconciliation must not flag it as a shares × price mismatch.
    const books = await screen.findByTestId('books-health-banner');
    fireEvent.click(within(books).getByRole('button', { name: /review/i }));
    expect(books.textContent).not.toContain('shares × price');
    expect(books.textContent).not.toContain('share request');

    fireEvent.click(screen.getByRole('button', { name: /verify & approve/i }));
    expect(await screen.findByTestId('share-review-confirm-modal')).toBeDefined();
    fireEvent.click(screen.getByTestId('confirm-share-review-btn'));
    await waitFor(() => {
      expect(screen.queryByTestId('pending-share-requests-panel')).toBeNull();
    });
    tView.unmount();

    // 3. Verify committed shares updated on profile and advance interest recorded as deposit inflow
    const profiles = await adapter.getProfiles();
    const updatedJuan = profiles.find((p) => p.id === memberJuan.id);
    expect(updatedJuan?.committedShares).toBe(2);
    expect(updatedJuan?.committedCapital).toBe(10000);

    const entries = await adapter.getFundEntries();
    const advDeposit = entries.find(
      (e) => e.memberId === memberJuan.id && e.type === 'deposit' && e.referenceNo === 'GCASH-ADV-1000'
    );
    expect(advDeposit).toBeDefined();
    expect(advDeposit?.amount).toBe(1000);
    expect(advDeposit?.direction).toBe('inflow');
  });

  it('Committed Share Capital Accounting & Settlement: tracked separately from Cash On Hand until settled into Paid-Up Capital', async () => {
    const adapter = new LocalStorageAdapter();
    await adapter.resetToMockData();
    await adapter.updateSettings({ shareValue: 5000, defaultMonthlyInterestRate: 10.0 });

    // Seed clean zero-ledger state with Juan holding 2 unpaid committed shares (₱10,000)
    const juanWithCommitted = {
      ...memberJuan,
      committedShares: 2,
      committedCapital: 10000,
    };
    window.localStorage.setItem('huluga_profiles', JSON.stringify([treasurer, juanWithCommitted]));
    window.localStorage.setItem('huluga_funds', JSON.stringify([]));
    window.localStorage.setItem('huluga_loans', JSON.stringify([]));
    window.localStorage.setItem('huluga_applications', JSON.stringify([]));
    window.localStorage.setItem('huluga_payments', JSON.stringify([]));

    // 1. Treasurer Cockpit: Cash On Hand is ₱0.00 while Committed Share Capital shows ₱10,000.00 (Not On Hand)
    const dashView = render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/']} />);
    const pool = await screen.findByTestId('stat-fund-pool');
    expect(pool.textContent).toContain('₱0.00');
    const committedStat = await screen.findByTestId('stat-committed-capital');
    expect(committedStat.textContent).toContain('₱10,000.00');
    expect(committedStat.textContent).toContain('Not On Hand');
    dashView.unmount();

    // 2. Fund Management page also displays Committed Share Capital separately from Cash On Hand
    const fundsView = render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/shares']} />);
    const committedAccounting = await screen.findByTestId('committed-capital-accounting-card');
    expect(committedAccounting.textContent).toContain('Not Cash On Hand');
    expect(screen.getByTestId('committed-capital-total-value').textContent).toContain('₱10,000.00');
    fundsView.unmount();

    // 3. Treasurer settles Juan's 2 committed shares into Paid-Up Capital via Member Profile
    const membersView = render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/members']} />);
    fireEvent.click(await screen.findByTestId(`inspect-member-btn-${memberJuan.id}`));
    fireEvent.click(await screen.findByTestId('open-settle-committed-btn'));
    fireEvent.change(await screen.findByTestId('quick-capital-ref-input'), {
      target: { value: 'CASH-SETTLE-10K' },
    });
    expect(screen.getByTestId('quick-capital-cash-total').textContent).toContain('+₱10,000.00');
    fireEvent.submit(screen.getByTestId('quick-capital-form'));

    await waitFor(() => {
      expect(screen.queryByTestId('member-committed-shares-panel')).toBeNull();
    });
    membersView.unmount();

    // 4. Verify cash on hand is now ₱10,000.00 and Committed Share Capital is ₱0.00
    render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/']} />);
    await waitFor(() => {
      expect(screen.getByTestId('stat-fund-pool').textContent).toContain('₱10,000.00');
      expect(screen.getByTestId('stat-committed-capital').textContent).toContain('₱0.00');
    });
  });

  it('Pending Payment Committed Shares: member commits 4 shares with "Pay Interest Later", stays Pending Payment until advance interest is paid and activated', async () => {
    const adapter = new LocalStorageAdapter();
    await adapter.resetToMockData();
    await adapter.updateSettings({ shareValue: 5000, defaultMonthlyInterestRate: 10.0 });
    window.localStorage.setItem('huluga_profiles', JSON.stringify([treasurer, memberJuan]));
    window.localStorage.setItem('huluga_funds', JSON.stringify([]));
    window.localStorage.setItem('huluga_loans', JSON.stringify([]));
    window.localStorage.setItem('huluga_applications', JSON.stringify([]));
    window.localStorage.setItem('huluga_payments', JSON.stringify([]));
    window.localStorage.setItem('huluga_share_requests', JSON.stringify([]));

    // 1. Treasurer adds 4 committed shares for Juan in "Pay Interest Later (Pending)" mode
    render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/members']} />);
    fireEvent.click(await screen.findByTestId(`inspect-member-btn-${memberJuan.id}`));
    fireEvent.click(await screen.findByTestId('open-add-committed-shares-btn'));
    fireEvent.change(await screen.findByTestId('quick-capital-shares-input'), {
      target: { value: '4' },
    });
    fireEvent.submit(screen.getByTestId('quick-capital-form'));

    // Stays in Pending Payment status; NOT active committedShares and NOT cash on hand yet
    const pendingPanel = await screen.findByTestId('member-pending-committed-panel');
    expect(pendingPanel.textContent).toContain('Pending Payment');
    expect(pendingPanel.textContent).toContain('4 shares');
    expect(pendingPanel.textContent).toContain('₱20,000.00');
    expect(pendingPanel.textContent).toContain('₱2,000.00');

    const midProfiles = await adapter.getProfiles();
    expect(midProfiles.find((p) => p.id === memberJuan.id)?.committedShares || 0).toBe(0);
    expect((await adapter.getFundEntries()).length).toBe(0);

    // 2. Member pays the ₱2,000 advance interest later -> Treasurer clicks Mark Interest Paid & Activate
    const activateBtn = screen.getByRole('button', { name: /mark interest paid & activate/i });
    fireEvent.click(activateBtn);

    // Final confirmation appears; clicking Go Back leaves it pending
    expect(await screen.findByTestId('pending-committed-confirm-modal')).toBeDefined();
    fireEvent.click(screen.getByTestId('cancel-pending-committed-confirm-btn'));
    await waitFor(() => {
      expect(screen.queryByTestId('pending-committed-confirm-modal')).toBeNull();
    });
    expect(screen.getByTestId('member-pending-committed-panel')).toBeDefined();

    // Confirm activation
    fireEvent.click(screen.getByRole('button', { name: /mark interest paid & activate/i }));
    expect(await screen.findByTestId('pending-committed-confirm-modal')).toBeDefined();
    fireEvent.click(screen.getByTestId('confirm-pending-committed-btn'));

    await waitFor(() => {
      expect(screen.queryByTestId('member-pending-committed-panel')).toBeNull();
    });

    // Now active committed shares = 4 (₱20,000 unpaid capital) and ₱2,000 advance interest recorded in fund ledger
    const finalProfiles = await adapter.getProfiles();
    const updatedJuan = finalProfiles.find((p) => p.id === memberJuan.id);
    expect(updatedJuan?.committedShares).toBe(4);
    expect(updatedJuan?.committedCapital).toBe(20000);

    const entries = await adapter.getFundEntries();
    expect(entries).toHaveLength(1);
    expect(entries[0].type).toBe('deposit');
    expect(entries[0].amount).toBe(2000);
  });

  it('Treasurer Mobile Dashboard & Quick Capital: records on-the-spot cash capital, pending committed shares, and copies treasury report', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const adapter = new LocalStorageAdapter();
    await adapter.resetToMockData();
    await adapter.updateSettings({ shareValue: 5000, defaultMonthlyInterestRate: 10.0 });
    window.localStorage.setItem('huluga_profiles', JSON.stringify([treasurer, memberJuan]));
    window.localStorage.setItem('huluga_funds', JSON.stringify([]));
    window.localStorage.setItem('huluga_loans', JSON.stringify([]));
    window.localStorage.setItem('huluga_applications', JSON.stringify([]));
    window.localStorage.setItem('huluga_payments', JSON.stringify([]));
    window.localStorage.setItem('huluga_share_requests', JSON.stringify([]));

    render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/']} />);

    // Mobile section tabs and Quick Actions dock are visible
    expect(await screen.findByTestId('treasurer-quick-actions')).toBeDefined();
    expect(screen.getByTestId('treasurer-mobile-tabs')).toBeDefined();

    // 1. On-the-spot Cash Capital: 2 shares (₱10,000) for Juan
    fireEvent.click(screen.getByTestId('treasurer-quick-add-capital-btn'));
    fireEvent.change(await screen.findByTestId('quick-capital-member-select'), {
      target: { value: memberJuan.id },
    });
    fireEvent.click(screen.getByTestId('quick-capital-increment')); // 1 -> 2 shares
    expect(screen.getByTestId('quick-capital-cash-total').textContent).toContain('+₱10,000.00');
    fireEvent.submit(screen.getByTestId('quick-capital-form'));

    await waitFor(() => {
      expect(screen.getByTestId('stat-fund-pool').textContent).toContain('₱10,000.00');
    });

    // 2. Committed Shares (Pay Interest Later / Pending): 4 shares (₱20,000 committed, ₱2,000 pending interest)
    fireEvent.click(screen.getByTestId('treasurer-quick-add-capital-btn'));
    fireEvent.click(await screen.findByTestId('quick-capital-mode-committed'));
    fireEvent.change(screen.getByTestId('quick-capital-member-select'), {
      target: { value: memberJuan.id },
    });
    fireEvent.change(screen.getByTestId('quick-capital-shares-input'), {
      target: { value: '4' },
    });
    expect(screen.getByTestId('quick-capital-advance-interest').textContent).toContain('₱2,000.00');
    fireEvent.submit(screen.getByTestId('quick-capital-form'));

    // Cash on hand stays ₱10,000.00; committed KPI shows +4 shares pending
    await waitFor(() => {
      expect(screen.getByTestId('stat-committed-capital').textContent).toContain('+4 shares pending');
    });
    expect(screen.getByTestId('stat-fund-pool').textContent).toContain('₱10,000.00');

    // 3. One-tap Copy Treasury Report
    fireEvent.click(screen.getByTestId('treasurer-copy-report-btn'));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    const report = writeText.mock.calls[0][0] as string;
    expect(report).toContain('TREASURY SUMMARY REPORT');
    expect(report).toContain('Cash On Hand (Net Liquid Pool): ₱10,000.00');
    expect(report).toContain('Pending Committed Shares (Unpaid Interest): ₱20,000.00 (4 shares)');
  });
});
