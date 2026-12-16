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
  DisbursementOptions,
} from '../types';

export interface DatabaseAdapter {
  // Profiles
  getProfiles(): Promise<UserProfile[]>;
  createProfile(profile: UserProfile): Promise<UserProfile>;
  updateProfileRole(id: string, role: UserRole): Promise<UserProfile>;

  // Fund ledger
  getFundEntries(): Promise<FundEntry[]>;
  addFundEntry(entry: Omit<FundEntry, 'id'>): Promise<FundEntry>;
  /** Correct non-money fields (description/date/reference) with a recorded reason. */
  updateFundEntry?(id: string, input: FundEntryEditInput): Promise<FundEntry>;
  /** Soft delete: mark the row void with a recorded reason. Money is never erased. */
  voidFundEntry?(id: string, input: FundEntryVoidInput): Promise<FundEntry>;

  // Member share contribution requests (treasurer-verified)
  getShareRequests?(): Promise<ShareRequest[]>;
  createShareRequest?(input: {
    memberId: string;
    memberName: string;
    sharesCount: number;
    perShareValue: number;
    requestType?: import('../types').ShareRequestType;
    interestRate?: number;
    referenceNo?: string;
    notes?: string;
  }): Promise<ShareRequest>;
  cancelShareRequest?(id: string, cancelledBy?: string): Promise<ShareRequest>;
  reviewShareRequest?(
    id: string,
    action: 'approved' | 'rejected',
    reviewerName: string,
    reviewNotes?: string
  ): Promise<ShareRequest>;
  settleCommittedShares?(input: {
    memberId: string;
    sharesToSettle?: number;
    recordedBy: string;
    referenceNo?: string;
    notes?: string;
  }): Promise<FundEntry>;
  treasurerAddCommittedShares?(input: {
    memberId: string;
    memberName: string;
    sharesCount: number;
    paidNow: boolean;
    recordedBy: string;
    referenceNo?: string;
    notes?: string;
  }): Promise<ShareRequest>;

  // Loan applications
  getLoanApplications(): Promise<LoanApplication[]>;
  createLoanApplication(app: Omit<LoanApplication, 'id' | 'status' | 'appliedDate'>): Promise<LoanApplication>;
  updateApplicationStatus(
    id: string,
    status: ApplicationStatus,
    notes?: string,
    reviewerId?: string
  ): Promise<LoanApplication>;
  updateCoMakerStatus?(
    id: string,
    coMakerStatus: import('../types').CoMakerStatus,
    notes?: string
  ): Promise<LoanApplication>;

  // Active & historical loans
  getLoans(): Promise<Loan[]>;
  disburseLoan(
    applicationId: string,
    recordedBy: string,
    options?: DisbursementOptions
  ): Promise<Loan>;

  // Loan repayments
  getPayments(loanId?: string): Promise<LoanPayment[]>;
  recordPayment(payment: Omit<LoanPayment, 'id'>): Promise<LoanPayment>;

  // Settings
  getSettings(): Promise<AppSettings>;
  updateSettings(settings: Partial<AppSettings>): Promise<AppSettings>;

  // Cooperative announcements / notice board
  getAnnouncements?(): Promise<Announcement[]>;
  createAnnouncement?(input: {
    title: string;
    message: string;
    category: AnnouncementCategory;
    createdBy: string;
  }): Promise<Announcement>;
  deleteAnnouncement?(id: string): Promise<void>;

  // Mock / Reset
  resetToMockData(): Promise<void>;
}
