// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { GroupAdminPage } from './GroupAdminPage';
import { MyGroupsPage } from './MyGroupsPage';
import { Sidebar } from '../components/layout/Sidebar';
import { AuthContext } from '../context/AuthContext';
import { DataContext } from '../context/DataContext';
import { ToastProvider } from '../context/ToastContext';

const mockRpc = vi.fn();
const mockRestrictionsState: any[] = [];

const mockClient = {
  from: (table: string) => {
    if (table === 'profiles') {
      return {
        select: () => ({
          order: () => ({
            limit: async () => ({
              data: [
                {
                  id: 'prof-tr-1',
                  full_name: 'mggejon1015',
                  username: 'mggejon1015',
                  email: 'mggejon1015@gmail.com',
                  role: 'treasurer',
                  status: 'active',
                  group_id: null,
                  auth_user_id: 'auth-tr-1',
                  created_at: '2026-12-30T00:00:00Z',
                },
              ],
              error: null,
            }),
          }),
        }),
      };
    }
    if (table === 'groups') {
      return {
        select: () => ({
          order: async () => ({
            data: [
              {
                id: 'group-dpes',
                name: 'DPES Beauties',
                share_value: 5000,
                default_monthly_interest_rate: 10,
                currency_symbol: '₱',
                owner_auth_user_id: 'auth-tr-1',
                owner_profile_id: 'prof-tr-1',
              },
              {
                id: 'group-other',
                name: 'Other Huluga Group',
                share_value: 2000,
                default_monthly_interest_rate: 5,
                currency_symbol: '₱',
                owner_auth_user_id: 'auth-tr-2',
                owner_profile_id: 'prof-tr-2',
              },
            ],
            error: null,
          }),
        }),
      };
    }
    if (table === 'treasurer_group_restrictions') {
      return {
        select: async () => ({
          data: [...mockRestrictionsState],
          error: null,
        }),
      };
    }
    return {
      select: () => ({
        in: () => ({
          eq: () => ({
            or: () => ({
              order: async () => ({ data: [], error: null }),
            }),
          }),
        }),
      }),
      update: () => ({
        in: () => ({
          eq: () => ({
            lt: async () => ({ data: null, error: null }),
          }),
        }),
      }),
    };
  },
  rpc: (...args: any[]) => mockRpc(...args),
};

vi.mock('../services/supabaseAdapter', () => ({
  isSupabaseConfigured: () => true,
  getSharedSupabaseClient: () => mockClient,
}));

describe('Super Admin Treasurer Group Restrictions', () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockRestrictionsState.length = 0;
  });

  it('allows Super Admin to lock a treasurer to a specific group and block creating new groups', async () => {
    mockRpc.mockImplementation(async (fn: string, params: any) => {
      if (fn === 'admin_set_treasurer_group_restriction') {
        mockRestrictionsState.length = 0;
        mockRestrictionsState.push({
          auth_user_id: params.p_auth_user_id,
          is_restricted: params.p_is_restricted,
          allowed_group_ids: params.p_allowed_group_ids,
          can_create_groups: params.p_can_create_groups,
          notes: params.p_notes,
        });
        return { data: { ok: true }, error: null };
      }
      return { data: null, error: null };
    });

    render(
      <MemoryRouter>
        <ToastProvider>
          <AuthContext.Provider
            value={
              {
                currentUser: {
                  id: 'sa-1',
                  authUserId: 'sa-1',
                  fullName: 'Super Admin',
                  username: 'admin',
                  role: 'member',
                  status: 'active',
                  joinedDate: '2026-01-01',
                },
                authEmail: 'nftxpecialist@gmail.com',
                isAuthenticated: true,
                isTreasurer: false,
                isSuperAdmin: true,
              } as any
            }
          >
            <GroupAdminPage />
          </AuthContext.Provider>
        </ToastProvider>
      </MemoryRouter>
    );

    const restrictBtn = await screen.findByTestId('admin-restrict-btn-prof-tr-1');
    fireEvent.click(restrictBtn);

    // Owned group DPES Beauties should be auto-selected; Other Group unchecked
    const dpesBox = (await screen.findByTestId('admin-allow-group-group-dpes')) as HTMLInputElement;
    const otherBox = (await screen.findByTestId('admin-allow-group-group-other')) as HTMLInputElement;
    expect(dpesBox.checked).toBe(true);
    expect(otherBox.checked).toBe(false);

    // Block creating new groups is enabled by default when locking
    const blockCreateBox = (await screen.findByTestId(
      'admin-block-create-toggle'
    )) as HTMLInputElement;
    expect(blockCreateBox.checked).toBe(true);

    fireEvent.click(screen.getByTestId('admin-save-restriction-btn'));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith('admin_set_treasurer_group_restriction', {
        p_auth_user_id: 'auth-tr-1',
        p_is_restricted: true,
        p_allowed_group_ids: ['group-dpes'],
        p_can_create_groups: false,
        p_notes: null,
      });
    });

    const lockBadge = await screen.findByTestId('admin-lock-badge-prof-tr-1');
    expect(lockBadge.textContent).toContain('Locked: DPES Beauties');
  });

  it('hides Switch Group in Sidebar and locks MyGroupsPage when a treasurer is restricted to one group', () => {
    const authValue: any = {
      currentUser: {
        id: 'prof-tr-1',
        authUserId: 'auth-tr-1',
        fullName: 'mggejon1015',
        username: 'mggejon1015',
        role: 'treasurer',
        status: 'active',
        joinedDate: '2026-12-30',
      },
      isAuthenticated: true,
      isTreasurer: true,
      isSuperAdmin: false,
    };

    const dataValue: any = {
      fundEntries: [],
      voidedFundEntries: [],
      shareRequests: [],
      loans: [],
      applications: [],
      members: [],
      settings: {
        organizationName: 'DPES Beauties',
        currencySymbol: '₱',
        defaultMonthlyInterestRate: 10,
        shareValue: 5000,
        activeGroupId: 'group-dpes',
        groups: [
          {
            id: 'group-dpes',
            name: 'DPES Beauties',
            shareValue: 5000,
            defaultMonthlyInterestRate: 10,
            currencySymbol: '₱',
            ownerAuthUserId: 'auth-tr-1',
            ownerProfileId: 'prof-tr-1',
          },
          {
            id: 'group-other',
            name: 'Other Huluga Group',
            shareValue: 2000,
            defaultMonthlyInterestRate: 5,
            currencySymbol: '₱',
            ownerAuthUserId: 'auth-tr-1',
            ownerProfileId: 'prof-tr-1',
          },
        ],
      },
      groupRestriction: {
        isRestricted: true,
        allowedGroupIds: ['group-dpes'],
        canCreateGroups: false,
        notes: 'DPES Beauties only',
      },
      dataSource: 'supabase',
      isLoading: false,
      error: null,
      updateSettings: vi.fn(),
      refreshData: vi.fn(),
      enrollMember: vi.fn(),
    };

    render(
      <MemoryRouter initialEntries={['/my-groups']}>
        <ToastProvider>
          <AuthContext.Provider value={authValue}>
            <DataContext.Provider value={dataValue}>
              <Sidebar />
              <MyGroupsPage />
            </DataContext.Provider>
          </AuthContext.Provider>
        </ToastProvider>
      </MemoryRouter>
    );

    // Switch Group nav link is hidden when locked to 1 group
    expect(screen.queryByText('Switch Group')).toBeNull();

    // MyGroupsPage shows restriction banner + Locked by Admin badge and hides Other Huluga Group
    expect(screen.getByTestId('my-groups-restriction-banner')).toBeDefined();
    expect(screen.getByTestId('my-groups-locked-badge')).toBeDefined();
    expect(screen.queryByText('Other Huluga Group')).toBeNull();
    expect(screen.queryByRole('button', { name: /create group/i })).toBeNull();
  });
});
