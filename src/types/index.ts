export type UserRole = 'treasurer' | 'member';

export interface UserProfile {
  id: string;
  username: string;
  fullName: string;
  firstName?: string;
  lastName?: string;
  address?: string;
  role: UserRole;
  avatarUrl?: string;
  phoneNumber?: string;
  joinedDate: string;
  status: 'active' | 'suspended';
  committedShares?: number;
  committedCapital?: number;
  creditLimit?: number;
  generatedPassword?: string;
}

export type FundEntryType =
  | 'contribution'       // Member regular capital contribution
  | 'deposit'            // General external capital deposit
  | 'loan_disbursement'  // Cash outflow when loan is given out
  | 'loan_repayment'     // Cash inflow from loan principal or interest
  | 'expense'            // Operational or bank fee
  | 'adjustment';        // Manual ledger adjustment

export interface FundEntry {
  id: string;
  type: FundEntryType;
  amount: number;
  sharesCount?: number;
  direction: 'inflow' | 'outflow';
  memberId?: string;
  memberName?: string;
  recordedBy: string;
  description: string;
  date: string;
  referenceNo?: string;
  /**
   * Structured money split for repayment/adjustment rows. Optional for legacy
   * entries that only carried the split inside `description`.
   */
  category?: string;
  principalPortion?: number;
  interestPortion?: number;
  /**
   * Soft-delete marker. Voided rows stay in the ledger for the audit trail but
   * are excluded from every balance, total and export total.
   */
  voided?: boolean;
  voidedAt?: string;
  voidedBy?: string;
  voidReason?: string;
  /** Last metadata correction, kept so a changed row always says who/why. */
  editedAt?: string;
  editedBy?: string;
  editReason?: string;
}

export interface FundEntryEditInput {
  description: string;
  date: string;
  referenceNo?: string;
  editReason: string;
  editedBy: string;
}

export interface FundEntryVoidInput {
  reason: string;
  voidedBy: string;
}

export type ShareRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type ShareRequestType = 'paid' | 'committed';

export type AnnouncementCategory = 'info' | 'important' | 'payment';

export interface Announcement {
  id: string;
  title: string;
  message: string;
  category: AnnouncementCategory;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
}

export interface ShareRequest {
  id: string;
  memberId: string;
  memberName: string;
  sharesCount: number;
  perShareValue: number;
  amount: number;
  requestType?: ShareRequestType;
  advanceInterestRate?: number;
  advanceInterestAmount?: number;
  status: ShareRequestStatus;
  referenceNo?: string;
  notes?: string;
  requestedDate: string;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNotes?: string;
  fundEntryId?: string;
}

export type ApplicationStatus = 'pending' | 'approved' | 'rejected' | 'disbursed' | 'cancelled';
export type CoMakerStatus = 'none' | 'pending' | 'accepted' | 'declined';

export interface LoanApplication {
  id: string;
  borrowerId: string;
  borrowerName: string;
  requestedAmount: number;
  purpose: string;
  monthlyInterestRate: number; // e.g. 5.0 for 5%
  status: ApplicationStatus;
  appliedDate: string;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNotes?: string;
  coMakerRequired?: boolean;
  coMakerId?: string;
  coMakerName?: string;
  coMakerStatus?: CoMakerStatus;
  coMakerRespondedAt?: string;
  coMakerNotes?: string;
}

export type LoanStatus = 'active' | 'paid' | 'defaulted';

export type DisbursementMethod = 'cash' | 'e-wallet';

export interface DisbursementOptions {
  method: DisbursementMethod;
  referenceNo?: string;
}

export interface Loan {
  id: string;
  applicationId?: string;
  borrowerId: string;
  borrowerName: string;
  principalAmount: number;
  monthlyInterestRate: number; // Default 5.0%
  startDate: string;
  status: LoanStatus;
  principalPaid: number;
  interestPaid: number;
  lastPaymentDate?: string;
  notes?: string;
  coMakerId?: string;
  coMakerName?: string;
}

export interface LoanPayment {
  id: string;
  loanId: string;
  borrowerId: string;
  recordedBy: string;
  amount: number;
  interestPortion: number;
  principalPortion: number;
  paymentDate: string;
  referenceNo?: string;
  notes?: string;
}

export interface DividendFee {
  id: string;
  name: string;
  type: 'fixed' | 'percent';
  value: number;
}

export interface AppSettings {
  organizationName: string;
  currencySymbol: string;
  defaultMonthlyInterestRate: number;
  shareValue?: number;
  memberLoanLimit?: number;
  /** Multiplier applied to paid-up share capital (e.g. 2.0 = 200% / 2x shares). */
  loanShareMultiplier?: number;
  /** Percentage of net liquid pool held as a cash reserve buffer (e.g. 15 = 15%). */
  treasuryReservePercent?: number;
  /** Max percentage of total fund pool any single borrower may hold (0 = disabled). */
  maxPoolConcentrationPercent?: number;
  cycleYear?: number;
  treasurerFeePercent?: number;
  customDividendFees?: DividendFee[];
  /** Threshold for requiring an eligible co-maker (default 20,000, 0 = disabled). */
  coMakerLoanThreshold?: number;
}

export interface MemberDividendRow {
  memberId: string;
  memberName: string;
  username: string;
  capitalContributed: number;
  shares: number;
  ownershipPercent: number;
  dividendEarned: number;
  totalYearEndReturn: number;
  unpaidDebtBalance?: number;
}

export interface DividendSummary {
  cycleYear: number;
  loanInterestRevenue?: number;
  shareInterestRevenue?: number;
  grossInterestRevenue: number;
  treasurerFeePercent: number;
  treasurerFeeAmount: number;
  customFeesBreakdown: Array<{
    id: string;
    name: string;
    type: 'fixed' | 'percent';
    value: number;
    calculatedAmount: number;
  }>;
  totalFees: number;
  netDistributableRevenue: number;
  totalShares: number;
  dividendPerShare: number;
  memberRows: MemberDividendRow[];
}

export interface LoanSummary {
  principalAmount: number;
  monthlyInterestRate: number;
  monthlyInterestAmount: number;
  monthsElapsed: number;
  totalInterestIncurred: number;
  totalInterestPaid: number;
  unpaidInterest: number;
  remainingPrincipal: number;
  totalPayoffAmount: number;
  isFullyPaid: boolean;
}

export interface PaymentAllocation {
  interestPortion: number;
  principalPortion: number;
  excessAmount: number;
}
