// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DividendsPage } from './DividendsPage';
import { AuthProvider } from '../context/AuthContext';
import { DataProvider } from '../context/DataContext';
import { ToastProvider } from '../context/ToastContext';
import { ToastContainer } from '../components/common/ToastContainer';
import { LocalStorageAdapter } from '../services/localStorageAdapter';
import type { UserProfile } from '../types';

describe('DividendsPage - 1-Year Cycle Dividend & Fee Distribution', () => {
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
    // The sample data belongs to the 2026 cycle, which pays out on December 15, 2026.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 15, 9, 0, 0) });
    window.localStorage.clear();
    adapter = new LocalStorageAdapter(window.localStorage);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function renderDividendsPage(user: UserProfile = mockTreasurer) {
    return render(
      <MemoryRouter>
        <ToastProvider>
          <AuthProvider initialUser={user}>
            <DataProvider initialAdapter={adapter}>
              <DividendsPage />
              <ToastContainer />
            </DataProvider>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>
    );
  }

  it('renders gross interest revenue, treasurer handling fee, net distributable revenue, and shareholder breakdown', async () => {
    renderDividendsPage(mockTreasurer);

    // Seeded data: 2000 interestPaid on loan-1, 10% treasurer fee = 200, net = 1800, 80 shares total = 22.50/share
    expect(await screen.findByText('Year-End Dividend Distribution')).toBeDefined();
    expect(await screen.findByText('₱2,000.00')).toBeDefined(); // Gross Interest Revenue
    expect(screen.getByText('₱1,800.00')).toBeDefined(); // Net Distributable Revenue
    expect(screen.getByText('₱22.50')).toBeDefined(); // Dividend Per Share (1800 / 80)

    const table = screen.getByTestId('dividend-distribution-table');
    expect(table).toBeDefined();
  });

  it('allows treasurer to add and remove custom deductible fees and updates net dividend per share', async () => {
    renderDividendsPage(mockTreasurer);
    await screen.findByTestId('add-custom-fee-form');

    const nameInput = screen.getByLabelText(/Fee Name/i);
    const valueInput = screen.getByLabelText(/Amount \/ %/i);

    fireEvent.change(nameInput, { target: { value: 'Bank Transfer Fees' } });
    fireEvent.change(valueInput, { target: { value: '200' } });
    fireEvent.submit(screen.getByTestId('add-custom-fee-form'));

    // Net revenue becomes 2000 - 200 (treasurer) - 200 (bank) = 1600 -> 1600 / 80 = 20.00/share
    expect(await screen.findByText('Bank Transfer Fees')).toBeDefined();
    expect(await screen.findByText('₱1,600.00')).toBeDefined();
    expect(screen.getByText('₱20.00')).toBeDefined();

    // Remove the custom fee
    const removeBtn = screen.getByLabelText('Remove Bank Transfer Fees');
    fireEvent.click(removeBtn);

    await waitFor(() => {
      expect(screen.queryByText('Bank Transfer Fees')).toBeNull();
    });
    expect(screen.getByText('₱1,800.00')).toBeDefined();
  });

  it('hides fee editing controls for regular members while preserving read-only breakdown', async () => {
    renderDividendsPage(mockMemberJuan);

    await screen.findByTestId('dividend-distribution-table');
    expect(screen.queryByTestId('add-custom-fee-form')).toBeNull();
    expect(screen.queryByTestId('save-dividend-policy-btn')).toBeNull();
  });

  it('shows members only their own loan and payout', async () => {
    renderDividendsPage(mockMemberJuan);
    await screen.findByTestId('dividend-distribution-table');
    expect((await screen.findByTestId('dividend-net-user-2')).textContent).toContain('₱');
    expect(screen.getByTestId('dividend-net-user-1').textContent).toBe('Private');
    expect(screen.queryByTestId('pay-dividend-btn-user-2')).toBeNull();
  });

  it('records a payout once, and requires the unpaid loan to be deducted first', async () => {
    renderDividendsPage(mockTreasurer);
    await screen.findByText('₱22.50');

    // Juan still has a loan, so paying out waits for the deduction.
    const juanPay = screen.queryByTestId('pay-dividend-btn-user-2') as HTMLButtonElement | null;
    expect(juanPay === null || juanPay.disabled).toBe(true);

    fireEvent.click(screen.getByTestId('pay-dividend-btn-user-1'));
    fireEvent.click(await screen.findByTestId('confirm-dividend-payout-btn'));

    await waitFor(() => expect(screen.queryByTestId('pay-dividend-btn-user-1')).toBeNull());
    const payouts = (await adapter.getFundEntries()).filter((e) => e.referenceNo === 'DIV-PAY-2026');
    expect(payouts).toHaveLength(1);
    expect(payouts[0]).toMatchObject({
      type: 'adjustment',
      direction: 'outflow',
      memberId: 'user-1',
      category: 'dividend_payout',
    });
    // The dividend itself does not change once someone is paid.
    expect(screen.getByText('₱22.50')).toBeDefined();
  });

  it('does not offer payouts before December 15', async () => {
    vi.setSystemTime(new Date(2026, 11, 14, 9, 0, 0));
    renderDividendsPage(mockTreasurer);
    await screen.findByText('₱22.50');
    expect(screen.queryByTestId('pay-dividend-btn-user-1')).toBeNull();
  });

  it('keeps an unfinished payout open after December 15 and lets the treasurer switch cycles', async () => {
    vi.setSystemTime(new Date(2026, 11, 20, 9, 0, 0));
    renderDividendsPage(mockTreasurer);
    await screen.findByText('₱22.50');
    const select = screen.getByTestId('dividend-cycle-select') as HTMLSelectElement;
    expect(select.value).toBe('2026');
    fireEvent.change(select, { target: { value: '2027' } });
    await waitFor(() => expect(screen.queryByText('₱22.50')).toBeNull());
  });
});
