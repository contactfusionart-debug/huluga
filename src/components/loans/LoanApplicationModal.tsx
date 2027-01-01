import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Calculator,
  Info,
  AlertCircle,
  FileText,
  ShieldCheck,
  Banknote,
  Smartphone,
  CheckCircle2,
  UserPlus,
  Users,
} from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { PaymentDateField } from '../common/PaymentDateField';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { formatCurrency, formatPercent, toISODateString } from '../../utils/formatters';
import { validatePaymentDate } from '../../utils/shareEntry';
import { getMemberCreditSummary } from '../../utils/creditLimit';
import { getEligibleCoMakers, isCoMakerRequired } from '../../utils/coMaker';
import type { DisbursementMethod, LoanApplication, UserProfile } from '../../types';
import { cn } from '../../utils/cn';

export interface LoanApplicationModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultBorrowerId?: string;
  /** When true (e.g. opened from the Loans page by a treasurer), default to registering & disbursing immediately. */
  defaultDisburseNow?: boolean;
  onSuccess?: (application: LoanApplication) => void;
}

export const LoanApplicationModal: React.FC<LoanApplicationModalProps> = ({
  isOpen,
  onClose,
  defaultBorrowerId,
  defaultDisburseNow = false,
  onSuccess,
}) => {
  const { currentUser, isTreasurer } = useAuth();
  const {
    members,
    settings,
    createNonMemberBorrower,
    createLoanApplication,
    disburseLoan,
    fundEntries,
    loans,
    applications,
  } = useData();
  const { showToast } = useToast();

  const groupMembers = useMemo(() => members.filter((m) => !m.isNonMember), [members]);
  const nonMembers = useMemo(() => members.filter((m) => m.isNonMember), [members]);

  const [borrowerType, setBorrowerType] = useState<'member' | 'non-member'>('member');
  const [borrowerId, setBorrowerId] = useState<string>('');
  const [nonMemberFullName, setNonMemberFullName] = useState<string>('');
  const [nonMemberPhone, setNonMemberPhone] = useState<string>('');
  const [nonMemberAddress, setNonMemberAddress] = useState<string>('');
  const [nonMemberSponsorId, setNonMemberSponsorId] = useState<string>('');
  const [customInterestRate, setCustomInterestRate] = useState<string>('');
  const [coopLoanType, setCoopLoanType] = useState<string>('regular');
  const [coopScheduledInterest, setCoopScheduledInterest] = useState<string>('0');
  const [coopApplicationNo, setCoopApplicationNo] = useState<string>('');
  const [coopDueDate, setCoopDueDate] = useState<string>('');
  const [amount, setAmount] = useState<string>('');
  const [purpose, setPurpose] = useState<string>('');
  const [coMakerId, setCoMakerId] = useState<string>('');
  const [waiveCoMaker, setWaiveCoMaker] = useState<boolean>(false);
  const [waiveShareRequirement, setWaiveShareRequirement] = useState<boolean>(false);
  const [loanDate, setLoanDate] = useState<string>(() => toISODateString(new Date()));
  const [acceptedTerms, setAcceptedTerms] = useState<boolean>(false);
  const [acceptedPolicy, setAcceptedPolicy] = useState<boolean>(false);
  const [disburseNow, setDisburseNow] = useState<boolean>(false);
  const [disbursementMethod, setDisbursementMethod] = useState<DisbursementMethod>('cash');
  const [disbursementRefNo, setDisbursementRefNo] = useState<string>('');
  const [step, setStep] = useState<'form' | 'confirm' | 'success'>('form');
  const [createdSummary, setCreatedSummary] = useState<{
    borrowerName: string;
    isNonMember: boolean;
    amount: number;
    monthlyInterest: number;
    rate: number;
    loanDate: string;
    purpose: string;
    disbursed: boolean;
    method: DisbursementMethod;
    referenceNo?: string;
    coMakerWaived: boolean;
    shareBypassed: boolean;
    coMakerName?: string;
  } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const wasOpenRef = useRef<boolean>(false);

  const defaultMonthlyRate = settings?.defaultMonthlyInterestRate ?? 5.0;
  const isCoopGroup = settings?.groupType === 'coop';
  const isCoopLoanMode = isCoopGroup && isTreasurer;
  const loanLimit = settings?.memberLoanLimit;
  const coMakerThreshold = settings?.coMakerLoanThreshold ?? 20000;
  const isNonMemberLoan = isTreasurer && borrowerType === 'non-member';

  // Net Liquid Fund Pool available in Treasury
  const netLiquidPool = useMemo(() => {
    const inflows = fundEntries
      .filter((e) => e.direction === 'inflow')
      .reduce((sum, e) => sum + e.amount, 0);
    const outflows = fundEntries
      .filter((e) => e.direction === 'outflow')
      .reduce((sum, e) => sum + e.amount, 0);
    return inflows - outflows;
  }, [fundEntries]);

  const resetForm = () => {
    const defaultTarget = defaultBorrowerId ? members.find((m) => m.id === defaultBorrowerId) : undefined;
    const startAsNonMember = Boolean(isTreasurer && defaultTarget?.isNonMember);
    const initialBorrower = startAsNonMember
      ? defaultTarget!.id
      : defaultBorrowerId ||
        (isTreasurer
          ? (groupMembers.find((m) => m.id === currentUser?.id)?.id ?? groupMembers[0]?.id ?? '')
          : (currentUser?.id ?? groupMembers[0]?.id ?? ''));
    setBorrowerType(startAsNonMember ? 'non-member' : 'member');
    setBorrowerId(initialBorrower);
    setNonMemberFullName('');
    setNonMemberPhone('');
    setNonMemberAddress('');
    setNonMemberSponsorId('');
    setCustomInterestRate(String(defaultMonthlyRate));
    setCoopLoanType('regular');
    setCoopScheduledInterest('0');
    setCoopApplicationNo('');
    setCoopDueDate('');
    setAmount('');
    setPurpose('');
    setCoMakerId('');
    setWaiveCoMaker(isCoopGroup && isTreasurer);
    setWaiveShareRequirement(isCoopGroup && isTreasurer);
    setLoanDate(toISODateString(new Date()));
    setAcceptedTerms(Boolean(isTreasurer && (defaultDisburseNow || isCoopGroup)));
    setAcceptedPolicy(Boolean(isTreasurer && (defaultDisburseNow || isCoopGroup)));
    setDisburseNow(Boolean(isTreasurer && (defaultDisburseNow || isCoopGroup)));
    setDisbursementMethod('cash');
    setDisbursementRefNo('');
    setStep('form');
    setCreatedSummary(null);
    setErrors({});
    setSubmitError(null);
    setIsSubmitting(false);
  };

  // Reset form ONLY when modal opens (false -> true), never on background data refreshes
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      resetForm();
    }
    wasOpenRef.current = isOpen;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // If members finish loading while modal is open and no borrower is selected yet, pick the first group member
  useEffect(() => {
    if (isOpen && step === 'form' && borrowerType === 'member' && !borrowerId && groupMembers.length > 0) {
      const initialBorrower =
        defaultBorrowerId ||
        (isTreasurer
          ? (groupMembers.find((m) => m.id === currentUser?.id)?.id ?? groupMembers[0]?.id ?? '')
          : (currentUser?.id ?? groupMembers[0]?.id ?? ''));
      if (initialBorrower) setBorrowerId(initialBorrower);
    }
  }, [isOpen, step, borrowerType, borrowerId, groupMembers, defaultBorrowerId, isTreasurer, currentUser]);

  // Effective monthly interest rate (treasurer can customize per loan, defaults to group rate)
  const effectiveMonthlyRate = useMemo(() => {
    if (!isTreasurer) return defaultMonthlyRate;
    const parsed = parseFloat(customInterestRate);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : defaultMonthlyRate;
  }, [isTreasurer, customInterestRate, defaultMonthlyRate]);

  // Selected borrower info
  const selectedBorrower = useMemo<UserProfile | undefined>(() => {
    if (isNonMemberLoan) {
      if (borrowerId && borrowerId !== '__new__') {
        const existing = nonMembers.find((m) => m.id === borrowerId);
        if (existing) return existing;
      }
      return {
        id: '__new__',
        username: 'non-member',
        fullName: nonMemberFullName.trim() || 'New Non-Member',
        role: 'member',
        joinedDate: toISODateString(new Date()),
        status: 'active',
        isNonMember: true,
      };
    }
    if (isTreasurer) {
      return groupMembers.find((m) => m.id === borrowerId) || groupMembers[0];
    }
    return (
      groupMembers.find((m) => m.id === borrowerId) ||
      (currentUser?.id === borrowerId ? currentUser : undefined) ||
      groupMembers[0]
    );
  }, [isNonMemberLoan, nonMembers, borrowerId, nonMemberFullName, groupMembers, currentUser, isTreasurer]);

  const effectiveBypassShare = isTreasurer && (waiveShareRequirement || isNonMemberLoan);

  const baseCreditSummary = useMemo(
    () =>
      getMemberCreditSummary(selectedBorrower, loans, applications, loanLimit, {
        fundEntries,
        settings,
        netLiquidPool,
      }),
    [selectedBorrower, loans, applications, loanLimit, fundEntries, settings, netLiquidPool]
  );

  const creditSummary = useMemo(
    () =>
      getMemberCreditSummary(selectedBorrower, loans, applications, loanLimit, {
        fundEntries,
        settings,
        netLiquidPool,
        bypassShareRequirement: effectiveBypassShare,
      }),
    [selectedBorrower, loans, applications, loanLimit, fundEntries, settings, netLiquidPool, effectiveBypassShare]
  );

  // Parsed amount and live interest calculations
  const parsedAmount = useMemo(() => {
    const val = parseFloat(amount);
    return isNaN(val) || val < 0 ? 0 : val;
  }, [amount]);

  const monthlyInterest = useMemo(() => {
    return Math.round(parsedAmount * (effectiveMonthlyRate / 100) * 100) / 100;
  }, [parsedAmount, effectiveMonthlyRate]);

  const isCoMakerTriggered = useMemo(() => {
    if (isCoopLoanMode) return false;
    return isCoMakerRequired(parsedAmount, coMakerThreshold);
  }, [isCoopLoanMode, parsedAmount, coMakerThreshold]);

  // Treasurer can opt out / waive the co-maker requirement for a loan
  const isCoMakerNeeded = !isCoopLoanMode && isCoMakerTriggered && !(isTreasurer && waiveCoMaker);

  const eligibleCoMakers = useMemo(() => {
    return getEligibleCoMakers(
      members,
      selectedBorrower?.id || borrowerId,
      fundEntries,
      loans,
      new Date(),
      applications
    );
  }, [members, selectedBorrower, borrowerId, fundEntries, loans, applications]);

  // Field validation
  const validate = (): boolean => {
    const newErrors: Record<string, string> = {};

    const creatingNewNonMember =
      isNonMemberLoan && (borrowerId === '__new__' || !nonMembers.some((m) => m.id === borrowerId));

    if (creatingNewNonMember) {
      if (nonMemberFullName.trim().length < 2) {
        newErrors.nonMemberName = 'Enter the non-member borrower’s full name (at least 2 characters).';
      }
    } else if (!borrowerId) {
      newErrors.borrowerId = 'Please select a borrower';
    }

    if (isTreasurer) {
      const parsedRate = parseFloat(customInterestRate);
      if (!Number.isFinite(parsedRate) || parsedRate <= 0 || parsedRate > 100) {
        newErrors.interestRate = 'Monthly interest rate must be between 0.1% and 100%.';
      }
    }

    const numAmount = parseFloat(amount);
    if (!amount || isNaN(numAmount) || numAmount <= 0) {
      newErrors.amount = 'Loan amount must be greater than 0';
    } else if (!isCoopLoanMode) {
      if (creditSummary.blockReason) {
        newErrors.amount = creditSummary.blockReason;
      } else if (creditSummary.hasLimit && numAmount > creditSummary.creditLimit) {
        newErrors.amount = `Requested amount exceeds member loan limit of ${formatCurrency(creditSummary.creditLimit)}`;
      } else if (creditSummary.hasLimit && numAmount > creditSummary.availableCredit) {
        newErrors.amount = `Requested amount exceeds available credit of ${formatCurrency(creditSummary.availableCredit)} (Limit: ${formatCurrency(creditSummary.creditLimit)}, Used: ${formatCurrency(creditSummary.usedCredit)})`;
      } else if (numAmount > creditSummary.availableFund) {
        const reserveNote =
          creditSummary.reserveBuffer > 0
            ? ` (${formatCurrency(creditSummary.reserveBuffer)} held as ${settings?.treasuryReservePercent ?? 15}% cash reserve from ${formatCurrency(creditSummary.netLiquidPool)} pool — adjust Cash Reserve % in Settings if needed)`
            : '';
        newErrors.amount = `Requested amount exceeds available treasury fund of ${formatCurrency(creditSummary.availableFund)}${reserveNote}`;
      }
    }

    if (isCoopLoanMode) {
      const parsedSched = parseFloat(coopScheduledInterest || '0');
      if (!Number.isFinite(parsedSched) || parsedSched < 0) {
        newErrors.coopScheduledInterest = 'Scheduled interest must be 0 or greater.';
      }
    }

    if (!purpose.trim()) {
      newErrors.purpose = 'Loan purpose is required';
    } else if (purpose.trim().length < 5) {
      newErrors.purpose = 'Please provide a detailed purpose (at least 5 characters)';
    }

    if (isTreasurer) {
      const dateErr = validatePaymentDate(loanDate);
      if (dateErr) {
        newErrors.loanDate = dateErr;
      }
    }

    if (isCoMakerNeeded) {
      if (!coMakerId) {
        newErrors.coMaker = `Please select an eligible co-maker for loans of ${formatCurrency(coMakerThreshold)} or greater.`;
      } else {
        const found = eligibleCoMakers.find((c) => c.member.id === coMakerId);
        if (!found || !found.isEligible) {
          newErrors.coMaker = 'The selected co-maker does not meet eligibility requirements.';
        }
      }
    }

    if (!acceptedTerms) {
      newErrors.terms = 'You must accept the Loan Terms & Conditions to proceed.';
    }

    if (!acceptedPolicy) {
      newErrors.policy = 'You must accept the Cooperative Lending & Delinquency Policy.';
    }

    if (isTreasurer && disburseNow && !isCoMakerNeeded && disbursementMethod === 'e-wallet' && !disbursementRefNo.trim()) {
      newErrors.disbursementRefNo = 'Enter the E-Wallet reference number to disburse immediately.';
    }

    setErrors(newErrors);
    const firstError = Object.values(newErrors)[0];
    if (firstError) {
      setSubmitError(firstError);
      return false;
    }
    return true;
  };

  const executeLoanCreation = async () => {
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const numAmount = parseFloat(amount);
      const selectedCoMaker = eligibleCoMakers.find((c) => c.member.id === coMakerId)?.member;
      const shouldDisburseNow = Boolean(isTreasurer && disburseNow && !isCoMakerNeeded);

      let resolvedBorrowerId = selectedBorrower?.id || currentUser?.id || borrowerId;
      let resolvedBorrowerName = selectedBorrower?.fullName || currentUser?.fullName || 'Member';

      const creatingNewNonMember =
        isNonMemberLoan && (borrowerId === '__new__' || !nonMembers.some((m) => m.id === borrowerId));

      if (creatingNewNonMember) {
        if (!createNonMemberBorrower) {
          throw new Error('Creating non-member borrowers is not supported by the active data source.');
        }
        const sponsor = nonMemberSponsorId
          ? groupMembers.find((m) => m.id === nonMemberSponsorId)
          : undefined;
        const createdProfile = await createNonMemberBorrower({
          fullName: nonMemberFullName.trim(),
          phoneNumber: nonMemberPhone.trim() || undefined,
          address: nonMemberAddress.trim() || undefined,
          sponsorMemberId: sponsor?.id,
          sponsorMemberName: sponsor?.fullName,
        });
        resolvedBorrowerId = createdProfile.id;
        resolvedBorrowerName = createdProfile.fullName;
      }

      const created = await createLoanApplication({
        borrowerId: resolvedBorrowerId,
        borrowerName: resolvedBorrowerName,
        requestedAmount: numAmount,
        purpose: purpose.trim(),
        monthlyInterestRate: effectiveMonthlyRate,
        coMakerRequired: isCoMakerNeeded,
        coMakerId: isCoMakerNeeded ? coMakerId : undefined,
        coMakerName: isCoMakerNeeded ? (selectedCoMaker?.fullName || selectedCoMaker?.username) : undefined,
        coMakerStatus: isCoMakerNeeded ? 'pending' : 'none',
        appliedDate: isTreasurer ? loanDate : undefined,
        bypassShareRequirement: effectiveBypassShare,
      });

      if (shouldDisburseNow) {
        try {
          const parsedSchedInt = Math.max(0, Math.round((parseFloat(coopScheduledInterest || '0') || 0) * 100) / 100);
          await disburseLoan(created.id, {
            method: disbursementMethod,
            referenceNo: disbursementRefNo.trim() || undefined,
            loanDate,
            bypassShareRequirement: effectiveBypassShare || isCoopLoanMode,
            ...(isCoopLoanMode
              ? {
                  interestMode: 'fixed' as const,
                  scheduledInterest: parsedSchedInt,
                  loanType: coopLoanType.trim() || 'regular',
                  applicationNo: coopApplicationNo.trim() || undefined,
                  dueDate: coopDueDate.trim() || undefined,
                }
              : {}),
          });
          showToast(
            `Loan of ${formatCurrency(numAmount)} registered and disbursed to ${resolvedBorrowerName}.`,
            'success'
          );
        } catch (disbErr: any) {
          const msg =
            disbErr?.message ||
            'Application was saved as pending, but immediate disbursement failed. You can disburse it from Applications.';
          setSubmitError(msg);
          setStep('form');
          showToast(msg, 'error');
          return;
        }
      } else {
        showToast(
          `Loan application for ${formatCurrency(numAmount)} has been submitted for review.`,
          'success'
        );
      }

      onSuccess?.(created);

      if (isTreasurer) {
        setCreatedSummary({
          borrowerName: resolvedBorrowerName,
          isNonMember: isNonMemberLoan,
          amount: numAmount,
          monthlyInterest,
          rate: effectiveMonthlyRate,
          loanDate,
          purpose: purpose.trim(),
          disbursed: shouldDisburseNow,
          method: disbursementMethod,
          referenceNo: disbursementRefNo.trim() || undefined,
          coMakerWaived: Boolean(isCoMakerTriggered && waiveCoMaker),
          shareBypassed: Boolean(isTreasurer && waiveShareRequirement && !isNonMemberLoan),
          coMakerName: isCoMakerNeeded ? (selectedCoMaker?.fullName || selectedCoMaker?.username) : undefined,
        });
        setStep('success');
      } else {
        onClose();
      }
    } catch (err: any) {
      const msg = err?.message || 'Failed to submit loan application. Please try again.';
      setSubmitError(msg);
      setStep('form');
      showToast(msg, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSubmitError(null);

    if (!validate()) {
      return;
    }

    if (isTreasurer) {
      setStep('confirm');
      return;
    }

    await executeLoanCreation();
  };

  const handleClose = () => {
    if (!isSubmitting) {
      onClose();
    }
  };

  const modalTitle =
    step === 'confirm'
      ? disburseNow && !isCoMakerNeeded
        ? 'Confirm Loan Disbursement'
        : 'Confirm Loan Application'
      : step === 'success'
        ? createdSummary?.disbursed
          ? 'Loan Disbursed Successfully'
          : 'Loan Application Submitted'
        : isTreasurer && disburseNow && !isCoMakerNeeded
          ? 'Register & Disburse Loan'
          : 'Apply for Member Loan';

  const modalDescription =
    step === 'confirm'
      ? 'Please review the loan details below before confirming.'
      : step === 'success'
        ? 'The loan record has been saved to the active group.'
        : `Submit a new loan request. Incurred interest is fixed at ${formatPercent(effectiveMonthlyRate)} monthly with open-ended principal repayment.`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={modalTitle}
      description={modalDescription}
      size={step === 'form' ? 'lg' : 'md'}
      footer={
        step === 'form' ? (
          <div className="space-y-2.5 w-full">
            {submitError && (
              <div
                role="alert"
                data-testid="loan-footer-error"
                className="flex items-start gap-2 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 dark:bg-rose-950/40 dark:border-rose-800/80 dark:text-rose-300 text-xs text-left"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{submitError}</span>
              </div>
            )}
            <div className="grid grid-cols-2 sm:flex sm:items-center sm:justify-end gap-2.5 w-full">
              <Button
                variant="outline"
                size="md"
                onClick={handleClose}
                disabled={isSubmitting}
                className="min-h-[44px] sm:min-h-0"
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="md"
                onClick={handleSubmit}
                isLoading={isSubmitting}
                disabled={isTreasurer && !isNonMemberLoan && groupMembers.length === 0}
                className="min-h-[44px] sm:min-h-0"
                data-testid="submit-loan-application-button"
              >
                {isTreasurer && disburseNow && !isCoMakerNeeded ? 'Register & Disburse Loan' : 'Submit Application'}
              </Button>
            </div>
          </div>
        ) : step === 'confirm' ? (
          <div className="flex items-center justify-end gap-2.5 w-full">
            <Button
              variant="outline"
              size="md"
              disabled={isSubmitting}
              onClick={() => setStep('form')}
              data-testid="cancel-loan-confirm"
            >
              Go Back
            </Button>
            <Button
              variant="primary"
              size="md"
              isLoading={isSubmitting}
              onClick={executeLoanCreation}
              data-testid="confirm-loan-submit"
              className={
                disburseNow && !isCoMakerNeeded
                  ? 'bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white'
                  : undefined
              }
            >
              {disburseNow && !isCoMakerNeeded ? 'Confirm & Disburse' : 'Confirm & Submit'}
            </Button>
          </div>
        ) : (
          <div className="flex items-center justify-end gap-2.5 w-full">
            <Button
              variant="outline"
              size="md"
              onClick={resetForm}
              data-testid="create-another-loan"
            >
              Create Another Loan
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={handleClose}
              data-testid="close-loan-success"
            >
              Done
            </Button>
          </div>
        )
      }
    >
      {step === 'confirm' ? (
        <div className="space-y-4" data-testid="loan-confirm-panel">
          <div className="flex items-start gap-2.5 p-3 rounded-xl border border-amber-200 bg-amber-50/80 text-amber-900 dark:bg-amber-950/40 dark:border-amber-800/80 dark:text-amber-200 text-xs">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <span>
              {disburseNow && !isCoMakerNeeded
                ? `Are you sure you want to register and immediately disburse ${formatCurrency(parsedAmount)} to ${selectedBorrower?.fullName || 'this member'}? This will release cash from the treasury pool and create an active loan.`
                : `Are you sure you want to submit this loan application of ${formatCurrency(parsedAmount)} for ${selectedBorrower?.fullName || 'this member'}?`}
            </span>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Borrower</span>
              <span className="flex items-center gap-1.5 font-semibold text-zinc-900 dark:text-zinc-100">
                {selectedBorrower?.fullName || 'Member'}
                {isNonMemberLoan && (
                  <Badge variant="amber" size="sm">
                    Non-Member
                  </Badge>
                )}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Principal Amount</span>
              <span className="font-mono font-bold text-zinc-900 dark:text-zinc-100">
                {formatCurrency(parsedAmount)}
              </span>
            </div>
            {isCoopLoanMode ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-500 dark:text-zinc-400">Loan Product</span>
                  <span className="font-semibold capitalize text-zinc-900 dark:text-zinc-100">
                    {coopLoanType}{coopApplicationNo.trim() ? ` · App #${coopApplicationNo.trim()}` : ''}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-zinc-500 dark:text-zinc-400">Scheduled Fixed Interest</span>
                  <span className="font-mono font-semibold text-amber-700 dark:text-amber-400">
                    {formatCurrency(Math.max(0, parseFloat(coopScheduledInterest || '0') || 0))}
                  </span>
                </div>
                {coopDueDate && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-500 dark:text-zinc-400">Maturity Due Date</span>
                    <span className="font-mono text-zinc-900 dark:text-zinc-100">{coopDueDate}</span>
                  </div>
                )}
              </>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500 dark:text-zinc-400">Monthly Interest</span>
                <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(monthlyInterest)}/mo ({formatPercent(effectiveMonthlyRate)})
                </span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Loan Date</span>
              <span className="font-mono text-zinc-900 dark:text-zinc-100">{loanDate}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Co-Maker</span>
              <span className="font-medium text-zinc-900 dark:text-zinc-100">
                {isCoMakerNeeded
                  ? (eligibleCoMakers.find((c) => c.member.id === coMakerId)?.member.fullName || 'Nominated')
                  : isCoMakerTriggered && waiveCoMaker
                    ? 'Waived by Treasurer'
                    : 'Not required'}
              </span>
            </div>
            {isTreasurer && !isNonMemberLoan && waiveShareRequirement && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500 dark:text-zinc-400">Share Requirement</span>
                <span className="font-medium text-amber-700 dark:text-amber-400">
                  Bypassed by Treasurer
                </span>
              </div>
            )}
            {disburseNow && !isCoMakerNeeded && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500 dark:text-zinc-400">Disbursement</span>
                <span className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
                  {disbursementMethod === 'e-wallet'
                    ? `E-Wallet (Ref: ${disbursementRefNo.trim()})`
                    : 'Cash (Immediate)'}
                </span>
              </div>
            )}
            <div className="flex items-start justify-between gap-2 pt-2 border-t border-zinc-200/80 dark:border-zinc-700/60">
              <span className="text-zinc-500 dark:text-zinc-400 shrink-0">Purpose</span>
              <span className="text-right text-zinc-800 dark:text-zinc-200">{purpose.trim()}</span>
            </div>
          </div>
        </div>
      ) : step === 'success' && createdSummary ? (
        <div className="space-y-4" data-testid="loan-success-panel">
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs">
              <p className="text-sm font-semibold text-emerald-950 dark:text-emerald-100">
                {createdSummary.disbursed ? 'Loan Disbursed Successfully!' : 'Loan Application Submitted!'}
              </p>
              <p className="text-emerald-800 dark:text-emerald-300 leading-relaxed">
                {createdSummary.disbursed
                  ? `Active loan of ${formatCurrency(createdSummary.amount)} for ${createdSummary.borrowerName} has been registered and disbursed (${createdSummary.method === 'e-wallet' ? `E-Wallet Ref: ${createdSummary.referenceNo}` : 'Cash'}) on ${createdSummary.loanDate}.`
                  : `Loan application of ${formatCurrency(createdSummary.amount)} for ${createdSummary.borrowerName} has been submitted for review.`}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-3.5 space-y-2 text-xs">
            {createdSummary.isNonMember && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500 dark:text-zinc-400">Borrower Type</span>
                <Badge variant="amber" size="sm">
                  Non-Member
                </Badge>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Principal</span>
              <span className="font-mono font-bold text-zinc-900 dark:text-zinc-100">
                {formatCurrency(createdSummary.amount)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Monthly Interest</span>
              <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                {formatCurrency(createdSummary.monthlyInterest)}/mo ({formatPercent(createdSummary.rate)})
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Loan Date</span>
              <span className="font-mono text-zinc-900 dark:text-zinc-100">{createdSummary.loanDate}</span>
            </div>
            {createdSummary.coMakerWaived && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500 dark:text-zinc-400">Co-Maker</span>
                <span className="text-zinc-700 dark:text-zinc-300">Waived by Treasurer</span>
              </div>
            )}
            {createdSummary.shareBypassed && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500 dark:text-zinc-400">Share Requirement</span>
                <span className="text-zinc-700 dark:text-zinc-300">Bypassed by Treasurer</span>
              </div>
            )}
          </div>
        </div>
      ) : (
      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        {submitError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 dark:bg-rose-950/40 dark:border-rose-800/80 dark:text-rose-300 text-xs"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{submitError}</span>
          </div>
        )}

        {/* Borrower Selection: Treasurer can pick Group Member or Non-Member; regular member is locked to self */}
        <div className="space-y-3">
          {isTreasurer && (
            <div>
              <span className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                Borrower Type
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => {
                    setBorrowerType('member');
                    const fallbackId =
                      groupMembers.find((m) => m.id === currentUser?.id)?.id ?? groupMembers[0]?.id ?? '';
                    setBorrowerId(fallbackId);
                    setErrors((prev) => {
                      const next = { ...prev };
                      delete next.borrowerId;
                      delete next.nonMemberName;
                      delete next.amount;
                      return next;
                    });
                    setSubmitError(null);
                  }}
                  data-testid="borrower-type-member"
                  className={cn(
                    'flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer',
                    borrowerType === 'member'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:border-zinc-300'
                  )}
                >
                  <Users className="w-3.5 h-3.5" />
                  Group Member
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => {
                    setBorrowerType('non-member');
                    setBorrowerId('__new__');
                    setErrors((prev) => {
                      const next = { ...prev };
                      delete next.borrowerId;
                      delete next.nonMemberName;
                      delete next.amount;
                      return next;
                    });
                    setSubmitError(null);
                  }}
                  data-testid="borrower-type-non-member"
                  className={cn(
                    'flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer',
                    borrowerType === 'non-member'
                      ? 'border-amber-600 bg-amber-50 text-amber-900 dark:border-amber-500 dark:bg-amber-950/40 dark:text-amber-300'
                      : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:border-zinc-300'
                  )}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Non-Member
                </button>
              </div>
            </div>
          )}

          {isNonMemberLoan ? (
            <div
              className="rounded-xl border border-amber-200/80 dark:border-amber-800/60 bg-amber-50/40 dark:bg-amber-950/20 p-3.5 space-y-3"
              data-testid="non-member-borrower-section"
            >
              {nonMembers.length > 0 && (
                <div>
                  <label
                    htmlFor="non-member-select"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                  >
                    Select Non-Member Borrower
                  </label>
                  <select
                    id="non-member-select"
                    value={borrowerId}
                    onChange={(e) => {
                      setBorrowerId(e.target.value);
                      setErrors((prev) => {
                        const next = { ...prev };
                        delete next.nonMemberName;
                        delete next.amount;
                        return next;
                      });
                    }}
                    disabled={isSubmitting}
                    data-testid="non-member-select"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  >
                    <option value="__new__">+ New Non-Member Borrower</option>
                    {nonMembers.map((nm) => (
                      <option key={nm.id} value={nm.id}>
                        {nm.fullName}
                        {nm.phoneNumber ? ` (${nm.phoneNumber})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {(borrowerId === '__new__' || !nonMembers.some((m) => m.id === borrowerId)) && (
                <div className="space-y-2.5">
                  <div>
                    <label
                      htmlFor="non-member-name"
                      className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                    >
                      Non-Member Full Name <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="non-member-name"
                      type="text"
                      placeholder="e.g. Roberto Villanueva"
                      value={nonMemberFullName}
                      onChange={(e) => {
                        setNonMemberFullName(e.target.value);
                        setErrors((prev) => {
                          const next = { ...prev };
                          delete next.nonMemberName;
                          return next;
                        });
                      }}
                      disabled={isSubmitting}
                      data-testid="non-member-name-input"
                      className={cn(
                        'w-full px-3 py-2 text-sm rounded-lg border bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-amber-500',
                        errors.nonMemberName
                          ? 'border-rose-300 focus:ring-rose-500'
                          : 'border-zinc-300 dark:border-zinc-700'
                      )}
                    />
                    {errors.nonMemberName && (
                      <p className="mt-1 text-xs text-rose-600 dark:text-rose-400" data-testid="non-member-name-error">
                        {errors.nonMemberName}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="non-member-phone"
                        className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                      >
                        Phone Number <span className="text-zinc-400 font-normal">(optional)</span>
                      </label>
                      <input
                        id="non-member-phone"
                        type="tel"
                        placeholder="e.g. 0917 123 4567"
                        value={nonMemberPhone}
                        onChange={(e) => setNonMemberPhone(e.target.value)}
                        disabled={isSubmitting}
                        data-testid="non-member-phone-input"
                        className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="non-member-address"
                        className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                      >
                        Address <span className="text-zinc-400 font-normal">(optional)</span>
                      </label>
                      <input
                        id="non-member-address"
                        type="text"
                        placeholder="e.g. Brgy. Poblacion"
                        value={nonMemberAddress}
                        onChange={(e) => setNonMemberAddress(e.target.value)}
                        disabled={isSubmitting}
                        data-testid="non-member-address-input"
                        className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                    </div>
                  </div>

                  {groupMembers.length > 0 && (
                    <div>
                      <label
                        htmlFor="non-member-sponsor"
                        className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                      >
                        Vouched / Referred by Member <span className="text-zinc-400 font-normal">(optional)</span>
                      </label>
                      <select
                        id="non-member-sponsor"
                        value={nonMemberSponsorId}
                        onChange={(e) => setNonMemberSponsorId(e.target.value)}
                        disabled={isSubmitting}
                        data-testid="non-member-sponsor-select"
                        className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-amber-500"
                      >
                        <option value="">No referring member</option>
                        {groupMembers.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.fullName}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              <p className="text-[11px] text-amber-800 dark:text-amber-300/90 leading-relaxed">
                Non-member borrowers do not hold shares or earn dividends; loan interest they pay flows into the group&apos;s dividend pool.
              </p>
            </div>
          ) : (
            <div>
              <label
                htmlFor="borrower-select"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
              >
                Borrower / Member
              </label>
              {isTreasurer ? (
                groupMembers.length === 0 ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 dark:bg-amber-950/40 dark:border-amber-800/80 dark:text-amber-200 text-xs"
                    data-testid="no-members-loan-warning"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>No enrolled members in this group yet. Enroll a member first, or switch to Non-Member above.</span>
                  </div>
                ) : (
                  <div>
                    <select
                      id="borrower-select"
                      value={borrowerId}
                      onChange={(e) => {
                        setBorrowerId(e.target.value);
                        setErrors((prev) => {
                          const next = { ...prev };
                          delete next.borrowerId;
                          return next;
                        });
                      }}
                      disabled={isSubmitting}
                      className={cn(
                        'w-full px-3 py-2 text-sm rounded-lg border bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 transition-colors focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-zinc-300',
                        errors.borrowerId
                          ? 'border-rose-300 focus:ring-rose-500'
                          : 'border-zinc-300 dark:border-zinc-700'
                      )}
                      data-testid="borrower-select"
                    >
                      {groupMembers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.fullName} (@{m.username}){m.role === 'treasurer' ? ' · Treasurer' : ''}
                        </option>
                      ))}
                    </select>
                    {errors.borrowerId && (
                      <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                        {errors.borrowerId}
                      </p>
                    )}
                  </div>
                )
              ) : (
                <div className="flex items-center justify-between p-3 rounded-lg border border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-800/60">
                  <div className="flex flex-col">
                    <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      {currentUser?.fullName || 'Current Member'}
                    </span>
                    <span className="text-xs text-zinc-500 dark:text-zinc-400 font-mono">
                      Member ID: {currentUser?.id || 'N/A'}
                    </span>
                  </div>
                  <Badge variant="emerald" size="sm">
                    Active Member
                  </Badge>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Requested Amount Field */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <label
              htmlFor="loan-amount"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Requested Principal Amount
            </label>
            {creditSummary.hasLimit && (
              <span
                className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums"
                data-testid="available-credit-label"
              >
                {creditSummary.usedCredit > 0
                  ? `Max Loanable: ${formatCurrency(creditSummary.maxLoanableAmount)} (Credit: ${formatCurrency(creditSummary.availableCredit)} / ${formatCurrency(creditSummary.creditLimit)})`
                  : `Max Loanable: ${formatCurrency(creditSummary.maxLoanableAmount)} (Limit: ${formatCurrency(creditSummary.creditLimit)})`}
              </span>
            )}
          </div>
          <div className="relative">
            <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-sm font-semibold text-zinc-400 select-none pointer-events-none">
              ₱
            </span>
            <input
              id="loan-amount"
              type="number"
              inputMode="decimal"
              step="100"
              min="1"
              placeholder="e.g. 10000"
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                setErrors((prev) => {
                  const next = { ...prev };
                  delete next.amount;
                  return next;
                });
              }}
              disabled={isSubmitting}
              className={cn(
                'w-full min-h-[44px] pl-8 pr-3 py-2 text-base sm:text-sm rounded-lg border bg-white dark:bg-zinc-800 font-mono tabular-nums text-zinc-900 dark:text-zinc-100 transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600',
                errors.amount
                  ? 'border-rose-300 focus:ring-rose-500'
                  : 'border-zinc-300 dark:border-zinc-700'
              )}
              data-testid="loan-amount-input"
            />
          </div>
          {errors.amount && (
            <p className="mt-1 text-xs text-rose-600 dark:text-rose-400" data-testid="amount-error">
              {errors.amount}
            </p>
          )}

          {/* Range Slider synced with Principal Amount */}
          {(() => {
            const sliderMax = Number.isFinite(creditSummary.maxLoanableAmount)
              ? Math.max(0, creditSummary.maxLoanableAmount)
              : Math.max(50000, parsedAmount);
            const sliderValue = Math.min(parsedAmount, sliderMax);
            const sliderStep = sliderMax > 0 && sliderMax < 1000 ? 10 : 50;

            const quickAmounts = [2000, 5000, 10000, 20000].filter((preset) =>
              sliderMax > 0 ? preset <= sliderMax : true
            );

            return (
              <div className="mt-2.5 space-y-2">
                {quickAmounts.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {quickAmounts.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => {
                          setAmount(String(preset));
                          setErrors((prev) => {
                            const next = { ...prev };
                            delete next.amount;
                            return next;
                          });
                        }}
                        className={cn(
                          'min-h-[34px] px-2.5 rounded-md text-xs font-mono tabular-nums border transition-colors cursor-pointer',
                          parsedAmount === preset
                            ? 'bg-emerald-50 border-emerald-400 text-emerald-800 font-semibold dark:bg-emerald-950/60 dark:border-emerald-700 dark:text-emerald-300'
                            : 'bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:border-zinc-300'
                        )}
                      >
                        {formatCurrency(preset)}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={0}
                    max={sliderMax}
                    step={sliderStep}
                    value={sliderValue}
                    disabled={isSubmitting || sliderMax <= 0}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      setAmount(val > 0 ? String(val) : '');
                      setErrors((prev) => {
                        const next = { ...prev };
                        delete next.amount;
                        return next;
                      });
                    }}
                    aria-label="Loan amount slider"
                    data-testid="loan-amount-slider"
                    className="w-full h-2 rounded-lg appearance-none cursor-pointer bg-zinc-200 dark:bg-zinc-700 accent-emerald-600 disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                  {sliderMax > 0 && (
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => {
                        setAmount(String(sliderMax));
                        setErrors((prev) => {
                          const next = { ...prev };
                          delete next.amount;
                          return next;
                        });
                      }}
                      className="shrink-0 px-2 py-0.5 text-[11px] font-medium rounded border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors"
                    >
                      Max
                    </button>
                  )}
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-zinc-400 dark:text-zinc-500">
                  <span>₱0</span>
                  <span>
                    {Number.isFinite(creditSummary.maxLoanableAmount)
                      ? `Max: ${formatCurrency(sliderMax)}`
                      : `Up to ${formatCurrency(sliderMax)}`}
                  </span>
                </div>
                {creditSummary.blockReason && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    {creditSummary.blockReason}
                  </p>
                )}
                {isTreasurer && !isNonMemberLoan && groupMembers.length > 0 && selectedBorrower?.status !== 'suspended' && (
                  <label
                    className={cn(
                      'mt-2 flex items-start gap-2.5 cursor-pointer select-none rounded-lg border p-2.5 transition-colors',
                      !waiveShareRequirement && baseCreditSummary.paidUpCapital <= 0
                        ? 'border-amber-300 bg-amber-50/80 dark:border-amber-800 dark:bg-amber-950/30'
                        : 'border-zinc-200 bg-zinc-50/80 dark:border-zinc-700/80 dark:bg-zinc-900/60'
                    )}
                  >
                    <input
                      type="checkbox"
                      checked={waiveShareRequirement}
                      disabled={isSubmitting}
                      onChange={(e) => {
                        setWaiveShareRequirement(e.target.checked);
                        setErrors((prev) => {
                          const next = { ...prev };
                          delete next.amount;
                          return next;
                        });
                        setSubmitError(null);
                      }}
                      data-testid="treasurer-bypass-share-checkbox"
                      className="mt-0.5 h-4 w-4 rounded border-zinc-300 dark:border-zinc-700 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                    />
                    <span className="text-xs text-zinc-700 dark:text-zinc-300 leading-snug">
                      <strong className="text-zinc-900 dark:text-zinc-100">
                        Treasurer override: Allow loan without paid-up share capital
                      </strong>{' '}
                      (bypasses the paid-share &amp; 2× share multiplier limit; treasury pool limit still applies).
                    </span>
                  </label>
                )}
                {isNonMemberLoan && (
                  <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">
                    Non-member loan: no share capital required; available treasury pool limit applies.
                  </p>
                )}
              </div>
            );
          })()}
        </div>

        {/* Live Interest / Coop Schedule Card */}
        {isCoopLoanMode ? (
          <div
            className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 space-y-3.5"
            data-testid="coop-loan-schedule-section"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-md bg-emerald-100/80 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400">
                  <Calculator className="w-4 h-4" />
                </div>
                <span className="text-xs font-semibold uppercase tracking-wider text-emerald-900 dark:text-emerald-300">
                  Cooperative Fixed-Schedule Loan Terms
                </span>
              </div>
              <Badge variant="emerald" size="sm">Fixed Interest Schedule</Badge>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="coop-loan-type"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                >
                  Loan Product Type
                </label>
                <select
                  id="coop-loan-type"
                  value={coopLoanType}
                  onChange={(e) => setCoopLoanType(e.target.value)}
                  disabled={isSubmitting}
                  data-testid="coop-loan-type-select"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="regular">Regular Loan</option>
                  <option value="#1-regular">#1-Regular</option>
                  <option value="#2-otc">#2-OTC</option>
                  <option value="midyear">Midyear Bonus Loan</option>
                  <option value="year end">Year-End Bonus Loan</option>
                  <option value="eyeglass">Eyeglass Loan</option>
                  <option value="appliance">Appliance Loan</option>
                  <option value="clothing">Clothing Loan</option>
                  <option value="rice">Rice / Grocery Loan</option>
                  <option value="emergency">Emergency Loan</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="coop-scheduled-interest"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                >
                  Scheduled Fixed Interest (₱)
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-sm font-semibold text-zinc-400 pointer-events-none">
                    ₱
                  </span>
                  <input
                    id="coop-scheduled-interest"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    value={coopScheduledInterest}
                    onChange={(e) => {
                      setCoopScheduledInterest(e.target.value);
                      setErrors((prev) => {
                        const next = { ...prev };
                        delete next.coopScheduledInterest;
                        return next;
                      });
                    }}
                    disabled={isSubmitting}
                    data-testid="coop-scheduled-interest-input"
                    className="w-full pl-8 pr-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                {errors.coopScheduledInterest && (
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{errors.coopScheduledInterest}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="coop-application-no"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                >
                  Application # <span className="text-zinc-400 font-normal">(optional)</span>
                </label>
                <input
                  id="coop-application-no"
                  type="text"
                  placeholder="e.g. 2026-0412"
                  value={coopApplicationNo}
                  onChange={(e) => setCoopApplicationNo(e.target.value)}
                  disabled={isSubmitting}
                  data-testid="coop-application-no-input"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label
                  htmlFor="coop-due-date"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                >
                  Maturity Due Date <span className="text-zinc-400 font-normal">(optional)</span>
                </label>
                <input
                  id="coop-due-date"
                  type="date"
                  value={coopDueDate}
                  onChange={(e) => setCoopDueDate(e.target.value)}
                  disabled={isSubmitting}
                  data-testid="coop-due-date-input"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800">
                <span className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider block">Principal</span>
                <span className="text-base font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                  {formatCurrency(parsedAmount)}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-amber-200/80 dark:border-amber-800/60">
                <span className="text-[10px] font-medium text-amber-700 dark:text-amber-400 uppercase tracking-wider block">Scheduled Interest</span>
                <span className="text-base font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
                  {formatCurrency(Math.max(0, parseFloat(coopScheduledInterest || '0') || 0))}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-emerald-200/90 dark:border-emerald-800/60">
                <span className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400 uppercase tracking-wider block">Total Contract Due</span>
                <span className="text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(parsedAmount + Math.max(0, parseFloat(coopScheduledInterest || '0') || 0))}
                </span>
              </div>
            </div>
          </div>
        ) : (
        <div
          className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-4 space-y-3"
          data-testid="interest-calculation-preview"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-md bg-emerald-100/80 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400">
                <Calculator className="w-4 h-4" />
              </div>
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-300">
                Live Interest Calculation Preview
              </span>
            </div>
            {isTreasurer ? (
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="loan-interest-rate"
                  className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400"
                >
                  Rate:
                </label>
                <div className="relative flex items-center">
                  <input
                    id="loan-interest-rate"
                    type="number"
                    inputMode="decimal"
                    step="0.5"
                    min="0.1"
                    max="100"
                    value={customInterestRate}
                    onChange={(e) => {
                      setCustomInterestRate(e.target.value);
                      setErrors((prev) => {
                        const next = { ...prev };
                        delete next.interestRate;
                        return next;
                      });
                    }}
                    disabled={isSubmitting}
                    data-testid="loan-interest-rate-input"
                    className={cn(
                      'w-20 pl-2 pr-6 py-1 text-xs font-mono tabular-nums rounded-md border bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500',
                      errors.interestRate
                        ? 'border-rose-400'
                        : 'border-zinc-300 dark:border-zinc-700'
                    )}
                  />
                  <span className="absolute right-2 text-[11px] font-mono text-zinc-400 pointer-events-none">
                    %
                  </span>
                </div>
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">/ mo</span>
              </div>
            ) : (
              <Badge variant="emerald" size="sm" className="font-mono tabular-nums">
                Fixed Rate: {formatPercent(effectiveMonthlyRate)} / mo
              </Badge>
            )}
          </div>
          {errors.interestRate && (
            <p className="text-xs text-rose-600 dark:text-rose-400" data-testid="interest-rate-error">
              {errors.interestRate}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="p-3 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800">
              <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 uppercase tracking-wider block">
                Principal Borrowed
              </span>
              <span className="text-lg font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatCurrency(parsedAmount)}
              </span>
            </div>

            <div className="p-3 rounded-lg bg-white dark:bg-zinc-900 border border-emerald-200/90 dark:border-emerald-800/60">
              <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 uppercase tracking-wider block">
                Monthly Interest ({formatPercent(effectiveMonthlyRate)})
              </span>
              <span className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatCurrency(monthlyInterest)}
                <span className="text-xs font-normal text-zinc-500 ml-1">/ mo</span>
              </span>
            </div>
          </div>

          <div className="flex items-start gap-2 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed bg-zinc-100/60 dark:bg-zinc-800/60 p-2.5 rounded-lg border border-zinc-200/60 dark:border-zinc-700/60">
            <Info className="w-4 h-4 shrink-0 text-zinc-500 mt-0.5" />
            <span>
              <strong>Open-ended loan:</strong> pay {formatPercent(effectiveMonthlyRate)} monthly interest each cycle; pay down the principal at any time. No fixed maturity date or penalty for early principal repayment.
            </span>
          </div>

          {/* Liquid pool contextual alert */}
          <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums pt-1 border-t border-zinc-200/60 dark:border-zinc-800">
            <span>Treasury Liquid Pool:</span>
            <span className={cn(netLiquidPool < parsedAmount ? 'text-amber-600 font-semibold' : 'text-zinc-700 dark:text-zinc-300')}>
              {formatCurrency(netLiquidPool)} available
            </span>
          </div>
        </div>
        )}

        {/* Loan Date (Treasurer can choose today or a past date) */}
        {isTreasurer && (
          <PaymentDateField
            id="loan-date"
            label="Loan Date"
            value={loanDate}
            onChange={(val) => {
              setLoanDate(val);
              setErrors((prev) => {
                const next = { ...prev };
                delete next.loanDate;
                return next;
              });
            }}
            error={errors.loanDate || validatePaymentDate(loanDate)}
            testId="loan-date-input"
          />
        )}

        {/* Purpose Field */}
        <div>
          <label
            htmlFor="loan-purpose"
            className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
          >
            Loan Purpose
          </label>
          <textarea
            id="loan-purpose"
            rows={3}
            placeholder="Describe the reason for this loan request (e.g. business inventory, medical emergency, agricultural supply)..."
            value={purpose}
            onChange={(e) => {
              setPurpose(e.target.value);
              setErrors((prev) => {
                const next = { ...prev };
                delete next.purpose;
                return next;
              });
            }}
            disabled={isSubmitting}
            className={cn(
              'w-full px-3 py-2 text-sm rounded-lg border bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 transition-colors focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-zinc-300 resize-none',
              errors.purpose
                ? 'border-rose-300 focus:ring-rose-500'
                : 'border-zinc-300 dark:border-zinc-700'
            )}
            data-testid="loan-purpose-input"
          />
          {errors.purpose && (
            <p className="mt-1 text-xs text-rose-600 dark:text-rose-400" data-testid="purpose-error">
              {errors.purpose}
            </p>
          )}
        </div>

        {/* Co-Maker Guarantee Requirement for High-Value Loans */}
        {isCoMakerTriggered && (
          <div
            className={cn(
              'rounded-xl border p-4 space-y-3',
              isTreasurer && waiveCoMaker
                ? 'border-zinc-200 dark:border-zinc-700 bg-zinc-50/70 dark:bg-zinc-800/40'
                : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20'
            )}
            data-testid="co-maker-section"
          >
            <div className="flex items-start gap-2.5">
              <ShieldCheck
                className={cn(
                  'w-5 h-5 shrink-0 mt-0.5',
                  isTreasurer && waiveCoMaker
                    ? 'text-zinc-500 dark:text-zinc-400'
                    : 'text-amber-600 dark:text-amber-400'
                )}
              />
              <div>
                <h4
                  className={cn(
                    'text-xs font-semibold uppercase tracking-wider',
                    isTreasurer && waiveCoMaker
                      ? 'text-zinc-700 dark:text-zinc-300'
                      : 'text-amber-900 dark:text-amber-300'
                  )}
                >
                  Co-Maker Guarantee {isTreasurer && waiveCoMaker ? '(Waived by Treasurer)' : `Required (Loans ≥ ${formatCurrency(coMakerThreshold)})`}
                </h4>
                <p
                  className={cn(
                    'text-xs mt-0.5 leading-relaxed',
                    isTreasurer && waiveCoMaker
                      ? 'text-zinc-600 dark:text-zinc-400'
                      : 'text-amber-800 dark:text-amber-400/90'
                  )}
                >
                  {isTreasurer && waiveCoMaker
                    ? 'Co-maker requirement has been opted out by the Treasurer for this loan. No guarantor endorsement is required.'
                    : 'High-value loans require an active co-maker with at least 1 paid-up share (₱5,000) and no overdue loans. Your nominated co-maker must digitally accept joint liability in their Member Dashboard before this loan can be approved.'}
                </p>
              </div>
            </div>

            {isTreasurer && (
              <label className="flex items-start gap-2.5 cursor-pointer select-none rounded-lg border border-zinc-200/80 dark:border-zinc-700/80 bg-white/80 dark:bg-zinc-900/60 p-2.5">
                <input
                  type="checkbox"
                  checked={waiveCoMaker}
                  disabled={isSubmitting}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setWaiveCoMaker(checked);
                    if (checked) {
                      setCoMakerId('');
                      setErrors((prev) => {
                        const next = { ...prev };
                        delete next.coMaker;
                        return next;
                      });
                    }
                  }}
                  data-testid="treasurer-waive-comaker-checkbox"
                  className="mt-0.5 h-4 w-4 rounded border-zinc-300 dark:border-zinc-700 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                />
                <span className="text-xs text-zinc-700 dark:text-zinc-300 leading-snug">
                  <strong className="text-zinc-900 dark:text-zinc-100">Treasurer override: Do not require a co-maker</strong>{' '}
                  (opt out of guarantor requirement for this loan).
                </span>
              </label>
            )}

            {isCoMakerNeeded && (
              <div>
                <label
                  htmlFor="co-maker-select"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                >
                  Select Co-Maker / Guarantor <span className="text-rose-500">*</span>
                </label>
                <select
                  id="co-maker-select"
                  data-testid="co-maker-select"
                  value={coMakerId}
                  onChange={(e) => {
                    setCoMakerId(e.target.value);
                    setErrors((prev) => {
                      const next = { ...prev };
                      delete next.coMaker;
                      return next;
                    });
                  }}
                  disabled={isSubmitting}
                  className={cn(
                    'w-full px-3 py-2 text-sm rounded-lg border bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 transition-colors focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-zinc-300',
                    errors.coMaker
                      ? 'border-rose-300 focus:ring-rose-500'
                      : 'border-zinc-300 dark:border-zinc-700'
                  )}
                >
                  <option value="">-- Choose an eligible co-maker --</option>
                  {eligibleCoMakers.map((cand) => (
                    <option
                      key={cand.member.id}
                      value={cand.member.id}
                      disabled={!cand.isEligible}
                    >
                      {cand.member.fullName || cand.member.username}{' '}
                      {cand.isEligible
                        ? `(${formatCurrency(cand.paidUpCapital)} shares • Good Standing)`
                        : `(Ineligible: ${cand.reasons[0]})`}
                    </option>
                  ))}
                </select>
                {errors.coMaker && (
                  <p
                    className="mt-1 text-xs text-rose-600 dark:text-rose-400"
                    data-testid="co-maker-error"
                  >
                    {errors.coMaker}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Treasurer Direct Disbursement Option */}
        {isTreasurer && (isNonMemberLoan || groupMembers.length > 0) && (
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-4 space-y-3">
            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={disburseNow && !isCoMakerNeeded}
                disabled={isSubmitting || isCoMakerNeeded}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setDisburseNow(checked);
                  if (checked) {
                    setAcceptedTerms(true);
                    setAcceptedPolicy(true);
                  }
                }}
                data-testid="disburse-immediately-checkbox"
                className="mt-0.5 h-4 w-4 rounded border-zinc-300 dark:border-zinc-700 text-emerald-600 focus:ring-emerald-500 cursor-pointer disabled:opacity-50"
              />
              <span className="text-xs text-zinc-700 dark:text-zinc-300 leading-snug">
                <strong className="text-zinc-900 dark:text-zinc-100">Approve &amp; disburse immediately</strong>{' '}
                (creates the active loan and records the treasury release right away).
                {isCoMakerNeeded && (
                  <span className="block text-amber-700 dark:text-amber-400 mt-0.5">
                    Disabled for loans requiring a co-maker — submit as an application until the co-maker accepts.
                  </span>
                )}
              </span>
            </label>

            {disburseNow && !isCoMakerNeeded && (
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setDisbursementMethod('cash')}
                    data-testid="direct-disburse-cash"
                    className={cn(
                      'flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium transition-colors',
                      disbursementMethod === 'cash'
                        ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                        : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300'
                    )}
                  >
                    <Banknote className="w-4 h-4" />
                    Cash
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setDisbursementMethod('e-wallet')}
                    data-testid="direct-disburse-ewallet"
                    className={cn(
                      'flex items-center justify-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium transition-colors',
                      disbursementMethod === 'e-wallet'
                        ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                        : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300'
                    )}
                  >
                    <Smartphone className="w-4 h-4" />
                    E-Wallet
                  </button>
                </div>

                {disbursementMethod === 'e-wallet' && (
                  <div>
                    <label
                      htmlFor="direct-disburse-ref"
                      className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                    >
                      E-Wallet Reference No. <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id="direct-disburse-ref"
                      type="text"
                      placeholder="e.g. GCash Ref # 1234-5678-90"
                      value={disbursementRefNo}
                      onChange={(e) => {
                        setDisbursementRefNo(e.target.value);
                        setErrors((prev) => {
                          const next = { ...prev };
                          delete next.disbursementRefNo;
                          return next;
                        });
                      }}
                      disabled={isSubmitting}
                      data-testid="direct-disburse-ref-input"
                      className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100"
                    />
                    {errors.disbursementRefNo && (
                      <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                        {errors.disbursementRefNo}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Member Terms & Conditions and Lending Policy Agreement */}
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-4 space-y-3.5">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
              Loan Terms &amp; Policy Acceptance
            </h4>
          </div>

          {/* Collapsible / Scrollable Terms Summary */}
          <div className="p-3 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-400 space-y-1.5 max-h-32 overflow-y-auto font-mono">
            <p className="font-semibold text-zinc-900 dark:text-zinc-100">Huluga Community Fund Agreement:</p>
            <p>1. Fixed monthly interest accrues at {formatPercent(effectiveMonthlyRate)} of the outstanding principal balance per cycle.</p>
            <p>2. Repayments exceeding monthly interest reduce principal, immediately lowering subsequent interest charges.</p>
            <p>3. Borrowers agree to settle monthly interest on or before due date. Unpaid interest impacts member credit rating.</p>
            <p>4. Cooperative reserves the right to deduct unpaid defaulted balances from the borrower&apos;s share at cycle end (co-maker&apos;s share capital is excluded; only the co-maker&apos;s dividend profit share applies).</p>
          </div>

          <div className="space-y-2.5 pt-1">
            {/* Checkbox 1: Terms and Conditions */}
            <label className="flex items-start gap-2.5 cursor-pointer select-none group">
              <input
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => {
                  setAcceptedTerms(e.target.checked);
                  setErrors((prev) => {
                    const next = { ...prev };
                    delete next.terms;
                    return next;
                  });
                }}
                disabled={isSubmitting}
                data-testid="accept-terms-checkbox"
                className="mt-0.5 h-4 w-4 rounded border-zinc-300 dark:border-zinc-700 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
              />
              <span className="text-xs text-zinc-700 dark:text-zinc-300 leading-snug">
                I accept the <strong className="text-zinc-900 dark:text-zinc-100">Loan Terms and Conditions</strong>, including the monthly interest rate, open-ended repayment schedule, and principal reduction terms.
              </span>
            </label>
            {errors.terms && (
              <p className="text-[11px] text-rose-600 dark:text-rose-400 pl-6.5" data-testid="terms-error">
                {errors.terms}
              </p>
            )}

            {/* Checkbox 2: Community Policy */}
            <label className="flex items-start gap-2.5 cursor-pointer select-none group">
              <input
                type="checkbox"
                checked={acceptedPolicy}
                onChange={(e) => {
                  setAcceptedPolicy(e.target.checked);
                  setErrors((prev) => {
                    const next = { ...prev };
                    delete next.policy;
                    return next;
                  });
                }}
                disabled={isSubmitting}
                data-testid="accept-policy-checkbox"
                className="mt-0.5 h-4 w-4 rounded border-zinc-300 dark:border-zinc-700 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
              />
              <span className="text-xs text-zinc-700 dark:text-zinc-300 leading-snug">
                I accept the <strong className="text-zinc-900 dark:text-zinc-100">Cooperative Lending &amp; Delinquency Policy</strong> and acknowledge my obligation to honor scheduled payments to safeguard community fund liquidity.
              </span>
            </label>
            {errors.policy && (
              <p className="text-[11px] text-rose-600 dark:text-rose-400 pl-6.5" data-testid="policy-error">
                {errors.policy}
              </p>
            )}
          </div>
        </div>
      </form>
      )}
    </Modal>
  );
};
