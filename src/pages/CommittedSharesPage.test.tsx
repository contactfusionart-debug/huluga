// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { App } from '../App';
import { LocalStorageAdapter } from '../services/localStorageAdapter';
import { INITIAL_PROFILES } from '../services/mockData';
import type { FundEntry, ShareRequest, UserProfile } from '../types';

describe('CommittedSharesPage', () => {
  const treasurer = INITIAL_PROFILES[0];
  const memberEden: UserProfile = {
    id: 'member-eden',
    username: 'eden',
    fullName: 'Eden Macanip',
    role: 'member',
    joinedDate: '2026-12-15',
    status: 'active',
    committedShares: 4,
    committedCapital: 20000,
  };
  const memberJona: UserProfile = {
    id: 'member-jona',
    username: 'jona',
    fullName: 'Jona Amomongpong',
    role: 'member',
    joinedDate: '2026-12-15',
    status: 'active',
    committedShares: 4,
    committedCapital: 20000,
  };
  const memberCarlos: UserProfile = {
    id: 'member-carlos',
    username: 'carlos',
    fullName: 'Carlos Pending',
    role: 'member',
    joinedDate: '2026-12-15',
    status: 'active',
    committedShares: 0,
    committedCapital: 0,
  };

  const todayISO = new Date().toISOString().split('T')[0];

  const seedCommittedState = async () => {
    const adapter = new LocalStorageAdapter();
    await adapter.resetToMockData();
    await adapter.updateSettings({ shareValue: 5000, defaultMonthlyInterestRate: 10.0 });

    const funds: FundEntry[] = [
      {
        id: 'fund-eden-adv',
        type: 'deposit',
        amount: 2000,
        direction: 'inflow',
        memberId: memberEden.id,
        memberName: memberEden.fullName,
        recordedBy: treasurer.fullName,
        description: 'Advance interest for committed shares (4 shares @ 10%)',
        referenceNo: 'GCASH-EDEN-01',
        date: todayISO,
      },
    ];

    const pendingReqs: ShareRequest[] = [
      {
        id: 'req-carlos-pending',
        memberId: memberCarlos.id,
        memberName: memberCarlos.fullName,
        sharesCount: 2,
        perShareValue: 5000,
        amount: 1000,
        requestType: 'committed',
        advanceInterestRate: 10,
        advanceInterestAmount: 1000,
        status: 'pending',
        requestedDate: todayISO,
        notes: 'Will pay advance interest Friday',
      },
    ];

    window.localStorage.setItem(
      'huluga_profiles',
      JSON.stringify([treasurer, memberEden, memberJona, memberCarlos])
    );
    window.localStorage.setItem('huluga_funds', JSON.stringify(funds));
    window.localStorage.setItem('huluga_loans', JSON.stringify([]));
    window.localStorage.setItem('huluga_applications', JSON.stringify([]));
    window.localStorage.setItem('huluga_payments', JSON.stringify([]));
    window.localStorage.setItem('huluga_share_requests', JSON.stringify(pendingReqs));

    return adapter;
  };

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('displays KPI totals, distinguishes Interest Paid vs Interest Due vs Pending Advance, and copies summary report', async () => {
    await seedCommittedState();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/committed-shares']} />);

    expect(await screen.findByTestId('committed-shares-page')).toBeDefined();

    // Active committed capital: Eden (20k) + Jona (20k) = 40,000 (8 shares, 2 members)
    expect(screen.getByTestId('committed-kpi-active').textContent).toContain('₱40,000.00');
    expect(screen.getByTestId('committed-kpi-active').textContent).toContain('8 shares');

    // Pending advance interest: Carlos (2 shares, 10k capital, 1k advance interest)
    expect(screen.getByTestId('committed-kpi-pending').textContent).toContain('₱1,000.00');
    expect(screen.getByTestId('committed-kpi-pending').textContent).toContain('2 shares');

    // Monthly interest: 10% of 40,000 = 4,000/mo; 2,000 collected this month; 1 due
    expect(screen.getByTestId('committed-kpi-monthly-interest').textContent).toContain('₱4,000.00');
    expect(screen.getByTestId('committed-kpi-monthly-interest').textContent).toContain('₱2,000.00');

    // Eden has Interest Paid; Jona has Interest Due; Carlos has Pending Advance
    const edenRow = screen.getByTestId(`committed-member-row-${memberEden.id}`);
    expect(edenRow.textContent).toContain('Interest Paid');
    expect(edenRow.textContent).toContain('Unpaid Capital');

    const jonaRow = screen.getByTestId(`committed-member-row-${memberJona.id}`);
    expect(jonaRow.textContent).toContain('Interest Due');
    expect(jonaRow.textContent).toContain('Unpaid Capital');

    const carlosRow = screen.getByTestId(`committed-member-row-${memberCarlos.id}`);
    expect(carlosRow.textContent).toContain('Pending Advance');
    expect(carlosRow.textContent).toContain('Awaiting Activation');

    // Copy summary report
    fireEvent.click(screen.getByTestId('committed-copy-report-btn'));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    const report = writeText.mock.calls[0][0] as string;
    expect(report).toContain('COMMITTED SHARES REPORT');
    expect(report).toContain('Eden Macanip');
    expect(report).toContain('Jona Amomongpong');
    expect(report).toContain('Carlos Pending');
  });

  it('requires final confirmation before activating pending committed shares, recording interest, and settling capital', async () => {
    const adapter = await seedCommittedState();

    render(<App initialUser={treasurer} useMemoryRouter initialEntries={['/committed-shares']} />);

    // 1. Activate Carlos's pending committed shares with cancel-guard check first
    fireEvent.click(await screen.findByTestId('committed-pending-activate-req-carlos-pending'));
    expect(await screen.findByTestId('committed-pending-confirm-modal')).toBeDefined();

    // Go Back prevents accidental activation
    fireEvent.click(screen.getByTestId('committed-pending-cancel-confirm-btn'));
    await waitFor(() => {
      expect(screen.queryByTestId('committed-pending-confirm-modal')).toBeNull();
    });
    expect(screen.getByTestId('committed-pending-queue')).toBeDefined();

    // Confirm activation
    fireEvent.click(screen.getByTestId('committed-pending-activate-req-carlos-pending'));
    fireEvent.click(await screen.findByTestId('committed-pending-confirm-btn'));
    await waitFor(() => {
      expect(screen.queryByTestId('committed-pending-queue')).toBeNull();
    });

    // Active committed capital is now 50,000 (10 shares)
    expect(screen.getByTestId('committed-kpi-active').textContent).toContain('₱50,000.00');

    // 2. Record Jona's monthly interest (2-step confirmation)
    fireEvent.click(screen.getByTestId(`committed-record-interest-btn-${memberJona.id}`));
    expect(await screen.findByTestId('committed-record-interest-modal')).toBeDefined();
    fireEvent.change(screen.getByTestId('committed-interest-ref-input'), {
      target: { value: 'CASH-JONA-DEC' },
    });
    fireEvent.click(screen.getByTestId('committed-interest-review-btn'));
    fireEvent.click(await screen.findByTestId('committed-interest-confirm-btn'));

    await waitFor(() => {
      expect(screen.getByTestId(`committed-member-row-${memberJona.id}`).textContent).toContain(
        'Interest Paid'
      );
    });

    // 3. Partially settle Eden's committed capital (2 of 4 shares = 10,000) with 2-step confirmation
    fireEvent.click(screen.getByTestId(`committed-settle-btn-${memberEden.id}`));
    expect(await screen.findByTestId('committed-settle-modal')).toBeDefined();
    fireEvent.change(screen.getByTestId('committed-settle-shares-input'), {
      target: { value: '2' },
    });
    fireEvent.change(screen.getByTestId('committed-settle-ref-input'), {
      target: { value: 'CASH-EDEN-SETTLE-10K' },
    });
    fireEvent.click(screen.getByTestId('committed-settle-review-btn'));
    fireEvent.click(await screen.findByTestId('committed-settle-confirm-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('committed-kpi-settled').textContent).toContain('₱10,000.00');
    });
    expect(screen.getByTestId(`committed-member-row-${memberEden.id}`).textContent).toContain(
      'Partially Settled (50%)'
    );

    const profiles = await adapter.getProfiles();
    const updatedEden = profiles.find((p) => p.id === memberEden.id);
    expect(updatedEden?.committedShares).toBe(2);
    expect(updatedEden?.committedCapital).toBe(10000);
  });

  it('blocks non-treasurer members from /committed-shares', async () => {
    await seedCommittedState();

    render(<App initialUser={memberEden} useMemoryRouter initialEntries={['/committed-shares']} />);

    expect(await screen.findByTestId('member-dashboard')).toBeDefined();
    expect(screen.queryByTestId('committed-shares-page')).toBeNull();
  });
});
