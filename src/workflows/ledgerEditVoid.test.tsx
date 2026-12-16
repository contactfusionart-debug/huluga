// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, renderHook, screen, fireEvent, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { FundsPage } from '../pages/FundsPage';
import { AuthProvider } from '../context/AuthContext';
import { DataProvider, useData } from '../context/DataContext';
import { ToastProvider } from '../context/ToastContext';
import { LocalStorageAdapter } from '../services/localStorageAdapter';
import type { UserProfile } from '../types';

const treasurer: UserProfile = {
  id: 'user-1',
  username: 'maria',
  fullName: 'Maria Santos (Treasurer)',
  role: 'treasurer',
  joinedDate: '2026-01-01',
  status: 'active',
};

const member: UserProfile = {
  id: 'user-2',
  username: 'juan',
  fullName: 'Juan Dela Cruz',
  role: 'member',
  joinedDate: '2026-01-05',
  status: 'active',
};

describe('Ledger edit and void safeguards', () => {
  let adapter: LocalStorageAdapter;

  beforeEach(() => {
    window.localStorage.clear();
    document.body.style.overflow = '';
    adapter = new LocalStorageAdapter(window.localStorage);
  });

  afterEach(() => {
    window.localStorage.clear();
    document.body.style.overflow = '';
  });

  const renderFundsPage = (user: UserProfile) =>
    render(
      <MemoryRouter initialEntries={['/funds']}>
        <AuthProvider initialUser={user}>
          <ToastProvider>
            <DataProvider initialAdapter={adapter}>
              <FundsPage />
            </DataProvider>
          </ToastProvider>
        </AuthProvider>
      </MemoryRouter>
    );

  it('lets the treasurer correct metadata without touching the amount', async () => {
    renderFundsPage(treasurer);

    await screen.findByTestId('fund-ledger-table');
    fireEvent.click(await screen.findByTestId('edit-entry-fund-1'));

    expect(await screen.findByText('Edit ledger entry')).toBeDefined();
    // The money is shown but locked.
    expect(screen.getByText(/Locked money fields/i)).toBeDefined();

    fireEvent.change(screen.getByLabelText(/^Description/i), {
      target: { value: 'Initial capital share contribution (corrected)' },
    });
    fireEvent.change(screen.getByLabelText(/Why is this being corrected/i), {
      target: { value: 'Receipt wording was wrong' },
    });
    fireEvent.click(screen.getByTestId('submit-edit-entry'));

    await waitFor(async () => {
      const entry = (await adapter.getFundEntries()).find((row) => row.id === 'fund-1');
      expect(entry?.description).toBe('Initial capital share contribution (corrected)');
      expect(entry?.amount).toBe(40000);
      expect(entry?.editedBy).toBe('Maria Santos (Treasurer)');
      expect(entry?.editReason).toBe('Receipt wording was wrong');
      expect(entry?.voided).toBeFalsy();
    });

    // The correction is visible beside the row, with who and why.
    expect(await screen.findByText(/Edited by Maria Santos \(Treasurer\)/)).toBeDefined();
    // The amount is unchanged in the ledger.
    expect(screen.getAllByText(/40,000\.00/).length).toBeGreaterThan(0);
  });

  it('requires a reason and the typed word before voiding, then keeps the row for audit', async () => {
    renderFundsPage(treasurer);

    await screen.findByTestId('fund-ledger-table');
    fireEvent.click(await screen.findByTestId('void-entry-fund-1'));

    const submit = screen.getByTestId('submit-void-entry') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/Reason for voiding/i), {
      target: { value: 'Duplicate entry recorded twice' },
    });
    // A good reason alone is not enough.
    expect(submit.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/to confirm/i), {
      target: { value: 'void' },
    });
    expect(submit.disabled).toBe(false);

    fireEvent.click(submit);

    await waitFor(async () => {
      const entry = (await adapter.getFundEntries()).find((row) => row.id === 'fund-1');
      expect(entry?.voided).toBe(true);
      expect(entry?.voidReason).toBe('Duplicate entry recorded twice');
      expect(entry?.voidedBy).toBe('Maria Santos (Treasurer)');
      expect(entry?.voidedAt).toBeTruthy();
      // Nothing is erased.
      expect(entry?.amount).toBe(40000);
    });

    // Active ledger no longer shows it...
    await waitFor(() => {
      expect(screen.queryByTestId('ledger-row-fund-1')).toBeNull();
    });

    // ...until the auditor asks to see voided rows.
    fireEvent.click(screen.getByTestId('toggle-voided-entries'));
    expect(await screen.findByTestId('ledger-row-fund-1')).toBeDefined();
    expect(screen.getByText(/Voided by Maria Santos \(Treasurer\)/)).toBeDefined();
    expect(screen.getByText(/Duplicate entry recorded twice/)).toBeDefined();
    expect(screen.getByText(/excluded from every balance/i)).toBeDefined();
    expect(screen.queryByTestId('void-entry-fund-1')).toBeNull();
  });

  it('blocks voiding a loan row that would desync the loan record', async () => {
    renderFundsPage(treasurer);

    await screen.findByTestId('fund-ledger-table');
    fireEvent.click(await screen.findByTestId('void-entry-fund-5'));

    expect(await screen.findByTestId('void-block-reason')).toBeDefined();
    expect(screen.getByText(/reverse the loan from the Loans workspace/i)).toBeDefined();
    expect(screen.queryByTestId('submit-void-entry')).toBeNull();
  });

  it('does not show edit or void controls to members', async () => {
    renderFundsPage(member);

    await screen.findByTestId('fund-ledger-table');
    expect(screen.queryByTestId('edit-entry-fund-1')).toBeNull();
    expect(screen.queryByTestId('void-entry-fund-1')).toBeNull();
    // Members still read the ledger.
    expect(screen.getAllByText('Initial capital share contribution').length).toBeGreaterThan(0);
  });

  it('refuses a void called outside the treasurer role even if the UI were bypassed', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <AuthProvider initialUser={member}>
        <ToastProvider>
          <DataProvider initialAdapter={adapter}>{children}</DataProvider>
        </ToastProvider>
      </AuthProvider>
    );

    const { result } = renderHook(() => useData(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await expect(
      result.current.voidFundEntry('fund-1', 'Duplicate entry recorded twice')
    ).rejects.toThrow(/Only the treasurer/i);

    const entry = (await adapter.getFundEntries()).find((row) => row.id === 'fund-1');
    expect(entry?.voided).toBeFalsy();
  });

  it('enforces the loan-record block in the data layer, not only in the modal', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <AuthProvider initialUser={treasurer}>
        <ToastProvider>
          <DataProvider initialAdapter={adapter}>{children}</DataProvider>
        </ToastProvider>
      </AuthProvider>
    );

    const { result } = renderHook(() => useData(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await expect(
      result.current.voidFundEntry('fund-5', 'Duplicate disbursement posted')
    ).rejects.toThrow(/loan disbursement/i);

    const entry = (await adapter.getFundEntries()).find((row) => row.id === 'fund-5');
    expect(entry?.voided).toBeFalsy();
  });

  it('rejects weak reasons at the adapter boundary and never edits money', async () => {
    const original = (await adapter.getFundEntries()).find((row) => row.id === 'fund-1')!;

    await expect(
      adapter.voidFundEntry('fund-1', { reason: 'oops', voidedBy: 'Maria Santos (Treasurer)' })
    ).rejects.toThrow(/at least/i);
    await expect(
      adapter.updateFundEntry('fund-1', {
        description: 'Changed',
        date: original.date,
        editReason: 'no',
        editedBy: 'Maria Santos (Treasurer)',
      })
    ).rejects.toThrow(/at least/i);

    const untouched = (await adapter.getFundEntries()).find((row) => row.id === 'fund-1')!;
    expect(untouched.description).toBe(original.description);
    expect(untouched.amount).toBe(original.amount);
    expect(untouched.voided).toBeFalsy();
  });

  it('freezes a voided row: no further edits or second void', async () => {
    await adapter.voidFundEntry('fund-1', {
      reason: 'Duplicate entry recorded twice',
      voidedBy: 'Maria Santos (Treasurer)',
    });

    await expect(
      adapter.updateFundEntry('fund-1', {
        description: 'Try to rewrite history',
        date: '2026-01-01',
        editReason: 'Should not work',
        editedBy: 'Maria Santos (Treasurer)',
      })
    ).rejects.toThrow(/voided/i);

    await expect(
      adapter.voidFundEntry('fund-1', {
        reason: 'Voiding it a second time',
        voidedBy: 'Maria Santos (Treasurer)',
      })
    ).rejects.toThrow(/already voided/i);

    const entry = (await adapter.getFundEntries()).find((row) => row.id === 'fund-1')!;
    expect(entry.description).toBe('Initial capital share contribution');
    expect(entry.voidReason).toBe('Duplicate entry recorded twice');
  });
});
