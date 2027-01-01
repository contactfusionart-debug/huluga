import type {
  UserProfile,
  UserRole,
  MemberEditInput,
  MemberStatusChangeInput,
  FundEntry,
  FundEntryEditInput,
  FundEntryVoidInput,
  FundEntryRestoreInput,
  ShareRequest,
  ShareRequestEditInput,
  ShareRequestVoidInput,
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
} from '../types';
import type { DatabaseAdapter } from './databaseAdapter';
import {
  PENDING_INTEREST_NOTE,
  getSettlementDateError,
  noteAfterPayment,
  validatePaymentDate,
} from '../utils/shareEntry';
import { getInitialMockData } from './mockData';
import { calculateLoanSummary, parseLocalDate } from './interestEngine';
import { toISODateString } from '../utils/formatters';
import { SHARE_LEDGER_CATEGORY, describeWithNote } from './shareInterestEngine';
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
  getLatestActivePayment,
  getLoanPaymentVoidBlockReason,
  getLoanVoidBlockReason,
  matchDisbursementLedgerRow,
  matchRepaymentLedgerRow,
  validateLoanEditReason,
  validateLoanVoidReason,
} from '../utils/loanGuards';
import {
  getShareRequestEditBlockReason,
  getShareRequestVoidBlockReason,
  validateShareEditReason,
  validateShareVoidReason,
} from '../utils/shareRequestGuards';

export const STORAGE_KEYS = {
  PROFILES: 'huluga_profiles',
  FUNDS: 'huluga_funds',
  APPLICATIONS: 'huluga_applications',
  LOANS: 'huluga_loans',
  PAYMENTS: 'huluga_payments',
  SETTINGS: 'huluga_settings',
  SHARE_REQUESTS: 'huluga_share_requests',
  ANNOUNCEMENTS: 'huluga_announcements',
} as const;

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clear(): void;
}

// In-memory fallback for SSR, Node/Vitest test runner, or sandboxed environments
class MemoryStorage implements KeyValueStorage {
  private store = new Map<string, string>();

  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }
}

// Shared fallback memory storage across instances when localStorage is unavailable
const fallbackMemoryStorage = new MemoryStorage();

function resolveStorage(): KeyValueStorage {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      // Test read/write to ensure private mode / security policy doesn't throw
      const testKey = '__huluga_storage_test__';
      window.localStorage.setItem(testKey, '1');
      window.localStorage.removeItem(testKey);
      return window.localStorage;
    }
  } catch {
    // Falls through to memory storage
  }
  return fallbackMemoryStorage;
}

export class LocalStorageAdapter implements DatabaseAdapter {
  private storage: KeyValueStorage;

  constructor(customStorage?: KeyValueStorage) {
    this.storage = customStorage ?? resolveStorage();
    this.ensureSeeded();
  }

  private ensureSeeded(): void {
    const existing = this.storage.getItem(STORAGE_KEYS.PROFILES);
    if (!existing) {
      this.resetToMockDataSync();
    }
  }

  private resetToMockDataSync(): void {
    const mock = getInitialMockData();
    this.storage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(mock.profiles));
    this.storage.setItem(STORAGE_KEYS.FUNDS, JSON.stringify(mock.fundEntries));
    this.storage.setItem(STORAGE_KEYS.APPLICATIONS, JSON.stringify(mock.applications));
    this.storage.setItem(STORAGE_KEYS.LOANS, JSON.stringify(mock.loans));
    this.storage.setItem(STORAGE_KEYS.PAYMENTS, JSON.stringify(mock.payments));
    this.storage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(mock.settings));
    this.storage.setItem(STORAGE_KEYS.SHARE_REQUESTS, JSON.stringify([]));
    this.storage.setItem(STORAGE_KEYS.ANNOUNCEMENTS, JSON.stringify([]));
  }

  async resetToMockData(): Promise<void> {
    this.resetToMockDataSync();
  }

  // --- Profiles ---

  async getProfiles(): Promise<UserProfile[]> {
    this.ensureSeeded();
    const data = this.storage.getItem(STORAGE_KEYS.PROFILES);
    return data ? (JSON.parse(data) as UserProfile[]) : [];
  }

  async createProfile(profile: UserProfile): Promise<UserProfile> {
    const profiles = await this.getProfiles();
    const index = profiles.findIndex((p) => p.id === profile.id);
    if (index >= 0) {
      profiles[index] = profile;
    } else {
      profiles.push(profile);
    }
    this.storage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(profiles));
    return profile;
  }

  async updateProfileRole(id: string, role: UserRole): Promise<UserProfile> {
    const profiles = await this.getProfiles();
    const profile = profiles.find((p) => p.id === id);
    if (!profile) {
      throw new Error(`Profile with id "${id}" not found`);
    }
    profile.role = role;
    this.storage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(profiles));
    return profile;
  }

  async updateMemberProfile(id: string, input: MemberEditInput): Promise<UserProfile> {
    const profiles = await this.getProfiles();
    const index = profiles.findIndex((p) => p.id === id);
    if (index === -1) {
      throw new Error(`Member profile with id "${id}" not found`);
    }
    const fullName = input.fullName.trim();
    if (!fullName) {
      throw new Error('Member full name is required.');
    }
    const reasonErr = validateMemberEditReason(input.reason);
    if (reasonErr) {
      throw new Error(reasonErr);
    }

    const updated: UserProfile = {
      ...profiles[index],
      firstName: input.firstName?.trim() || undefined,
      lastName: input.lastName?.trim() || undefined,
      fullName,
      phoneNumber: input.phoneNumber?.trim() || undefined,
      address: input.address?.trim() || undefined,
      editedAt: new Date().toISOString(),
      editedBy: input.editedBy,
      editReason: input.reason.trim(),
    };
    profiles[index] = updated;
    this.storage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(profiles));
    return updated;
  }

  async updateMemberStatus(id: string, input: MemberStatusChangeInput): Promise<UserProfile> {
    const profiles = await this.getProfiles();
    const index = profiles.findIndex((p) => p.id === id);
    if (index === -1) {
      throw new Error(`Member profile with id "${id}" not found`);
    }
    const current = profiles[index];
    if (input.status === 'suspended') {
      if (current.status === 'suspended') {
        throw new Error('This member is already suspended.');
      }
      const reasonErr = validateSuspendReason(input.reason);
      if (reasonErr) throw new Error(reasonErr);
      const now = new Date().toISOString();
      profiles[index] = {
        ...current,
        status: 'suspended',
        suspendedAt: now,
        suspendedBy: input.changedBy,
        suspendReason: input.reason.trim(),
      };
    } else {
      if (current.status === 'active') {
        throw new Error('This member is already active.');
      }
      const reasonErr = validateReactivateReason(input.reason);
      if (reasonErr) throw new Error(reasonErr);
      const now = new Date().toISOString();
      profiles[index] = {
        ...current,
        status: 'active',
        editedAt: now,
        editedBy: input.changedBy,
        editReason: `Reactivated: ${input.reason.trim()}`,
      };
    }
    this.storage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(profiles));
    return profiles[index];
  }

  // --- Fund Ledger ---

  async getFundEntries(): Promise<FundEntry[]> {
    this.ensureSeeded();
    const data = this.storage.getItem(STORAGE_KEYS.FUNDS);
    return data ? (JSON.parse(data) as FundEntry[]) : [];
  }

  async addFundEntry(entry: Omit<FundEntry, 'id'>): Promise<FundEntry> {
    const entries = await this.getFundEntries();
    const newEntry: FundEntry = {
      ...entry,
      id: `fund-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    };
    entries.push(newEntry);
    this.storage.setItem(STORAGE_KEYS.FUNDS, JSON.stringify(entries));
    return newEntry;
  }

  async updateFundEntry(id: string, input: FundEntryEditInput): Promise<FundEntry> {
    const entries = await this.getFundEntries();
    const index = entries.findIndex((entry) => entry.id === id);
    if (index === -1) {
      throw new Error('Ledger entry not found.');
    }

    const current = entries[index];
    if (current.voided) {
      throw new Error('Voided ledger entries cannot be edited.');
    }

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
    const updated: FundEntry = {
      ...current,
      description,
      date: input.date,
      referenceNo: input.referenceNo?.trim() || undefined,
      editedAt: now,
      editedBy: input.editedBy,
      editReason: cleanReason,
      auditTrail: appendFundEntryAuditEvent(current, {
        action: 'edit',
        at: now,
        by: input.editedBy,
        reason: cleanReason,
      }),
    };

    entries[index] = updated;
    this.storage.setItem(STORAGE_KEYS.FUNDS, JSON.stringify(entries));
    return updated;
  }

  async voidFundEntry(id: string, input: FundEntryVoidInput): Promise<FundEntry> {
    const entries = await this.getFundEntries();
    const index = entries.findIndex((entry) => entry.id === id);
    if (index === -1) {
      throw new Error('Ledger entry not found.');
    }

    const current = entries[index];
    if (current.voided) {
      throw new Error('This ledger entry is already voided.');
    }
    const reason = validateVoidReason(input.reason);
    if (reason) {
      throw new Error(reason);
    }

    const now = new Date().toISOString();
    const cleanReason = input.reason.trim();
    const voided: FundEntry = {
      ...current,
      voided: true,
      voidedAt: now,
      voidedBy: input.voidedBy,
      voidReason: cleanReason,
      auditTrail: appendFundEntryAuditEvent(current, {
        action: 'void',
        at: now,
        by: input.voidedBy,
        reason: cleanReason,
      }),
    };

    entries[index] = voided;
    this.storage.setItem(STORAGE_KEYS.FUNDS, JSON.stringify(entries));
    return voided;
  }

  async restoreFundEntry(id: string, input: FundEntryRestoreInput): Promise<FundEntry> {
    const entries = await this.getFundEntries();
    const index = entries.findIndex((entry) => entry.id === id);
    if (index === -1) {
      throw new Error('Ledger entry not found.');
    }

    const current = entries[index];
    const block = getRestoreBlockReason(current, await this.getShareRequests());
    if (block) {
      throw new Error(block);
    }
    const reason = validateRestoreReason(input.reason);
    if (reason) {
      throw new Error(reason);
    }

    const now = new Date().toISOString();
    const cleanReason = input.reason.trim();
    const restored: FundEntry = {
      ...current,
      voided: false,
      auditTrail: appendFundEntryAuditEvent(current, {
        action: 'restore',
        at: now,
        by: input.restoredBy,
        reason: cleanReason,
      }),
    };

    entries[index] = restored;
    this.storage.setItem(STORAGE_KEYS.FUNDS, JSON.stringify(entries));
    return restored;
  }

  // --- Member Share Contribution Requests (Treasurer-Verified) ---

  async getShareRequests(): Promise<ShareRequest[]> {
    this.ensureSeeded();
    const data = this.storage.getItem(STORAGE_KEYS.SHARE_REQUESTS);
    return data ? (JSON.parse(data) as ShareRequest[]) : [];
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
    requestedDate?: string;
  }): Promise<ShareRequest> {
    const sharesCount = Math.round(Number(input.sharesCount) * 100) / 100;
    if (!Number.isFinite(sharesCount) || sharesCount <= 0 || sharesCount > 500) {
      throw new Error('Shares count must be greater than 0 and at most 500.');
    }
    const perShareValue = Number(input.perShareValue) > 0 ? Number(input.perShareValue) : 2000;
    const capitalValue = Math.round(sharesCount * perShareValue * 100) / 100;
    const requestType = input.requestType === 'committed' ? 'committed' : 'paid';
    const settings = await this.getSettings();
    const rate =
      Number(input.interestRate) > 0
        ? Math.round(Number(input.interestRate) * 100) / 100
        : settings.defaultMonthlyInterestRate ?? 10.0;
    const advanceInterestRate = requestType === 'committed' ? rate : 0;
    const advanceInterestAmount =
      requestType === 'committed'
        ? Math.round(capitalValue * (advanceInterestRate / 100) * 100) / 100
        : 0;
    const amount = requestType === 'committed' ? advanceInterestAmount : capitalValue;

    const requests = await this.getShareRequests();
    const newReq: ShareRequest = {
      id: `shreq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      groupId: (input as any).groupId,
      memberId: input.memberId,
      memberName: input.memberName,
      sharesCount,
      perShareValue,
      amount,
      requestType,
      advanceInterestRate,
      advanceInterestAmount,
      status: 'pending',
      referenceNo: input.referenceNo?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      requestedDate: input.requestedDate || toISODateString(new Date()),
    };
    requests.unshift(newReq);
    this.storage.setItem(STORAGE_KEYS.SHARE_REQUESTS, JSON.stringify(requests));
    return newReq;
  }

  async cancelShareRequest(id: string, cancelledBy?: string): Promise<ShareRequest> {
    const requests = await this.getShareRequests();
    const req = requests.find((r) => r.id === id);
    if (!req) throw new Error('Share request not found.');
    if (req.status !== 'pending') {
      throw new Error('Only pending share requests can be cancelled.');
    }
    req.status = 'cancelled';
    req.reviewedBy = cancelledBy || req.memberId;
    req.reviewedAt = new Date().toISOString();
    req.reviewNotes = 'Cancelled by member';
    this.storage.setItem(STORAGE_KEYS.SHARE_REQUESTS, JSON.stringify(requests));
    return req;
  }

  async reviewShareRequest(
    id: string,
    action: 'approved' | 'rejected',
    reviewerName: string,
    reviewNotes?: string,
    paymentDate: string = toISODateString(new Date())
  ): Promise<ShareRequest> {
    const requests = await this.getShareRequests();
    const req = requests.find((r) => r.id === id);
    if (!req) throw new Error('Share request not found.');
    if (req.status !== 'pending') {
      throw new Error(`This share request has already been processed (status: ${req.status}).`);
    }

    if (action === 'approved') {
      const dateError = validatePaymentDate(paymentDate);
      if (dateError) throw new Error(dateError);

      if (req.requestType === 'committed') {
        const committedCapitalAdd = Math.round(req.sharesCount * req.perShareValue * 100) / 100;
        const profiles = await this.getProfiles();
        const profile = profiles.find((p) => p.id === req.memberId);
        if (profile) {
          profile.committedShares =
            Math.round(((profile.committedShares || 0) + req.sharesCount) * 100) / 100;
          profile.committedCapital =
            Math.round(((profile.committedCapital || 0) + committedCapitalAdd) * 100) / 100;
          this.storage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(profiles));
        }

        const advInterest =
          req.advanceInterestAmount && req.advanceInterestAmount > 0
            ? req.advanceInterestAmount
            : req.amount;
        const rateLabel = req.advanceInterestRate ?? 10;

        const entry = await this.addFundEntry({
          type: 'deposit',
          amount: advInterest,
          direction: 'inflow',
          memberId: req.memberId,
          memberName: req.memberName,
          recordedBy: reviewerName,
          category: SHARE_LEDGER_CATEGORY.advanceInterest,
          sharesCount: req.sharesCount,
          description: describeWithNote(
            `Advance interest for committed shares (${req.sharesCount} ${req.sharesCount === 1 ? 'share' : 'shares'} @ ${rateLabel}%)`,
            noteAfterPayment(req.notes)
          ),
          date: paymentDate,
          referenceNo: req.referenceNo,
          groupId: req.groupId || profile?.groupId,
        } as any);
        req.fundEntryId = entry.id;
      } else {
        const profiles = await this.getProfiles();
        const profile = profiles.find((p) => p.id === req.memberId);
        const entry = await this.addFundEntry({
          type: 'contribution',
          amount: req.amount,
          sharesCount: req.sharesCount,
          direction: 'inflow',
          memberId: req.memberId,
          memberName: req.memberName,
          recordedBy: reviewerName,
          description:
            req.notes?.trim() ||
            `Verified share contribution (${req.sharesCount} ${req.sharesCount === 1 ? 'share' : 'shares'} @ ₱${req.perShareValue}/share)`,
          date: paymentDate,
          referenceNo: req.referenceNo,
          groupId: req.groupId || profile?.groupId,
        } as any);
        req.fundEntryId = entry.id;
      }
    }

    req.status = action;
    req.reviewedBy = reviewerName;
    req.reviewedAt = new Date().toISOString();
    req.reviewNotes = reviewNotes?.trim() || undefined;
    this.storage.setItem(STORAGE_KEYS.SHARE_REQUESTS, JSON.stringify(requests));
    return req;
  }

  async updateShareRequest(id: string, input: ShareRequestEditInput): Promise<ShareRequest> {
    const requests = await this.getShareRequests();
    const index = requests.findIndex((r) => r.id === id);
    if (index === -1) throw new Error('Share request not found.');
    const block =
      getShareRequestEditBlockReason(requests[index]) || validateShareEditReason(input.reason);
    if (block) throw new Error(block);

    requests[index] = {
      ...requests[index],
      referenceNo: input.referenceNo?.trim() || undefined,
      notes: input.notes?.trim() || undefined,
      editedAt: new Date().toISOString(),
      editedBy: input.editedBy,
      editReason: input.reason.trim(),
    };
    this.storage.setItem(STORAGE_KEYS.SHARE_REQUESTS, JSON.stringify(requests));
    return requests[index];
  }

  async voidShareRequest(id: string, input: ShareRequestVoidInput): Promise<ShareRequest> {
    const requests = await this.getShareRequests();
    const index = requests.findIndex((r) => r.id === id);
    if (index === -1) throw new Error('Share request not found.');
    const current = requests[index];
    const profiles = await this.getProfiles();
    const profile = profiles.find((p) => p.id === current.memberId);
    const block =
      getShareRequestVoidBlockReason(current, profile) || validateShareVoidReason(input.reason);
    if (block) throw new Error(block);

    const cleanReason = input.reason.trim();
    if (current.status === 'approved' && current.fundEntryId) {
      // Throws when the row is missing or already voided, before anything else changes.
      await this.voidFundEntry(current.fundEntryId, {
        reason: `Share request voided: ${cleanReason}`,
        voidedBy: input.voidedBy,
      });
      if (current.requestType === 'committed' && profile) {
        const capital = Math.round(current.sharesCount * current.perShareValue * 100) / 100;
        profile.committedShares = Math.max(
          0,
          Math.round(((profile.committedShares || 0) - current.sharesCount) * 100) / 100
        );
        profile.committedCapital = Math.max(
          0,
          Math.round(((profile.committedCapital || 0) - capital) * 100) / 100
        );
        this.storage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(profiles));
      }
    }

    requests[index] = {
      ...current,
      status: current.status === 'pending' ? 'cancelled' : current.status,
      voided: true,
      voidedAt: new Date().toISOString(),
      voidedBy: input.voidedBy,
      voidReason: cleanReason,
    };
    this.storage.setItem(STORAGE_KEYS.SHARE_REQUESTS, JSON.stringify(requests));
    return requests[index];
  }

  async settleCommittedShares(input: {
    memberId: string;
    sharesToSettle?: number;
    recordedBy: string;
    referenceNo?: string;
    notes?: string;
    paymentDate?: string;
  }): Promise<FundEntry> {
    const paymentDate = input.paymentDate || toISODateString(new Date());
    const profiles = await this.getProfiles();
    const profile = profiles.find((p) => p.id === input.memberId);
    if (!profile) throw new Error('Member profile not found.');

    const currentShares = Math.round((profile.committedShares || 0) * 100) / 100;
    const settings = await this.getSettings();
    const targetGroupId = (input as any).groupId || profile.groupId;
    const groupCfg = Array.isArray(settings.groups)
      ? settings.groups.find((g) => g.id === targetGroupId)
      : undefined;
    const shareValue = groupCfg?.shareValue || settings.shareValue || 2000;
    const currentCapital =
      Math.round((profile.committedCapital || currentShares * shareValue) * 100) / 100;

    if (currentShares <= 0 || currentCapital <= 0) {
      throw new Error('This member has no unpaid committed shares to settle.');
    }

    const settleShares = Math.round((input.sharesToSettle ?? currentShares) * 100) / 100;
    if (!Number.isFinite(settleShares) || settleShares <= 0 || settleShares > currentShares) {
      throw new Error(`Shares to settle must be greater than 0 and at most ${currentShares}.`);
    }
    const dateError = getSettlementDateError({
      member: profile,
      fundEntries: (await this.getFundEntries()).filter((e) => !e.voided),
      shares: settleShares,
      date: paymentDate,
      shareValue,
    });
    if (dateError) throw new Error(dateError);

    let settleCapital: number;
    if (settleShares >= currentShares) {
      settleCapital = currentCapital;
      profile.committedShares = 0;
      profile.committedCapital = 0;
    } else {
      settleCapital = Math.round(currentCapital * (settleShares / currentShares) * 100) / 100;
      profile.committedShares = Math.max(0, Math.round((currentShares - settleShares) * 100) / 100);
      profile.committedCapital = Math.max(
        0,
        Math.round((currentCapital - settleCapital) * 100) / 100
      );
    }

    this.storage.setItem(STORAGE_KEYS.PROFILES, JSON.stringify(profiles));

    return this.addFundEntry({
      type: 'contribution',
      amount: settleCapital,
      sharesCount: settleShares,
      direction: 'inflow',
      memberId: profile.id,
      memberName: profile.fullName,
      recordedBy: input.recordedBy || 'Treasurer',
      category: SHARE_LEDGER_CATEGORY.settlement,
      description: describeWithNote(
        `Committed share capital settled (${settleShares} ${settleShares === 1 ? 'share' : 'shares'} converted to paid-up capital)`,
        input.notes
      ),
      date: paymentDate,
      referenceNo: input.referenceNo?.trim() || undefined,
      groupId: targetGroupId,
    } as any);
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
    const paymentDate = input.paymentDate || toISODateString(new Date());
    const dateError = validatePaymentDate(paymentDate);
    if (dateError) throw new Error(dateError);
    const settings = await this.getSettings();
    const profiles = await this.getProfiles();
    const memberProfile = profiles.find((p) => p.id === input.memberId);
    const targetGroupId = input.groupId || memberProfile?.groupId;
    const groupCfg = Array.isArray(settings.groups)
      ? settings.groups.find((g) => g.id === targetGroupId)
      : undefined;
    const perShareValue = groupCfg?.shareValue || settings.shareValue || 2000;
    const interestRate = groupCfg?.defaultMonthlyInterestRate ?? settings.defaultMonthlyInterestRate ?? 10.0;

    const createdReq = await this.createShareRequest({
      memberId: input.memberId,
      memberName: input.memberName,
      sharesCount: input.sharesCount,
      perShareValue,
      requestType: 'committed',
      interestRate,
      referenceNo: input.referenceNo,
      notes:
        input.notes?.trim() ||
        (input.paidNow
          ? undefined
          : PENDING_INTEREST_NOTE),
      requestedDate: paymentDate,
      groupId: targetGroupId,
    } as any);

    if (input.paidNow) {
      return this.reviewShareRequest(
        createdReq.id,
        'approved',
        input.recordedBy || 'Treasurer',
        'Advance interest paid upfront',
        paymentDate
      );
    }

    return createdReq;
  }

  // --- Loan Applications ---

  async getLoanApplications(): Promise<LoanApplication[]> {
    this.ensureSeeded();
    const data = this.storage.getItem(STORAGE_KEYS.APPLICATIONS);
    return data ? (JSON.parse(data) as LoanApplication[]) : [];
  }

  async createLoanApplication(
    app: Omit<LoanApplication, 'id' | 'status' | 'appliedDate'> & { appliedDate?: string }
  ): Promise<LoanApplication> {
    if (!Number.isFinite(app.requestedAmount) || app.requestedAmount <= 0) {
      throw new Error('Requested loan amount must be greater than 0.');
    }
    const apps = await this.getLoanApplications();
    const newApp: LoanApplication = {
      ...app,
      id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      status: 'pending',
      appliedDate: app.appliedDate || toISODateString(new Date()),
    };
    apps.push(newApp);
    this.storage.setItem(STORAGE_KEYS.APPLICATIONS, JSON.stringify(apps));
    return newApp;
  }

  async updateApplicationStatus(
    id: string,
    status: ApplicationStatus,
    notes?: string,
    reviewerId?: string
  ): Promise<LoanApplication> {
    const apps = await this.getLoanApplications();
    const app = apps.find((a) => a.id === id);
    if (!app) {
      throw new Error(`Loan application with id "${id}" not found`);
    }

    app.status = status;
    if (notes !== undefined) app.reviewNotes = notes;
    if (reviewerId !== undefined) app.reviewedBy = reviewerId;
    app.reviewedAt = new Date().toISOString();

    this.storage.setItem(STORAGE_KEYS.APPLICATIONS, JSON.stringify(apps));
    return app;
  }

  async updateCoMakerStatus(
    id: string,
    coMakerStatus: import('../types').CoMakerStatus,
    notes?: string
  ): Promise<LoanApplication> {
    const apps = await this.getLoanApplications();
    const app = apps.find((a) => a.id === id);
    if (!app) {
      throw new Error(`Application with id "${id}" not found`);
    }
    app.coMakerStatus = coMakerStatus;
    app.coMakerRespondedAt = new Date().toISOString();
    if (notes) {
      app.coMakerNotes = notes;
    }
    this.storage.setItem(STORAGE_KEYS.APPLICATIONS, JSON.stringify(apps));
    return app;
  }

  // --- Loans ---

  async getLoans(): Promise<Loan[]> {
    this.ensureSeeded();
    const data = this.storage.getItem(STORAGE_KEYS.LOANS);
    return data ? (JSON.parse(data) as Loan[]) : [];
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

    const apps = await this.getLoanApplications();
    const app = apps.find((a) => a.id === applicationId);
    if (!app) {
      throw new Error(`Application with id "${applicationId}" not found`);
    }

    if (app.status !== 'approved' && app.status !== 'pending') {
      throw new Error(`Application cannot be disbursed in status: "${app.status}"`);
    }
    if (app.coMakerRequired && app.coMakerStatus !== 'accepted') {
      throw new Error('Nominated co-maker must accept the terms and conditions before disbursement.');
    }

    // Mark application as disbursed
    app.status = 'disbursed';
    this.storage.setItem(STORAGE_KEYS.APPLICATIONS, JSON.stringify(apps));

    const startDateStr = options?.loanDate || toISODateString(new Date());
    const methodLabel = method === 'e-wallet' ? 'E-Wallet' : 'Cash';
    const noteSuffix =
      method === 'e-wallet' ? ` [E-Wallet Ref: ${refNo}]` : ' [Cash]';

    const isFixedMode = options?.interestMode === 'fixed';
    const scheduledInterestVal = isFixedMode
      ? Math.max(0, Math.round((Number(options?.scheduledInterest) || 0) * 100) / 100)
      : undefined;

    const newLoan: Loan = {
      id: `loan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      groupId: app.groupId || (options as any)?.groupId,
      applicationId: app.id,
      borrowerId: app.borrowerId,
      borrowerName: app.borrowerName,
      principalAmount: app.requestedAmount,
      monthlyInterestRate: isFixedMode ? 0 : (app.monthlyInterestRate ?? 5.0),
      interestMode: isFixedMode ? 'fixed' : 'monthly',
      scheduledInterest: scheduledInterestVal,
      loanType: options?.loanType?.trim() || undefined,
      applicationNo: options?.applicationNo?.trim() || undefined,
      dueDate: options?.dueDate?.trim() || undefined,
      startDate: startDateStr,
      status: 'active',
      principalPaid: 0,
      interestPaid: 0,
      notes: `${app.purpose}${noteSuffix}`,
      coMakerId: app.coMakerId,
      coMakerName: app.coMakerName,
    };

    const loans = await this.getLoans();
    loans.push(newLoan);
    this.storage.setItem(STORAGE_KEYS.LOANS, JSON.stringify(loans));

    // Auto-record fund disbursement outflow entry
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
      groupId: newLoan.groupId,
    } as any);

    return newLoan;
  }

  // --- Payments ---

  private readAllPaymentsSync(): LoanPayment[] {
    this.ensureSeeded();
    const data = this.storage.getItem(STORAGE_KEYS.PAYMENTS);
    return data ? (JSON.parse(data) as LoanPayment[]) : [];
  }

  async getPayments(
    loanId?: string,
    options?: { includeVoided?: boolean }
  ): Promise<LoanPayment[]> {
    const payments = this.readAllPaymentsSync();
    const filtered = options?.includeVoided ? payments : payments.filter((p) => !p.voided);
    if (loanId) {
      return filtered.filter((p) => p.loanId === loanId);
    }
    return filtered;
  }

  async updateLoan(id: string, input: LoanEditInput): Promise<Loan> {
    const loans = await this.getLoans();
    const index = loans.findIndex((l) => l.id === id);
    if (index === -1) {
      throw new Error(`Loan with id "${id}" not found`);
    }
    const current = loans[index];
    if (current.voided) {
      throw new Error('Voided loans cannot be edited.');
    }
    const reasonErr = validateLoanEditReason(input.reason);
    if (reasonErr) throw new Error(reasonErr);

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

    const updated: Loan = {
      ...current,
      notes: input.notes?.trim() || undefined,
      monthlyInterestRate: nextRate,
      startDate: nextStartDate,
      editedAt: new Date().toISOString(),
      editedBy: input.editedBy,
      editReason: input.reason.trim(),
    };
    loans[index] = updated;
    this.storage.setItem(STORAGE_KEYS.LOANS, JSON.stringify(loans));
    return updated;
  }

  async voidLoan(id: string, input: LoanVoidInput): Promise<Loan> {
    const loans = await this.getLoans();
    const index = loans.findIndex((l) => l.id === id);
    if (index === -1) {
      throw new Error(`Loan with id "${id}" not found`);
    }
    const current = loans[index];
    const block = getLoanVoidBlockReason(current);
    if (block) throw new Error(block);

    const reasonErr = validateLoanVoidReason(input.reason);
    if (reasonErr) throw new Error(reasonErr);

    // Find the ledger row before writing anything, so an unclear match changes nothing.
    const ledgerRow = matchDisbursementLedgerRow(await this.getFundEntries(), current);
    if (ledgerRow.problem) throw new Error(ledgerRow.problem);

    const now = new Date().toISOString();
    const cleanReason = input.reason.trim();
    const voidedLoan: Loan = {
      ...current,
      voided: true,
      voidedAt: now,
      voidedBy: input.voidedBy,
      voidReason: cleanReason,
    };
    loans[index] = voidedLoan;
    this.storage.setItem(STORAGE_KEYS.LOANS, JSON.stringify(loans));

    // Void matching disbursement ledger entry so cash-on-hand stays reconciled.
    if (ledgerRow.entry) {
      await this.voidFundEntry(ledgerRow.entry.id, {
        reason: `Loan voided: ${cleanReason}`,
        voidedBy: input.voidedBy,
      });
    }

    // Revert linked application status if applicable.
    if (current.applicationId) {
      const apps = await this.getLoanApplications();
      const app = apps.find((a) => a.id === current.applicationId);
      if (app && app.status === 'disbursed') {
        app.status = 'cancelled';
        app.reviewNotes = `Loan voided: ${cleanReason}`;
        app.reviewedAt = now;
        this.storage.setItem(STORAGE_KEYS.APPLICATIONS, JSON.stringify(apps));
      }
    }

    return voidedLoan;
  }

  async voidLoanPayment(id: string, input: LoanPaymentVoidInput): Promise<LoanPayment> {
    const payments = this.readAllPaymentsSync();
    const index = payments.findIndex((p) => p.id === id);
    if (index === -1) {
      throw new Error(`Loan payment with id "${id}" not found`);
    }
    const current = payments[index];
    const loans = await this.getLoans();
    const loan = loans.find((l) => l.id === current.loanId);
    if (!loan) throw new Error('The loan behind this payment was not found.');
    const block = getLoanPaymentVoidBlockReason(current, payments, loan);
    if (block) throw new Error(block);

    const reasonErr = validateLoanVoidReason(input.reason);
    if (reasonErr) throw new Error(reasonErr);

    // Find the ledger row before writing anything, so an unclear match changes nothing.
    const ledgerRow = matchRepaymentLedgerRow(await this.getFundEntries(), current, loan);
    if (ledgerRow.problem) throw new Error(ledgerRow.problem);

    const now = new Date().toISOString();
    const cleanReason = input.reason.trim();
    const voidedPayment: LoanPayment = {
      ...current,
      voided: true,
      voidedAt: now,
      voidedBy: input.voidedBy,
      voidReason: cleanReason,
    };
    payments[index] = voidedPayment;
    this.storage.setItem(STORAGE_KEYS.PAYMENTS, JSON.stringify(payments));

    // Reverse loan balances
    loan.principalPaid = Math.max(
      0,
      Math.round(((loan.principalPaid || 0) - (current.principalPortion || 0)) * 100) / 100
    );
    loan.interestPaid = Math.max(
      0,
      Math.round(((loan.interestPaid || 0) - (current.interestPortion || 0)) * 100) / 100
    );
    loan.lastPaymentDate = getLatestActivePayment(
      payments.filter((p) => p.loanId === loan.id)
    )?.paymentDate;
    // Undoing any payment, even an interest-only one, means money is owed again.
    if (loan.status === 'paid') loan.status = 'active';
    this.storage.setItem(STORAGE_KEYS.LOANS, JSON.stringify(loans));

    // Void the matching repayment ledger row so cash-on-hand stays exact.
    if (ledgerRow.entry) {
      await this.voidFundEntry(ledgerRow.entry.id, {
        reason: `Loan payment voided: ${cleanReason}`,
        voidedBy: input.voidedBy,
      });
    }

    return voidedPayment;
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
    const loans = await this.getLoans();
    const loan = loans.find((l) => l.id === payment.loanId);
    if (!loan) {
      throw new Error(`Loan with id "${payment.loanId}" not found`);
    }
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

    const newPayment: LoanPayment = {
      ...payment,
      id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      recordedAt: new Date().toISOString(),
    };

    const payments = this.readAllPaymentsSync();
    payments.push(newPayment);
    this.storage.setItem(STORAGE_KEYS.PAYMENTS, JSON.stringify(payments));

    // Update loan balances
    loan.principalPaid = Math.round(((loan.principalPaid || 0) + (payment.principalPortion || 0)) * 100) / 100;
    loan.interestPaid = Math.round(((loan.interestPaid || 0) + (payment.interestPortion || 0)) * 100) / 100;
    loan.lastPaymentDate = payment.paymentDate;

    // Check if fully paid off using pre-mutation summary so partial interest payments don't falsely clear unpaidInterest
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

    this.storage.setItem(STORAGE_KEYS.LOANS, JSON.stringify(loans));

    // Auto-record fund repayment inflow entry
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
      groupId: loan.groupId || (payment as any).groupId,
    } as any);

    return newPayment;
  }

  // --- Settings ---

  async getSettings(): Promise<AppSettings> {
    this.ensureSeeded();
    const data = this.storage.getItem(STORAGE_KEYS.SETTINGS);
    if (data) {
      return JSON.parse(data) as AppSettings;
    }
    return getInitialMockData().settings;
  }

  async updateSettings(settings: Partial<AppSettings>): Promise<AppSettings> {
    const current = await this.getSettings();
    const updated: AppSettings = {
      ...current,
      ...settings,
    };
    this.storage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(updated));
    return updated;
  }

  // --- Announcements / Notice Board ---

  async getAnnouncements(): Promise<Announcement[]> {
    this.ensureSeeded();
    const data = this.storage.getItem(STORAGE_KEYS.ANNOUNCEMENTS);
    return data ? (JSON.parse(data) as Announcement[]) : [];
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
    const items = await this.getAnnouncements();
    const created: Announcement = {
      id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      groupId: input.groupId,
      title,
      message,
      category: input.category || 'info',
      isActive: true,
      createdBy: input.createdBy || 'Treasurer',
      createdAt: new Date().toISOString(),
    };
    items.unshift(created);
    this.storage.setItem(STORAGE_KEYS.ANNOUNCEMENTS, JSON.stringify(items));
    return created;
  }

  async deleteAnnouncement(id: string): Promise<void> {
    const items = await this.getAnnouncements();
    const filtered = items.filter((a) => a.id !== id);
    this.storage.setItem(STORAGE_KEYS.ANNOUNCEMENTS, JSON.stringify(filtered));
  }
}

export const localStorageAdapter = new LocalStorageAdapter();
