export type UserRole = 'treasurer' | 'member';

export interface UserProfile {
  groupId?: string;
  authUserId?: string;
  email?: string;
  id: string;
  username: string;
  fullName: string;
  firstName?: string;
  lastName?: string;
  address?: string;
  role: UserRole;
  /** True when this profile represents an external (non-member) borrower tracked by the treasurer. */
  isNonMember?: boolean;
  /** Optional cooperative member who vouched for or referred a non-member borrower. */
  sponsorMemberId?: string;
  sponsorMemberName?: string;
  avatarUrl?: string;
  phoneNumber?: string;
  joinedDate: string;
  status: 'active' | 'suspended';
  committedShares?: number;
  committedCapital?: number;
  creditLimit?: number;
  generatedPassword?: string;
  editedAt?: string;
  editedBy?: string;
  editReason?: string;
  suspendedAt?: string;
  suspendedBy?: string;
  suspendReason?: string;
}

export interface GroupInvite {
  id: string;
  groupId: string;
  invitedEmail?: string;
  fullName: string;
  phoneNumber?: string;
  role: UserRole;
  committedShares?: number;
  committedCapital?: number;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  invitedByProfileId?: string;
  invitedByAuthUserId?: string;
  acceptedAuthUserId?: string;
  acceptedProfileId?: string;
  expiresAt: string;
  acceptedAt?: string;
  revokedAt?: string;
  createdAt: string;
}

export interface MemberEditInput {
  firstName?: string;
  lastName?: string;
  fullName: string;
  phoneNumber?: string;
  address?: string;
  reason: string;
  editedBy: string;
}

export interface MemberStatusChangeInput {
  status: 'active' | 'suspended';
  reason: string;
  changedBy: string;
}

export type FundEntryType =
  | 'contribution'       // Member regular capital contribution
  | 'deposit'            // General external capital deposit / Coop savings deposit
  | 'withdrawal'         // Coop member savings withdrawal (outflow)
  | 'loan_disbursement'  // Cash outflow when loan is given out
  | 'loan_repayment'     // Cash inflow from loan principal or interest
  | 'expense'            // Operational or bank fee
  | 'adjustment';        // Manual ledger adjustment

export interface FundEntry {
  groupId?: string;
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
  /**
   * Append-only story of the row: every edit, void and restore, oldest first.
   * `voided` is the current state; this keeps what happened before it.
   */
  auditTrail?: FundEntryAuditEvent[];
}

export type FundEntryAuditAction = 'edit' | 'void' | 'restore';

export interface FundEntryAuditEvent {
  action: FundEntryAuditAction;
  /** ISO timestamp of the action. */
  at: string;
  /** Name of the person who did it. */
  by: string;
  reason: string;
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

export interface FundEntryRestoreInput {
  reason: string;
  restoredBy: string;
}

export type ShareRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type ShareRequestType = 'paid' | 'committed';

export type AnnouncementCategory = 'info' | 'important' | 'payment';

export interface Announcement {
  groupId?: string;
  id: string;
  title: string;
  message: string;
  category: AnnouncementCategory;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
}

export interface ShareRequest {
  groupId?: string;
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
  editedAt?: string;
  editedBy?: string;
  editReason?: string;
  voided?: boolean;
  voidedAt?: string;
  voidedBy?: string;
  voidReason?: string;
}

export interface ShareRequestEditInput {
  referenceNo?: string;
  notes?: string;
  reason: string;
  editedBy: string;
}

export interface ShareRequestVoidInput {
  reason: string;
  voidedBy: string;
}

export type ApplicationStatus = 'pending' | 'approved' | 'rejected' | 'disbursed' | 'cancelled';
export type CoMakerStatus = 'none' | 'pending' | 'accepted' | 'declined';

export interface LoanApplication {
  groupId?: string;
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

export type LoanInterestMode = 'monthly' | 'fixed';

export type DisbursementMethod = 'cash' | 'e-wallet';

export interface DisbursementOptions {
  method: DisbursementMethod;
  referenceNo?: string;
  /** Optional loan start/disbursement date (YYYY-MM-DD). Defaults to today. */
  loanDate?: string;
  /** Treasurer override: bypass the paid-up share capital requirement during disbursement. */
  bypassShareRequirement?: boolean;
  /** Cooperative fixed-schedule loan metadata. */
  interestMode?: LoanInterestMode;
  scheduledInterest?: number;
  loanType?: string;
  applicationNo?: string;
  dueDate?: string;
}

export interface Loan {
  groupId?: string;
  id: string;
  applicationId?: string;
  borrowerId: string;
  borrowerName: string;
  principalAmount: number;
  monthlyInterestRate: number; // Default 5.0%
  /** 'monthly' accrues monthlyInterestRate% per month (Huluga); 'fixed' uses pre-computed scheduledInterest (Coop). */
  interestMode?: LoanInterestMode;
  /** Total fixed/scheduled interest due for interestMode === 'fixed' loans. */
  scheduledInterest?: number;
  /** Cooperative loan product label (e.g., regular, midyear, eyeglass, year end, #2-otc). */
  loanType?: string;
  /** Cooperative loan application / reference number. */
  applicationNo?: string;
  /** Loan maturity / due date (YYYY-MM-DD). */
  dueDate?: string;
  startDate: string;
  status: LoanStatus;
  principalPaid: number;
  interestPaid: number;
  lastPaymentDate?: string;
  notes?: string;
  coMakerId?: string;
  coMakerName?: string;
  editedAt?: string;
  editedBy?: string;
  editReason?: string;
  voided?: boolean;
  voidedAt?: string;
  voidedBy?: string;
  voidReason?: string;
}

export interface LoanEditInput {
  notes?: string;
  monthlyInterestRate?: number;
  startDate?: string;
  reason: string;
  editedBy: string;
}

export interface LoanVoidInput {
  reason: string;
  voidedBy: string;
}

export interface LoanPayment {
  groupId?: string;
  id: string;
  loanId: string;
  borrowerId: string;
  recordedBy: string;
  amount: number;
  interestPortion: number;
  principalPortion: number;
  paymentDate: string;
  /** When the row was entered; decides which payment is the newest. */
  recordedAt?: string;
  referenceNo?: string;
  notes?: string;
  editedAt?: string;
  editedBy?: string;
  editReason?: string;
  voided?: boolean;
  voidedAt?: string;
  voidedBy?: string;
  voidReason?: string;
}

export interface LoanPaymentVoidInput {
  reason: string;
  voidedBy: string;
}

export interface DividendFee {
  id: string;
  name: string;
  type: 'fixed' | 'percent';
  value: number;
}

export interface TreasurerGroupRestriction {
  authUserId?: string;
  isRestricted: boolean;
  allowedGroupIds: string[];
  canCreateGroups: boolean;
  notes?: string;
  updatedAt?: string;
}

export type GroupType = 'huluga' | 'coop';

export interface HulugaGroup {
  id: string;
  name: string;
  /** Group operating model: 'huluga' (annual cycle + committed shares) or 'coop' (credit cooperative capital + savings). */
  groupType?: GroupType;
  shareValue: number;
  defaultMonthlyInterestRate: number;
  currencySymbol?: string;
  isActive?: boolean;
  createdAt?: string;
  ownerAuthUserId?: string;
  ownerProfileId?: string;
  // Per-group policy/settings (isolated per group)
  memberLoanLimit?: number;
  loanShareMultiplier?: number;
  treasuryReservePercent?: number;
  maxPoolConcentrationPercent?: number;
  treasurerFeePercent?: number;
  customDividendFees?: DividendFee[];
  coMakerLoanThreshold?: number;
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
  /** No longer used: the cycle now follows the date (December 16 to December 15). */
  cycleYear?: number;
  treasurerFeePercent?: number;
  customDividendFees?: DividendFee[];
  /** Threshold for requiring an eligible co-maker (default 20,000, 0 = disabled). */
  coMakerLoanThreshold?: number;
  /** The currently selected Huluga group. */
  activeGroupId?: string;
  /** Operating model of the active group ('huluga' | 'coop'). */
  groupType?: GroupType;
  /** Configured Huluga groups (each can have its own per-share amount/interest rate). */
  groups?: HulugaGroup[];
}

export interface MemberDividendRow {
  memberId: string;
  memberName: string;
  username: string;
  capitalContributed: number;
  /** Paid shares plus committed shares. */
  shares: number;
  paidShares: number;
  committedShares: number;
  /** Dividend points: 1 per share per month, less for late or unpaid share interest. */
  points: number;
  /** Points missed because monthly share interest was late or unpaid. */
  lostPoints: number;
  /** The member's part of all points, which is their part of the dividend. */
  dividendPercent: number;
  shareInterestOverdue: number;
  ownershipPercent: number;
  dividendEarned: number;
  totalYearEndReturn: number;
  unpaidDebtBalance?: number;
  /** Loan amount taken from the dividend, recorded or still to be recorded. */
  loanDeduction: number;
  /** Part of `loanDeduction` not recorded yet. */
  loanToDeduct: number;
  /** Dividend less the unpaid loan: what the member receives on December 15. */
  netPayout: number;
  paidOut: number;
  remainingPayout: number;
}

export interface DividendSummary {
  cycleYear: number;
  cycleStart: string;
  cycleEnd: string;
  /** True from December 15 of the cycle year on. */
  isPayoutOpen: boolean;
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
  totalPoints: number;
  lostPoints: number;
  /** Months of the cycle that have started, 12 once it is finished. */
  monthsCounted: number;
  /** Dividend of one share that earned every point so far. */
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

// --- LGU Semi-Monthly Payroll + NECCO Sync ---

export type PayrollKind = 'semi_monthly' | 'midyear' | 'yearend' | 'pei' | 'praise';
export type PayrollCutoff = '1-15' | '16-31' | 'bonus';

export interface PayrollDeductionsMap {
  gsis_conso?: number;
  gsis_policy?: number;
  gsis_cpl?: number;
  gsis_mpl_lite?: number;
  gsis_mpl?: number;
  gsis_emergency?: number;
  gsis_gsl?: number;
  gsis_housing?: number;
  gsis_gfal?: number;
  pagibig_mpl?: number;
  necco?: number;
  fvb?: number;
  bdo?: number;
  dbp?: number;
  lbp?: number;
  producers?: number;
  msu_iit?: number;
  tagum?: number;
  mccb?: number;
  ncrb?: number;
}

export interface PayrollRecurringDeductions {
  cutoff1to15?: PayrollDeductionsMap;
  cutoff16to31?: PayrollDeductionsMap;
}

export interface PayrollEmployee {
  id: string;
  groupId: string;
  memberId?: string;
  employeeNo: number;
  fullName: string;
  position?: string;
  office: string;
  monthlySalary: number;
  pera: number;
  rata: number;
  withholdingTax: number;
  pagibigPs: number;
  pagibigGs: number;
  gsisExempt?: boolean;
  phicExempt?: boolean;
  lbpAccountNo?: string;
  tin?: string;
  gsisBpNo?: string;
  pagibigMid?: string;
  philhealthNo?: string;
  recurringDeductions?: PayrollRecurringDeductions;
  status: 'active' | 'inactive';
}

export interface PayrollSignatories {
  groupId: string;
  lguName: string;
  province: string;
  municipality: string;
  bankName: string;
  bankBranch: string;
  mayorName: string;
  mayorTitle: string;
  viceMayorName: string;
  viceMayorTitle: string;
  budgetOfficerName: string;
  budgetOfficerTitle: string;
  accountantName: string;
  accountantTitle: string;
  treasurerName: string;
  treasurerTitle: string;
  preparedByName: string;
  preparedByTitle: string;
}

export interface PayrollRun {
  id: string;
  groupId: string;
  periodKey: string;
  periodLabel: string;
  payrollKind: PayrollKind;
  cutoff: PayrollCutoff;
  payDate: string;
  status: 'draft' | 'finalized';
  neccoSyncedAt?: string;
  neccoSyncedBy?: string;
  notes?: string;
  createdBy?: string;
  createdAt?: string;
}

export interface PayrollEntry {
  id: string;
  groupId: string;
  runId: string;
  employeeId?: string;
  memberId?: string;
  employeeNo: number;
  employeeName: string;
  position?: string;
  office: string;
  monthlySalary: number;
  amountEarned: number;
  pera: number;
  rata: number;
  withholdingTax: number;
  phicPs: number;
  phicGs: number;
  gsisPs: number;
  gsisGs: number;
  gsisEcc: number;
  pagibigPs: number;
  pagibigGs: number;
  deductions: PayrollDeductionsMap;
  neccoDeduction: number;
  totalDeductions: number;
  netReceived: number;
  neccoPosted?: boolean;
}
