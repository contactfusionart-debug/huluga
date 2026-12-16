// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FundsPage } from '../pages/FundsPage';
import { AuthProvider } from '../context/AuthContext';
import { DataProvider } from '../context/DataContext';
import { ToastProvider } from '../context/ToastContext';
import { LocalStorageAdapter } from '../services/localStorageAdapter';
import type { ShareRequest, UserProfile } from '../types';

const user = (role: UserProfile['role']): UserProfile => ({
  id: role === 'treasurer' ? 'user-1' : 'user-2',
  username: role,
  fullName: role === 'treasurer' ? 'Maria Santos' : 'Juan Dela Cruz',
  role,
  joinedDate: '2026-01-01',
  status: 'active',
});

describe('Share request corrections', () => {
  let adapter: LocalStorageAdapter;
  let request: ShareRequest;

  beforeEach(async () => {
    window.localStorage.clear();
    adapter = new LocalStorageAdapter(window.localStorage);
    const created = await adapter.createShareRequest({
      memberId: 'user-2',
      memberName: 'Juan Dela Cruz',
      sharesCount: 1,
      perShareValue: 2000,
      referenceNo: 'OLD-1',
    });
    request = await adapter.reviewShareRequest(created.id, 'approved', 'Maria Santos');
  });

  afterEach(() => {
    window.localStorage.clear();
    document.body.style.overflow = '';
  });

  const renderPage = (role: UserProfile['role']) =>
    render(
      <MemoryRouter initialEntries={['/funds']}>
        <AuthProvider initialUser={user(role)}>
          <ToastProvider>
            <DataProvider initialAdapter={adapter}>
              <FundsPage />
            </DataProvider>
          </ToastProvider>
        </AuthProvider>
      </MemoryRouter>
    );

  it('edits a reference with a reason', async () => {
    renderPage('treasurer');
    const row = await screen.findByTestId(`share-request-row-${request.id}`);
    fireEvent.click(within(row).getByRole('button', { name: /^Edit share request/ }));

    const form = within(await screen.findByTestId('edit-share-request-form'));
    fireEvent.change(form.getByLabelText(/Reference/), { target: { value: 'NEW-1' } });
    fireEvent.click(form.getByTestId('submit-edit-share-request'));
    expect(await form.findByText(/edit reason is required/i)).toBeDefined();

    fireEvent.change(form.getByLabelText(/Why is this/), { target: { value: 'Wrong receipt' } });
    fireEvent.click(form.getByTestId('submit-edit-share-request'));
    await waitFor(() =>
      expect(screen.getByTestId(`share-request-row-${request.id}`).textContent).toContain('NEW-1')
    );
  });

  it('voids a request with its ledger row and keeps it behind Show voided', async () => {
    renderPage('treasurer');
    const row = await screen.findByTestId(`share-request-row-${request.id}`);
    fireEvent.click(within(row).getByRole('button', { name: /^Void share request/ }));

    const form = within(await screen.findByTestId('void-share-request-form'));
    const submit = form.getByTestId('submit-void-share-request') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(form.getByLabelText(/Reason for voiding/), {
      target: { value: 'Recorded twice by mistake' },
    });
    expect(submit.disabled).toBe(true);
    fireEvent.change(form.getByLabelText(/to confirm/), { target: { value: 'VOID' } });
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);

    await waitFor(() =>
      expect(screen.queryByTestId(`share-request-row-${request.id}`)).toBeNull()
    );
    const ledgerRow = (await adapter.getFundEntries()).find((e) => e.id === request.fundEntryId);
    expect(ledgerRow?.voided).toBe(true);

    fireEvent.click(await screen.findByTestId('toggle-voided-share-requests'));
    const voidedRow = await screen.findByTestId(`share-request-row-${request.id}`);
    expect(voidedRow.textContent).toContain('Recorded twice by mistake');
    expect(within(voidedRow).queryByRole('button')).toBeNull();
  });

  it('hides the history from members', async () => {
    renderPage('member');
    await screen.findByTestId('fund-ledger-table');
    expect(screen.queryByTestId('share-request-history')).toBeNull();
  });
});
