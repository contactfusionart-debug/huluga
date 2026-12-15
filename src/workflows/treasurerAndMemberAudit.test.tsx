// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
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
  });
});
