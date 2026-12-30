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
  DisbursementOptions,
  HulugaGroup,
} from '../types';

export interface DatabaseAdapter {
  // Profiles
  getProfiles(): Promise<UserProfile[]>;
  createProfile(profile: UserProfile): Promise<UserProfile>;
  updateProfileRole(id: string, role: UserRole): Promise<UserProfile>;
  updateMemberProfile?(id: string, input: MemberEditInput): Promise<UserProfile>;
  updateMemberStatus?(id: string, input: MemberStatusChangeInput): Promise<UserProfile>;

  // Fund ledger
  getFundEntries(): Promise<FundEntry[]>;
  addFundEntry(entry: Omit<FundEntry, 'id'>): Promise<FundEntry>;
  /** Correct non-money fields (description/date/reference) with a recorded reason. */
  updateFundEntry?(id: string, input: FundEntryEditInput): Promise<FundEntry>;
  /** Soft delete: mark the row void with a recorded reason. Money is never erased. */
  voidFundEntry?(id: string, input: FundEntryVoidInput): Promise<FundEntry>;
  /** Unvoid (restore) a voided row, keeping both the void and restore audit entries. */
  restoreFundEntry?(id: string, input: FundEntryRestoreInput): Promise<FundEntry>;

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
    reviewNotes?: string,
    /** Day the member actually paid (YYYY-MM-DD). Today when omitted. */
    paymentDate?: string
  ): Promise<ShareRequest>;
  /** Correct the reference or notes with a recorded reason. Shares and amount are immutable. */
  updateShareRequest?(id: string, input: ShareRequestEditInput): Promise<ShareRequest>;
  /** Void the request together with its ledger row and any committed shares it added. */
  voidShareRequest?(id: string, input: ShareRequestVoidInput): Promise<ShareRequest>;
  settleCommittedShares?(input: {
    memberId: string;
    sharesToSettle?: number;
    recordedBy: string;
    referenceNo?: string;
    notes?: string;
    /** Day the member actually paid (YYYY-MM-DD). Today when omitted. */
    paymentDate?: string;
  }): Promise<FundEntry>;
  treasurerAddCommittedShares?(input: {
    memberId: string;
    memberName: string;
    sharesCount: number;
    paidNow: boolean;
    recordedBy: string;
    referenceNo?: string;
    notes?: string;
    /** Day the shares were committed and the first interest paid. Today when omitted. */
    paymentDate?: string;
  }): Promise<ShareRequest>;

  // Loan applications
  getLoanApplications(): Promise<LoanApplication[]>;
  createLoanApplication(
    app: Omit<LoanApplication, 'id' | 'status' | 'appliedDate'> & { appliedDate?: string }
  ): Promise<LoanApplication>;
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
  updateLoan?(id: string, input: LoanEditInput): Promise<Loan>;
  voidLoan?(id: string, input: LoanVoidInput): Promise<Loan>;

  // Loan repayments
  getPayments(loanId?: string, options?: { includeVoided?: boolean }): Promise<LoanPayment[]>;
  recordPayment(payment: Omit<LoanPayment, 'id'>): Promise<LoanPayment>;
  voidLoanPayment?(id: string, input: LoanPaymentVoidInput): Promise<LoanPayment>;

  // Settings
  getSettings(): Promise<AppSettings>;
  updateSettings(settings: Partial<AppSettings>): Promise<AppSettings>;

  // Cooperative announcements / notice board (scoped to the active group)
  getAnnouncements?(): Promise<Announcement[]>;
  createAnnouncement?(input: {
    title: string;
    message: string;
    category: AnnouncementCategory;
    createdBy: string;
    groupId?: string;
  }): Promise<Announcement>;
  deleteAnnouncement?(id: string): Promise<void>;

  /** Groups visible to the signed-in account (Supabase `groups` table). Optional. */
  getGroups?(): Promise<HulugaGroup[]>;

  // Mock / Reset
  resetToMockData(): Promise<void>;
}
