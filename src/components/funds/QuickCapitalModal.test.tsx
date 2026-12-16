// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider } from '../../context/AuthContext';
import { DataProvider, useData } from '../../context/DataContext';
import { ToastProvider } from '../../context/ToastContext';
import { LocalStorageAdapter } from '../../services/localStorageAdapter';
import { SHARE_LEDGER_CATEGORY } from '../../services/shareInterestEngine';
import { INITIAL_PROFILES } from '../../services/mockData';
import { toISODateString } from '../../utils/formatters';
import type { FundEntry } from '../../types';
import { QuickCapitalModal } from './QuickCapitalModal';
import { RecordShareInterestModal } from './RecordShareInterestModal';

const treasurer = INITIAL_PROFILES[0];
const juan = { ...INITIAL_PROFILES[1], committedShares: 0, committedCapital: 0 };
const pedro = {
  ...INITIAL_PROFILES[1],
  id: 'user-pedro',
  username: 'pedro',
  fullName: 'Pedro Reyes',
  committedShares: 4,
  committedCapital: 20000,
};
const adapter = new LocalStorageAdapter();
const onClose = vi.fn();

const daysAgo = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return toISODateString(d);
};
const advance: FundEntry = {
  id: 'adv-pedro',
  type: 'deposit',
  category: SHARE_LEDGER_CATEGORY.advanceInterest,
  amount: 2000,
  sharesCount: 4,
  direction: 'inflow',
  memberId: pedro.id,
  memberName: pedro.fullName,
  recordedBy: 'T',
  description: 'Advance interest (4 shares @ 10%)',
  date: daysAgo(10),
};

/** Opens the form the way the app does: after the members have loaded. */
const Loaded = ({ children }: { children: React.ReactNode }) => {
  const { members, refreshData } = useData();
  return (
    <>
      {members.length > 0 && children}
      <button onClick={() => refreshData()}>refresh</button>
    </>
  );
};

async function open(ui: React.ReactElement) {
  render(
    <MemoryRouter>
      <ToastProvider>
        <AuthProvider initialUser={treasurer}>
          <DataProvider>
            <Loaded>{ui}</Loaded>
          </DataProvider>
        </AuthProvider>
      </ToastProvider>
    </MemoryRouter>
  );
}
const openForm = async (
  props: Partial<React.ComponentProps<typeof QuickCapitalModal>> = {}
) => {
  await open(<QuickCapitalModal isOpen onClose={onClose} {...props} />);
  await screen.findByRole('option', { name: /Pedro Reyes/ });
};
const set = (id: string, value: string) =>
  fireEvent.change(screen.getByTestId(id), { target: { value } });
const submit = () => fireEvent.submit(screen.getByTestId('quick-capital-form'));
const field = (id: string) => screen.getByTestId(id) as HTMLInputElement;

beforeEach(async () => {
  window.localStorage.clear();
  onClose.mockClear();
  await adapter.resetToMockData();
  await adapter.updateSettings({ shareValue: 5000, defaultMonthlyInterestRate: 10 });
  window.localStorage.setItem('huluga_profiles', JSON.stringify([treasurer, juan, pedro]));
  window.localStorage.setItem('huluga_funds', JSON.stringify([advance]));
  window.localStorage.setItem('huluga_share_requests', JSON.stringify([]));
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('Add Member Share Capital', () => {
  it('saves nothing until a member is chosen', async () => {
    await openForm();
    expect(field('quick-capital-member-select').value).toBe('');
    submit();
    expect(await screen.findByText('Choose the member.')).toBeDefined();
    expect(await adapter.getFundEntries()).toHaveLength(1);
  });

  it('works out shares from a typed amount and records the chosen date and method', async () => {
    await openForm();
    set('quick-capital-member-select', juan.id);
    set('quick-capital-amount-input', '12,500');
    expect(field('quick-capital-shares-input').value).toBe('2.5');
    fireEvent.click(screen.getByTestId('quick-capital-method-gcash'));
    set('quick-capital-date-input', daysAgo(5));
    submit();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const saved = (await adapter.getFundEntries()).find((e) => e.memberId === juan.id);
    expect(saved).toMatchObject({ amount: 12500, sharesCount: 2.5, type: 'contribution' });
    expect(saved?.date.slice(0, 10)).toBe(daysAgo(5));
    expect(saved?.description).toContain('GCash');
  });

  it('blocks an amount that matches no share count, and a future date', async () => {
    await openForm();
    set('quick-capital-member-select', juan.id);
    set('quick-capital-amount-input', '5010');
    submit();
    expect(screen.getByTestId('quick-capital-quantity-error').textContent).toContain('₱5,000.00');
    fireEvent.click(screen.getByRole('button', { name: '₱5,000.00' }));
    set('quick-capital-date-input', daysAgo(-1));
    submit();
    expect(screen.getByText('The date cannot be in the future.')).toBeDefined();
    expect(await adapter.getFundEntries()).toHaveLength(1);
  });

  it('makes the treasurer say whether cash is for committed or new shares', async () => {
    await openForm();
    set('quick-capital-member-select', pedro.id);
    submit();
    expect(await screen.findByText(/Choose what this payment is for/)).toBeDefined();

    fireEvent.click(screen.getByTestId('quick-capital-mode-settle'));
    expect(field('quick-capital-amount-input').value).toBe('20,000');
    set('quick-capital-amount-input', '5000');
    submit();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const after = (await adapter.getProfiles()).find((p) => p.id === pedro.id);
    expect(after).toMatchObject({ committedShares: 3, committedCapital: 15000 });
  });

  it('starts interest from the date the commitment was paid', async () => {
    await openForm({ defaultMode: 'committed', defaultMemberId: juan.id });
    await waitFor(() => expect(field('quick-capital-member-select').value).toBe(juan.id));
    set('quick-capital-shares-input', '2');
    fireEvent.click(screen.getByTestId('quick-capital-commit-paid-now'));
    set('quick-capital-date-input', daysAgo(3));
    submit();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const saved = (await adapter.getFundEntries()).find((e) => e.memberId === juan.id);
    expect(saved?.amount).toBe(1000);
    expect(saved?.date.slice(0, 10)).toBe(daysAgo(3));
  });

  it('warns about a likely double entry and needs a second press', async () => {
    await openForm();
    set('quick-capital-member-select', juan.id);
    fireEvent.click(screen.getByTestId('quick-capital-add-another-btn'));
    expect((await screen.findByTestId('quick-capital-last-saved')).textContent).toContain(
      juan.fullName
    );
    expect(field('quick-capital-member-select').value).toBe('');
    expect(onClose).not.toHaveBeenCalled();

    set('quick-capital-member-select', juan.id);
    submit();
    expect(await screen.findByTestId('quick-capital-duplicate-warning')).toBeDefined();
    expect(await adapter.getFundEntries()).toHaveLength(2);
    submit();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(await adapter.getFundEntries()).toHaveLength(3);
  });

  it('keeps what was typed when data refreshes, and saves once on a double press', async () => {
    await openForm();
    set('quick-capital-member-select', juan.id);
    set('quick-capital-shares-input', '3');
    fireEvent.click(screen.getByText('refresh'));
    await new Promise((r) => setTimeout(r, 50));
    expect(field('quick-capital-shares-input').value).toBe('3');
    submit();
    submit();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect((await adapter.getFundEntries()).filter((e) => e.memberId === juan.id)).toHaveLength(1);
  });
});

describe('Record Monthly Share Interest', () => {
  it('reviews before saving and dates the payment as entered', async () => {
    await open(<RecordShareInterestModal member={pedro} onClose={onClose} />);
    await waitFor(() =>
      expect(screen.getByTestId('committed-interest-owed').textContent).toContain('Up to date')
    );
    set('committed-interest-amount-input', '2,000');
    set('committed-interest-date', daysAgo(1));
    fireEvent.click(screen.getByTestId('committed-interest-review-btn'));
    expect(await adapter.getFundEntries()).toHaveLength(1);
    fireEvent.click(screen.getByTestId('committed-interest-confirm-btn'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const saved = (await adapter.getFundEntries()).find(
      (e) => e.category === SHARE_LEDGER_CATEGORY.monthlyInterest
    );
    expect(saved?.amount).toBe(2000);
    expect(saved?.date.slice(0, 10)).toBe(daysAgo(1));
  });

  it('does not accept a date before the shares were committed', async () => {
    await open(<RecordShareInterestModal member={pedro} onClose={onClose} />);
    await waitFor(() => {
      set('committed-interest-date', daysAgo(11));
      expect(screen.getByText(/cannot be paid earlier/)).toBeDefined();
    });
    expect(
      (screen.getByTestId('committed-interest-review-btn') as HTMLButtonElement).disabled
    ).toBe(true);
  });
});
