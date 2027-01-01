import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { DatabaseAdapter } from './databaseAdapter';
import type {
  UserProfile,
  UserRole,
  MemberEditInput,
  MemberStatusChangeInput,
  FundEntry,
  FundEntryAuditEvent,
  FundEntryEditInput,
  FundEntryVoidInput,
  FundEntryRestoreInput,
  ShareRequest,
  ShareRequestEditInput,
  ShareRequestVoidInput,
  ShareRequestStatus,
  Announcement,
  AnnouncementCategory,
  LoanApplication,
  ApplicationStatus,
  Loan,
  LoanEditInput,
  LoanVoidInput,
  LoanPayment,
  LoanPaymentVoidInput,
  AppSettings,
  HulugaGroup,
} from '../types';
import { calculateLoanSummary, parseLocalDate } from './interestEngine';
import { toISODateString } from '../utils/formatters';
import {
  appendFundEntryAuditEvent,
  getRestoreBlockReason,
  validateEditReason,
  validateRestoreReason,
  validateVoidReason,
} from '../utils/fundEntryGuards';
import {
  validateMemberEditReason,
  validateReactivateReason,
  validateSuspendReason,
} from '../utils/memberGuards';
import {
  canEditLoanTerms,
  getLoanPaymentVoidBlockReason,
  getLoanVoidBlockReason,
  matchDisbursementLedgerRow,
  matchRepaymentLedgerRow,
  validateLoanEditReason,
  validateLoanVoidReason,
} from '../utils/loanGuards';
import { validateShareEditReason, validateShareVoidReason } from '../utils/shareRequestGuards';
import { validatePaymentDate } from '../utils/shareEntry';

export interface SupabaseConfig {
  url?: string;
  anonKey?: string;
}

export class SupabaseNotConfiguredError extends Error {
  constructor(message = 'Supabase credentials are not configured or incomplete.') {
    super(message);
    this.name = 'SupabaseNotConfiguredError';
  }
}

/**
 * Resolves Supabase credentials from environment variables or browser localStorage overrides.
 */
export function getSupabaseCredentials(): SupabaseConfig {
  let url = '';
  let anonKey = '';

  try {
    if (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.MODE !== 'test') {
      url = (import.meta.env.VITE_SUPABASE_URL as string) || '';
      anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string) || '';
    }
  } catch {
    // env not available
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const storedUrl = window.localStorage.getItem('huluga_supabase_url');
      const storedKey = window.localStorage.getItem('huluga_supabase_anon_key');
      if (storedUrl) url = storedUrl;
      if (storedKey) anonKey = storedKey;
    }
  } catch {
    // storage not available
  }

  return { url: url.trim(), anonKey: anonKey.trim() };
}

let cachedClientKey = '';
let cachedSharedClient: SupabaseClient | null = null;

/**
 * Returns a shared SupabaseClient singleton for the current credentials so
 * AuthContext and SupabaseAdapter always share the exact same auth session.
 */
export function getSharedSupabaseClient(config?: SupabaseConfig): SupabaseClient | null {
  const creds = config ?? getSupabaseCredentials();
  if (!creds.url || !creds.anonKey) return null;
  const key = `${creds.url}::${creds.anonKey}`;
  if (!cachedSharedClient || cachedClientKey !== key) {
    cachedSharedClient = createClient(creds.url, creds.anonKey, {
      auth: {
        flowType: 'pkce',
        detectSessionInUrl: true,
        persistSession: true,
        autoRefreshToken: true,
      },
    });
    cachedClientKey = key;
  }
  return cachedSharedClient;
}

/**
 * Checks if Supabase URL and anon key are available.
 */
export function isSupabaseConfigured(): boolean {
  const { url, anonKey } = getSupabaseCredentials();
  return Boolean(url && anonKey && (url.startsWith('https://') || url.startsWith('http://')));
}

// Database row representations
interface DbProfile {
  id: string;
  group_id?: string | null;
  auth_user_id?: string | null;
  email?: string | null;
  username: string;
  full_name: string;
  first_name?: string | null;
  last_name?: string | null;
  address?: string | null;
  role: 'treasurer' | 'member';
  is_non_member?: boolean | null;
  avatar_url?: string | null;
  phone_number?: string | null;
  joined_date: string;
  status: 'active' | 'suspended';
  committed_shares?: number | null;
  committed_capital?: number | null;
  credit_limit?: number | null;
  generated_password?: string | null;
  edited_at?: string | null;
  edited_by?: string | null;
  edit_reason?: string | null;
  suspended_at?: string | null;
  suspended_by?: string | null;
  suspend_reason?: string | null;
}

interface DbFundEntry {
  id: string;
  type: string;
  amount: number;
  shares_count?: number | null;
  direction: 'inflow' | 'outflow';
  member_id?: string | null;
  member_name?: string | null;
  recorded_by: string;
  description: string;
  date: string;
  reference_no?: string | null;
  category?: string | null;
  principal_portion?: number | null;
  interest_portion?: number | null;
  voided?: boolean | null;
  voided_at?: string | null;
  voided_by?: string | null;
  void_reason?: string | null;
  edited_at?: string | null;
  edited_by?: string | null;
  edit_reason?: string | null;
  audit_trail?: FundEntryAuditEvent[] | null;
}

interface DbShareRequest {
  id: string;
  member_id: string;
  member_name: string;
  shares_count: number;
  per_share_value: number;
  amount: number;
  request_type?: import('../types').ShareRequestType | null;
  advance_interest_rate?: number | null;
  advance_interest_amount?: number | null;
  status: ShareRequestStatus;
  reference_no?: string | null;
  notes?: string | null;
  requested_date: string;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  review_notes?: string | null;
  fund_entry_id?: string | null;
  edited_at?: string | null;
  edited_by?: string | null;
  edit_reason?: string | null;
  voided?: boolean | null;
  voided_at?: string | null;
  voided_by?: string | null;
  void_reason?: string | null;
}

interface DbLoanApplication {
  id: string;
  borrower_id: string;
  borrower_name: string;
  requested_amount: number;
  purpose: string;
  monthly_interest_rate: number;
  status: ApplicationStatus;
  applied_date: string;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  review_notes?: string | null;
  co_maker_required?: boolean | null;
  co_maker_id?: string | null;
  co_maker_name?: string | null;
  co_maker_status?: import('../types').CoMakerStatus | null;
  co_maker_responded_at?: string | null;
  co_maker_notes?: string | null;
}

interface DbLoan {
  id: string;
  application_id?: string | null;
  borrower_id: string;
  borrower_name: string;
  principal_amount: number;
  monthly_interest_rate: number;
  interest_mode?: 'monthly' | 'fixed' | null;
  scheduled_interest?: number | null;
  loan_type?: string | null;
  application_no?: string | null;
  due_date?: string | null;
  start_date: string;
  status: 'active' | 'paid' | 'defaulted';
  principal_paid: number;
  interest_paid: number;
  last_payment_date?: string | null;
  notes?: string | null;
  co_maker_id?: string | null;
  co_maker_name?: string | null;
  edited_at?: string | null;
  edited_by?: string | null;
  edit_reason?: string | null;
  voided?: boolean | null;
  voided_at?: string | null;
  voided_by?: string | null;
  void_reason?: string | null;
}

interface DbLoanPayment {
  id: string;
  loan_id: string;
  borrower_id: string;
  recorded_by: string;
  amount: number;
  interest_portion: number;
  principal_portion: number;
  payment_date: string;
  reference_no?: string | null;
  notes?: string | null;
  edited_at?: string | null;
  edited_by?: string | null;
  edit_reason?: string | null;
  voided?: boolean | null;
  voided_at?: string | null;
  voided_by?: string | null;
  void_reason?: string | null;
  created_at?: string | null;
}

interface DbAppSettings {
  id: number;
  organization_name: string;
  currency_symbol: string;
  default_monthly_interest_rate: number;
  share_value?: number | null;
  member_loan_limit?: number | null;
  loan_share_multiplier?: number | null;
  treasury_reserve_percent?: number | null;
  max_pool_concentration_percent?: number | null;
  cycle_year?: number | null;
  treasurer_fee_percent?: number | null;
  custom_dividend_fees?: import('../types').DividendFee[] | null;
  co_maker_loan_threshold?: number | null;
  active_group_id?: string | null;
  groups?: import('../types').HulugaGroup[] | null;
}

interface DbAnnouncement {
  id: string;
  group_id?: string | null;
  title: string;
  message: string;
  category: AnnouncementCategory;
  is_active: boolean;
  created_by: string;
  created_at: string;
}

interface DbGroupRow {
  id: string;
  name: string;
  group_type?: 'huluga' | 'coop' | null;
  share_value: number | string | null;
  default_monthly_interest_rate: number | string | null;
  currency_symbol?: string | null;
  is_active?: boolean | null;
  owner_auth_user_id?: string | null;
  owner_profile_id?: string | null;
  created_at?: string | null;
}

// Mappers between snake_case database schema and camelCase domain types
function mapProfileFromDb(row: DbProfile): UserProfile {
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    groupId: (row as any).group_id ?? undefined,
    authUserId: (row as any).auth_user_id ?? undefined,
    email: (row as any).email ?? undefined,
    firstName: row.first_name || undefined,
    lastName: row.last_name || undefined,
    address: row.address || undefined,
    role: row.role,
    isNonMember: row.is_non_member ? true : undefined,
    sponsorMemberId: (row as any).sponsor_member_id || undefined,
    sponsorMemberName: (row as any).sponsor_member_name || undefined,
    avatarUrl: row.avatar_url || undefined,
    phoneNumber: row.phone_number || undefined,
    joinedDate: row.joined_date,
    status: row.status,
    committedShares: row.committed_shares != null ? Number(row.committed_shares) : undefined,
    committedCapital: row.committed_capital != null ? Number(row.committed_capital) : undefined,
    creditLimit: row.credit_limit != null ? Number(row.credit_limit) : undefined,
    generatedPassword: row.generated_password || undefined,
    editedAt: row.edited_at || undefined,
    editedBy: row.edited_by || undefined,
    editReason: row.edit_reason || undefined,
    suspendedAt: row.suspended_at || undefined,
    suspendedBy: row.suspended_by || undefined,
    suspendReason: row.suspend_reason || undefined,
  };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function resolveProfileUuid(
  client: SupabaseClient,
  candidate?: string | null,
  fallbackMemberId?: string | null
): Promise<string> {
  if (candidate && UUID_REGEX.test(candidate)) {
    return candidate;
  }

  try {
    const { data: authData } = await client.auth.getUser();
    const uid = authData?.user?.id;
    if (uid && UUID_REGEX.test(uid)) {
      const { data: ownProfiles } = await client
        .from('profiles')
        .select('id')
        .or(`id.eq.${uid},auth_user_id.eq.${uid}`)
        .limit(2);
      if (ownProfiles && ownProfiles.length > 0) {
        const exact = ownProfiles.find((p) => p.id === uid);
        return (exact?.id || ownProfiles[0].id) as string;
      }
    }
  } catch {
    // ignore auth lookup errors
  }

  if (candidate) {
    const cleanCandidate = candidate.trim();
    const { data: byUsername } = await client
      .from('profiles')
      .select('id')
      .eq('username', cleanCandidate)
      .limit(1);
    if (byUsername && byUsername[0]?.id) {
      return byUsername[0].id as string;
    }

    const { data: byFullName } = await client
      .from('profiles')
      .select('id')
      .eq('full_name', cleanCandidate)
      .limit(1);
    if (byFullName && byFullName[0]?.id) {
      return byFullName[0].id as string;
    }
  }

  const { data: treasurers } = await client
    .from('profiles')
    .select('id')
    .eq('role', 'treasurer')
    .limit(1);
  if (treasurers && treasurers[0]?.id) {
    return treasurers[0].id as string;
  }

  if (fallbackMemberId && UUID_REGEX.test(fallbackMemberId)) {
    return fallbackMemberId;
  }

  throw new Error(`Could not resolve a valid profile UUID for "${candidate || 'unknown'}".`);
}

/**
 * recorded_by holds a profile id, but the ledger is read by people. Resolve the
 * ids in one query so a row reads "by Maria Santos" instead of a bare UUID.
 */
async function resolveProfileLabels(
  client: SupabaseClient,
  ids: Array<string | null | undefined>
): Promise<Map<string, string>> {
  const unique = Array.from(
    new Set(ids.filter((id): id is string => Boolean(id) && UUID_REGEX.test(id as string)))
  );
  if (unique.length === 0) return new Map();

  const { data } = await client
    .from('profiles')
    .select('id, full_name, username')
    .in('id', unique);

  const labels = new Map<string, string>();
  for (const row of (data ?? []) as Array<{ id: string; full_name?: string; username?: string }>) {
    const label = row.full_name || row.username;
    if (label) labels.set(row.id, label);
  }
  return labels;
}

function mapFundEntryFromDb(row: DbFundEntry): FundEntry {
  return {
    id: row.id,
    groupId: (row as any).group_id ?? undefined,
    type: row.type as FundEntry['type'],
    amount: Number(row.amount),
    sharesCount: row.shares_count != null ? Number(row.shares_count) : undefined,
    direction: row.direction,
    memberId: row.member_id || undefined,
    memberName: row.member_name || undefined,
    recordedBy: row.recorded_by,
    description: row.description,
    date: row.date,
    referenceNo: row.reference_no || undefined,
    category: row.category || undefined,
    principalPortion:
      row.principal_portion != null ? Number(row.principal_portion) : undefined,
    interestPortion:
      row.interest_portion != null ? Number(row.interest_portion) : undefined,
    voided: Boolean(row.voided),
    voidedAt: row.voided_at || undefined,
    voidedBy: row.voided_by || undefined,
    voidReason: row.void_reason || undefined,
    editedAt: row.edited_at || undefined,
    editedBy: row.edited_by || undefined,
    editReason: row.edit_reason || undefined,
    auditTrail: Array.isArray(row.audit_trail) ? row.audit_trail : undefined,
  };
}

/**
 * Turns a PostgREST write error into something the treasurer can act on.
 * Corrections must never save without their who/when/why, so a database that
 * lacks the audit columns or functions gets an instruction, not a silent retry.
 */
function describeAuditWriteError(error: { message?: string; code?: string }): string {
  const message = error.message || 'Unknown error';
  if (
    // Column or function unknown to the API, or to the database itself.
    ['PGRST204', 'PGRST202', '42703', '42883'].includes(error.code || '') ||
    /does not exist|schema cache/i.test(message)
  ) {
    return 'Nothing was changed: the database still needs the edit/void update. In Settings, copy the "Database update" script, run it once in the Supabase SQL Editor, then try again.';
  }
  return message;
}

function mapShareRequestFromDb(row: DbShareRequest): ShareRequest {
  return {
    id: row.id,
    groupId: (row as any).group_id ?? undefined,
    memberId: row.member_id,
    memberName: row.member_name,
    sharesCount: Number(row.shares_count),
    perShareValue: Number(row.per_share_value),
    amount: Number(row.amount),
    requestType: row.request_type === 'committed' ? 'committed' : 'paid',
    advanceInterestRate:
      row.advance_interest_rate != null ? Number(row.advance_interest_rate) : 0,
    advanceInterestAmount:
      row.advance_interest_amount != null ? Number(row.advance_interest_amount) : 0,
    status: row.status,
    referenceNo: row.reference_no || undefined,
    notes: row.notes || undefined,
    requestedDate: row.requested_date,
    reviewedBy: row.reviewed_by || undefined,
    reviewedAt: row.reviewed_at || undefined,
    reviewNotes: row.review_notes || undefined,
    fundEntryId: row.fund_entry_id || undefined,
    editedAt: row.edited_at || undefined,
    editedBy: row.edited_by || undefined,
    editReason: row.edit_reason || undefined,
    voided: Boolean(row.voided),
    voidedAt: row.voided_at || undefined,
    voidedBy: row.voided_by || undefined,
    voidReason: row.void_reason || undefined,
  };
}

function mapLoanApplicationFromDb(row: DbLoanApplication): LoanApplication {
  return {
    id: row.id,
    groupId: (row as any).group_id ?? undefined,
    borrowerId: row.borrower_id,
    borrowerName: row.borrower_name,
    requestedAmount: Number(row.requested_amount),
    purpose: row.purpose,
    monthlyInterestRate: Number(row.monthly_interest_rate),
    status: row.status,
    appliedDate: row.applied_date,
    reviewedBy: row.reviewed_by || undefined,
    reviewedAt: row.reviewed_at || undefined,
    reviewNotes: row.review_notes || undefined,
    coMakerRequired: Boolean(row.co_maker_required),
    coMakerId: row.co_maker_id || undefined,
    coMakerName: row.co_maker_name || undefined,
    coMakerStatus: row.co_maker_status || undefined,
    coMakerRespondedAt: row.co_maker_responded_at || undefined,
    coMakerNotes: row.co_maker_notes || undefined,
  };
}

function mapLoanFromDb(row: DbLoan): Loan {
  return {
    id: row.id,
    groupId: (row as any).group_id ?? undefined,
    applicationId: row.application_id || undefined,
    borrowerId: row.borrower_id,
    borrowerName: row.borrower_name,
    principalAmount: Number(row.principal_amount),
    monthlyInterestRate: Number(row.monthly_interest_rate),
    interestMode: row.interest_mode === 'fixed' ? 'fixed' : 'monthly',
    scheduledInterest:
      row.scheduled_interest != null ? Number(row.scheduled_interest) : undefined,
    loanType: row.loan_type || undefined,
    applicationNo: row.application_no || undefined,
    dueDate: row.due_date || undefined,
    startDate: row.start_date,
    status: row.status,
    principalPaid: Number(row.principal_paid),
    interestPaid: Number(row.interest_paid),
    lastPaymentDate: row.last_payment_date || undefined,
    notes: row.notes || undefined,
    coMakerId: row.co_maker_id || undefined,
    coMakerName: row.co_maker_name || undefined,
    editedAt: row.edited_at || undefined,
    editedBy: row.edited_by || undefined,
    editReason: row.edit_reason || undefined,
    voided: Boolean(row.voided),
    voidedAt: row.voided_at || undefined,
    voidedBy: row.voided_by || undefined,
    voidReason: row.void_reason || undefined,
  };
}

function mapLoanPaymentFromDb(row: DbLoanPayment): LoanPayment {
  return {
    id: row.id,
    groupId: (row as any).group_id ?? undefined,
    loanId: row.loan_id,
    borrowerId: row.borrower_id,
    recordedBy: row.recorded_by,
    amount: Number(row.amount),
    interestPortion: Number(row.interest_portion),
    principalPortion: Number(row.principal_portion),
    paymentDate: row.payment_date,
    recordedAt: row.created_at || undefined,
    referenceNo: row.reference_no || undefined,
    notes: row.notes || undefined,
    editedAt: row.edited_at || undefined,
    editedBy: row.edited_by || undefined,
    editReason: row.edit_reason || undefined,
    voided: Boolean(row.voided),
    voidedAt: row.voided_at || undefined,
    voidedBy: row.voided_by || undefined,
    voidReason: row.void_reason || undefined,
  };
}

function mapAppSettingsFromDb(row: DbAppSettings): AppSettings {
  return {
    organizationName: row.organization_name,
    currencySymbol: row.currency_symbol,
    defaultMonthlyInterestRate: Number(row.default_monthly_interest_rate),
    shareValue: row.share_value != null ? Number(row.share_value) : 2000,
    memberLoanLimit: row.member_loan_limit != null ? Number(row.member_loan_limit) : undefined,
    loanShareMultiplier:
      row.loan_share_multiplier != null ? Number(row.loan_share_multiplier) : 2.0,
    treasuryReservePercent:
      row.treasury_reserve_percent != null ? Number(row.treasury_reserve_percent) : 15,
    maxPoolConcentrationPercent:
      row.max_pool_concentration_percent != null
        ? Number(row.max_pool_concentration_percent)
        : 0,
    cycleYear: row.cycle_year != null ? Number(row.cycle_year) : undefined,
    treasurerFeePercent:
      row.treasurer_fee_percent != null ? Number(row.treasurer_fee_percent) : 10,
    customDividendFees: row.custom_dividend_fees ?? [],
    coMakerLoanThreshold:
      row.co_maker_loan_threshold != null ? Number(row.co_maker_loan_threshold) : 20000,
    activeGroupId: row.active_group_id ?? undefined,
    groups: Array.isArray(row.groups) ? (row.groups as any) : [],
  };
}

function mapAnnouncementFromDb(row: DbAnnouncement): Announcement {
  return {
    id: row.id,
    groupId: row.group_id || undefined,
    title: row.title,
    message: row.message,
    category: row.category || 'info',
    isActive: row.is_active !== false,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

function mapGroupFromDb(row: DbGroupRow): HulugaGroup {
  return {
    id: row.id,
    name: row.name,
    groupType: row.group_type === 'coop' ? 'coop' : 'huluga',
    shareValue: row.share_value != null ? Number(row.share_value) : 0,
    defaultMonthlyInterestRate:
      row.default_monthly_interest_rate != null ? Number(row.default_monthly_interest_rate) : 0,
    currencySymbol: row.currency_symbol || undefined,
    isActive: row.is_active !== false,
    ownerAuthUserId: row.owner_auth_user_id || undefined,
    ownerProfileId: row.owner_profile_id || undefined,
    createdAt: row.created_at || undefined,
  };
}

/** The server dates an entry today by itself, so a date is sent only for past payments. */
function backdateParam(date?: string): { p_date?: string } {
  return date && date !== toISODateString(new Date()) ? { p_date: date } : {};
}

function shareRpcError(
  error: { code?: string; message?: string },
  date?: string
): string | undefined {
  if (error.code === 'PGRST202' && backdateParam(date).p_date) {
    return 'The database needs its latest update before it can accept a past date. Nothing was saved.';
  }
  return error.message;
}

export class SupabaseAdapter implements DatabaseAdapter {
  private client: SupabaseClient | null = null;
  private config: SupabaseConfig;

  constructor(customClient?: SupabaseClient | null, config?: SupabaseConfig) {
    this.config = config ?? getSupabaseCredentials();
    if (customClient) {
      this.client = customClient;
    } else if (this.config.url && this.config.anonKey) {
      this.client = getSharedSupabaseClient(this.config);
    }
  }

  private getClient(): SupabaseClient {
    if (!this.client) {
      this.client = getSharedSupabaseClient();
    }
    if (!this.client) {
      throw new SupabaseNotConfiguredError();
    }
    return this.client;
  }

  // --- Profiles ---

  async getProfiles(): Promise<UserProfile[]> {
    const client = this.getClient();
    const { data, error } = await client
      .from('profiles')
      .select('*')
      .order('joined_date', { ascending: true });

    if (error) throw new Error(`Supabase getProfiles failed: ${error.message}`);
    const ownOrAll = (data as DbProfile[]).map(mapProfileFromDb);

    // For treasurers, hydrate temporary passwords from the treasurer-only
    // member_credentials table so enrolled members' credentials remain viewable
    // on MemberCard without exposing them to other members via profiles.
    if (ownOrAll.length > 0) {
      try {
        const { data: credsData, error: credsError } = await client
          .from('member_credentials')
          .select('profile_id, password');
        if (!credsError && Array.isArray(credsData) && credsData.length > 0) {
          const credByProfile = new Map<string, string>();
          for (const row of credsData as Array<{ profile_id: string; password: string }>) {
            if (row.profile_id && row.password) {
              credByProfile.set(row.profile_id, row.password);
            }
          }
          for (const p of ownOrAll) {
            const pw = credByProfile.get(p.id);
            if (pw && !p.generatedPassword) {
              p.generatedPassword = pw;
            }
          }
        }
      } catch {
        // Best-effort: members get 0 rows under RLS; older DBs may lack the table.
      }
    }

    // For non-treasurer members under strict RLS, profiles returns only their own row.
    // Merge safe non-PII directory entries (for co-maker nomination) via get_member_directory().
    if (ownOrAll.length <= 1 && typeof client.rpc === 'function') {
      try {
        const { data: dirData, error: dirError } = await client.rpc('get_member_directory');
        if (!dirError && Array.isArray(dirData) && dirData.length > 0) {
          const byId = new Map<string, UserProfile>();
          for (const row of dirData as DbProfile[]) {
            byId.set(row.id, mapProfileFromDb(row));
          }
          // Preserve full self-profile fields (creditLimit, phoneNumber, committedShares, etc.)
          for (const selfProfile of ownOrAll) {
            byId.set(selfProfile.id, selfProfile);
          }
          return Array.from(byId.values());
        }
      } catch {
        // Ignore if directory RPC is not yet installed
      }
    }

    return ownOrAll;
  }

  async createProfile(profile: UserProfile): Promise<UserProfile> {
    const client = this.getClient();
    const row: DbProfile = {
      id: profile.id,
      username: profile.username,
      full_name: profile.fullName,
      first_name: profile.firstName || null,
      last_name: profile.lastName || null,
      address: profile.address || null,
      role: profile.role,
      is_non_member: Boolean(profile.isNonMember),
      sponsor_member_id: profile.sponsorMemberId || null,
      sponsor_member_name: profile.sponsorMemberName || null,
      avatar_url: profile.avatarUrl || null,
      phone_number: profile.phoneNumber || null,
      joined_date: profile.joinedDate,
      status: profile.status,
      committed_shares: profile.committedShares ?? 0,
      committed_capital: profile.committedCapital ?? 0,
      credit_limit: profile.creditLimit ?? null,
      // Temporary sign-in passwords are never stored on the profile row itself
      // (members can read co-member profiles in their group). They go to the
      // treasurer-only member_credentials table below.
      generated_password: null,
      group_id: (profile as any).groupId || null,
    } as any;

    let { data, error } = await client
      .from('profiles')
      .upsert(row)
      .select()
      .single();

    // If another isolated group already holds this username (hidden by RLS),
    // append a short random suffix and retry once so enrollment succeeds.
    if (error && (error.code === '23505' || /profiles_username_key|duplicate key.*username/i.test(error.message || ''))) {
      const retryRow = {
        ...row,
        username: `${row.username}_${Math.floor(1000 + Math.random() * 9000)}`,
      };
      const retry = await client
        .from('profiles')
        .upsert(retryRow)
        .select()
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) throw new Error(`Supabase createProfile failed: ${error.message}`);
    if (profile.generatedPassword) {
      try {
        await client
          .from('member_credentials')
          .upsert(
            {
              profile_id: (data as any).id,
              username: (data as any).username,
              password: profile.generatedPassword,
            },
            { onConflict: 'profile_id' }
          );
      } catch {
        // If the credentials table is missing the member can still set a password later.
      }
    }
    const mapped = mapProfileFromDb(data as DbProfile);
    return profile.generatedPassword
      ? { ...mapped, generatedPassword: profile.generatedPassword }
      : mapped;
  }

  async updateProfileRole(_id: string, _role: UserRole): Promise<UserProfile> {
    // Account roles are changed only by the super admin, through the audited
    // set_account_role RPC on the Super Admin dashboard.
    throw new Error('Only the super admin can change account roles. Use the Super Admin dashboard.');
  }

  async updateMemberProfile(id: string, input: MemberEditInput): Promise<UserProfile> {
    const fullName = input.fullName.trim();
    if (!fullName) throw new Error('Member full name is required.');
    const reasonErr = validateMemberEditReason(input.reason);
    if (reasonErr) throw new Error(reasonErr);

    const client = this.getClient();
    const now = new Date().toISOString();
    const baseFields = {
      first_name: input.firstName?.trim() || null,
      last_name: input.lastName?.trim() || null,
      full_name: fullName,
      phone_number: input.phoneNumber?.trim() || null,
      address: input.address?.trim() || null,
    };
    const { data, error } = await client
      .from('profiles')
      .update({
        ...baseFields,
        edited_at: now,
        edited_by: input.editedBy,
        edit_reason: input.reason.trim(),
      })
      .eq('id', id)
      .select()
      .single();

    if (error) throw new Error(describeAuditWriteError(error));
    return mapProfileFromDb(data as DbProfile);
  }

  async updateMemberStatus(id: string, input: MemberStatusChangeInput): Promise<UserProfile> {
    if (input.status === 'suspended') {
      const reasonErr = validateSuspendReason(input.reason);
      if (reasonErr) throw new Error(reasonErr);
    } else {
      const reasonErr = validateReactivateReason(input.reason);
      if (reasonErr) throw new Error(reasonErr);
    }

    const client = this.getClient();
    const now = new Date().toISOString();
    const auditFields =
      input.status === 'suspended'
        ? {
            suspended_at: now,
            suspended_by: input.changedBy,
            suspend_reason: input.reason.trim(),
          }
        : {
            edited_at: now,
            edited_by: input.changedBy,
            edit_reason: `Reactivated: ${input.reason.trim()}`,
          };

    const { data, error } = await client
      .from('profiles')
      .update({ status: input.status, ...auditFields })
      .eq('id', id)
      .select()
      .single();

    if (error) throw new Error(describeAuditWriteError(error));
    return mapProfileFromDb(data as DbProfile);
  }

  // --- Fund Ledger ---

  async getFundEntries(): Promise<FundEntry[]> {
    const client = this.getClient();
    const { data, error } = await client
      .from('fund_entries')
      .select('*')
      .order('date', { ascending: false });

    if (error) throw new Error(`Supabase getFundEntries failed: ${error.message}`);
    const entries = (data as DbFundEntry[]).map(mapFundEntryFromDb);
    const labels = await resolveProfileLabels(
      client,
      entries.flatMap((entry) => [entry.recordedBy, entry.editedBy, entry.voidedBy])
    );
    if (labels.size === 0) return entries;
    return entries.map((entry) => ({
      ...entry,
      recordedBy: labels.get(entry.recordedBy) ?? entry.recordedBy,
      editedBy: entry.editedBy ? labels.get(entry.editedBy) ?? entry.editedBy : undefined,
      voidedBy: entry.voidedBy ? labels.get(entry.voidedBy) ?? entry.voidedBy : undefined,
    }));
  }

  async addFundEntry(entry: Omit<FundEntry, 'id'>): Promise<FundEntry> {
    if (!Number.isFinite(entry.amount) || entry.amount <= 0) {
      throw new Error('Fund entry amount must be a positive number.');
    }
    const client = this.getClient();
    const recordedById = await resolveProfileUuid(client, entry.recordedBy, entry.memberId);
    const row = {
      type: entry.type,
      amount: entry.amount,
      shares_count: entry.sharesCount ?? null,
      direction: entry.direction,
      member_id: entry.memberId || null,
      member_name: entry.memberName || null,
      recorded_by: recordedById,
      description: entry.description,
      date: entry.date,
      reference_no: entry.referenceNo || null,
      category: entry.category ?? null,
      principal_portion: entry.principalPortion ?? null,
      interest_portion: entry.interestPortion ?? null,
      group_id: (entry as any).groupId || null,
    };

    const { data, error } = await client
      .from('fund_entries')
      .insert(row)
      .select()
      .single();

    if (error) {
      // Databases created before the structured split columns existed still work:
      // retry once without them so the app deploy never blocks the SQL migration.
      const mentionsSplitColumns = /principal_portion|interest_portion|category/i.test(
        error.message || ''
      );
      if (mentionsSplitColumns || error.code === 'PGRST204') {
        const legacyRow: Record<string, unknown> = { ...row };
        delete legacyRow.category;
        delete legacyRow.principal_portion;
        delete legacyRow.interest_portion;

        const retry = await client
          .from('fund_entries')
          .insert(legacyRow)
          .select()
          .single();

        if (!retry.error) return mapFundEntryFromDb(retry.data as DbFundEntry);
        throw new Error(`Supabase addFundEntry failed: ${retry.error.message}`);
      }
      throw new Error(`Supabase addFundEntry failed: ${error.message}`);
    }
    return mapFundEntryFromDb(data as DbFundEntry);
  }

  private async updateFundEntryWithAudit(
    id: string,
    baseFields: Record<string, unknown>,
    event: FundEntryAuditEvent
  ): Promise<FundEntry> {
    const client = this.getClient();
    const { data: existingRow, error: fetchError } = await client
      .from('fund_entries')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (fetchError) throw new Error(`Could not read the ledger entry: ${fetchError.message}`);
    if (!existingRow) throw new Error('Ledger entry not found.');

    const existing = mapFundEntryFromDb(existingRow as DbFundEntry);
    if (event.action === 'restore') {
      const requests = existing.voided ? await this.getShareRequests() : [];
      const block = getRestoreBlockReason(existing, requests);
      if (block) throw new Error(block);
    } else if (existing.voided) {
      throw new Error(
        event.action === 'void'
          ? 'This ledger entry is already voided.'
          : 'Voided ledger entries cannot be edited.'
      );
    }

    const { data, error } = await client
      .from('fund_entries')
      .update({ ...baseFields, audit_trail: appendFundEntryAuditEvent(existing, event) })
      .eq('id', id)
      .select()
      .single();

    if (error) throw new Error(describeAuditWriteError(error));
    return mapFundEntryFromDb(data as DbFundEntry);
  }

  /** Runs a correction function that updates every linked record in one transaction. */
  private async runCorrection<Row>(name: string, args: Record<string, unknown>): Promise<Row> {
    const { data, error } = await this.getClient().rpc(name, args);
    if (error) throw new Error(describeAuditWriteError(error));
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) throw new Error('The database did not confirm the change. Refresh and check the record.');
    return row as Row;
  }

  async updateFundEntry(id: string, input: FundEntryEditInput): Promise<FundEntry> {
    const description = input.description.trim();
    if (!description) {
      throw new Error('Description is required.');
    }
    if (!input.date) {
      throw new Error('Date is required.');
    }
    const reason = validateEditReason(input.editReason);
    if (reason) {
      throw new Error(reason);
    }

    const now = new Date().toISOString();
    const cleanReason = input.editReason.trim();
    return this.updateFundEntryWithAudit(
      id,
      {
        description,
        date: input.date,
        reference_no: input.referenceNo?.trim() || null,
        edited_at: now,
        edited_by: input.editedBy,
        edit_reason: cleanReason,
      },
      { action: 'edit', at: now, by: input.editedBy, reason: cleanReason }
    );
  }

  async voidFundEntry(id: string, input: FundEntryVoidInput): Promise<FundEntry> {
    const reason = validateVoidReason(input.reason);
    if (reason) {
      throw new Error(reason);
    }

    const now = new Date().toISOString();
    const cleanReason = input.reason.trim();
    return this.updateFundEntryWithAudit(
      id,
      {
        voided: true,
        voided_at: now,
        voided_by: input.voidedBy,
        void_reason: cleanReason,
      },
      { action: 'void', at: now, by: input.voidedBy, reason: cleanReason }
    );
  }

  async restoreFundEntry(id: string, input: FundEntryRestoreInput): Promise<FundEntry> {
    const reason = validateRestoreReason(input.reason);
    if (reason) {
      throw new Error(reason);
    }

    const now = new Date().toISOString();
    const cleanReason = input.reason.trim();
    return this.updateFundEntryWithAudit(
      id,
      {
        voided: false,
      },
      { action: 'restore', at: now, by: input.restoredBy, reason: cleanReason }
    );
  }

  async getShareRequests(): Promise<ShareRequest[]> {
    const client = this.getClient();
    const { data, error } = await client
      .from('share_requests')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      // Gracefully degrade if table not available in mocked tests
      return [];
    }
    return (data as DbShareRequest[]).map(mapShareRequestFromDb);
  }

  async createShareRequest(input: {
    memberId: string;
    memberName: string;
    sharesCount: number;
    perShareValue: number;
    requestType?: import('../types').ShareRequestType;
    interestRate?: number;
    referenceNo?: string;
    notes?: string;
    groupId?: string;
  }): Promise<ShareRequest> {
    if (!Number.isFinite(input.sharesCount) || input.sharesCount <= 0) {
      throw new Error('Shares count must be greater than 0.');
    }
    const client = this.getClient();
    const { data, error } = await client.rpc('member_request_shares', {
      p_shares: input.sharesCount,
      p_notes: input.notes?.trim() || null,
      p_reference_no: input.referenceNo?.trim() || null,
      p_request_type: input.requestType === 'committed' ? 'committed' : 'paid',
    });
    if (error) throw new Error(error.message || 'Failed to submit share contribution request.');
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) throw new Error('Failed to record share contribution request.');
    let shareRow = row as any;
    // RPCs were written before multi-group: stamp the active group when the row comes back without one.
    if (!shareRow.group_id && input.groupId) {
      try {
        await client.from('share_requests').update({ group_id: input.groupId }).eq('id', shareRow.id);
        shareRow = { ...shareRow, group_id: input.groupId };
      } catch {}
    }
    return mapShareRequestFromDb(shareRow as DbShareRequest);
  }

  async cancelShareRequest(id: string): Promise<ShareRequest> {
    const client = this.getClient();
    const { data, error } = await client.rpc('member_cancel_share_request', {
      p_request_id: id,
    });
    if (error) throw new Error(error.message || 'Failed to cancel share request.');
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) throw new Error('Failed to cancel share request.');
    return mapShareRequestFromDb(row as DbShareRequest);
  }

  async reviewShareRequest(
    id: string,
    action: 'approved' | 'rejected',
    _reviewerName: string,
    reviewNotes?: string,
    paymentDate?: string
  ): Promise<ShareRequest> {
    const client = this.getClient();
    const { data, error } = await client.rpc('treasurer_review_share_request', {
      p_request_id: id,
      p_action: action,
      p_review_notes: reviewNotes?.trim() || null,
      ...backdateParam(paymentDate),
    });
    if (error) throw new Error(shareRpcError(error, paymentDate) || 'Failed to review share request.');
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) throw new Error('Failed to review share request.');
    return mapShareRequestFromDb(row as DbShareRequest);
  }

  async updateShareRequest(id: string, input: ShareRequestEditInput): Promise<ShareRequest> {
    const reasonErr = validateShareEditReason(input.reason);
    if (reasonErr) throw new Error(reasonErr);
    return mapShareRequestFromDb(
      await this.runCorrection<DbShareRequest>('treasurer_edit_share_request', {
        p_request_id: id,
        p_reference_no: input.referenceNo?.trim() || null,
        p_notes: input.notes?.trim() || null,
        p_reason: input.reason.trim(),
      })
    );
  }

  async voidShareRequest(id: string, input: ShareRequestVoidInput): Promise<ShareRequest> {
    const reasonErr = validateShareVoidReason(input.reason);
    if (reasonErr) throw new Error(reasonErr);
    return mapShareRequestFromDb(
      await this.runCorrection<DbShareRequest>('treasurer_void_share_request', {
        p_request_id: id,
        p_reason: input.reason.trim(),
      })
    );
  }

  async settleCommittedShares(input: {
    memberId: string;
    sharesToSettle?: number;
    recordedBy: string;
    referenceNo?: string;
    notes?: string;
    paymentDate?: string;
    groupId?: string;
  }): Promise<FundEntry> {
    const client = this.getClient();
    const { data, error } = await client.rpc('treasurer_settle_committed_shares', {
      p_member_id: input.memberId,
      p_shares_to_settle: input.sharesToSettle ?? null,
      p_reference_no: input.referenceNo?.trim() || null,
      p_notes: input.notes?.trim() || null,
      ...backdateParam(input.paymentDate),
    });
    if (error) throw new Error(shareRpcError(error, input.paymentDate) || 'Failed to settle committed shares.');
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) throw new Error('Failed to record committed share settlement.');
    let entryRow = row as any;
    if (!entryRow.group_id && input.groupId) {
      try {
        await client.from('fund_entries').update({ group_id: input.groupId }).eq('id', entryRow.id);
        entryRow = { ...entryRow, group_id: input.groupId };
      } catch {}
    }
    return mapFundEntryFromDb(entryRow as DbFundEntry);
  }

  async treasurerAddCommittedShares(input: {
    memberId: string;
    memberName: string;
    sharesCount: number;
    paidNow: boolean;
    recordedBy: string;
    referenceNo?: string;
    notes?: string;
    paymentDate?: string;
    groupId?: string;
  }): Promise<ShareRequest> {
    const client = this.getClient();
    const { data, error } = await client.rpc('treasurer_create_committed_share_request', {
      p_member_id: input.memberId,
      p_shares: input.sharesCount,
      p_paid_now: Boolean(input.paidNow),
      p_reference_no: input.referenceNo?.trim() || null,
      p_notes: input.notes?.trim() || null,
      ...backdateParam(input.paymentDate),
    });
    if (error) throw new Error(shareRpcError(error, input.paymentDate) || 'Failed to add committed shares for member.');
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) throw new Error('Failed to record committed share commitment.');
    let reqRow = row as any;
    if (!reqRow.group_id && input.groupId) {
      try {
        await client.from('share_requests').update({ group_id: input.groupId }).eq('id', reqRow.id);
        if (reqRow.fund_entry_id) {
          await client.from('fund_entries').update({ group_id: input.groupId }).eq('id', reqRow.fund_entry_id);
        }
        reqRow = { ...reqRow, group_id: input.groupId };
      } catch {}
    }
    return mapShareRequestFromDb(reqRow as DbShareRequest);
  }

  // --- Loan Applications ---

  async getLoanApplications(): Promise<LoanApplication[]> {
    const client = this.getClient();
    const { data, error } = await client
      .from('loan_applications')
      .select('*')
      .order('applied_date', { ascending: false });

    if (error) throw new Error(`Supabase getLoanApplications failed: ${error.message}`);
    return (data as DbLoanApplication[]).map(mapLoanApplicationFromDb);
  }

  async createLoanApplication(
    app: Omit<LoanApplication, 'id' | 'status' | 'appliedDate'> & { appliedDate?: string }
  ): Promise<LoanApplication> {
    if (!Number.isFinite(app.requestedAmount) || app.requestedAmount <= 0) {
      throw new Error('Requested loan amount must be greater than 0.');
    }
    if (app.appliedDate) {
      const dateErr = validatePaymentDate(app.appliedDate);
      if (dateErr) throw new Error(dateErr);
    }
    const client = this.getClient();
    const appliedDateStr = app.appliedDate || toISODateString(new Date());
    const row = {
      borrower_id: app.borrowerId,
      borrower_name: app.borrowerName,
      requested_amount: app.requestedAmount,
      purpose: app.purpose,
      monthly_interest_rate: app.monthlyInterestRate ?? 5.0,
      status: 'pending',
      applied_date: appliedDateStr,
      co_maker_required: Boolean(app.coMakerRequired),
      co_maker_id: app.coMakerId ?? null,
      co_maker_name: app.coMakerName ?? null,
      co_maker_status: app.coMakerStatus ?? (app.coMakerRequired ? 'pending' : 'none'),
      group_id: (app as any).groupId ?? null,
    };

    const { data, error } = await client
      .from('loan_applications')
      .insert(row)
      .select()
      .single();

    if (error) throw new Error(`Supabase createLoanApplication failed: ${error.message}`);
    return mapLoanApplicationFromDb(data as DbLoanApplication);
  }

  async updateApplicationStatus(
    id: string,
    status: ApplicationStatus,
    notes?: string,
    reviewerId?: string
  ): Promise<LoanApplication> {
    const client = this.getClient();
    const updatePayload: Record<string, unknown> = {
      status,
      reviewed_at: new Date().toISOString(),
    };
    if (notes !== undefined) updatePayload.review_notes = notes;
    if (reviewerId !== undefined) {
      updatePayload.reviewed_by = await resolveProfileUuid(client, reviewerId);
    }

    const { data, error } = await client
      .from('loan_applications')
      .update(updatePayload)
      .eq('id', id)
      .select()
      .maybeSingle();

    if (error) throw new Error(`Supabase updateApplicationStatus failed: ${error.message}`);
    if (!data) {
      if (status === 'cancelled') {
        const { data: rpcData, error: rpcError } = await client.rpc('cancel_loan_application', {
          p_application_id: id,
          p_notes: notes ?? 'Cancelled by applicant',
        });
        if (!rpcError && rpcData) {
          const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
          if (row) return mapLoanApplicationFromDb(row as DbLoanApplication);
        }
        if (rpcError) {
          throw new Error(
            `Unable to cancel application (${rpcError.message}). Run the latest SQL schema migration in Supabase SQL Editor.`
          );
        }
      }
      throw new Error(
        'Unable to update application status. Ensure you have permission or the application is still pending.'
      );
    }
    return mapLoanApplicationFromDb(data as DbLoanApplication);
  }

  async updateCoMakerStatus(
    id: string,
    coMakerStatus: import('../types').CoMakerStatus,
    notes?: string
  ): Promise<LoanApplication> {
    const client = this.getClient();
    const updatePayload: Record<string, unknown> = {
      co_maker_status: coMakerStatus,
      co_maker_responded_at: new Date().toISOString(),
    };
    if (notes !== undefined) {
      updatePayload.co_maker_notes = notes;
    }

    const { data, error } = await client
      .from('loan_applications')
      .update(updatePayload)
      .eq('id', id)
      .select()
      .maybeSingle();

    if (error) throw new Error(`Supabase updateCoMakerStatus failed: ${error.message}`);
    if (!data) {
      const { data: rpcData, error: rpcError } = await client.rpc('respond_co_maker_request', {
        p_application_id: id,
        p_co_maker_status: coMakerStatus,
        p_notes: notes ?? null,
      });
      if (!rpcError && rpcData) {
        const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
        if (row) return mapLoanApplicationFromDb(row as DbLoanApplication);
      }
      if (rpcError) {
        throw new Error(
          `Unable to update co-maker status (${rpcError.message}). Run the latest SQL schema migration in Supabase SQL Editor.`
        );
      }
      throw new Error('Unable to update co-maker status. Application not found or permission denied.');
    }
    return mapLoanApplicationFromDb(data as DbLoanApplication);
  }

  // --- Loans ---

  async getLoans(): Promise<Loan[]> {
    const client = this.getClient();
    const { data, error } = await client
      .from('loans')
      .select('*')
      .order('start_date', { ascending: false });

    if (error) throw new Error(`Supabase getLoans failed: ${error.message}`);
    return (data as DbLoan[]).map(mapLoanFromDb);
  }

  async disburseLoan(
    applicationId: string,
    recordedBy: string,
    options?: import('../types').DisbursementOptions
  ): Promise<Loan> {
    const method = options?.method ?? 'cash';
    const refNo = options?.referenceNo?.trim();
    if (method === 'e-wallet' && !refNo) {
      throw new Error('Reference number is required for E-Wallet disbursements.');
    }
    if (options?.loanDate) {
      const dateErr = validatePaymentDate(options.loanDate);
      if (dateErr) throw new Error(dateErr);
    }

    const client = this.getClient();

    // 1. Fetch application
    const { data: appData, error: appError } = await client
      .from('loan_applications')
      .select('*')
      .eq('id', applicationId)
      .single();

    if (appError || !appData) {
      throw new Error(`Application with id "${applicationId}" not found`);
    }

    const app = mapLoanApplicationFromDb(appData as DbLoanApplication);
    if (app.status !== 'approved' && app.status !== 'pending') {
      throw new Error(`Application cannot be disbursed in status: "${app.status}"`);
    }
    if (app.coMakerRequired && app.coMakerStatus !== 'accepted') {
      throw new Error('Nominated co-maker must accept the terms and conditions before disbursement.');
    }

    // 2. Atomically mark application as disbursed to prevent duplicate disbursements
    const { data: disbursedApp, error: disburseUpdateError } = await client
      .from('loan_applications')
      .update({ status: 'disbursed' })
      .eq('id', applicationId)
      .in('status', ['approved', 'pending'])
      .select('id')
      .maybeSingle();

    if (disburseUpdateError || !disbursedApp) {
      throw new Error(
        disburseUpdateError?.message ||
          `Application "${applicationId}" could not be disbursed (it may have already been disbursed).`
      );
    }

    // 3. Create Loan
    const startDateStr = options?.loanDate || toISODateString(new Date());
    const methodLabel = method === 'e-wallet' ? 'E-Wallet' : 'Cash';
    const noteSuffix =
      method === 'e-wallet' ? ` [E-Wallet Ref: ${refNo}]` : ' [Cash]';

    const isFixedMode = options?.interestMode === 'fixed';
    const scheduledInterestVal = isFixedMode
      ? Math.max(0, Math.round((Number(options?.scheduledInterest) || 0) * 100) / 100)
      : 0;

    const loanRow: Record<string, unknown> = {
      application_id: app.id,
      borrower_id: app.borrowerId,
      borrower_name: app.borrowerName,
      principal_amount: app.requestedAmount,
      monthly_interest_rate: isFixedMode ? 0 : (app.monthlyInterestRate ?? 5.0),
      interest_mode: isFixedMode ? 'fixed' : 'monthly',
      scheduled_interest: scheduledInterestVal,
      loan_type: options?.loanType?.trim() || null,
      application_no: options?.applicationNo?.trim() || null,
      due_date: options?.dueDate?.trim() || null,
      start_date: startDateStr,
      status: 'active',
      principal_paid: 0,
      interest_paid: 0,
      notes: `${app.purpose}${noteSuffix}`,
      co_maker_id: app.coMakerId ?? null,
      co_maker_name: app.coMakerName ?? null,
      group_id: (appData as any).group_id ?? (options as any)?.groupId ?? null,
    };

    const { data: loanData, error: loanError } = await client
      .from('loans')
      .insert(loanRow)
      .select()
      .single();

    if (loanError) {
      // Compensating rollback: restore prior application status if loan insert failed
      await client
        .from('loan_applications')
        .update({ status: app.status })
        .eq('id', applicationId);
      throw new Error(`Supabase disburseLoan insert failed: ${loanError.message}`);
    }
    const newLoan = mapLoanFromDb(loanData as DbLoan);

    // 4. Record fund disbursement outflow (with compensating rollback if ledger insert fails)
    try {
      await this.addFundEntry({
        type: 'loan_disbursement',
        amount: app.requestedAmount,
        direction: 'outflow',
        memberId: app.borrowerId,
        memberName: app.borrowerName,
        recordedBy,
        description: `Loan disbursement (${methodLabel}): ${app.borrowerName} (${app.purpose})`,
        date: startDateStr,
        referenceNo: refNo || `DISB-${newLoan.id.slice(-4).toUpperCase()}`,
        groupId: newLoan.groupId ?? (appData as any).group_id ?? (options as any)?.groupId ?? undefined,
      } as any);
    } catch (fundErr) {
      await client.from('loans').delete().eq('id', newLoan.id);
      await client
        .from('loan_applications')
        .update({ status: app.status })
        .eq('id', applicationId);
      throw fundErr;
    }

    return newLoan;
  }

  // --- Payments ---

  async getPayments(
    loanId?: string,
    options?: { includeVoided?: boolean }
  ): Promise<LoanPayment[]> {
    const client = this.getClient();
    let query = client.from('loan_payments').select('*').order('payment_date', { ascending: false });

    if (loanId) {
      query = query.eq('loan_id', loanId);
    }

    const { data, error } = await query;
    if (error) throw new Error(`Supabase getPayments failed: ${error.message}`);
    const mapped = (data as DbLoanPayment[]).map(mapLoanPaymentFromDb);
    return options?.includeVoided ? mapped : mapped.filter((p) => !p.voided);
  }

  async updateLoan(id: string, input: LoanEditInput): Promise<Loan> {
    const reasonErr = validateLoanEditReason(input.reason);
    if (reasonErr) throw new Error(reasonErr);

    const client = this.getClient();
    const { data: loanData, error: fetchError } = await client
      .from('loans')
      .select('*')
      .eq('id', id)
      .single();
    if (fetchError || !loanData) {
      throw new Error(`Loan with id "${id}" not found`);
    }
    const current = mapLoanFromDb(loanData as DbLoan);
    if (current.voided) {
      throw new Error('Voided loans cannot be edited.');
    }

    const termsEditable = canEditLoanTerms(current);
    const nextRate =
      termsEditable && input.monthlyInterestRate !== undefined
        ? Number(input.monthlyInterestRate)
        : current.monthlyInterestRate;
    if (!Number.isFinite(nextRate) || nextRate <= 0) {
      throw new Error('Monthly interest rate must be greater than 0.');
    }
    const nextStartDate =
      termsEditable && input.startDate ? input.startDate : current.startDate;

    const baseFields = {
      notes: input.notes?.trim() || null,
      monthly_interest_rate: nextRate,
      start_date: nextStartDate,
    };
    const { data, error } = await client
      .from('loans')
      .update({
        ...baseFields,
        edited_at: new Date().toISOString(),
        edited_by: input.editedBy,
        edit_reason: input.reason.trim(),
      })
      .eq('id', id)
      .select()
      .single();

    if (error) throw new Error(describeAuditWriteError(error));
    return mapLoanFromDb(data as DbLoan);
  }

  async voidLoan(id: string, input: LoanVoidInput): Promise<Loan> {
    const reasonErr = validateLoanVoidReason(input.reason);
    if (reasonErr) throw new Error(reasonErr);

    const client = this.getClient();
    const { data: loanData, error: fetchError } = await client
      .from('loans')
      .select('*')
      .eq('id', id)
      .single();
    if (fetchError || !loanData) {
      throw new Error(`Loan with id "${id}" not found`);
    }
    const current = mapLoanFromDb(loanData as DbLoan);
    const block = getLoanVoidBlockReason(current);
    if (block) throw new Error(block);

    const ledgerRow = matchDisbursementLedgerRow(await this.getFundEntries(), current);
    if (ledgerRow.problem) throw new Error(ledgerRow.problem);

    return mapLoanFromDb(
      await this.runCorrection<DbLoan>('treasurer_void_loan', {
        p_loan_id: id,
        p_reason: input.reason.trim(),
        p_fund_entry_id: ledgerRow.entry?.id ?? null,
      })
    );
  }

  async voidLoanPayment(id: string, input: LoanPaymentVoidInput): Promise<LoanPayment> {
    const reasonErr = validateLoanVoidReason(input.reason);
    if (reasonErr) throw new Error(reasonErr);

    const client = this.getClient();
    const { data: payData, error: payFetchError } = await client
      .from('loan_payments')
      .select('*')
      .eq('id', id)
      .single();
    if (payFetchError || !payData) {
      throw new Error(`Loan payment with id "${id}" not found`);
    }
    const current = mapLoanPaymentFromDb(payData as DbLoanPayment);
    const { data: loanData, error: loanError } = await client
      .from('loans')
      .select('*')
      .eq('id', current.loanId)
      .maybeSingle();
    if (loanError || !loanData) throw new Error('The loan behind this payment was not found.');
    const loan = mapLoanFromDb(loanData as DbLoan);
    const block = getLoanPaymentVoidBlockReason(current, await this.getPayments(loan.id), loan);
    if (block) throw new Error(block);

    const ledgerRow = matchRepaymentLedgerRow(await this.getFundEntries(), current, loan);
    if (ledgerRow.problem) throw new Error(ledgerRow.problem);

    return mapLoanPaymentFromDb(
      await this.runCorrection<DbLoanPayment>('treasurer_void_loan_payment', {
        p_payment_id: id,
        p_reason: input.reason.trim(),
        p_fund_entry_id: ledgerRow.entry?.id ?? null,
      })
    );
  }

  async recordPayment(payment: Omit<LoanPayment, 'id'>): Promise<LoanPayment> {
    if (!Number.isFinite(payment.amount) || payment.amount <= 0) {
      throw new Error('Payment amount must be greater than 0.');
    }
    if ((payment.principalPortion ?? 0) < 0 || (payment.interestPortion ?? 0) < 0) {
      throw new Error('Payment principal and interest portions cannot be negative.');
    }
    const portionSum = Math.round(((payment.principalPortion || 0) + (payment.interestPortion || 0)) * 100) / 100;
    if (Math.abs(portionSum - payment.amount) > 0.01) {
      throw new Error('Payment principal and interest portions must equal the total payment amount.');
    }
    const client = this.getClient();

    // 1. Fetch current loan
    const { data: loanData, error: loanFetchError } = await client
      .from('loans')
      .select('*')
      .eq('id', payment.loanId)
      .single();

    if (loanFetchError || !loanData) {
      throw new Error(`Loan with id "${payment.loanId}" not found`);
    }

    const loan = mapLoanFromDb(loanData as DbLoan);
    if (loan.voided) {
      throw new Error('Cannot record payment: this loan has been voided.');
    }
    if (loan.status === 'paid') {
      throw new Error('Cannot record payment: this loan is already marked as paid.');
    }
    const existingPayments = await this.getPayments(loan.id);
    const preSummary = calculateLoanSummary(loan, parseLocalDate(payment.paymentDate), existingPayments);
    if ((payment.principalPortion || 0) > preSummary.remainingPrincipal + 0.01) {
      throw new Error('Principal payment portion cannot exceed remaining loan principal.');
    }
    const recordedById = await resolveProfileUuid(client, payment.recordedBy, payment.borrowerId);

    // 2. Insert payment record
    const paymentRow = {
      loan_id: payment.loanId,
      borrower_id: payment.borrowerId,
      recorded_by: recordedById,
      amount: payment.amount,
      interest_portion: payment.interestPortion,
      principal_portion: payment.principalPortion,
      payment_date: payment.paymentDate,
      reference_no: payment.referenceNo || null,
      notes: payment.notes || null,
      group_id: (payment as any).groupId ?? (loanData as any).group_id ?? null,
    };

    const { data: paymentResult, error: paymentError } = await client
      .from('loan_payments')
      .insert(paymentRow)
      .select()
      .single();

    if (paymentError) throw new Error(`Supabase recordPayment failed: ${paymentError.message}`);
    const newPayment = mapLoanPaymentFromDb(paymentResult as DbLoanPayment);

    // 3. Snapshot pre-mutation loan balances for rollback, then update loan balances
    const prevLoanState = {
      principal_paid: loan.principalPaid || 0,
      interest_paid: loan.interestPaid || 0,
      last_payment_date: loan.lastPaymentDate || null,
      status: loan.status,
    };

    loan.principalPaid = Math.round(((loan.principalPaid || 0) + (payment.principalPortion || 0)) * 100) / 100;
    loan.interestPaid = Math.round(((loan.interestPaid || 0) + (payment.interestPortion || 0)) * 100) / 100;
    loan.lastPaymentDate = payment.paymentDate;

    const postRemainingPrincipal = Math.max(
      0,
      Math.round((preSummary.remainingPrincipal - (payment.principalPortion || 0)) * 100) / 100
    );
    const postUnpaidInterest = Math.max(
      0,
      Math.round((preSummary.unpaidInterest - (payment.interestPortion || 0)) * 100) / 100
    );
    if (
      (postRemainingPrincipal === 0 && postUnpaidInterest === 0) ||
      (loan.principalPaid >= loan.principalAmount && postUnpaidInterest <= 0)
    ) {
      loan.status = 'paid';
    }

    const { error: loanUpdateError } = await client
      .from('loans')
      .update({
        principal_paid: loan.principalPaid,
        interest_paid: loan.interestPaid,
        last_payment_date: loan.lastPaymentDate,
        status: loan.status,
      })
      .eq('id', loan.id);

    if (loanUpdateError) {
      // Compensating rollback: remove orphaned payment row
      await client.from('loan_payments').delete().eq('id', newPayment.id);
      throw new Error(`Supabase recordPayment loan update failed: ${loanUpdateError.message}`);
    }

    // 4. Record fund repayment inflow (rollback loan + payment if ledger write fails)
    try {
      await this.addFundEntry({
        type: 'loan_repayment',
        amount: payment.amount,
        direction: 'inflow',
        memberId: loan.borrowerId,
        memberName: loan.borrowerName,
        recordedBy: payment.recordedBy,
        description: `Loan repayment: ${loan.borrowerName} (Principal: ₱${payment.principalPortion}, Interest: ₱${payment.interestPortion})`,
        date: payment.paymentDate,
        referenceNo: payment.referenceNo || `PAY-${newPayment.id.slice(-4).toUpperCase()}`,
        category: 'loan_repayment',
        principalPortion: payment.principalPortion,
        interestPortion: payment.interestPortion,
        groupId: loan.groupId ?? (loanData as any).group_id ?? (payment as any).groupId ?? undefined,
      } as any);
    } catch (fundErr) {
      await client.from('loans').update(prevLoanState).eq('id', loan.id);
      await client.from('loan_payments').delete().eq('id', newPayment.id);
      throw fundErr;
    }

    return newPayment;
  }

  // --- Settings ---

  /** Raw app_settings row (treasurer-only under RLS). Used when writing settings. */
  private async getSettingsRaw(): Promise<AppSettings> {
    const client = this.getClient();
    const { data, error } = await client
      .from('app_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle();

    if (error) throw new Error(`Supabase getSettings failed: ${error.message}`);
    if (data) {
      return mapAppSettingsFromDb(data as DbAppSettings);
    }

    return {
      organizationName: 'Huluga Community Fund',
      currencySymbol: '₱',
      defaultMonthlyInterestRate: 5.0,
      shareValue: 2000,
      memberLoanLimit: 50000,
      coMakerLoanThreshold: 20000,
    };
  }

  async getSettings(): Promise<AppSettings> {
    const client = this.getClient();
    // Prefer the security-definer RPC: it returns only the caller's own groups
    // (the raw row is only readable by treasurers and the super admin).
    if (typeof (client as any).rpc === 'function') {
      try {
        const { data, error } = await (client as any).rpc('get_app_settings');
        if (!error && data) {
          const row = Array.isArray(data) ? data[0] : data;
          if (row && typeof row === 'object') {
            return mapAppSettingsFromDb(row as DbAppSettings);
          }
        }
      } catch {
        // Older database without the RPC: fall back to the table read below.
      }
    }
    return this.getSettingsRaw();
  }

  async updateSettings(settings: Partial<AppSettings>): Promise<AppSettings> {
    const client = this.getClient();
    // The raw row is needed here so a treasurer's write never drops the other
    // groups' entries from the shared groups JSON.
    const current = await this.getSettingsRaw();
    const updated: AppSettings = {
      ...current,
      ...settings,
    };
    // Never drop another group's entry from the shared app_settings.groups JSON:
    // merge by id, with the caller's entries winning.
    const mergedGroups: any[] = (() => {
      const existing: any[] = Array.isArray(current.groups) ? (current.groups as any[]) : [];
      const incoming: any[] = Array.isArray(settings.groups) ? (settings.groups as any[]) : existing;
      const byId = new Map<string, any>();
      for (const g of existing) if (g?.id) byId.set(g.id, g);
      for (const g of incoming) if (g?.id) byId.set(g.id, { ...(byId.get(g.id) || {}), ...g });
      return Array.from(byId.values());
    })();

    const baseRow = {
      id: 1,
      organization_name: updated.organizationName,
      currency_symbol: updated.currencySymbol,
      default_monthly_interest_rate: updated.defaultMonthlyInterestRate,
      share_value: updated.shareValue ?? 2000,
      member_loan_limit: updated.memberLoanLimit ?? null,
      updated_at: new Date().toISOString(),
    };

    const fullRow = {
      ...baseRow,
      loan_share_multiplier: updated.loanShareMultiplier ?? 2.0,
      treasury_reserve_percent: updated.treasuryReservePercent ?? 15,
      max_pool_concentration_percent: updated.maxPoolConcentrationPercent ?? 0,
      cycle_year: updated.cycleYear ?? null,
      treasurer_fee_percent: updated.treasurerFeePercent ?? 10,
      custom_dividend_fees: updated.customDividendFees ?? [],
      co_maker_loan_threshold: updated.coMakerLoanThreshold ?? 20000,
      active_group_id: updated.activeGroupId ?? null,
      groups: mergedGroups,
    };

    let { data, error } = await client
      .from('app_settings')
      .update(fullRow)
      .eq('id', 1)
      .select()
      .maybeSingle();

    // Backward-compatible fallback if remote DB hasn't applied extended app_settings columns yet
    if (error && /column .* does not exist|schema cache/i.test(error.message)) {
      const fallback = await client
        .from('app_settings')
        .update(baseRow)
        .eq('id', 1)
        .select()
        .maybeSingle();
      data = fallback.data;
      error = fallback.error;
    }

    // If no row was updated (missing row), try upsert.
    if (!error && !data) {
      const up = await client.from('app_settings').upsert(fullRow, { onConflict: 'id' }).select().maybeSingle();
      data = up.data as any;
      error = up.error as any;
      if (error && /column .* does not exist|schema cache/i.test(error.message)) {
        const up2 = await client.from('app_settings').upsert(baseRow, { onConflict: 'id' }).select().maybeSingle();
        data = up2.data as any;
        error = up2.error as any;
      }
    }

    if (error) throw new Error(`Supabase updateSettings failed: ${error.message}`);
    if (!data) {
      const { data: sessionData } = await client.auth.getSession();
      if (!sessionData?.session) {
        throw new Error(
          'No active Supabase session. Please log out and sign in with your Supabase account.'
        );
      }
      throw new Error(
        'Settings update was blocked by Supabase RLS (ensure your account role is "treasurer" and app_settings row id=1 exists).'
      );
    }
    // Keep the authoritative `groups` table (used by RPC group_policy) in step
    // with per-group name/share value/rate edits made on this screen. RLS only
    // lets a treasurer update groups they own; other rows are left untouched.
    if (Array.isArray(settings.groups) && settings.groups.length > 0) {
      await Promise.all(
        (settings.groups as any[]).map(async (g) => {
          if (!g?.id || !g?.name) return;
          try {
            await client
              .from('groups')
              .update({
                name: g.name,
                share_value: g.shareValue,
                default_monthly_interest_rate: g.defaultMonthlyInterestRate,
                currency_symbol: g.currencySymbol || '₱',
                is_active: g.isActive ?? true,
              })
              .eq('id', g.id);
          } catch {
            // group row may not exist for legacy local-only entries
          }
        })
      );
    }
    return mapAppSettingsFromDb(data as DbAppSettings);
  }

  // --- Announcements / Notice Board ---

  async getAnnouncements(): Promise<Announcement[]> {
    const client = this.getClient();
    const { data, error } = await client
      .from('announcements')
      .select('*')
      .eq('is_active', true)
      .order('created_at', { ascending: false });

    if (error) {
      // Gracefully degrade if table not available in mocked tests
      return [];
    }
    return (data as DbAnnouncement[]).map(mapAnnouncementFromDb);
  }

  async createAnnouncement(input: {
    title: string;
    message: string;
    category: AnnouncementCategory;
    createdBy: string;
    groupId?: string;
  }): Promise<Announcement> {
    const title = input.title.trim();
    const message = input.message.trim();
    if (!title || !message) {
      throw new Error('Announcement title and message are required.');
    }
    const client = this.getClient();
    const row: Record<string, any> = {
      title,
      message,
      category: input.category || 'info',
      is_active: true,
      created_by: input.createdBy || 'Treasurer',
    };
    if (input.groupId) row.group_id = input.groupId;
    const { data, error } = await client
      .from('announcements')
      .insert(row)
      .select()
      .single();

    if (error) throw new Error(`Supabase createAnnouncement failed: ${error.message}`);
    return mapAnnouncementFromDb(data as DbAnnouncement);
  }

  async deleteAnnouncement(id: string): Promise<void> {
    const client = this.getClient();
    const { error } = await client.from('announcements').delete().eq('id', id);
    if (error) throw new Error(`Supabase deleteAnnouncement failed: ${error.message}`);
  }

  /** Groups the signed-in account may see (RLS restricts to own memberships / ownership). */
  async getGroups(): Promise<HulugaGroup[]> {
    const client = this.getClient();
    const { data, error } = await client
      .from('groups')
      .select('*')
      .order('created_at', { ascending: true });
    if (error) throw new Error(`Supabase getGroups failed: ${error.message}`);
    return ((data || []) as DbGroupRow[]).map(mapGroupFromDb);
  }

  async getMyGroupRestriction(): Promise<import('../types').TreasurerGroupRestriction> {
    const fallback: import('../types').TreasurerGroupRestriction = {
      isRestricted: false,
      allowedGroupIds: [],
      canCreateGroups: true,
    };
    const client = this.getClient();
    if (typeof (client as any).rpc !== 'function') return fallback;
    try {
      const { data, error } = await (client as any).rpc('get_my_group_restriction');
      if (error || !data || typeof data !== 'object') return fallback;
      return {
        isRestricted: Boolean((data as any).is_restricted),
        allowedGroupIds: Array.isArray((data as any).allowed_group_ids)
          ? (data as any).allowed_group_ids.filter(Boolean)
          : [],
        canCreateGroups: (data as any).can_create_groups !== false,
        notes: (data as any).notes || undefined,
      };
    } catch {
      return fallback;
    }
  }

  // --- Reset to mock data (for testing environments) ---
  async resetToMockData(): Promise<void> {
    // In production/cloud environments, Supabase is typically managed via migrations,
    // but this method ensures interface compliance.
    return Promise.resolve();
  }
}

export const supabaseAdapter = new SupabaseAdapter();
