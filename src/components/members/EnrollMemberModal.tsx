import React, { useState } from 'react';
import {
  UserPlus,
  Minus,
  Plus,
  AlertCircle,
  KeyRound,
  ShieldCheck,
  CheckCircle2,
  Copy,
  Check,
} from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { PaymentDateField } from '../common/PaymentDateField';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import {
  formatCurrency,
  formatPercent,
  DEFAULT_SHARE_VALUE,
  generateMemberCredentials,
  toISODateString,
} from '../../utils/formatters';
import { validatePaymentDate } from '../../utils/shareEntry';
import { cn } from '../../utils/cn';

/** What the member hands over on enrollment day. */
type PaymentToday = 'full' | 'interest' | 'none';

export interface EnrollMemberModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const EnrollMemberModal: React.FC<EnrollMemberModalProps> = ({ isOpen, onClose }) => {
  const { settings, enrollMember } = useData();
  const { showToast } = useToast();

  const currency = settings?.currencySymbol || '₱';
  const shareValue = settings?.shareValue || DEFAULT_SHARE_VALUE;
  const monthlyRate = settings?.defaultMonthlyInterestRate ?? 10.0;
  const defaultLoanLimit = settings?.memberLoanLimit ?? 50000;

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [address, setAddress] = useState('');
  const [username, setUsername] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [sharesCount, setSharesCount] = useState<string>('1');
  const [creditLimit, setCreditLimit] = useState<string>('');
  const [paymentToday, setPaymentToday] = useState<PaymentToday>('full');
  const [notes, setNotes] = useState('');
  const [joinedDate, setJoinedDate] = useState(() => toISODateString(new Date()));
  const [step, setStep] = useState<'form' | 'confirm' | 'success'>('form');
  const [enrolledSummary, setEnrolledSummary] = useState<{
    fullName: string;
    username: string;
    password?: string;
    sharesCount: number;
    capitalTotal: number;
    monthlyInterest: number;
    paymentToday: PaymentToday;
    joinedDate: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const numericShares = Math.max(0, parseFloat(sharesCount) || 0);
  const capitalTotal = Math.round(numericShares * shareValue * 100) / 100;
  const monthlyInterest = Math.round(capitalTotal * (monthlyRate / 100) * 100) / 100;
  const enrollmentMode = paymentToday === 'full' ? 'paid' : 'committed';
  const advanceInterestPaidNow = paymentToday === 'interest';
  const capitalText = formatCurrency(capitalTotal, currency);
  const interestText = formatCurrency(monthlyInterest, currency);
  const paymentOptions: Array<{
    value: PaymentToday;
    testId: string;
    label: string;
    amount: string;
    result: string;
  }> = [
    {
      value: 'full',
      testId: 'enroll-mode-paid',
      label: 'Full share capital',
      amount: capitalText,
      result: 'Shares are fully paid and active.',
    },
    {
      value: 'interest',
      testId: 'enroll-mode-committed',
      label: `Advance interest only (${formatPercent(monthlyRate)})`,
      amount: interestText,
      result: `Shares are active. The ${capitalText} capital is still unpaid.`,
    },
    {
      value: 'none',
      testId: 'enroll-mode-pay-later',
      label: 'Nothing yet',
      amount: formatCurrency(0, currency),
      result: `Shares stay pending until the ${interestText} advance interest is paid.`,
    },
  ];
  const adjustShares = (delta: number) =>
    setSharesCount(String(Math.min(500, Math.max(0.5, numericShares + delta))));
  const generatedCreds = generateMemberCredentials(firstName, lastName, phoneNumber);
  const previewUsername = username.trim()
    ? username
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, '_')
        .replace(/^_+|_+$/g, '') || generatedCreds.username
    : generatedCreds.username;

  const resetForm = () => {
    setFirstName('');
    setLastName('');
    setAddress('');
    setUsername('');
    setPhoneNumber('');
    setSharesCount('1');
    setCreditLimit('');
    setPaymentToday('full');
    setNotes('');
    setJoinedDate(toISODateString(new Date()));
    setStep('form');
    setEnrolledSummary(null);
    setCopiedCreds(false);
    setError(null);
  };

  const handleClose = () => {
    if (!isSubmitting) {
      resetForm();
      onClose();
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!firstName.trim() || !lastName.trim()) {
      setError('First name and last name are required.');
      return;
    }

    const dateError = validatePaymentDate(joinedDate);
    if (dateError) {
      setError(dateError);
      return;
    }

    if (numericShares <= 0) {
      setError('Please enter at least 1 share (or fractional share > 0).');
      return;
    }

    setStep('confirm');
  };

  const handleConfirmEnroll = async () => {
    setError(null);
    setIsSubmitting(true);
    try {
      const parsedCreditLimit = creditLimit.trim() ? parseFloat(creditLimit) : undefined;
      const enrolled = await enrollMember({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        address: address.trim() || undefined,
        username: username.trim() || undefined,
        phoneNumber: phoneNumber.trim() || undefined,
        sharesCount: numericShares,
        enrollmentMode,
        advanceInterestPaidNow: enrollmentMode === 'committed' ? advanceInterestPaidNow : undefined,
        creditLimit:
          parsedCreditLimit !== undefined && !isNaN(parsedCreditLimit) && parsedCreditLimit > 0
            ? parsedCreditLimit
            : undefined,
        notes: notes.trim() || undefined,
        joinedDate,
      });

      showToast(
        enrollmentMode === 'paid'
          ? `Enrollment successful! ${enrolled.fullName} enrolled with ${numericShares} paid share(s) (${formatCurrency(capitalTotal, currency)}).`
          : advanceInterestPaidNow
            ? `Enrollment successful! ${enrolled.fullName} enrolled with ${numericShares} committed share(s) & ${formatCurrency(monthlyInterest, currency)} advance interest (${formatPercent(monthlyRate)}) recorded.`
            : `Enrollment successful! ${enrolled.fullName} enrolled with ${numericShares} committed share(s) in Pending Payment status.`,
        'success'
      );
      setEnrolledSummary({
        fullName: enrolled.fullName,
        username: enrolled.username,
        password: enrolled.generatedPassword,
        sharesCount: numericShares,
        capitalTotal,
        monthlyInterest,
        paymentToday,
        joinedDate,
      });
      setStep('success');
    } catch (err: any) {
      setError(err?.message || 'Failed to enroll member.');
      setStep('form');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyCredentials = async () => {
    if (!enrolledSummary) return;
    const text = `Username: ${enrolledSummary.username}\nPassword: ${enrolledSummary.password || 'Set by user'}`;
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedCreds(true);
      setTimeout(() => setCopiedCreds(false), 1800);
    } catch {
      // Clipboard may be unavailable
    }
  };

  const selectedOption = paymentOptions.find((o) => o.value === paymentToday) || paymentOptions[0];

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={
        step === 'confirm'
          ? 'Confirm Member Enrollment'
          : step === 'success'
            ? 'Enrollment Successful'
            : 'Enroll New Member'
      }
      description={
        step === 'confirm'
          ? 'Please review the member details and initial payment before confirming.'
          : step === 'success'
            ? 'The member profile and initial share record have been saved.'
            : "Add the member's details, their shares, and what they are paying."
      }
      size={step === 'form' ? 'lg' : 'md'}
    >
      {step === 'confirm' ? (
        <div className="space-y-4" data-testid="enroll-confirm-panel">
          <div className="flex items-start gap-2.5 p-3 rounded-xl border border-amber-200 bg-amber-50/80 text-amber-900 dark:bg-amber-950/40 dark:border-amber-800/80 dark:text-amber-200 text-xs">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <span>
              Are you sure you want to enroll <strong>{firstName.trim()} {lastName.trim()}</strong>?
              {paymentToday === 'full'
                ? ` This will immediately record ${capitalText} in paid share capital.`
                : paymentToday === 'interest'
                  ? ` This will activate ${numericShares} committed share(s) and record ${interestText} in advance interest.`
                  : ` This will enroll the member with ${numericShares} committed share(s) pending advance interest payment.`}
            </span>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Member Name</span>
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                {firstName.trim()} {lastName.trim()}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Username</span>
              <span className="font-mono font-medium text-zinc-900 dark:text-zinc-100">
                @{previewUsername}
              </span>
            </div>
            {phoneNumber.trim() && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500 dark:text-zinc-400">Phone</span>
                <span className="font-mono text-zinc-900 dark:text-zinc-100">{phoneNumber.trim()}</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-200/80 dark:border-zinc-700/60">
              <span className="text-zinc-500 dark:text-zinc-400">Shares</span>
              <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                {numericShares} {numericShares === 1 ? 'share' : 'shares'} ({capitalText})
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Payment Today</span>
              <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                {selectedOption.label} ({selectedOption.amount})
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Date Joined</span>
              <span className="font-mono text-zinc-900 dark:text-zinc-100">{joinedDate}</span>
            </div>
            {creditLimit.trim() && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500 dark:text-zinc-400">Custom Credit Limit</span>
                <span className="font-mono text-zinc-900 dark:text-zinc-100">
                  {formatCurrency(parseFloat(creditLimit) || 0, currency)}
                </span>
              </div>
            )}
            {notes.trim() && (
              <div className="flex items-start justify-between gap-2">
                <span className="text-zinc-500 dark:text-zinc-400 shrink-0">Notes</span>
                <span className="text-right text-zinc-800 dark:text-zinc-200">{notes.trim()}</span>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSubmitting}
              onClick={() => setStep('form')}
              data-testid="cancel-enroll-confirm"
            >
              Go Back
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              isLoading={isSubmitting}
              onClick={handleConfirmEnroll}
              icon={<UserPlus className="w-4 h-4" />}
              data-testid="confirm-enroll-member"
            >
              Confirm &amp; Enroll
            </Button>
          </div>
        </div>
      ) : step === 'success' && enrolledSummary ? (
        <div className="space-y-4" data-testid="enroll-success-panel">
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs">
              <p className="text-sm font-semibold text-emerald-950 dark:text-emerald-100">
                Enrollment Successful!
              </p>
              <p className="text-emerald-800 dark:text-emerald-300 leading-relaxed">
                <strong>{enrolledSummary.fullName}</strong> has been enrolled with{' '}
                <strong>
                  {enrolledSummary.sharesCount}{' '}
                  {enrolledSummary.sharesCount === 1 ? 'share' : 'shares'}
                </strong>{' '}
                {enrolledSummary.paymentToday === 'full'
                  ? `(${formatCurrency(enrolledSummary.capitalTotal, currency)} paid capital recorded).`
                  : enrolledSummary.paymentToday === 'interest'
                    ? `(committed capital ${formatCurrency(enrolledSummary.capitalTotal, currency)}; ${formatCurrency(enrolledSummary.monthlyInterest, currency)} advance interest recorded).`
                    : `(pending ${formatCurrency(enrolledSummary.monthlyInterest, currency)} advance interest payment).`}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                <KeyRound className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Member Login Credentials</span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCopyCredentials}
                icon={copiedCreds ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                data-testid="copy-enrolled-credentials"
              >
                {copiedCreds ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono">
              <span className="text-zinc-600 dark:text-zinc-400">
                Username:{' '}
                <strong className="text-zinc-900 dark:text-zinc-100">{enrolledSummary.username}</strong>
              </span>
              {enrolledSummary.password && (
                <span className="text-zinc-600 dark:text-zinc-400">
                  Password:{' '}
                  <strong className="text-zinc-900 dark:text-zinc-100">{enrolledSummary.password}</strong>
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={resetForm}
              data-testid="enroll-another-member"
            >
              Enroll Another
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={handleClose}
              data-testid="close-enroll-success"
            >
              Done
            </Button>
          </div>
        </div>
      ) : (
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        {error && (
          <div className="flex items-start gap-2 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Section 1: Basic Details */}
        <div className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            Basic Details
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="enroll-first-name"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                First Name <span className="text-rose-500">*</span>
              </label>
              <input
                id="enroll-first-name"
                type="text"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                data-testid="enroll-firstname-input"
                placeholder="e.g. Elena"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                required
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="enroll-last-name"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Last Name <span className="text-rose-500">*</span>
              </label>
              <input
                id="enroll-last-name"
                type="text"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                data-testid="enroll-lastname-input"
                placeholder="e.g. Bautista"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                required
              />
            </div>

            <div className="space-y-1 sm:col-span-2">
              <label
                htmlFor="enroll-address"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Address <span className="text-zinc-400 font-normal">(optional)</span>
              </label>
              <input
                id="enroll-address"
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                data-testid="enroll-address-input"
                placeholder="e.g. Purok 3, Brgy. Tibanga, Iligan City"
                className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="enroll-username"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Username <span className="text-zinc-400 font-normal">(optional)</span>
              </label>
              <input
                id="enroll-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                data-testid="enroll-username-input"
                placeholder="Auto-generated if blank"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="enroll-phone"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Phone Number <span className="text-zinc-400 font-normal">(optional)</span>
              </label>
              <input
                id="enroll-phone"
                type="tel"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                data-testid="enroll-phone-input"
                placeholder="e.g. 0917-555-0199"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
              />
            </div>
          </div>

          {(firstName.trim() || lastName.trim() || phoneNumber.trim()) && (
            <div
              data-testid="enroll-credentials-preview"
              className="rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2 text-xs font-medium text-emerald-800 dark:text-emerald-300">
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                <span>Generated Login Credentials</span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
                <span className="text-zinc-600 dark:text-zinc-400">
                  User:{' '}
                  <strong
                    data-testid="enroll-generated-username"
                    className="text-zinc-900 dark:text-zinc-100"
                  >
                    {previewUsername}
                  </strong>
                </span>
                <span className="text-zinc-600 dark:text-zinc-400">
                  Pass:{' '}
                  <strong
                    data-testid="enroll-generated-password"
                    className="text-zinc-900 dark:text-zinc-100"
                  >
                    {generatedCreds.password}
                  </strong>
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Section 2: Shares and today's payment */}
        <div className="space-y-5 pt-4 border-t border-zinc-100 dark:border-zinc-800">
          <div className="space-y-2">
            <label
              htmlFor="enroll-shares-count"
              className="block text-sm font-semibold text-zinc-900 dark:text-zinc-100"
            >
              How many shares?
            </label>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => adjustShares(-1)}
                  disabled={numericShares <= 0.5}
                  aria-label="Remove one share"
                  data-testid="enroll-shares-decrement"
                  className="w-11 h-11 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-700 disabled:opacity-40 disabled:pointer-events-none flex items-center justify-center shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                >
                  <Minus className="w-4 h-4" aria-hidden="true" />
                </button>
                <input
                  id="enroll-shares-count"
                  type="number"
                  inputMode="decimal"
                  step="0.5"
                  min="0.5"
                  max="500"
                  value={sharesCount}
                  onChange={(e) => setSharesCount(e.target.value)}
                  data-testid="enroll-shares-input"
                  className="w-20 h-11 px-2 text-center text-base font-semibold font-mono tabular-nums rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
                <button
                  type="button"
                  onClick={() => adjustShares(1)}
                  disabled={numericShares >= 500}
                  aria-label="Add one share"
                  data-testid="enroll-shares-increment"
                  className="w-11 h-11 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-700 disabled:opacity-40 disabled:pointer-events-none flex items-center justify-center shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <p
                data-testid="enroll-shares-total"
                className="text-sm text-zinc-600 dark:text-zinc-400"
              >
                × {formatCurrency(shareValue, currency)} each ={' '}
                <strong className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {capitalText}
                </strong>
              </p>
            </div>
          </div>

          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              What is the member paying?
            </legend>
            <div className="rounded-lg border border-zinc-300 dark:border-zinc-700 divide-y divide-zinc-200 dark:divide-zinc-700 overflow-hidden">
              {paymentOptions.map((option) => {
                const selected = paymentToday === option.value;
                return (
                  <label
                    key={option.value}
                    data-testid={`${option.testId}-row`}
                    className={cn(
                      'flex items-start gap-3 px-3.5 py-3 cursor-pointer transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-inset has-[:focus-visible]:ring-emerald-500',
                      selected
                        ? 'bg-emerald-50 dark:bg-emerald-950/40'
                        : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/60'
                    )}
                  >
                    <input
                      type="radio"
                      name="enroll-payment-today"
                      value={option.value}
                      checked={selected}
                      onChange={() => setPaymentToday(option.value)}
                      data-testid={option.testId}
                      className="mt-0.5 w-4 h-4 shrink-0 accent-emerald-600 dark:[color-scheme:dark] focus:outline-none"
                    />
                    <span className="flex-1 min-w-0">
                      <span className="flex items-baseline justify-between gap-3 text-sm font-medium text-zinc-900 dark:text-zinc-100">
                        <span>{option.label}</span>
                        <span className="font-mono tabular-nums font-semibold shrink-0">
                          {option.amount}
                        </span>
                      </span>
                      <span className="block mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                        {option.result}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <PaymentDateField
            id="enroll-date"
            label={paymentToday === 'none' ? 'Date joined' : 'Date joined and paid'}
            value={joinedDate}
            onChange={setJoinedDate}
            error={validatePaymentDate(joinedDate)}
            testId="enroll-date-input"
          />
        </div>

        {/* Optional details */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label
              htmlFor="enroll-credit-limit"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Member Credit Limit ({currency}){' '}
              <span className="text-zinc-400 font-normal">(optional)</span>
            </label>
            <input
              id="enroll-credit-limit"
              type="number"
              min="0"
              step="500"
              value={creditLimit}
              onChange={(e) => setCreditLimit(e.target.value)}
              data-testid="enroll-credit-limit-input"
              placeholder={`${formatCurrency(defaultLoanLimit, currency)} if blank`}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="enroll-notes" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
              Notes <span className="text-zinc-400 font-normal">(optional)</span>
            </label>
            <input
              id="enroll-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Paid via GCash"
              className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800">
          <Button type="button" variant="outline" size="sm" onClick={handleClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            isLoading={isSubmitting}
            icon={<UserPlus className="w-4 h-4" />}
            data-testid="submit-enroll-member"
          >
            Enroll Member
          </Button>
        </div>
      </form>
      )}
    </Modal>
  );
};
