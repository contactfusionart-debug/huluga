import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  useRef,
} from 'react';
import type {
  FundEntry,
  FundEntryEditInput,
  MemberEditInput,
  ShareRequest,
  ShareRequestEditInput,
  Announcement,
  AnnouncementCategory,
  Loan,
  LoanEditInput,
  LoanApplication,
  UserProfile,
  AppSettings,
  ApplicationStatus,
  LoanPayment,
  UserRole,
} from '../types';
import type { DatabaseAdapter } from '../services/databaseAdapter';
import { localStorageAdapter } from '../services/localStorageAdapter';
import { supabaseAdapter, isSupabaseConfigured } from '../services/supabaseAdapter';
import { SHARE_LEDGER_CATEGORY, describeWithNote } from '../services/shareInterestEngine';
import { AuthContext } from './AuthContext';
import { generateMemberCredentials, formatCurrency, toISODateString } from '../utils/formatters';
import { PENDING_INTEREST_NOTE, validatePaymentDate } from '../utils/shareEntry';
import { getMemberCreditSummary } from '../utils/creditLimit';
import { getEligibleCoMakers, MAX_CO_MAKER_LOANS } from '../utils/coMaker';
import { isShareEnrollmentWindowOpen } from '../utils/shareWindow';
import { getVoidBlockReason, getRestoreBlockReason } from '../utils/fundEntryGuards';
import { getSuspendBlockReason, getReactivateBlockReason } from '../utils/memberGuards';
import { getLoanVoidBlockReason } from '../utils/loanGuards';
import { getShareRequestVoidBlockReason } from '../utils/shareRequestGuards';

export type DataSourceType = 'local' | 'supabase';
export const DATA_SOURCE_STORAGE_KEY = 'huluga_data_source';

export interface EnrollMemberInput {
  firstName: string;
  lastName: string;
  address?: string;
  username?: string;
  phoneNumber?: string;
  sharesCount: number;
  enrollmentMode: 'paid' | 'committed';
  /** For committed shares: true = advance interest paid upfront now; false = pending advance interest payment (to be paid later). Defaults to true. */
  advanceInterestPaidNow?: boolean;
  creditLimit?: number;
  joinedDate?: string;
  notes?: string;
}

export interface DataContextValue {
  fundEntries: FundEntry[];
  /** Rows voided (soft-deleted) for the audit trail; never part of any balance. */
  voidedFundEntries: FundEntry[];
  shareRequests?: ShareRequest[];
  /** Voided share requests kept for audit; never part of any count or balance. */
  voidedShareRequests?: ShareRequest[];
  announcements?: Announcement[];
  loans: Loan[];
  /** Voided loans kept for audit; excluded from portfolio, credit limit and reconciliation. */
  voidedLoans?: Loan[];
  applications: LoanApplication[];
  members: UserProfile[];
  settings: AppSettings;
  groupRestriction?: import('../types').TreasurerGroupRestriction | null;
  dataSource: DataSourceType;
  isLoading: boolean;
  error: string | null;
  refreshData: () => Promise<void>;
  addFundEntry: (entry: Omit<FundEntry, 'id'>) => Promise<FundEntry>;
  /** Correct description/date/reference on a posted row. Amounts are immutable. */
  updateFundEntry: (id: string, input: Omit<FundEntryEditInput, 'editedBy'>) => Promise<FundEntry>;
  /** Soft-delete a posted row with a recorded reason. */
  voidFundEntry: (id: string, reason: string) => Promise<FundEntry>;
  /** Unvoid (restore) a voided row with a recorded reason, keeping both audit entries. */
  restoreFundEntry?: (id: string, reason: string) => Promise<FundEntry>;
  createAnnouncement?: (input: {
    title: string;
    message: string;
    category: AnnouncementCategory;
  }) => Promise<Announcement>;
  deleteAnnouncement?: (id: string) => Promise<void>;
  requestMemberShares?: (
    sharesCount: number,
    notes?: string,
    referenceNo?: string,
    requestType?: import('../types').ShareRequestType
  ) => Promise<ShareRequest>;
  cancelShareRequest?: (id: string) => Promise<ShareRequest>;
  reviewShareRequest?: (
    id: string,
    action: 'approved' | 'rejected',
    reviewNotes?: string,
    /** Day the member actually paid (YYYY-MM-DD). Today when omitted. */
    paymentDate?: string
  ) => Promise<ShareRequest>;
  /** Correct a share request's reference or notes. Shares and amount are immutable. */
  updateShareRequest?: (
    id: string,
    input: Omit<ShareRequestEditInput, 'editedBy'>
  ) => Promise<ShareRequest>;
  /** Void a share request together with its ledger row and committed shares. */
  voidShareRequest?: (id: string, reason: string) => Promise<ShareRequest>;
  settleCommittedShares?: (
    memberId: string,
    sharesToSettle?: number,
    referenceNo?: string,
    notes?: string,
    paymentDate?: string
  ) => Promise<FundEntry>;
  addCommittedSharesForMember?: (input: {
    memberId: string;
    sharesCount: number;
    paidNow: boolean;
    referenceNo?: string;
    notes?: string;
    /** Day the shares were committed and the first interest paid. Today when omitted. */
    paymentDate?: string;
  }) => Promise<ShareRequest>;
  createLoanApplication: (
    app: Omit<LoanApplication, 'id' | 'status' | 'appliedDate'> & {
      appliedDate?: string;
      bypassShareRequirement?: boolean;
    }
  ) => Promise<LoanApplication>;
  updateApplicationStatus: (
    id: string,
    status: ApplicationStatus,
    notes?: string,
    options?: { bypassShareRequirement?: boolean }
  ) => Promise<LoanApplication>;
  updateCoMakerStatus: (
    id: string,
    coMakerStatus: import('../types').CoMakerStatus,
    notes?: string
  ) => Promise<LoanApplication>;
  disburseLoan: (
    applicationId: string,
    options?: import('../types').DisbursementOptions
  ) => Promise<Loan>;
  updateLoan?: (id: string, input: Omit<LoanEditInput, 'editedBy'>) => Promise<Loan>;
  voidLoan?: (id: string, reason: string) => Promise<Loan>;
  recordPayment: (payment: Omit<LoanPayment, 'id'>) => Promise<LoanPayment>;
  voidLoanPayment?: (id: string, reason: string) => Promise<LoanPayment>;
  getPayments: (loanId?: string, options?: { includeVoided?: boolean }) => Promise<LoanPayment[]>;
  updateSettings: (newSettings: Partial<AppSettings>) => Promise<AppSettings>;
  updateMemberRole: (memberId: string, role: UserRole) => Promise<void>;
  updateMemberCreditLimit: (memberId: string, creditLimit?: number) => Promise<void>;
  updateMemberProfile?: (
    memberId: string,
    input: Omit<MemberEditInput, 'editedBy'>
  ) => Promise<UserProfile>;
  suspendMember?: (memberId: string, reason: string) => Promise<UserProfile>;
  reactivateMember?: (memberId: string, reason: string) => Promise<UserProfile>;
  enrollMember: (input: EnrollMemberInput) => Promise<UserProfile>;
  createNonMemberBorrower?: (input: {
    fullName: string;
    phoneNumber?: string;
    address?: string;
    sponsorMemberId?: string;
    sponsorMemberName?: string;
  }) => Promise<UserProfile>;
  resetToMockData: () => Promise<void>;
  setDataSource: (source: DataSourceType) => Promise<void>;
}

const DataContext = createContext<DataContextValue | undefined>(undefined);

function getInitialDataSource(): DataSourceType {
  const isTestEnv = import.meta.env.MODE === 'test';
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = window.localStorage.getItem(DATA_SOURCE_STORAGE_KEY);
      if (stored === 'supabase' && isSupabaseConfigured()) {
        return 'supabase';
      }
      if (stored === 'local') {
        return 'local';
      }
    }
  } catch {}
  if (!isTestEnv && isSupabaseConfigured()) {
    return 'supabase';
  }
  return 'local';
}

export interface DataProviderProps {
  children: React.ReactNode;
  initialAdapter?: DatabaseAdapter;
  initialSource?: DataSourceType;
}

export const DataProvider: React.FC<DataProviderProps> = ({
  children,
  initialAdapter,
  initialSource,
}) => {
  const auth = useContext(AuthContext);
  const currentUser = auth?.currentUser;

  const [dataSource, setDataSourceState] = useState<DataSourceType>(() => {
    return initialSource ?? getInitialDataSource();
  });

  const [fundEntries, setFundEntries] = useState<FundEntry[]>([]);
  const [voidedFundEntries, setVoidedFundEntries] = useState<FundEntry[]>([]);
  const [shareRequests, setShareRequests] = useState<ShareRequest[]>([]);
  const [voidedShareRequests, setVoidedShareRequests] = useState<ShareRequest[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [voidedLoans, setVoidedLoans] = useState<Loan[]>([]);
  const [applications, setApplications] = useState<LoanApplication[]>([]);
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [settings, setSettings] = useState<AppSettings>({
    organizationName: 'Huluga Community Fund',
    currencySymbol: '₱',
    defaultMonthlyInterestRate: 5.0,
    shareValue: 2000,
    memberLoanLimit: 50000,
    coMakerLoanThreshold: 20000,
  });
  const [groupRestriction, setGroupRestriction] = useState<
    import('../types').TreasurerGroupRestriction | null
  >(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Active adapter resolution
  const adapterRef = useRef<DatabaseAdapter>(initialAdapter ?? localStorageAdapter);

  useEffect(() => {
    if (initialAdapter) {
      adapterRef.current = initialAdapter;
    } else {
      adapterRef.current = dataSource === 'supabase' ? supabaseAdapter : localStorageAdapter;
    }
  }, [initialAdapter, dataSource]);

  const resolveActiveGroupId = useCallback(() => {
    const DEFAULT_GROUP_ID = '00000000-0000-0000-0000-000000000001';
    const userKey = (currentUser as any)?.authUserId || currentUser?.id;
    const isSupabaseBacked =
      adapterRef.current === supabaseAdapter || dataSource === 'supabase';
    const knownGroups: any[] = Array.isArray((settings as any)?.groups)
      ? ((settings as any).groups as any[])
      : [];
    const hasKnownGroups = knownGroups.length > 0;
    const isKnown = (id?: string | null) =>
      Boolean(id) && (!isSupabaseBacked || !hasKnownGroups || knownGroups.some((g) => g?.id === id));

    let stored: string | null = null;
    try {
      if (userKey && typeof window !== 'undefined') {
        stored = window.localStorage.getItem(`huluga_active_group_${userKey}`);
      }
    } catch {}

    if (stored && isKnown(stored)) return stored;
    if (settings?.activeGroupId && isKnown(settings.activeGroupId)) return settings.activeGroupId;
    if ((currentUser as any)?.groupId && isKnown((currentUser as any).groupId)) {
      return (currentUser as any).groupId;
    }
    if (hasKnownGroups && knownGroups[0]?.id) return knownGroups[0].id;
    return isSupabaseBacked ? '' : DEFAULT_GROUP_ID;
  }, [currentUser, dataSource, settings]);

  const refreshData = useCallback(async () => {
    // In Supabase mode, avoid firing unauthenticated queries before login
    if (!initialAdapter && dataSource === 'supabase' && !currentUser) {
      setFundEntries([]);
      setVoidedFundEntries([]);
      setShareRequests([]);
      setVoidedShareRequests([]);
      setAnnouncements([]);
      setLoans([]);
      setVoidedLoans([]);
      setApplications([]);
      setMembers([]);
      setGroupRestriction(null);
      setIsLoading(false);
      setError(null);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const adapter = adapterRef.current;
      const [
        entriesData,
        shareRequestsData,
        announcementsData,
        loansData,
        appsData,
        membersData,
        settingsData,
      ] = await Promise.all([
        adapter.getFundEntries(),
        adapter.getShareRequests ? adapter.getShareRequests() : Promise.resolve([]),
        adapter.getAnnouncements ? adapter.getAnnouncements() : Promise.resolve([]),
        adapter.getLoans(),
        adapter.getLoanApplications(),
        adapter.getProfiles(),
        adapter.getSettings(),
      ]);

      const DEFAULT_GROUP_ID = '00000000-0000-0000-0000-000000000001';
      const userKey = (currentUser as any)?.authUserId || currentUser?.id;
      let perUser: string | null = null;
      try { if (userKey && typeof window !== 'undefined') perUser = window.localStorage.getItem(`huluga_active_group_${userKey}`); } catch {}
      const isSupabaseBacked =
        adapter === supabaseAdapter || dataSource === 'supabase';

      // Authoritative group list: the `groups` table (already filtered by RLS to
      // the caller's own groups / all groups for super admin), enriched with the
      // per-group policy fields stored in app_settings.groups JSON.
      const jsonGroups = Array.isArray((settingsData as any).groups) ? (settingsData as any).groups : [];
      let tableGroups: any[] | null = null;
      if (typeof (adapter as any).getGroups === 'function') {
        try {
          const fetched = await (adapter as any).getGroups();
          if (Array.isArray(fetched)) tableGroups = fetched;
        } catch {
          tableGroups = null;
        }
      }
      let activeRestriction: import('../types').TreasurerGroupRestriction | null = null;
      if (typeof (adapter as any).getMyGroupRestriction === 'function') {
        try {
          activeRestriction = await (adapter as any).getMyGroupRestriction();
        } catch {
          activeRestriction = null;
        }
      }
      setGroupRestriction(activeRestriction);

      let groups: any[] = tableGroups
        ? tableGroups.map((g: any) => {
            const jsonEntry = jsonGroups.find((j: any) => j?.id === g.id) || {};
            // DB columns win for name/share value/rate/currency/owner; JSON keeps
            // the extra policy fields that have no dedicated column.
            return { ...jsonEntry, ...g };
          })
        : jsonGroups;

      if (activeRestriction?.isRestricted) {
        const allowed = new Set(activeRestriction.allowedGroupIds || []);
        groups = groups.filter((g: any) => g?.id && allowed.has(g.id));
      }

      // Resolve active group strictly against groups the user actually has access to
      // in Supabase mode so a stale/unowned default group never blocks writes.
      let activeGroupId: string;
      if (isSupabaseBacked) {
        if (perUser && groups.some((g: any) => g?.id === perUser)) {
          activeGroupId = perUser;
        } else if ((currentUser as any)?.groupId && groups.some((g: any) => g?.id === (currentUser as any).groupId)) {
          activeGroupId = (currentUser as any).groupId;
        } else if (groups.length > 0 && groups[0]?.id) {
          activeGroupId = groups[0].id;
        } else {
          activeGroupId = '';
        }
        try {
          if (userKey && typeof window !== 'undefined') {
            if (activeGroupId) {
              window.localStorage.setItem(`huluga_active_group_${userKey}`, activeGroupId);
            } else if (perUser) {
              window.localStorage.removeItem(`huluga_active_group_${userKey}`);
            }
          }
        } catch {}
      } else {
        activeGroupId = perUser || (currentUser as any)?.groupId || DEFAULT_GROUP_ID;
      }

      // Strict isolation. In Supabase mode a row belongs to the active group only
      // when its group_id matches exactly (rows with no group_id are unassigned,
      // e.g. onboarding accounts, never part of any group). In local/demo mode
      // legacy seed rows without a group_id still belong to the default group.
      const inGroup = (g?: string | null) =>
        isSupabaseBacked ? Boolean(activeGroupId) && g === activeGroupId : (g || DEFAULT_GROUP_ID) === activeGroupId;
      setFundEntries(entriesData.filter((entry) => !entry.voided && inGroup((entry as any).groupId)));
      setVoidedFundEntries(entriesData.filter((entry) => entry.voided && inGroup((entry as any).groupId)));
      setShareRequests(shareRequestsData.filter((request) => !request.voided && inGroup((request as any).groupId)));
      setVoidedShareRequests(shareRequestsData.filter((request) => request.voided && inGroup((request as any).groupId)));
      setAnnouncements(announcementsData.filter((a: any) => inGroup(a.groupId)));
      setLoans(loansData.filter((loan) => !loan.voided && inGroup((loan as any).groupId)));
      setVoidedLoans(loansData.filter((loan) => loan.voided && inGroup((loan as any).groupId)));
      setApplications(appsData.filter((a: any) => inGroup(a.groupId)));
      setMembers(membersData.filter((m: any) => inGroup(m.groupId)));

      // Match the active group strictly by id - never fall back to groups[0],
      // which would show one group's settings while another group is active.
      const activeGroup: any = groups.find((g: any) => g?.id === activeGroupId);
      // Per-group policy isolation: in Supabase mode never inherit policy values
      // from the shared top-level app_settings row when the active group has not
      // set its own; use neutral defaults instead so one group's policy can never
      // leak into another group.
      const neutral = {
        organizationName: 'Huluga Community Fund',
        groupType: 'huluga' as const,
        currencySymbol: '₱',
        shareValue: 2000,
        defaultMonthlyInterestRate: 10,
        memberLoanLimit: 50000,
        loanShareMultiplier: 2,
        treasuryReservePercent: 15,
        maxPoolConcentrationPercent: 0,
        treasurerFeePercent: 10,
        customDividendFees: [] as AppSettings['customDividendFees'],
        coMakerLoanThreshold: 20000,
      };
      const fallback: any = isSupabaseBacked ? neutral : settingsData;
      const mergedSettings = {
        ...settingsData,
        groups,
        activeGroupId,
        groupType: (activeGroup?.groupType === 'coop' ? 'coop' : 'huluga') as import('../types').GroupType,
        organizationName: activeGroup?.name || fallback.organizationName,
        currencySymbol: activeGroup?.currencySymbol || fallback.currencySymbol,
        shareValue: activeGroup?.shareValue ?? fallback.shareValue,
        defaultMonthlyInterestRate:
          activeGroup?.defaultMonthlyInterestRate ?? fallback.defaultMonthlyInterestRate,
        memberLoanLimit: activeGroup?.memberLoanLimit ?? fallback.memberLoanLimit,
        loanShareMultiplier: activeGroup?.loanShareMultiplier ?? fallback.loanShareMultiplier,
        treasuryReservePercent: activeGroup?.treasuryReservePercent ?? fallback.treasuryReservePercent,
        maxPoolConcentrationPercent:
          activeGroup?.maxPoolConcentrationPercent ?? fallback.maxPoolConcentrationPercent,
        treasurerFeePercent: activeGroup?.treasurerFeePercent ?? fallback.treasurerFeePercent,
        customDividendFees: activeGroup?.customDividendFees ?? fallback.customDividendFees,
        coMakerLoanThreshold: activeGroup?.coMakerLoanThreshold ?? fallback.coMakerLoanThreshold,
      };
      setSettings(mergedSettings as any);
    } catch (err: any) {
      const msg = err?.message || 'Failed to refresh application data.';
      setError(msg);
      console.error('[DataContext] refreshData error:', err);
    } finally {
      setIsLoading(false);
    }
  }, [initialAdapter, dataSource, currentUser]);

  // Initial load on mount, when data source changes, or when authenticated user changes
  useEffect(() => {
    refreshData();
  }, [refreshData, dataSource, currentUser?.id]);

  const addFundEntry = useCallback(
    async (entry: Omit<FundEntry, 'id'>): Promise<FundEntry> => {
      setError(null);
      try {
        const activeGroupId = resolveActiveGroupId();
        const payload = {
          ...entry,
          recordedBy: entry.recordedBy || currentUser?.fullName || currentUser?.username || 'Treasurer',
          groupId: (entry as any).groupId || activeGroupId,
        } as any;
        const result = await adapterRef.current.addFundEntry(payload);
        await refreshData();
        return result;
      } catch (err: any) {
        const msg = err?.message || 'Failed to add fund entry.';
        setError(msg);
        throw err;
      }
    },
    [currentUser, refreshData, resolveActiveGroupId]
  );

  /**
   * Ledger corrections are treasurer-only. The UI hides the controls for
   * members, and this guard keeps the rule true for any other caller.
   */
  const assertTreasurer = useCallback(
    (action: string) => {
      if (currentUser?.role !== 'treasurer') {
        throw new Error(`Only the treasurer can ${action}.`);
      }
    },
    [currentUser]
  );

  const updateFundEntry = useCallback(
    async (
      id: string,
      input: Omit<FundEntryEditInput, 'editedBy'>
    ): Promise<FundEntry> => {
      setError(null);
      assertTreasurer('edit ledger entries');
      const adapter = adapterRef.current;
      if (!adapter.updateFundEntry) {
        throw new Error('Editing ledger entries is not supported by the active data source.');
      }
      try {
        const result = await adapter.updateFundEntry(id, {
          ...input,
          editedBy: currentUser?.fullName || currentUser?.username || 'Treasurer',
        });
        await refreshData();
        return result;
      } catch (err: any) {
        const msg = err?.message || 'Failed to edit ledger entry.';
        setError(msg);
        throw err;
      }
    },
    [assertTreasurer, currentUser, refreshData]
  );

  const voidFundEntry = useCallback(
    async (id: string, reason: string): Promise<FundEntry> => {
      setError(null);
      assertTreasurer('void ledger entries');
      const adapter = adapterRef.current;
      if (!adapter.voidFundEntry) {
        throw new Error('Voiding ledger entries is not supported by the active data source.');
      }
      const entry = fundEntries.find((row) => row.id === id);
      if (!entry) {
        throw new Error('Ledger entry not found.');
      }
      // Same rule the modal enforces, so a bypassed UI cannot desync a loan or
      // an approved share request from its ledger row.
      const blockReason = getVoidBlockReason(entry, shareRequests);
      if (blockReason) {
        throw new Error(blockReason);
      }
      try {
        const result = await adapter.voidFundEntry(id, {
          reason,
          voidedBy: currentUser?.fullName || currentUser?.username || 'Treasurer',
        });
        await refreshData();
        return result;
      } catch (err: any) {
        const msg = err?.message || 'Failed to void ledger entry.';
        setError(msg);
        throw err;
      }
    },
    [assertTreasurer, currentUser, fundEntries, shareRequests, refreshData]
  );

  const restoreFundEntry = useCallback(
    async (id: string, reason: string): Promise<FundEntry> => {
      setError(null);
      assertTreasurer('restore voided ledger entries');
      const adapter = adapterRef.current;
      if (!adapter.restoreFundEntry) {
        throw new Error('Restoring ledger entries is not supported by the active data source.');
      }
      const entry =
        voidedFundEntries.find((row) => row.id === id) ||
        fundEntries.find((row) => row.id === id);
      if (!entry) {
        throw new Error('Ledger entry not found.');
      }
      const blockReason = getRestoreBlockReason(entry, voidedShareRequests);
      if (blockReason) {
        throw new Error(blockReason);
      }
      try {
        const result = await adapter.restoreFundEntry(id, {
          reason,
          restoredBy: currentUser?.fullName || currentUser?.username || 'Treasurer',
        });
        await refreshData();
        return result;
      } catch (err: any) {
        const msg = err?.message || 'Failed to restore ledger entry.';
        setError(msg);
        throw err;
      }
    },
    [assertTreasurer, currentUser, voidedFundEntries, voidedShareRequests, fundEntries, refreshData]
  );

  const createAnnouncement = useCallback(
    async (input: {
      title: string;
      message: string;
      category: AnnouncementCategory;
    }): Promise<Announcement> => {
      setError(null);
      try {
        if (!adapterRef.current.createAnnouncement) {
          throw new Error('Announcements are not supported by this adapter.');
        }
        const createdBy = currentUser?.fullName || currentUser?.username || 'Treasurer';
        const result = await adapterRef.current.createAnnouncement({
          ...input,
          createdBy,
          groupId: resolveActiveGroupId(),
        });
        await refreshData();
        return result;
      } catch (err: any) {
        const msg = err?.message || 'Failed to post announcement.';
        setError(msg);
        throw err;
      }
    },
    [currentUser, refreshData, resolveActiveGroupId]
  );

  const deleteAnnouncement = useCallback(
    async (id: string): Promise<void> => {
      setError(null);
      try {
        if (!adapterRef.current.deleteAnnouncement) {
          throw new Error('Deleting announcements is not supported by this adapter.');
        }
        await adapterRef.current.deleteAnnouncement(id);
        await refreshData();
      } catch (err: any) {
        const msg = err?.message || 'Failed to remove announcement.';
        setError(msg);
        throw err;
      }
    },
    [refreshData]
  );

  const requestMemberShares = useCallback(
    async (
      sharesCount: number,
      notes?: string,
      referenceNo?: string,
      requestType: import('../types').ShareRequestType = 'paid'
    ): Promise<ShareRequest> => {
      setError(null);
      try {
        if (!currentUser) {
          throw new Error('You must be signed in to request shares.');
        }
        if (settings.groupType !== 'coop' && !isShareEnrollmentWindowOpen(new Date())) {
          throw new Error(
            'Members can only request shares during the annual enrollment window (December 15 to December 31).'
          );
        }
        const normalizedShares = Math.round(Number(sharesCount) * 100) / 100;
        if (!Number.isFinite(normalizedShares) || normalizedShares <= 0 || normalizedShares > 500) {
          throw new Error('Enter a valid number of shares (between 0.5 and 500).');
        }
        if (!adapterRef.current.createShareRequest) {
          throw new Error('Share request workflow is not available on this adapter.');
        }

        const shareValue = settings.shareValue || 2000;
        const interestRate = settings.defaultMonthlyInterestRate ?? 10.0;
        const result = await adapterRef.current.createShareRequest({
          memberId: currentUser.id,
          memberName: currentUser.fullName,
          sharesCount: normalizedShares,
          perShareValue: shareValue,
          requestType,
          interestRate,
          referenceNo,
          notes,
          groupId: resolveActiveGroupId(),
        } as any);
        await refreshData();
        return result;
      } catch (err: any) {
        const msg = err?.message || 'Failed to submit share request.';
        setError(msg);
        throw err;
      }
    },
    [currentUser, settings.shareValue, settings.defaultMonthlyInterestRate, refreshData, resolveActiveGroupId]
  );

  const cancelShareRequest = useCallback(
    async (id: string): Promise<ShareRequest> => {
      setError(null);
      try {
        if (!adapterRef.current.cancelShareRequest) {
          throw new Error('Share request cancellation is not available.');
        }
        const result = await adapterRef.current.cancelShareRequest(id, currentUser?.id);
        await refreshData();
        return result;
      } catch (err: any) {
        const msg = err?.message || 'Failed to cancel share request.';
        setError(msg);
        throw err;
      }
    },
    [currentUser, refreshData]
  );

  const reviewShareRequest = useCallback(
    async (
      id: string,
      action: 'approved' | 'rejected',
      reviewNotes?: string,
      paymentDate?: string
    ): Promise<ShareRequest> => {
      setError(null);
      try {
        if (!adapterRef.current.reviewShareRequest) {
          throw new Error('Share request review is not available.');
        }
        const reviewerName =
          currentUser?.fullName || currentUser?.username || 'Treasurer';
        const result = await adapterRef.current.reviewShareRequest(
          id,
          action,
          reviewerName,
          reviewNotes,
          paymentDate
        );
        await refreshData();
        return result;
      } catch (err: any) {
        const msg = err?.message || 'Failed to review share request.';
        setError(msg);
        throw err;
      }
    },
    [currentUser, refreshData]
  );

  const updateShareRequest = useCallback(
    async (
      id: string,
      input: Omit<ShareRequestEditInput, 'editedBy'>
    ): Promise<ShareRequest> => {
      setError(null);
      assertTreasurer('edit share requests');
      const adapter = adapterRef.current;
      if (!adapter.updateShareRequest) {
        throw new Error('Editing share requests is not supported by the active data source.');
      }
      try {
        const result = await adapter.updateShareRequest(id, {
          ...input,
          editedBy: currentUser?.fullName || currentUser?.username || 'Treasurer',
        });
        await refreshData();
        return result;
      } catch (err: any) {
        setError(err?.message || 'Failed to edit share request.');
        throw err;
      }
    },
    [assertTreasurer, currentUser, refreshData]
  );

  const voidShareRequest = useCallback(
    async (id: string, reason: string): Promise<ShareRequest> => {
      setError(null);
      assertTreasurer('void share requests');
      const adapter = adapterRef.current;
      if (!adapter.voidShareRequest) {
        throw new Error('Voiding share requests is not supported by the active data source.');
      }
      const request = shareRequests.find((item) => item.id === id);
      if (!request) {
        throw new Error('Share request not found.');
      }
      const blockReason = getShareRequestVoidBlockReason(
        request,
        members.find((item) => item.id === request.memberId)
      );
      if (blockReason) {
        throw new Error(blockReason);
      }
      try {
        const result = await adapter.voidShareRequest(id, {
          reason,
          voidedBy: currentUser?.fullName || currentUser?.username || 'Treasurer',
        });
        await refreshData();
        return result;
      } catch (err: any) {
        setError(err?.message || 'Failed to void share request.');
        throw err;
      }
    },
    [assertTreasurer, currentUser, shareRequests, members, refreshData]
  );

  const settleCommittedShares = useCallback(
    async (
      memberId: string,
      sharesToSettle?: number,
      referenceNo?: string,
      notes?: string,
      paymentDate?: string
    ): Promise<FundEntry> => {
      setError(null);
      try {
        if (!adapterRef.current.settleCommittedShares) {
          throw new Error('Settling committed shares is not available on this adapter.');
        }
        const recordedBy =
          currentUser?.fullName || currentUser?.username || 'Treasurer';
        const result = await adapterRef.current.settleCommittedShares({
          memberId,
          sharesToSettle,
          recordedBy,
          referenceNo,
          notes,
          paymentDate,
          groupId: resolveActiveGroupId(),
        } as any);
        await refreshData();
        return result;
      } catch (err: any) {
        const msg = err?.message || 'Failed to settle committed shares.';
        setError(msg);
        throw err;
      }
    },
    [currentUser, refreshData, resolveActiveGroupId]
  );

  const addCommittedSharesForMember = useCallback(
    async (input: {
      memberId: string;
      sharesCount: number;
      paidNow: boolean;
      referenceNo?: string;
      notes?: string;
      paymentDate?: string;
    }): Promise<ShareRequest> => {
      setError(null);
      try {
        const target = members.find((m) => m.id === input.memberId);
        if (!target) {
          throw new Error('Member not found.');
        }
        const normalizedShares = Math.round(Number(input.sharesCount) * 100) / 100;
        if (!Number.isFinite(normalizedShares) || normalizedShares <= 0 || normalizedShares > 500) {
          throw new Error('Enter a valid number of shares (between 0.5 and 500).');
        }
        if (!adapterRef.current.treasurerAddCommittedShares) {
          throw new Error('Adding committed shares is not supported by this adapter.');
        }
        const recordedBy =
          currentUser?.fullName || currentUser?.username || 'Treasurer';
        const result = await adapterRef.current.treasurerAddCommittedShares({
          memberId: target.id,
          memberName: target.fullName,
          sharesCount: normalizedShares,
          paidNow: input.paidNow,
          recordedBy,
          referenceNo: input.referenceNo,
          notes: input.notes,
          paymentDate: input.paymentDate,
          groupId: resolveActiveGroupId(),
        } as any);
        await refreshData();
        return result;
      } catch (err: any) {
        const msg = err?.message || 'Failed to add committed shares.';
        setError(msg);
        throw err;
      }
    },
    [members, currentUser, refreshData, resolveActiveGroupId]
  );

  const createLoanApplication = useCallback(
    async (
      app: Omit<LoanApplication, 'id' | 'status' | 'appliedDate'> & {
        appliedDate?: string;
        bypassShareRequirement?: boolean;
      }
    ): Promise<LoanApplication> => {
      setError(null);
      try {
        if (app.appliedDate) {
          const dateErr = validatePaymentDate(app.appliedDate);
          if (dateErr) throw new Error(dateErr);
        }
        const { bypassShareRequirement, ...appPayload } = app;
        const isCoopTreasurer = settings.groupType === 'coop' && currentUser?.role === 'treasurer';
        const allowBypass =
          currentUser?.role === 'treasurer' && (Boolean(bypassShareRequirement) || isCoopTreasurer);
        const borrower = members.find((m) => m.id === appPayload.borrowerId);
        // If a new non-member borrower was just registered before this call, `members` state
        // may not have re-rendered yet; treat them as an active non-member when treasurer bypasses.
        const effectiveBorrower =
          borrower ??
          (allowBypass
            ? ({
                id: appPayload.borrowerId,
                fullName: appPayload.borrowerName,
                status: 'active',
                isNonMember: true,
              } as UserProfile)
            : undefined);
        if (effectiveBorrower?.status === 'suspended') {
          throw new Error('This member account is suspended and cannot apply for a loan.');
        }
        if (!isCoopTreasurer) {
          const creditSummary = getMemberCreditSummary(
            effectiveBorrower,
            loans,
            applications,
            settings.memberLoanLimit,
            { fundEntries, settings, bypassShareRequirement: allowBypass }
          );
          if (creditSummary.blockReason) {
            throw new Error(creditSummary.blockReason);
          }
          if (
            Number.isFinite(creditSummary.maxLoanableAmount) &&
            appPayload.requestedAmount > creditSummary.maxLoanableAmount
          ) {
            if (creditSummary.availableFund < creditSummary.availableCredit) {
              throw new Error(
                `Requested amount (${formatCurrency(appPayload.requestedAmount, settings.currencySymbol)}) exceeds available treasury fund (${formatCurrency(creditSummary.availableFund, settings.currencySymbol)}).`
              );
            }
            throw new Error(
              `Requested amount (${formatCurrency(appPayload.requestedAmount, settings.currencySymbol)}) exceeds available credit limit (${formatCurrency(creditSummary.availableCredit, settings.currencySymbol)}).`
            );
          }
        }

        if (appPayload.coMakerRequired && appPayload.coMakerId) {
          const coMakerEligibility = getEligibleCoMakers(
            members,
            appPayload.borrowerId,
            fundEntries,
            loans,
            new Date(),
            applications,
            MAX_CO_MAKER_LOANS
          ).find((c) => c.member.id === appPayload.coMakerId);
          if (coMakerEligibility && !coMakerEligibility.isEligible) {
            throw new Error(
              coMakerEligibility.reasons[0] ||
                `Nominated co-maker is not eligible (maximum ${MAX_CO_MAKER_LOANS} co-makered loans).`
            );
          }
        }

        const activeGroupId = resolveActiveGroupId();
        if (!activeGroupId) {
          throw new Error('Create or select a group in My Groups before submitting a loan application.');
        }

        const result = await adapterRef.current.createLoanApplication({
          ...appPayload,
          groupId: (appPayload as any).groupId || activeGroupId,
        } as any);
        await refreshData();
        return result;
      } catch (err: any) {
        const msg = err?.message || 'Failed to submit loan application.';
        setError(msg);
        throw err;
      }
    },
    [currentUser, members, loans, applications, fundEntries, settings, refreshData, resolveActiveGroupId]
  );

  const updateApplicationStatus = useCallback(
    async (
      id: string,
      status: ApplicationStatus,
      notes?: string,
      options?: { bypassShareRequirement?: boolean }
    ): Promise<LoanApplication> => {
      setError(null);
      try {
        if (status === 'approved') {
          const targetApp = applications.find((a) => a.id === id);
          if (targetApp) {
            if (targetApp.coMakerRequired && targetApp.coMakerStatus !== 'accepted') {
              throw new Error('Cannot approve: Nominated co-maker has not yet accepted the endorsement.');
            }
            const allowBypass = currentUser?.role === 'treasurer' && Boolean(options?.bypassShareRequirement);
            const borrower = members.find((m) => m.id === targetApp.borrowerId);
            const otherApps = applications.filter((a) => a.id !== id);
            const creditSummary = getMemberCreditSummary(
              borrower,
              loans,
              otherApps,
              settings.memberLoanLimit,
              { fundEntries, settings, bypassShareRequirement: allowBypass }
            );
            if (creditSummary.blockReason) {
              throw new Error(`Cannot approve: ${creditSummary.blockReason}`);
            }
            if (
              Number.isFinite(creditSummary.maxLoanableAmount) &&
              targetApp.requestedAmount > creditSummary.maxLoanableAmount
            ) {
              if (creditSummary.availableFund < creditSummary.availableCredit) {
                throw new Error(
                  `Cannot approve: requested amount exceeds available treasury fund (${formatCurrency(creditSummary.availableFund, settings.currencySymbol)}).`
                );
              }
              throw new Error(
                `Cannot approve: requested amount exceeds available credit limit (${formatCurrency(creditSummary.availableCredit, settings.currencySymbol)}).`
              );
            }
          }
        }

        const reviewerId = currentUser?.id;
        const result = await adapterRef.current.updateApplicationStatus(
          id,
          status,
          notes,
          reviewerId
        );
        await refreshData();
        return result;
      } catch (err: any) {
        const msg = err?.message || 'Failed to update application status.';
        setError(msg);
        throw err;
      }
    },
    [applications, members, loans, fundEntries, settings, currentUser, refreshData, resolveActiveGroupId]
  );

  const updateCoMakerStatus = useCallback(
    async (
      id: string,
      coMakerStatus: import('../types').CoMakerStatus,
      notes?: string
    ): Promise<LoanApplication> => {
      setError(null);
      try {
        if (coMakerStatus === 'accepted') {
          const targetApp = applications.find((a) => a.id === id);
          if (targetApp?.coMakerId) {
            const otherApps = applications.filter((a) => a.id !== id);
            const coMakerCheck = getEligibleCoMakers(
              members,
              targetApp.borrowerId,
              fundEntries,
              loans,
              new Date(),
              otherApps,
              MAX_CO_MAKER_LOANS
            ).find((c) => c.member.id === targetApp.coMakerId);
            if (coMakerCheck && coMakerCheck.activeCoMakerCount >= MAX_CO_MAKER_LOANS) {
              throw new Error(
                `Cannot accept: Co-maker has already reached the maximum limit of ${MAX_CO_MAKER_LOANS} active/pending co-makered loans.`
              );
            }
          }
        }

        if (adapterRef.current.updateCoMakerStatus) {
          const result = await adapterRef.current.updateCoMakerStatus(id, coMakerStatus, notes);
          await refreshData();
          return result;
        } else {
          // Fallback if adapter does not implement updateCoMakerStatus
          const targetApp = applications.find((a) => a.id === id);
          if (!targetApp) throw new Error(`Application with id "${id}" not found`);
          const updatedNote = notes ? `[CO_MAKER:${coMakerStatus}] ${notes}` : `[CO_MAKER:${coMakerStatus}]`;
          const result = await adapterRef.current.updateApplicationStatus(
            id,
            targetApp.status,
            updatedNote
          );
          await refreshData();
          return result;
        }
      } catch (err: any) {
        const msg = err?.message || 'Failed to update co-maker status.';
        setError(msg);
        throw err;
      }
    },
    [applications, members, fundEntries, loans, refreshData]
  );

  const disburseLoan = useCallback(
    async (
      applicationId: string,
      options?: import('../types').DisbursementOptions
    ): Promise<Loan> => {
      setError(null);
      try {
        const targetApp = applications.find((a) => a.id === applicationId);
        const isCoopTreasurer = settings.groupType === 'coop' && currentUser?.role === 'treasurer';
        if (targetApp && !isCoopTreasurer) {
          const allowBypass = currentUser?.role === 'treasurer' && Boolean(options?.bypassShareRequirement);
          const borrower = members.find((m) => m.id === targetApp.borrowerId);
          const otherApps = applications.filter((a) => a.id !== applicationId);
          const creditSummary = getMemberCreditSummary(
            borrower,
            loans,
            otherApps,
            settings.memberLoanLimit,
            { fundEntries, settings, bypassShareRequirement: allowBypass }
          );
          if (creditSummary.blockReason) {
            throw new Error(`Cannot disburse: ${creditSummary.blockReason}`);
          }
          if (
            Number.isFinite(creditSummary.maxLoanableAmount) &&
            targetApp.requestedAmount > creditSummary.maxLoanableAmount
          ) {
            if (creditSummary.availableFund < creditSummary.availableCredit) {
              throw new Error(
                `Cannot disburse: requested amount exceeds available treasury fund (${formatCurrency(creditSummary.availableFund, settings.currencySymbol)}).`
              );
            }
            throw new Error(
              `Cannot disburse: requested amount exceeds available credit limit (${formatCurrency(creditSummary.availableCredit, settings.currencySymbol)}).`
            );
          }
        }

        const recordedBy =
          currentUser?.fullName || currentUser?.username || 'Maria Santos (Treasurer)';
        const result = await adapterRef.current.disburseLoan(applicationId, recordedBy, {
          ...options,
          groupId: targetApp?.groupId || resolveActiveGroupId(),
        } as any);
        await refreshData();
        return result;
      } catch (err: any) {
        const msg = err?.message || 'Failed to disburse loan.';
        setError(msg);
        throw err;
      }
    },
    [applications, members, loans, fundEntries, settings, currentUser, refreshData, resolveActiveGroupId]
  );

  const recordPayment = useCallback(
    async (payment: Omit<LoanPayment, 'id'>): Promise<LoanPayment> => {
      setError(null);
      try {
        const paymentPayload = {
          ...payment,
          groupId: (payment as any).groupId || resolveActiveGroupId(),
          recordedBy:
            payment.recordedBy ||
            currentUser?.fullName ||
            currentUser?.username ||
            'Maria Santos (Treasurer)',
        } as any;
        const result = await adapterRef.current.recordPayment(paymentPayload);
        await refreshData();
        return result;
      } catch (err: any) {
        const msg = err?.message || 'Failed to record payment.';
        setError(msg);
        throw err;
      }
    },
    [currentUser, refreshData, resolveActiveGroupId]
  );

  const getPayments = useCallback(
    async (
      loanId?: string,
      options?: { includeVoided?: boolean }
    ): Promise<LoanPayment[]> => {
      setError(null);
      try {
        return await adapterRef.current.getPayments(loanId, options);
      } catch (err: any) {
        const msg = err?.message || 'Failed to retrieve payments.';
        setError(msg);
        throw err;
      }
    },
    []
  );

  const updateLoan = useCallback(
    async (id: string, input: Omit<LoanEditInput, 'editedBy'>): Promise<Loan> => {
      setError(null);
      assertTreasurer('edit loans');
      const adapter = adapterRef.current;
      if (!adapter.updateLoan) {
        throw new Error('Editing loans is not supported by the active data source.');
      }
      try {
        const result = await adapter.updateLoan(id, {
          ...input,
          editedBy: currentUser?.fullName || currentUser?.username || 'Treasurer',
        });
        await refreshData();
        return result;
      } catch (err: any) {
        const msg = err?.message || 'Failed to update loan.';
        setError(msg);
        throw err;
      }
    },
    [assertTreasurer, currentUser, refreshData]
  );

  const voidLoan = useCallback(
    async (id: string, reason: string): Promise<Loan> => {
      setError(null);
      assertTreasurer('void loans');
      const adapter = adapterRef.current;
      if (!adapter.voidLoan) {
        throw new Error('Voiding loans is not supported by the active data source.');
      }
      const loan = loans.find((item) => item.id === id);
      if (!loan) {
        throw new Error('Loan not found.');
      }
      const blockReason = getLoanVoidBlockReason(loan);
      if (blockReason) {
        throw new Error(blockReason);
      }
      try {
        const result = await adapter.voidLoan(id, {
          reason,
          voidedBy: currentUser?.fullName || currentUser?.username || 'Treasurer',
        });
        await refreshData();
        return result;
      } catch (err: any) {
        const msg = err?.message || 'Failed to void loan.';
        setError(msg);
        throw err;
      }
    },
    [assertTreasurer, currentUser, loans, refreshData]
  );

  const voidLoanPayment = useCallback(
    async (id: string, reason: string): Promise<LoanPayment> => {
      setError(null);
      assertTreasurer('void loan payments');
      const adapter = adapterRef.current;
      if (!adapter.voidLoanPayment) {
        throw new Error('Voiding loan payments is not supported by the active data source.');
      }
      try {
        const result = await adapter.voidLoanPayment(id, {
          reason,
          voidedBy: currentUser?.fullName || currentUser?.username || 'Treasurer',
        });
        await refreshData();
        return result;
      } catch (err: any) {
        const msg = err?.message || 'Failed to void loan payment.';
        setError(msg);
        throw err;
      }
    },
    [assertTreasurer, currentUser, refreshData]
  );

  const updateSettings = useCallback(
    async (newSettings: Partial<AppSettings>): Promise<AppSettings> => {
      setError(null);
      try {
        let payload: Partial<AppSettings> = newSettings;
        // Policy updates (dividend fee, loan limits, ...) are per group. When the
        // caller does not replace the whole groups list, write the change onto the
        // active group's entry so other groups' policies stay untouched.
        const activeGid = resolveActiveGroupId();
        const currentGroups: any[] = Array.isArray((settings as any)?.groups)
          ? ((settings as any).groups as any[])
          : [];
        const isSupabaseBacked =
          adapterRef.current === supabaseAdapter || dataSource === 'supabase';
        if (
          isSupabaseBacked &&
          !('groups' in newSettings) &&
          currentGroups.some((g) => g?.id === activeGid)
        ) {
          const policyKeys: (keyof AppSettings)[] = [
            'memberLoanLimit',
            'loanShareMultiplier',
            'treasuryReservePercent',
            'maxPoolConcentrationPercent',
            'treasurerFeePercent',
            'customDividendFees',
            'coMakerLoanThreshold',
            'shareValue',
            'defaultMonthlyInterestRate',
            'currencySymbol',
            'organizationName',
          ];
          const patch: Record<string, any> = {};
          let hasGroupPatch = false;
          for (const key of policyKeys) {
            if ((newSettings as any)[key] !== undefined) {
              patch[key === 'organizationName' ? 'name' : key] = (newSettings as any)[key];
              hasGroupPatch = true;
            }
          }
          if (hasGroupPatch) {
            const nextGroups = currentGroups.map((g) =>
              g.id === activeGid ? { ...g, ...patch } : g
            );
            payload = { ...newSettings, groups: nextGroups } as Partial<AppSettings>;
          }
        }
        const result = await adapterRef.current.updateSettings(payload);
        await refreshData();
        return result;
      } catch (err: any) {
        const msg = err?.message || 'Failed to update settings.';
        setError(msg);
        throw err;
      }
    },
    [refreshData, resolveActiveGroupId, settings, dataSource]
  );

  const updateMemberRole = useCallback(
    async (memberId: string, role: UserRole): Promise<void> => {
      setError(null);
      try {
        // Enforce single-treasurer invariant: demote any other treasurer before promoting a new one
        if (role === 'treasurer') {
          const otherTreasurers = members.filter(
            (m) => m.role === 'treasurer' && m.id !== memberId
          );
          for (const prev of otherTreasurers) {
            await adapterRef.current.updateProfileRole(prev.id, 'member');
          }
        }
        await adapterRef.current.updateProfileRole(memberId, role);
        await refreshData();
      } catch (err: any) {
        const msg = err?.message || 'Failed to update member role.';
        setError(msg);
        throw err;
      }
    },
    [members, refreshData]
  );

  const updateMemberCreditLimit = useCallback(
    async (memberId: string, creditLimit?: number): Promise<void> => {
      setError(null);
      try {
        const member = members.find((m) => m.id === memberId);
        if (!member) {
          throw new Error('Member not found.');
        }
        const normalizedLimit =
          creditLimit !== undefined && Number.isFinite(creditLimit) && creditLimit > 0
            ? Math.round(creditLimit * 100) / 100
            : undefined;
        await adapterRef.current.createProfile({
          ...member,
          creditLimit: normalizedLimit,
        });
        await refreshData();
      } catch (err: any) {
        const msg = err?.message || 'Failed to update member credit limit.';
        setError(msg);
        throw err;
      }
    },
    [members, refreshData]
  );

  const updateMemberProfile = useCallback(
    async (
      memberId: string,
      input: Omit<MemberEditInput, 'editedBy'>
    ): Promise<UserProfile> => {
      setError(null);
      assertTreasurer('edit member profiles');
      const adapter = adapterRef.current;
      if (!adapter.updateMemberProfile) {
        throw new Error('Editing member profiles is not supported by the active data source.');
      }
      try {
        const result = await adapter.updateMemberProfile(memberId, {
          ...input,
          editedBy: currentUser?.fullName || currentUser?.username || 'Treasurer',
        });
        await refreshData();
        return result;
      } catch (err: any) {
        const msg = err?.message || 'Failed to update member profile.';
        setError(msg);
        throw err;
      }
    },
    [assertTreasurer, currentUser, refreshData]
  );

  const suspendMember = useCallback(
    async (memberId: string, reason: string): Promise<UserProfile> => {
      setError(null);
      assertTreasurer('suspend members');
      const adapter = adapterRef.current;
      if (!adapter.updateMemberStatus) {
        throw new Error('Suspending members is not supported by the active data source.');
      }
      const member = members.find((m) => m.id === memberId);
      if (!member) {
        throw new Error('Member not found.');
      }
      const blockReason = getSuspendBlockReason(member, {
        currentUserId: currentUser?.id,
        loans,
        applications,
        shareRequests,
      });
      if (blockReason) {
        throw new Error(blockReason);
      }
      try {
        const result = await adapter.updateMemberStatus(memberId, {
          status: 'suspended',
          reason,
          changedBy: currentUser?.fullName || currentUser?.username || 'Treasurer',
        });
        await refreshData();
        return result;
      } catch (err: any) {
        const msg = err?.message || 'Failed to suspend member.';
        setError(msg);
        throw err;
      }
    },
    [assertTreasurer, currentUser, members, loans, applications, shareRequests, refreshData]
  );

  const reactivateMember = useCallback(
    async (memberId: string, reason: string): Promise<UserProfile> => {
      setError(null);
      assertTreasurer('reactivate members');
      const adapter = adapterRef.current;
      if (!adapter.updateMemberStatus) {
        throw new Error('Reactivating members is not supported by the active data source.');
      }
      const member = members.find((m) => m.id === memberId);
      if (!member) {
        throw new Error('Member not found.');
      }
      const blockReason = getReactivateBlockReason(member);
      if (blockReason) {
        throw new Error(blockReason);
      }
      try {
        const result = await adapter.updateMemberStatus(memberId, {
          status: 'active',
          reason,
          changedBy: currentUser?.fullName || currentUser?.username || 'Treasurer',
        });
        await refreshData();
        return result;
      } catch (err: any) {
        const msg = err?.message || 'Failed to reactivate member.';
        setError(msg);
        throw err;
      }
    },
    [assertTreasurer, currentUser, members, refreshData]
  );

  const enrollMember = useCallback(
    async (input: EnrollMemberInput): Promise<UserProfile> => {
      setError(null);
      try {
        const shareValue = settings.shareValue || 2000;
        const sharesCount = Math.max(0, Number(input.sharesCount) || 0);
        const capitalAmount = Math.round(sharesCount * shareValue * 100) / 100;
        const joinedDate = input.joinedDate || toISODateString(new Date());
        const dateError = validatePaymentDate(joinedDate);
        if (dateError) throw new Error(dateError);

        const firstName = input.firstName.trim();
        const lastName = input.lastName.trim();
        const fullName = `${firstName} ${lastName}`.trim();

        const generated = generateMemberCredentials(firstName, lastName, input.phoneNumber);
        const baseSlug = (
          input.username?.trim()
            ? input.username
                .trim()
                .toLowerCase()
                .replace(/[^a-z0-9._-]+/g, '_')
                .replace(/^_+|_+$/g, '')
            : generated.username
        ) || 'member';
        const hasCollision = members.some((m) => m.username.toLowerCase() === baseSlug);
        const username = hasCollision
          ? `${baseSlug}_${Math.floor(100 + Math.random() * 900)}`
          : baseSlug;

        const id =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `00000000-0000-4000-8000-${Date.now().toString().padStart(12, '0').slice(-12)}`;

        const isCommittedPaidNow =
          input.enrollmentMode === 'committed' && input.advanceInterestPaidNow !== false;

        const activeGroupId = resolveActiveGroupId();
        if (!activeGroupId) {
          throw new Error('Create or select a group in My Groups before enrolling a member.');
        }

        const newProfile: UserProfile = {
          id,
          groupId: activeGroupId,
          username,
          generatedPassword: generated.password,
          fullName,
          firstName,
          lastName,
          address: input.address?.trim() || undefined,
          role: 'member',
          phoneNumber: input.phoneNumber?.trim() || undefined,
          joinedDate,
          status: 'active',
          // Only activate committed shares immediately when advance interest is paid upfront;
          // if paying later, keep committedShares at 0 until advance interest payment is verified.
          committedShares: isCommittedPaidNow ? sharesCount : 0,
          committedCapital: isCommittedPaidNow ? capitalAmount : 0,
          creditLimit:
            input.creditLimit !== undefined && input.creditLimit > 0
              ? Math.round(input.creditLimit * 100) / 100
              : undefined,
        };

        const created = await adapterRef.current.createProfile(newProfile);

        if (input.enrollmentMode === 'paid' && capitalAmount > 0) {
          await adapterRef.current.addFundEntry({
            type: 'contribution',
            amount: capitalAmount,
            sharesCount,
            direction: 'inflow',
            memberId: created.id,
            memberName: created.fullName,
            recordedBy: currentUser?.id || currentUser?.fullName || 'Treasurer',
            description:
              input.notes?.trim() ||
              `Initial share capital (${sharesCount} ${sharesCount === 1 ? 'share' : 'shares'})`,
            date: joinedDate,
            groupId: activeGroupId,
          } as any);
        } else if (input.enrollmentMode === 'committed' && capitalAmount > 0) {
          if (isCommittedPaidNow) {
            const interestRate = settings.defaultMonthlyInterestRate ?? 10.0;
            const advanceInterest =
              Math.round(capitalAmount * (interestRate / 100) * 100) / 100;
            if (advanceInterest > 0) {
              await adapterRef.current.addFundEntry({
                type: 'deposit',
                amount: advanceInterest,
                direction: 'inflow',
                memberId: created.id,
                memberName: created.fullName,
                recordedBy: currentUser?.id || currentUser?.fullName || 'Treasurer',
                category: SHARE_LEDGER_CATEGORY.advanceInterest,
                sharesCount,
                description: describeWithNote(
                  `Advance interest for committed shares (${sharesCount} ${sharesCount === 1 ? 'share' : 'shares'} @ ${interestRate}%)`,
                  input.notes
                ),
                date: joinedDate,
                groupId: activeGroupId,
              } as any);
            }
          } else if (adapterRef.current.treasurerAddCommittedShares) {
            await adapterRef.current.treasurerAddCommittedShares({
              memberId: created.id,
              memberName: created.fullName,
              sharesCount,
              paidNow: false,
              recordedBy: currentUser?.fullName || currentUser?.username || 'Treasurer',
              notes: input.notes?.trim() || PENDING_INTEREST_NOTE,
              paymentDate: joinedDate,
              groupId: activeGroupId,
            } as any);
          }
        }

        await refreshData();
        return created;
      } catch (err: any) {
        const msg = err?.message || 'Failed to enroll member.';
        setError(msg);
        throw err;
      }
    },
    [settings.shareValue, settings.defaultMonthlyInterestRate, members, currentUser, refreshData, resolveActiveGroupId]
  );

  const createNonMemberBorrower = useCallback(
    async (input: {
      fullName: string;
      phoneNumber?: string;
      address?: string;
      sponsorMemberId?: string;
      sponsorMemberName?: string;
    }): Promise<UserProfile> => {
      setError(null);
      assertTreasurer('register non-member borrowers');
      const fullName = input.fullName.trim();
      if (fullName.length < 2) {
        throw new Error('Non-member borrower full name is required.');
      }
      const activeGroupId = resolveActiveGroupId();
      if (!activeGroupId) {
        throw new Error('Create or select a group in My Groups before registering a non-member loan.');
      }
      try {
        const parts = fullName.split(/\s+/).filter(Boolean);
        const firstName = parts[0] || fullName;
        const lastName = parts.slice(1).join(' ') || undefined;
        const slug =
          fullName
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 18) || 'borrower';
        const username = `ext_${slug}_${Math.floor(1000 + Math.random() * 9000)}`;
        const id =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `00000000-0000-4000-8000-${Date.now().toString().padStart(12, '0').slice(-12)}`;

        const newProfile: UserProfile = {
          id,
          groupId: activeGroupId,
          username,
          fullName,
          firstName,
          lastName,
          address: input.address?.trim() || undefined,
          phoneNumber: input.phoneNumber?.trim() || undefined,
          role: 'member',
          isNonMember: true,
          sponsorMemberId: input.sponsorMemberId || undefined,
          sponsorMemberName: input.sponsorMemberName?.trim() || undefined,
          joinedDate: toISODateString(new Date()),
          status: 'active',
          committedShares: 0,
          committedCapital: 0,
        };

        const created = await adapterRef.current.createProfile(newProfile);
        await refreshData();
        return created;
      } catch (err: any) {
        const msg = err?.message || 'Failed to register non-member borrower.';
        setError(msg);
        throw err;
      }
    },
    [assertTreasurer, refreshData, resolveActiveGroupId]
  );

  const resetToMockData = useCallback(async (): Promise<void> => {
    setError(null);
    try {
      await adapterRef.current.resetToMockData();
      await refreshData();
    } catch (err: any) {
      const msg = err?.message || 'Failed to reset mock data.';
      setError(msg);
      throw err;
    }
  }, [refreshData]);

  const setDataSource = useCallback(
    async (source: DataSourceType): Promise<void> => {
      setError(null);
      if (source === 'supabase' && !isSupabaseConfigured()) {
        const errorMsg =
          'Supabase is not configured. Please supply VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.';
        setError(errorMsg);
        throw new Error(errorMsg);
      }

      setDataSourceState(source);
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem(DATA_SOURCE_STORAGE_KEY, source);
        }
      } catch {}

      if (initialAdapter) {
        adapterRef.current = initialAdapter;
      } else {
        adapterRef.current = source === 'supabase' ? supabaseAdapter : localStorageAdapter;
      }

      await refreshData();
    },
    [initialAdapter, refreshData]
  );

  const value = useMemo<DataContextValue>(
    () => ({
      fundEntries,
      voidedFundEntries,
      shareRequests,
      voidedShareRequests,
      announcements,
      loans,
      voidedLoans,
      applications,
      members,
      settings,
      groupRestriction,
      dataSource,
      isLoading,
      error,
      refreshData,
      addFundEntry,
      updateFundEntry,
      voidFundEntry,
      restoreFundEntry,
      createAnnouncement,
      deleteAnnouncement,
      requestMemberShares,
      cancelShareRequest,
      reviewShareRequest,
      updateShareRequest,
      voidShareRequest,
      settleCommittedShares,
      addCommittedSharesForMember,
      createLoanApplication,
      updateApplicationStatus,
      updateCoMakerStatus,
      disburseLoan,
      updateLoan,
      voidLoan,
      recordPayment,
      voidLoanPayment,
      getPayments,
      updateSettings,
      updateMemberRole,
      updateMemberCreditLimit,
      updateMemberProfile,
      suspendMember,
      reactivateMember,
      enrollMember,
      createNonMemberBorrower,
      resetToMockData,
      setDataSource,
    }),
    [
      fundEntries,
      voidedFundEntries,
      shareRequests,
      voidedShareRequests,
      announcements,
      loans,
      voidedLoans,
      applications,
      members,
      settings,
      groupRestriction,
      dataSource,
      isLoading,
      error,
      refreshData,
      addFundEntry,
      updateFundEntry,
      voidFundEntry,
      restoreFundEntry,
      createAnnouncement,
      deleteAnnouncement,
      requestMemberShares,
      cancelShareRequest,
      reviewShareRequest,
      updateShareRequest,
      voidShareRequest,
      settleCommittedShares,
      addCommittedSharesForMember,
      createLoanApplication,
      updateApplicationStatus,
      updateCoMakerStatus,
      disburseLoan,
      updateLoan,
      voidLoan,
      recordPayment,
      voidLoanPayment,
      getPayments,
      updateSettings,
      updateMemberRole,
      updateMemberCreditLimit,
      updateMemberProfile,
      suspendMember,
      reactivateMember,
      enrollMember,
      createNonMemberBorrower,
      resetToMockData,
      setDataSource,
    ]
  );

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
};

export function useData(): DataContextValue {
  const context = useContext(DataContext);
  if (!context) {
    throw new Error('useData must be used within a DataProvider');
  }
  return context;
}

export { DataContext };
