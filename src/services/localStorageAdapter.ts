import type {
  UserProfile,
  UserRole,
  FundEntry,
  FundEntryEditInput,
  FundEntryVoidInput,
  ShareRequest,
  Announcement,
  AnnouncementCategory,
  LoanApplication,
  ApplicationStatus,
  Loan,
  LoanPayment,
  AppSettings,
} from '../types';
import type { DatabaseAdapter } from './databaseAdapter';
import { getInitialMockData } from './mockData';
import { calculateLoanSummary, parseLocalDate } from './interestEngine';
import { toISODateString } from '../utils/formatters';
import { validateEditReason, validateVoidReason } from '../utils/fundEntryGuards';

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

    const updated: FundEntry = {
      ...current,
      description,
      date: input.date,
      referenceNo: input.referenceNo?.trim() || undefined,
      editedAt: new Date().toISOString(),
      editedBy: input.editedBy,
      editReason: input.editReason.trim(),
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

    const voided: FundEntry = {
      ...current,
      voided: true,
      voidedAt: new Date().toISOString(),
      voidedBy: input.voidedBy,
      voidReason: input.reason.trim(),
    };

    entries[index] = voided;
    this.storage.setItem(STORAGE_KEYS.FUNDS, JSON.stringify(entries));
    return voided;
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
      requestedDate: toISODateString(new Date()),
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
    reviewNotes?: string
  ): Promise<ShareRequest> {
    const requests = await this.getShareRequests();
    const req = requests.find((r) => r.id === id);
    if (!req) throw new Error('Share request not found.');
    if (req.status !== 'pending') {
      throw new Error(`This share request has already been processed (status: ${req.status}).`);
    }

    if (action === 'approved') {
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
          description:
            req.notes?.trim() ||
            `Advance interest for committed shares (${req.sharesCount} ${req.sharesCount === 1 ? 'share' : 'shares'} @ ${rateLabel}%)`,
          date: toISODateString(new Date()),
          referenceNo: req.referenceNo,
        });
        req.fundEntryId = entry.id;
      } else {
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
          date: toISODateString(new Date()),
          referenceNo: req.referenceNo,
        });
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

  async settleCommittedShares(input: {
    memberId: string;
    sharesToSettle?: number;
    recordedBy: string;
    referenceNo?: string;
    notes?: string;
  }): Promise<FundEntry> {
    const profiles = await this.getProfiles();
    const profile = profiles.find((p) => p.id === input.memberId);
    if (!profile) throw new Error('Member profile not found.');

    const currentShares = Math.round((profile.committedShares || 0) * 100) / 100;
    const settings = await this.getSettings();
    const shareValue = settings.shareValue || 2000;
    const currentCapital =
      Math.round((profile.committedCapital || currentShares * shareValue) * 100) / 100;

    if (currentShares <= 0 || currentCapital <= 0) {
      throw new Error('This member has no unpaid committed shares to settle.');
    }

    const settleShares = Math.round((input.sharesToSettle ?? currentShares) * 100) / 100;
    if (!Number.isFinite(settleShares) || settleShares <= 0 || settleShares > currentShares) {
      throw new Error(`Shares to settle must be greater than 0 and at most ${currentShares}.`);
    }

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
      description:
        input.notes?.trim() ||
        `Committed share capital settled (${settleShares} ${settleShares === 1 ? 'share' : 'shares'} converted to paid-up capital)`,
      date: toISODateString(new Date()),
      referenceNo: input.referenceNo?.trim() || undefined,
    });
  }

  async treasurerAddCommittedShares(input: {
    memberId: string;
    memberName: string;
    sharesCount: number;
    paidNow: boolean;
    recordedBy: string;
    referenceNo?: string;
    notes?: string;
  }): Promise<ShareRequest> {
    const settings = await this.getSettings();
    const perShareValue = settings.shareValue || 2000;
    const interestRate = settings.defaultMonthlyInterestRate ?? 10.0;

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
          : 'Pending advance interest payment (to be paid later)'),
    });

    if (input.paidNow) {
      return this.reviewShareRequest(
        createdReq.id,
        'approved',
        input.recordedBy || 'Treasurer',
        'Advance interest paid upfront'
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
    app: Omit<LoanApplication, 'id' | 'status' | 'appliedDate'>
  ): Promise<LoanApplication> {
    if (!Number.isFinite(app.requestedAmount) || app.requestedAmount <= 0) {
      throw new Error('Requested loan amount must be greater than 0.');
    }
    const apps = await this.getLoanApplications();
    const newApp: LoanApplication = {
      ...app,
      id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      status: 'pending',
      appliedDate: toISODateString(new Date()),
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
    options?: { method: 'cash' | 'e-wallet'; referenceNo?: string }
  ): Promise<Loan> {
    const method = options?.method ?? 'cash';
    const refNo = options?.referenceNo?.trim();
    if (method === 'e-wallet' && !refNo) {
      throw new Error('Reference number is required for E-Wallet disbursements.');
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

    const todayStr = toISODateString(new Date());
    const methodLabel = method === 'e-wallet' ? 'E-Wallet' : 'Cash';
    const noteSuffix =
      method === 'e-wallet' ? ` [E-Wallet Ref: ${refNo}]` : ' [Cash]';

    const newLoan: Loan = {
      id: `loan-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      applicationId: app.id,
      borrowerId: app.borrowerId,
      borrowerName: app.borrowerName,
      principalAmount: app.requestedAmount,
      monthlyInterestRate: app.monthlyInterestRate ?? 5.0,
      startDate: todayStr,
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
      date: todayStr,
      referenceNo: refNo || `DISB-${newLoan.id.slice(-4).toUpperCase()}`,
    });

    return newLoan;
  }

  // --- Payments ---

  async getPayments(loanId?: string): Promise<LoanPayment[]> {
    this.ensureSeeded();
    const data = this.storage.getItem(STORAGE_KEYS.PAYMENTS);
    const payments = data ? (JSON.parse(data) as LoanPayment[]) : [];
    if (loanId) {
      return payments.filter((p) => p.loanId === loanId);
    }
    return payments;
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
    };

    const payments = await this.getPayments();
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
    });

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
  }): Promise<Announcement> {
    const title = input.title.trim();
    const message = input.message.trim();
    if (!title || !message) {
      throw new Error('Announcement title and message are required.');
    }
    const items = await this.getAnnouncements();
    const created: Announcement = {
      id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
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
