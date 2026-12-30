// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LoansPage } from './LoansPage';
import { AuthProvider } from '../context/AuthContext';
import { DataProvider } from '../context/DataContext';
import { ToastProvider } from '../context/ToastContext';
import { LocalStorageAdapter } from '../services/localStorageAdapter';
import type { UserProfile } from '../types';

describe('Loan Management & Repayment Ledger Feature', () => {
  let adapter: LocalStorageAdapter;

  const mockTreasurer: UserProfile = {
    id: 'user-1',
    username: 'maria',
    fullName: 'Maria Santos (Treasurer)',
    role: 'treasurer',
    joinedDate: '2026-01-01',
    status: 'active',
  };

  const mockMemberJuan: UserProfile = {
    id: 'user-2',
    username: 'juan',
    fullName: 'Juan Dela Cruz',
    role: 'member',
    joinedDate: '2026-01-05',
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

  const renderLoansPage = (user: UserProfile = mockTreasurer) => {
    return render(
      <MemoryRouter initialEntries={['/loans']}>
        <AuthProvider initialUser={user}>
          <ToastProvider>
            <DataProvider initialAdapter={adapter}>
              <LoansPage />
            </DataProvider>
          </ToastProvider>
        </AuthProvider>
      </MemoryRouter>
    );
  };

  describe('Portfolio Overview & Interest Calculations', () => {
    it('renders page header, stat cards, and active loans for treasurer', async () => {
      renderLoansPage(mockTreasurer);

      expect(await screen.findByText('Loan Management & Repayment Ledger')).toBeDefined();
      expect(
        screen.getByText(/Manage member loan portfolios with automatic 5(\.0)?% monthly interest/i)
      ).toBeDefined();

      // Check Portfolio Stat Cards
      expect(await screen.findByTestId('stat-active-principal')).toBeDefined();
      expect(screen.getByTestId('stat-unpaid-interest')).toBeDefined();
      expect(screen.getByTestId('stat-total-collected')).toBeDefined();
      expect(screen.getByTestId('stat-completed-loans')).toBeDefined();

      // Seeded active loans: Juan Dela Cruz (loan-1) and Carlos Mendoza (loan-2)
      expect(await screen.findByTestId('loan-card-loan-1')).toBeDefined();
      expect(screen.getByTestId('loan-card-loan-2')).toBeDefined();

      // Verify Juan Dela Cruz loan card stats
      const juanCard = screen.getByTestId('loan-card-loan-1');
      expect(juanCard.textContent).toContain('Juan Dela Cruz');
      expect(juanCard.textContent).toContain('loan-1');
      expect(juanCard.textContent).toContain('Active Loan');
      expect(juanCard.textContent).toContain('5.0%/mo');
      expect(juanCard.textContent).toContain('₱1,000.00/mo'); // 5% of ₱20,000

      // Action buttons for treasurer
      expect(screen.getByTestId('record-payment-button-loan-1')).toBeDefined();
      expect(screen.getByTestId('view-ledger-button-loan-1')).toBeDefined();
    });

    it('toggles between Active Loans and Completed / Paid Loans tabs', async () => {
      renderLoansPage(mockTreasurer);

      // Wait for seeded active loans to hydrate before checking tab counters
      expect(await screen.findByTestId('loan-card-loan-1')).toBeDefined();
      expect(screen.getByTestId('tab-active-loans').textContent).toContain('2');
      expect(screen.getByTestId('tab-paid-loans').textContent).toContain('0');

      // Click Completed / Paid Loans tab
      fireEvent.click(screen.getByTestId('tab-paid-loans'));

      // Should show empty state for paid loans
      expect(await screen.findByText('No completed loans')).toBeDefined();
      expect(
        screen.getByText('Loans that have been fully paid off will appear here.')
      ).toBeDefined();

      // Click back to Active Loans
      fireEvent.click(screen.getByTestId('tab-active-loans'));
      expect(await screen.findByTestId('loan-card-loan-1')).toBeDefined();
    });

    it('filters loans by borrower name using the search input', async () => {
      renderLoansPage(mockTreasurer);

      expect(await screen.findByTestId('loan-card-loan-1')).toBeDefined();
      expect(screen.getByTestId('loan-card-loan-2')).toBeDefined();

      const searchInput = screen.getByTestId('search-loans-input');
      fireEvent.change(searchInput, { target: { value: 'Carlos' } });

      // Carlos is visible, Juan is filtered out
      expect(screen.getByText('Carlos Mendoza')).toBeDefined();
      expect(screen.queryByText('Juan Dela Cruz')).toBeNull();

      // Search non-existent borrower
      fireEvent.change(searchInput, { target: { value: 'Unknown Person' } });
      expect(await screen.findByText('No matching loans found')).toBeDefined();

      // Clear search
      fireEvent.change(searchInput, { target: { value: '' } });
      expect(screen.getByText('Juan Dela Cruz')).toBeDefined();
      expect(screen.getByText('Carlos Mendoza')).toBeDefined();
    });
  });

  describe('Treasurer Recording Payments (Double-Entry Fund Ledger)', () => {
    it('opens RecordPaymentModal with quick-pay buttons and preview allocation', async () => {
      renderLoansPage(mockTreasurer);

      const recordBtn = await screen.findByTestId('record-payment-button-loan-2');
      fireEvent.click(recordBtn);

      expect(await screen.findByTestId('record-payment-modal')).toBeDefined();
      expect(screen.getByText('Record Loan Repayment')).toBeDefined();

      // Quick-pay buttons exist
      expect(screen.getByTestId('quick-pay-monthly-interest')).toBeDefined();
      expect(screen.getByTestId('quick-pay-all-interest')).toBeDefined();
      expect(screen.getByTestId('quick-pay-payoff')).toBeDefined();

      // Click "Pay 1 Month Interest"
      fireEvent.click(screen.getByTestId('quick-pay-monthly-interest'));

      const amountInput = screen.getByTestId('payment-amount-input') as HTMLInputElement;
      expect(amountInput.value).toBe('500'); // 5% of ₱10,000 for Carlos Mendoza

      // Allocation preview should appear
      expect(await screen.findByTestId('payment-allocation-preview')).toBeDefined();
      expect(screen.getByText('Payment Allocation Preview')).toBeDefined();

      // Close modal
      fireEvent.click(screen.getByTestId('cancel-payment-button'));
      await waitFor(() => {
        expect(screen.queryByTestId('record-payment-modal')).toBeNull();
      });
    });

    it('records a partial interest payment and creates double-entry loan_repayment inflow entry', async () => {
      renderLoansPage(mockTreasurer);

      // Record ₱500 interest payment on Carlos Mendoza (loan-2 has ₱500 accrued unpaid interest)
      const recordBtn = await screen.findByTestId('record-payment-button-loan-2');
      fireEvent.click(recordBtn);

      await screen.findByTestId('record-payment-modal');

      // Click "Pay 1 Month Interest"
      fireEvent.click(screen.getByTestId('quick-pay-monthly-interest'));

      // Enter reference #
      const refInput = screen.getByTestId('reference-no-input');
      fireEvent.change(refInput, { target: { value: 'GCASH-9988' } });

      // Enter notes
      const notesInput = screen.getByTestId('notes-input');
      fireEvent.change(notesInput, { target: { value: 'November interest payment' } });

      // Submit payment
      fireEvent.click(screen.getByTestId('submit-payment-button'));

      await waitFor(() => {
        expect(screen.queryByTestId('record-payment-modal')).toBeNull();
      });

      // Verify payment was recorded in adapter
      const payments = await adapter.getPayments('loan-2');
      expect(payments.length).toBe(1);
      const latestPayment = payments[0];
      expect(latestPayment.amount).toBe(500);
      expect(latestPayment.interestPortion).toBe(500);
      expect(latestPayment.principalPortion).toBe(0);
      expect(latestPayment.referenceNo).toBe('GCASH-9988');

      // Verify double-entry fund repayment inflow entry created
      const fundEntries = await adapter.getFundEntries();
      const repaymentEntry = fundEntries.find((f) => f.referenceNo === 'GCASH-9988');
      expect(repaymentEntry).toBeDefined();
      expect(repaymentEntry?.type).toBe('loan_repayment');
      expect(repaymentEntry?.direction).toBe('inflow');
      expect(repaymentEntry?.amount).toBe(500);
      expect(repaymentEntry?.memberName).toBe('Carlos Mendoza');
    });

    it('records full principal payoff and transitions loan to "paid" status', async () => {
      renderLoansPage(mockTreasurer);

      // Record payoff on Juan Dela Cruz's loan (loan-1: ₱20,000 principal)
      const recordBtn = await screen.findByTestId('record-payment-button-loan-1');
      fireEvent.click(recordBtn);

      await screen.findByTestId('record-payment-modal');

      // Click "Payoff Everything"
      fireEvent.click(screen.getByTestId('quick-pay-payoff'));

      // Verify payoff badge in allocation preview
      expect(await screen.findByText('Will mark loan as FULLY PAID')).toBeDefined();

      // Enter reference
      fireEvent.change(screen.getByTestId('reference-no-input'), {
        target: { value: 'PAYOFF-001' },
      });

      // Submit payoff
      fireEvent.click(screen.getByTestId('submit-payment-button'));

      await waitFor(() => {
        expect(screen.queryByTestId('record-payment-modal')).toBeNull();
      });

      // Verify loan is marked as paid in adapter
      const loans = await adapter.getLoans();
      const juanLoan = loans.find((l) => l.id === 'loan-1');
      expect(juanLoan?.status).toBe('paid');
      expect(juanLoan?.principalPaid).toBe(20000);

      // In the UI, Juan should no longer be in Active Loans tab
      await waitFor(() => {
        expect(screen.getByTestId('tab-active-loans').textContent).toContain('1'); // Only Carlos left
        expect(screen.getByTestId('tab-paid-loans').textContent).toContain('1'); // Juan moved to Paid
      });

      // Switch to Completed / Paid Loans tab
      fireEvent.click(screen.getByTestId('tab-paid-loans'));

      // Juan's loan is now in the Paid tab with "Fully Paid" badge
      const paidCard = await screen.findByTestId('loan-card-loan-1');
      expect(paidCard.textContent).toContain('Juan Dela Cruz');
      expect(paidCard.textContent).toContain('Fully Paid');
      // No "Record Payment" button on paid loans
      expect(screen.queryByTestId('record-payment-button-loan-1')).toBeNull();
    });
  });

  describe('Unified Treasurer Portfolio View', () => {
    it('shows full portfolio without member-only scoping or Viewing as Member banner', async () => {
      renderLoansPage(mockMemberJuan);

      expect(await screen.findByTestId('loan-card-loan-1')).toBeDefined();
      expect(screen.getByTestId('loan-card-loan-2')).toBeDefined();
      expect(screen.queryByText(/Viewing as Member:/i)).toBeNull();
      expect(screen.getByTestId('record-payment-button-loan-1')).toBeDefined();
      expect(screen.getByTestId('view-ledger-button-loan-1')).toBeDefined();
    });
  });

  describe('LoanLedgerView Component', () => {
    it('opens payment ledger modal and renders payment history table with totals', async () => {
      renderLoansPage(mockTreasurer);

      const viewLedgerBtn = await screen.findByTestId('view-ledger-button-loan-1');
      fireEvent.click(viewLedgerBtn);

      expect(await screen.findByTestId('loan-ledger-modal')).toBeDefined();
      expect(screen.getByText('Loan Payment Ledger')).toBeDefined();

      // Seeded payment for loan-1: PAY-001, ₱2,000 amount
      expect(await screen.findByTestId('payment-row-payment-1')).toBeDefined();
      const row = screen.getByTestId('payment-row-payment-1');
      expect(row.textContent).toContain('PAY-001');
      expect(row.textContent).toContain('₱2,000.00');

      // Close modal
      fireEvent.click(screen.getByTestId('close-ledger-button'));
      await waitFor(() => {
        expect(screen.queryByTestId('loan-ledger-modal')).toBeNull();
      });
    });

    it('renders empty state in ledger when a loan has no payments', async () => {
      renderLoansPage(mockTreasurer);

      // loan-2 (Carlos) has no payments initially
      const viewLedgerBtn = await screen.findByTestId('view-ledger-button-loan-2');
      fireEvent.click(viewLedgerBtn);

      expect(await screen.findByTestId('loan-ledger-modal')).toBeDefined();
      expect(await screen.findByText('No payments recorded yet')).toBeDefined();
      expect(
        screen.getByText(/No repayments have been logged for this loan so far/i)
      ).toBeDefined();

      fireEvent.click(screen.getByTestId('close-ledger-button'));
    });
  });

  describe('Treasurer Creating / Registering Loans Directly', () => {
    it('allows a treasurer (including an external account-level treasurer) to register and disburse a loan from LoansPage', async () => {
      // Simulate a super-admin-promoted treasurer whose own profile is not in the group's members list
      const externalTreasurer: UserProfile = {
        id: 'external-treasurer-id',
        username: 'group_owner',
        fullName: 'Group Owner Treasurer',
        role: 'treasurer',
        joinedDate: '2026-01-01',
        status: 'active',
      };

      renderLoansPage(externalTreasurer);

      const newLoanBtn = await screen.findByTestId('new-loan-button');
      fireEvent.click(newLoanBtn);

      expect(await screen.findByRole('heading', { name: 'Register & Disburse Loan' })).toBeDefined();

      // Borrower select should default to an actual group member (not external-treasurer-id)
      const borrowerSelect = screen.getByTestId('borrower-select') as HTMLSelectElement;
      expect(borrowerSelect.value).not.toBe('external-treasurer-id');
      expect(borrowerSelect.value).toBe('user-1');

      // Pick Ana Reyes (user-3) and disburse ₱5,000 via Cash
      fireEvent.change(borrowerSelect, { target: { value: 'user-3' } });
      fireEvent.change(screen.getByTestId('loan-amount-input'), { target: { value: '5000' } });
      fireEvent.change(screen.getByTestId('loan-purpose-input'), {
        target: { value: 'Working capital for grocery stall' },
      });

      fireEvent.click(screen.getByTestId('submit-loan-application-button'));

      // Confirmation step appears before disbursing
      expect(await screen.findByTestId('loan-confirm-panel')).toBeDefined();
      fireEvent.click(screen.getByTestId('cancel-loan-confirm'));
      expect(await screen.findByTestId('loan-amount-input')).toBeDefined();

      // Proceed to confirm & disburse
      fireEvent.click(screen.getByTestId('submit-loan-application-button'));
      fireEvent.click(await screen.findByTestId('confirm-loan-submit'));

      // Success confirmation screen appears
      const successPanel = await screen.findByTestId('loan-success-panel');
      expect(successPanel.textContent).toContain('Loan Disbursed Successfully!');

      fireEvent.click(screen.getByTestId('close-loan-success'));
      await waitFor(() => {
        expect(screen.queryByTestId('loan-success-panel')).toBeNull();
      });

      const loans = await adapter.getLoans();
      const anaLoan = loans.find((l) => l.borrowerId === 'user-3');
      expect(anaLoan).toBeDefined();
      expect(anaLoan?.status).toBe('active');
      expect(anaLoan?.principalAmount).toBe(5000);

      const fundEntries = await adapter.getFundEntries();
      const disb = fundEntries.find(
        (e) => e.type === 'loan_disbursement' && e.memberId === 'user-3' && e.amount === 5000
      );
      expect(disb).toBeDefined();
    });

    it('allows treasurer to opt out of co-maker requirement and manually set a custom loan date', async () => {
      renderLoansPage(mockTreasurer);

      fireEvent.click(await screen.findByTestId('new-loan-button'));
      expect(await screen.findByRole('heading', { name: 'Register & Disburse Loan' })).toBeDefined();

      // Choose Ana Reyes (user-3) and enter ₱25,000 (>= ₱20,000 co-maker threshold)
      fireEvent.change(screen.getByTestId('borrower-select'), { target: { value: 'user-3' } });
      fireEvent.change(screen.getByTestId('loan-amount-input'), { target: { value: '25000' } });
      fireEvent.change(screen.getByTestId('loan-purpose-input'), {
        target: { value: 'Backdated store renovation loan' },
      });

      // Co-maker section appears with treasurer bypass checkbox
      expect(await screen.findByTestId('co-maker-section')).toBeDefined();
      expect(screen.getByTestId('co-maker-select')).toBeDefined();

      // Treasurer opts out of co-maker requirement
      fireEvent.click(screen.getByTestId('treasurer-waive-comaker-checkbox'));
      expect(screen.queryByTestId('co-maker-select')).toBeNull();

      // Manually set the loan date to a past date
      const dateInput = screen.getByTestId('loan-date-input');
      fireEvent.change(dateInput, { target: { value: '2026-11-15' } });

      // Submit & disburse immediately without a co-maker
      fireEvent.click(screen.getByTestId('submit-loan-application-button'));
      const confirmPanel = await screen.findByTestId('loan-confirm-panel');
      expect(confirmPanel.textContent).toContain('Waived by Treasurer');
      expect(confirmPanel.textContent).toContain('2026-11-15');

      fireEvent.click(screen.getByTestId('confirm-loan-submit'));
      const successPanel = await screen.findByTestId('loan-success-panel');
      expect(successPanel.textContent).toContain('Loan Disbursed Successfully!');
      expect(successPanel.textContent).toContain('Waived by Treasurer');

      fireEvent.click(screen.getByTestId('close-loan-success'));
      await waitFor(() => {
        expect(screen.queryByTestId('loan-success-panel')).toBeNull();
      });

      const loans = await adapter.getLoans();
      const anaLoan = loans.find((l) => l.borrowerId === 'user-3' && l.principalAmount === 25000);
      expect(anaLoan).toBeDefined();
      expect(anaLoan?.startDate).toBe('2026-11-15');
      expect(anaLoan?.coMakerId).toBeUndefined();

      const apps = await adapter.getLoanApplications();
      const anaApp = apps.find((a) => a.id === anaLoan?.applicationId);
      expect(anaApp?.appliedDate).toBe('2026-11-15');
      expect(anaApp?.coMakerRequired).toBe(false);

      const entries = await adapter.getFundEntries();
      const disb = entries.find(
        (e) => e.type === 'loan_disbursement' && e.memberId === 'user-3' && e.amount === 25000
      );
      expect(disb).toBeDefined();
      expect(disb?.date).toBe('2026-11-15');
    });

    it('allows treasurer to bypass the paid-up share capital requirement for a member with ₱0 paid shares', async () => {
      // Add a new member with 0 paid-up share capital (e.g. committed-only or unpaid member)
      await adapter.createProfile({
        id: 'user-no-paid-shares',
        username: 'unpaid_member',
        fullName: 'Ben Unpaid',
        role: 'member',
        joinedDate: '2026-12-01',
        status: 'active',
        committedShares: 2,
        committedCapital: 4000,
      });

      renderLoansPage(mockTreasurer);

      fireEvent.click(await screen.findByTestId('new-loan-button'));
      expect(await screen.findByRole('heading', { name: 'Register & Disburse Loan' })).toBeDefined();

      fireEvent.change(screen.getByTestId('borrower-select'), {
        target: { value: 'user-no-paid-shares' },
      });
      fireEvent.change(screen.getByTestId('loan-amount-input'), { target: { value: '5000' } });
      fireEvent.change(screen.getByTestId('loan-purpose-input'), {
        target: { value: 'Emergency medical loan without paid shares' },
      });

      // Without bypass, submitting is blocked
      fireEvent.click(screen.getByTestId('submit-loan-application-button'));
      expect(await screen.findByTestId('amount-error')).toBeDefined();
      expect(screen.getByTestId('amount-error').textContent).toContain('No paid-up share capital');

      // Enable treasurer bypass -> confirmation & disbursement succeed
      fireEvent.click(screen.getByTestId('treasurer-bypass-share-checkbox'));
      fireEvent.click(screen.getByTestId('submit-loan-application-button'));

      const confirmPanel = await screen.findByTestId('loan-confirm-panel');
      expect(confirmPanel.textContent).toContain('Bypassed by Treasurer');

      fireEvent.click(screen.getByTestId('confirm-loan-submit'));
      const successPanel = await screen.findByTestId('loan-success-panel');
      expect(successPanel.textContent).toContain('Loan Disbursed Successfully!');
      expect(successPanel.textContent).toContain('Bypassed by Treasurer');

      const loans = await adapter.getLoans();
      const benLoan = loans.find((l) => l.borrowerId === 'user-no-paid-shares');
      expect(benLoan).toBeDefined();
      expect(benLoan?.principalAmount).toBe(5000);
    });

    it('allows treasurer to register and disburse a loan for a new and returning Non-Member borrower with custom interest rate', async () => {
      renderLoansPage(mockTreasurer);

      fireEvent.click(await screen.findByTestId('new-loan-button'));
      expect(await screen.findByRole('heading', { name: 'Register & Disburse Loan' })).toBeDefined();

      // Switch to Non-Member borrower mode
      fireEvent.click(screen.getByTestId('borrower-type-non-member'));
      expect(await screen.findByTestId('non-member-borrower-section')).toBeDefined();

      // Share bypass checkbox is hidden because non-members automatically bypass paid-up share requirement
      expect(screen.queryByTestId('treasurer-bypass-share-checkbox')).toBeNull();

      // Fill new non-member details
      fireEvent.change(screen.getByTestId('non-member-name-input'), {
        target: { value: 'Roberto Villanueva' },
      });
      fireEvent.change(screen.getByTestId('non-member-phone-input'), {
        target: { value: '0917 555 0199' },
      });
      fireEvent.change(screen.getByTestId('non-member-address-input'), {
        target: { value: 'Brgy. Poblacion' },
      });

      // Set principal ₱10,000, custom monthly rate 12%, custom loan date
      fireEvent.change(screen.getByTestId('loan-amount-input'), { target: { value: '10000' } });
      fireEvent.change(screen.getByTestId('loan-interest-rate-input'), { target: { value: '12' } });
      fireEvent.change(screen.getByTestId('loan-date-input'), { target: { value: '2026-12-01' } });
      fireEvent.change(screen.getByTestId('loan-purpose-input'), {
        target: { value: 'External vendor working capital' },
      });

      // Confirm & disburse
      fireEvent.click(screen.getByTestId('submit-loan-application-button'));
      const confirmPanel = await screen.findByTestId('loan-confirm-panel');
      expect(confirmPanel.textContent).toContain('Roberto Villanueva');
      expect(confirmPanel.textContent).toContain('Non-Member');
      expect(confirmPanel.textContent).toContain('12.0%');

      fireEvent.click(screen.getByTestId('confirm-loan-submit'));
      const successPanel = await screen.findByTestId('loan-success-panel');
      expect(successPanel.textContent).toContain('Loan Disbursed Successfully!');
      expect(successPanel.textContent).toContain('Non-Member');

      fireEvent.click(screen.getByTestId('close-loan-success'));
      await waitFor(() => {
        expect(screen.queryByTestId('loan-success-panel')).toBeNull();
      });

      // Verify profile was created with isNonMember = true
      const profiles = await adapter.getProfiles();
      const roberto = profiles.find((p) => p.fullName === 'Roberto Villanueva');
      expect(roberto).toBeDefined();
      expect(roberto?.isNonMember).toBe(true);
      expect(roberto?.phoneNumber).toBe('0917 555 0199');
      expect(roberto?.address).toBe('Brgy. Poblacion');

      // Verify active loan was created with 12% interest rate and shows Non-Member badge on LoansPage
      const loans = await adapter.getLoans();
      const robertoLoan = loans.find((l) => l.borrowerId === roberto?.id);
      expect(robertoLoan).toBeDefined();
      expect(robertoLoan?.principalAmount).toBe(10000);
      expect(robertoLoan?.monthlyInterestRate).toBe(12);
      expect(robertoLoan?.startDate).toBe('2026-12-01');

      const badge = await screen.findByTestId(`non-member-loan-badge-${robertoLoan!.id}`);
      expect(badge.textContent).toContain('Non-Member');

      // Open modal again and verify Roberto appears as a returning Non-Member option
      fireEvent.click(screen.getByTestId('new-loan-button'));
      fireEvent.click(await screen.findByTestId('borrower-type-non-member'));
      const nonMemberSelect = (await screen.findByTestId('non-member-select')) as HTMLSelectElement;
      expect(nonMemberSelect.textContent).toContain('Roberto Villanueva');
    });
  });
});
