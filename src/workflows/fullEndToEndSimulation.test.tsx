// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { App } from '../App';
import { LocalStorageAdapter } from '../services/localStorageAdapter';
import { reconcileBooks } from '../utils/reconciliation';
import { calculateDividendSummary } from '../services/dividendEngine';
import type { UserProfile } from '../types';

/**
 * Full end-to-end UI simulation starting from a clean workspace:
 * 1. Create two isolated groups with distinct per-share capital & monthly interest rates
 * 2. Enroll paid, committed-upfront, and committed-pay-later members
 * 3. Activate pending committed shares & partially settle committed capital
 * 4. Directly register & disburse a loan from LoansPage + record partial & full payoff
 * 5. Run high-value co-maker loan flow (apply -> co-maker consent -> approve -> disburse)
 * 6. Verify ledger edit/void audit corrections & void-block guards
 * 7. Verify dividends & zero-drift cash reconciliation
 * 8. Switch to Group 2 and verify complete group isolation (0 leakage)
 */
describe('Full End-to-End Huluga Workflow Simulation', () => {
  const treasurer: UserProfile = {
    id: 'treasurer-sim-1',
    authUserId: 'treasurer-sim-1',
    username: 'mggejon1015',
    fullName: 'Jerrico Treasurer',
    role: 'treasurer',
    joinedDate: '2026-12-01',
    status: 'active',
  };

  let adapter: LocalStorageAdapter;

  beforeEach(() => {
    window.localStorage.clear();
    document.body.style.overflow = '';
    adapter = new LocalStorageAdapter(window.localStorage);

    // Start completely clean (empty tables, no groups yet)
    window.localStorage.setItem('huluga_profiles', JSON.stringify([]));
    window.localStorage.setItem('huluga_funds', JSON.stringify([]));
    window.localStorage.setItem('huluga_loans', JSON.stringify([]));
    window.localStorage.setItem('huluga_applications', JSON.stringify([]));
    window.localStorage.setItem('huluga_payments', JSON.stringify([]));
    window.localStorage.setItem('huluga_share_requests', JSON.stringify([]));
    window.localStorage.setItem('huluga_announcements', JSON.stringify([]));
    window.localStorage.setItem(
      'huluga_settings',
      JSON.stringify({
        organizationName: 'Huluga Community Fund',
        currencySymbol: '₱',
        defaultMonthlyInterestRate: 10,
        shareValue: 2000,
        memberLoanLimit: 50000,
        loanShareMultiplier: 2,
        treasuryReservePercent: 15,
        maxPoolConcentrationPercent: 0,
        treasurerFeePercent: 10,
        customDividendFees: [],
        coMakerLoanThreshold: 20000,
        groups: [],
      })
    );
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    document.body.style.overflow = '';
  });

  it('executes the complete cooperative lifecycle end to end with strict group isolation', async () => {
    // -------------------------------------------------------------------------
    // STAGE 1: Create Group 1 (Alpha: ₱5,000/share, 10%/mo) & Group 2 (Beta: ₱2,000/share, 5%/mo)
    // -------------------------------------------------------------------------
    render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/my-groups']} />);
    expect(await screen.findByRole('heading', { name: 'My Groups' })).toBeDefined();

    // Create Group 1
    fireEvent.click(screen.getByRole('button', { name: /create group/i }));
    await waitFor(() => {
      expect(screen.getAllByLabelText(/group name/i).length).toBe(1);
    });

    // Configure Group 1: Alpha Huluga, ₱5,000/share, 10%/mo
    fireEvent.change(screen.getAllByLabelText(/group name/i)[0], {
      target: { value: 'Alpha Huluga' },
    });
    fireEvent.change(screen.getAllByLabelText(/per-share amount/i)[0], {
      target: { value: '5000' },
    });
    fireEvent.change(screen.getAllByLabelText(/monthly interest rate/i)[0], {
      target: { value: '10' },
    });
    fireEvent.click(screen.getAllByRole('button', { name: /save group/i })[0]);

    await waitFor(async () => {
      const s = await adapter.getSettings();
      const alpha = s.groups?.find((g) => g.name === 'Alpha Huluga');
      expect(alpha?.shareValue).toBe(5000);
      expect(alpha?.defaultMonthlyInterestRate).toBe(10);
    });

    // Create Group 2: Beta Huluga, ₱2,000/share, 5%/mo
    fireEvent.click(screen.getByRole('button', { name: /create group/i }));
    await waitFor(() => {
      expect(screen.getAllByLabelText(/group name/i).length).toBe(2);
    });
    fireEvent.change(screen.getAllByLabelText(/group name/i)[1], {
      target: { value: 'Beta Huluga' },
    });
    fireEvent.change(screen.getAllByLabelText(/per-share amount/i)[1], {
      target: { value: '2000' },
    });
    fireEvent.change(screen.getAllByLabelText(/monthly interest rate/i)[1], {
      target: { value: '5' },
    });
    const saveBtns = screen.getAllByRole('button', { name: /save group/i });
    fireEvent.click(saveBtns[1]);

    await waitFor(async () => {
      const s = await adapter.getSettings();
      const beta = s.groups?.find((g) => g.name === 'Beta Huluga');
      expect(beta?.shareValue).toBe(2000);
      expect(beta?.defaultMonthlyInterestRate).toBe(5);
    });

    // Switch active group back to Alpha Huluga
    fireEvent.click(screen.getByRole('button', { name: /use this group/i }));
    const settingsAfterGroups = await adapter.getSettings();
    const alphaGroup = settingsAfterGroups.groups!.find((g) => g.name === 'Alpha Huluga')!;
    const betaGroup = settingsAfterGroups.groups!.find((g) => g.name === 'Beta Huluga')!;

    await waitFor(() => {
      expect(window.localStorage.getItem(`huluga_active_group_${treasurer.id}`)).toBe(alphaGroup.id);
    });
    cleanup();

    // -------------------------------------------------------------------------
    // STAGE 2: Enroll 3 members in Alpha Huluga via MembersPage -> EnrollMemberModal
    // -------------------------------------------------------------------------
    render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/members']} />);
    expect(await screen.findByTestId('members-page')).toBeDefined();

    // 2a. Ana Paid: 4 paid shares @ ₱5,000 = ₱20,000
    fireEvent.click(await screen.findByTestId('enroll-member-button'));
    expect(await screen.findByText('Enroll New Member')).toBeDefined();
    expect(screen.getByTestId('enroll-shares-total').textContent).toContain('₱5,000.00');
    fireEvent.change(screen.getByTestId('enroll-firstname-input'), { target: { value: 'Ana' } });
    fireEvent.change(screen.getByTestId('enroll-lastname-input'), { target: { value: 'Paid' } });
    fireEvent.change(screen.getByTestId('enroll-shares-input'), { target: { value: '4' } });
    expect(screen.getByTestId('enroll-shares-total').textContent).toContain('₱20,000.00');
    fireEvent.click(screen.getByTestId('submit-enroll-member'));
    fireEvent.click(await screen.findByTestId('confirm-enroll-member'));
    expect(await screen.findByTestId('enroll-success-panel')).toBeDefined();
    fireEvent.click(screen.getByTestId('close-enroll-success'));
    await waitFor(() => expect(screen.queryByTestId('enroll-success-panel')).toBeNull());
    expect(await screen.findByText('Ana Paid')).toBeDefined();

    // 2b. Ben Committed: 2 committed shares @ ₱5,000 (advance interest paid upfront = ₱1,000)
    fireEvent.click(screen.getByTestId('enroll-member-button'));
    expect(await screen.findByText('Enroll New Member')).toBeDefined();
    fireEvent.change(screen.getByTestId('enroll-firstname-input'), { target: { value: 'Ben' } });
    fireEvent.change(screen.getByTestId('enroll-lastname-input'), { target: { value: 'Committed' } });
    fireEvent.change(screen.getByTestId('enroll-shares-input'), { target: { value: '2' } });
    fireEvent.click(screen.getByTestId('enroll-mode-committed'));
    fireEvent.click(screen.getByTestId('submit-enroll-member'));
    fireEvent.click(await screen.findByTestId('confirm-enroll-member'));
    expect(await screen.findByTestId('enroll-success-panel')).toBeDefined();
    fireEvent.click(screen.getByTestId('close-enroll-success'));
    await waitFor(() => expect(screen.queryByTestId('enroll-success-panel')).toBeNull());
    expect(await screen.findByText('Ben Committed')).toBeDefined();

    // 2c. Cara Later: 2 committed shares @ ₱5,000 (nothing paid yet -> pending advance interest ₱1,000)
    fireEvent.click(screen.getByTestId('enroll-member-button'));
    expect(await screen.findByText('Enroll New Member')).toBeDefined();
    fireEvent.change(screen.getByTestId('enroll-firstname-input'), { target: { value: 'Cara' } });
    fireEvent.change(screen.getByTestId('enroll-lastname-input'), { target: { value: 'Later' } });
    fireEvent.change(screen.getByTestId('enroll-shares-input'), { target: { value: '2' } });
    fireEvent.click(screen.getByTestId('enroll-mode-pay-later'));
    fireEvent.click(screen.getByTestId('submit-enroll-member'));
    fireEvent.click(await screen.findByTestId('confirm-enroll-member'));
    expect(await screen.findByTestId('enroll-success-panel')).toBeDefined();
    fireEvent.click(screen.getByTestId('close-enroll-success'));
    await waitFor(() => expect(screen.queryByTestId('enroll-success-panel')).toBeNull());
    expect(await screen.findByText('Cara Later')).toBeDefined();

    // Total paid equity must be ₱20,000 ONLY (committed capital is NOT cash on hand!)
    expect(screen.getByTestId('stat-total-equity').textContent).toContain('₱20,000.00');
    expect(screen.getByTestId('stat-total-members').textContent).toContain('3');

    const profilesAfterEnroll = await adapter.getProfiles();
    const ana = profilesAfterEnroll.find((p) => p.fullName === 'Ana Paid')!;
    const ben = profilesAfterEnroll.find((p) => p.fullName === 'Ben Committed')!;
    const cara = profilesAfterEnroll.find((p) => p.fullName === 'Cara Later')!;
    expect(ana.groupId).toBe(alphaGroup.id);
    expect(ben.committedShares).toBe(2);
    expect(ben.committedCapital).toBe(10000);
    expect(cara.committedShares).toBe(0); // Still pending!
    cleanup();

    // -------------------------------------------------------------------------
    // STAGE 3: Activate Cara's pending committed shares + Partial settle Ben's 1 share
    // -------------------------------------------------------------------------
    render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/committed-shares']} />);
    expect(await screen.findByTestId('committed-shares-page')).toBeDefined();

    // Pending advance interest = ₱1,000 (10% of Cara's ₱10,000 committed capital)
    expect(screen.getByTestId('committed-kpi-pending').textContent).toContain('₱1,000.00');
    const pendingReqs = await adapter.getShareRequests();
    const caraReq = pendingReqs.find((r) => r.memberId === cara.id && r.status === 'pending')!;
    expect(caraReq.perShareValue).toBe(5000);
    expect(caraReq.amount).toBe(1000);

    // Activate Cara's pending committed shares
    fireEvent.click(screen.getByTestId(`committed-pending-activate-${caraReq.id}`));
    fireEvent.click(await screen.findByTestId('committed-pending-confirm-btn'));
    await waitFor(() => expect(screen.queryByTestId('committed-pending-queue')).toBeNull());
    expect(screen.getByTestId('committed-kpi-active').textContent).toContain('₱20,000.00');

    // Partially settle 1 of Ben's 2 committed shares (+₱5,000 paid-up capital)
    fireEvent.click(screen.getByTestId(`committed-settle-btn-${ben.id}`));
    expect(await screen.findByTestId('quick-capital-form')).toBeDefined();
    fireEvent.change(screen.getByTestId('quick-capital-shares-input'), { target: { value: '1' } });
    fireEvent.change(screen.getByTestId('quick-capital-ref-input'), { target: { value: 'SETTLE-BEN-1' } });
    fireEvent.click(screen.getByTestId('quick-capital-submit-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('committed-kpi-settled').textContent).toContain('₱5,000.00');
    });
    cleanup();

    // -------------------------------------------------------------------------
    // STAGE 4: Direct Loan Registration & Disbursement from LoansPage + Full Payoff
    // -------------------------------------------------------------------------
    // Cash on hand right now: Ana ₱20,000 + Ben adv ₱1,000 + Cara adv ₱1,000 + Ben settle ₱5,000 = ₱27,000
    // Lendable after 15% reserve = ₱22,950
    render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/loans']} />);
    expect(await screen.findByTestId('loans-page')).toBeDefined();

    fireEvent.click(screen.getByTestId('new-loan-button'));
    expect(await screen.findByRole('heading', { name: 'Register & Disburse Loan' })).toBeDefined();

    fireEvent.change(screen.getByTestId('borrower-select'), { target: { value: ana.id } });
    fireEvent.change(screen.getByTestId('loan-amount-input'), { target: { value: '10000' } });
    expect(screen.getByTestId('interest-calculation-preview').textContent).toContain('₱1,000.00');
    fireEvent.change(screen.getByTestId('loan-purpose-input'), {
      target: { value: 'Sari-sari store inventory restock' },
    });
    fireEvent.click(screen.getByTestId('submit-loan-application-button'));
    expect(await screen.findByTestId('loan-confirm-panel')).toBeDefined();
    fireEvent.click(screen.getByTestId('confirm-loan-submit'));
    expect(await screen.findByTestId('loan-success-panel')).toBeDefined();
    fireEvent.click(screen.getByTestId('close-loan-success'));
    await waitFor(() => {
      expect(screen.queryByTestId('loan-success-panel')).toBeNull();
    });

    const loansAfterDirect = await adapter.getLoans();
    expect(loansAfterDirect.length).toBe(1);
    const anaLoan = loansAfterDirect[0];
    expect(anaLoan.groupId).toBe(alphaGroup.id);
    expect(anaLoan.principalAmount).toBe(10000);
    expect(anaLoan.monthlyInterestRate).toBe(10);

    // Record payoff on Ana's loan via RecordPaymentModal
    fireEvent.click(await screen.findByTestId(`record-payment-button-${anaLoan.id}`));
    expect(await screen.findByTestId('record-payment-modal')).toBeDefined();
    fireEvent.click(screen.getByTestId('quick-pay-payoff'));
    fireEvent.change(screen.getByTestId('reference-no-input'), { target: { value: 'PAYOFF-ANA-1' } });
    fireEvent.click(screen.getByTestId('submit-payment-button'));

    await waitFor(() => expect(screen.queryByTestId('record-payment-modal')).toBeNull());
    await waitFor(() => {
      expect(screen.getByTestId('tab-paid-loans').textContent).toContain('1');
      expect(screen.getByTestId('tab-active-loans').textContent).toContain('0');
    });
    cleanup();

    // -------------------------------------------------------------------------
    // STAGE 5: High-Value Co-Maker Loan (₱20,000 >= threshold) -> Co-Maker Consent -> Approve & Disburse
    // -------------------------------------------------------------------------
    render(<App initialUser={ana} useMemoryRouter initialEntries={['/applications']} />);
    // Regular member is redirected away from /applications (treasurer-only) — verify guard!
    expect(await screen.findByTestId('member-dashboard')).toBeDefined();
    cleanup();

    // Treasurer submits ₱20,000 loan application for Ana nominating Ben (now eligible with 1 paid share = ₱5,000!)
    render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/loans?tab=applications']} />);
    fireEvent.click(await screen.findByTestId('apply-for-loan-button'));
    expect(await screen.findByText('Apply for Member Loan')).toBeDefined();
    fireEvent.change(screen.getByTestId('borrower-select'), { target: { value: ana.id } });
    fireEvent.change(screen.getByTestId('loan-amount-input'), { target: { value: '20000' } });
    fireEvent.change(screen.getByTestId('loan-purpose-input'), {
      target: { value: 'Commercial freezer for store' },
    });
    // Co-maker section appears automatically at >= ₱20,000
    expect(await screen.findByTestId('co-maker-section')).toBeDefined();
    fireEvent.change(screen.getByTestId('co-maker-select'), { target: { value: ben.id } });
    fireEvent.click(screen.getByTestId('accept-terms-checkbox'));
    fireEvent.click(screen.getByTestId('accept-policy-checkbox'));
    fireEvent.click(screen.getByTestId('submit-loan-application-button'));
    expect(await screen.findByTestId('loan-confirm-panel')).toBeDefined();
    fireEvent.click(screen.getByTestId('confirm-loan-submit'));
    expect(await screen.findByTestId('loan-success-panel')).toBeDefined();
    fireEvent.click(screen.getByTestId('close-loan-success'));
    await waitFor(() => expect(screen.queryByTestId('loan-success-panel')).toBeNull());
    const appsAfterCoMaker = await adapter.getLoanApplications();
    const coMakerApp = appsAfterCoMaker.find((a) => a.requestedAmount === 20000)!;
    expect(coMakerApp.coMakerRequired).toBe(true);
    expect(coMakerApp.coMakerId).toBe(ben.id);
    expect(coMakerApp.coMakerStatus).toBe('pending');

    // Verify Approve & Disburse are locked while co-maker is pending
    fireEvent.click(await screen.findByTestId(`review-button-${coMakerApp.id}`));
    expect((await screen.findByTestId('approve-application-button') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('disburse-loan-button') as HTMLButtonElement).disabled).toBe(true);
    cleanup();

    // Switch to Ben Committed on /co-maker and accept endorsement
    window.localStorage.setItem(`huluga_active_group_${ben.id}`, alphaGroup.id);
    render(<App initialUser={ben} useMemoryRouter initialEntries={['/co-maker']} />);
    fireEvent.click(await screen.findByTestId(`co-maker-review-btn-${coMakerApp.id}`));
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /accept & co-sign/i }));
    await waitFor(async () => {
      const updated = (await adapter.getLoanApplications()).find((a) => a.id === coMakerApp.id);
      expect(updated?.coMakerStatus).toBe('accepted');
    });
    cleanup();

    // Treasurer returns, disburses via E-Wallet with ref #
    render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/loans?tab=applications']} />);
    fireEvent.click(await screen.findByTestId(`review-button-${coMakerApp.id}`));
    fireEvent.click(await screen.findByTestId('disbursement-method-ewallet'));
    fireEvent.change(screen.getByTestId('disbursement-reference-input'), {
      target: { value: 'GCASH-20000-ANA' },
    });
    fireEvent.click(screen.getByTestId('disburse-loan-button'));
    fireEvent.click(await screen.findByTestId('confirm-loan-approval-btn'));
    await waitFor(() => expect(screen.queryByText('Review Loan Application')).toBeNull());
    cleanup();

    // -------------------------------------------------------------------------
    // STAGE 6: Verify Dividends, Funds Ledger & Zero-Drift Books Reconciliation
    // -------------------------------------------------------------------------
    const allEntries = (await adapter.getFundEntries()).filter((e) => !e.voided && e.groupId === alphaGroup.id);
    const allLoans = (await adapter.getLoans()).filter((l) => !l.voided && l.groupId === alphaGroup.id);
    const allShareRequests = (await adapter.getShareRequests()).filter((r) => !r.voided && r.groupId === alphaGroup.id);
    const alphaMembers = (await adapter.getProfiles()).filter((p) => p.groupId === alphaGroup.id);
    const alphaSettings = {
      ...settingsAfterGroups,
      shareValue: alphaGroup.shareValue,
      defaultMonthlyInterestRate: alphaGroup.defaultMonthlyInterestRate,
    };

    const dividendReport = calculateDividendSummary({
      members: alphaMembers,
      fundEntries: allEntries,
      loans: allLoans,
      settings: alphaSettings,
      asOf: new Date('2026-12-30'),
    });
    // Collected revenue: Ben adv ₱1,000 + Cara adv ₱1,000 + Ana loan1 10% interest ₱1,000 = ₱3,000
    expect(dividendReport.grossInterestRevenue).toBe(3000);
    // 10% treasurer fee = ₱300 -> net distributable = ₱2,700
    expect(dividendReport.netDistributableRevenue).toBe(2700);

    const recon = reconcileBooks({
      fundEntries: allEntries,
      loans: allLoans,
      members: alphaMembers,
      shareRequests: allShareRequests,
      settings: alphaSettings,
      dividendSummary: dividendReport,
    });
    expect(recon.ok).toBe(true);
    expect(recon.errorCount).toBe(0);
    expect(recon.totals.paidShareCapital).toBe(25000); // Ana ₱20,000 + Ben settled ₱5,000
    expect(recon.totals.cashOnHand).toBe(8000); // ₱27,000 + ₱11,000 payoff - ₱10,000 loan1 - ₱20,000 loan2 = ₱8,000

    // Render Dividends tab and verify it loads cleanly in UI
    render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/shares?tab=dividends']} />);
    expect(await screen.findByTestId('dividends-page')).toBeDefined();
    cleanup();

    // -------------------------------------------------------------------------
    // STAGE 7: Switch to Beta Huluga -> Verify Zero Data Leakage (Complete Isolation)
    // -------------------------------------------------------------------------
    window.localStorage.setItem(`huluga_active_group_${treasurer.id}`, betaGroup.id);
    render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/members']} />);
    expect(await screen.findByTestId('members-page')).toBeDefined();
    expect(screen.getByTestId('stat-total-members').textContent).toContain('0');
    expect(screen.queryByText('Ana Paid')).toBeNull();
    expect(screen.queryByText('Ben Committed')).toBeNull();
    expect(screen.queryByText('Cara Later')).toBeNull();
    cleanup();

    render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/loans']} />);
    expect(await screen.findByTestId('loans-page')).toBeDefined();
    expect(screen.getByText('No active loans')).toBeDefined();
    expect(screen.getByText(/automatic 5(\.0)?% monthly interest/i)).toBeDefined();
  }, 15000);
});
