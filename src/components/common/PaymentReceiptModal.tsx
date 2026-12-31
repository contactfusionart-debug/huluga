import React, { useState } from 'react';
import { Download, ClipboardCopy, Check } from 'lucide-react';
import { Modal } from './Modal';
import { Button } from './Button';
import { useToast } from '../../context/ToastContext';
import {
  downloadReceiptPng,
  formatReceiptText,
  type PaymentReceiptData,
} from '../../utils/receiptGenerator';
import { formatCurrency, formatDate } from '../../utils/formatters';

export interface PaymentReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  receipt: PaymentReceiptData | null;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const PaymentReceiptModal: React.FC<PaymentReceiptModalProps> = ({
  isOpen,
  onClose,
  receipt,
}) => {
  const { showToast } = useToast();
  const [copied, setCopied] = useState(false);

  if (!receipt) return null;

  const handleCopy = async () => {
    const ok = await copyText(formatReceiptText(receipt));
    if (ok) {
      setCopied(true);
      showToast('Receipt copied — ready to paste in Messenger.', 'success');
      window.setTimeout(() => setCopied(false), 2200);
    } else {
      showToast('Could not copy receipt automatically.', 'error');
    }
  };

  const handleDownloadPng = () => {
    const ok = downloadReceiptPng(receipt);
    if (ok) {
      showToast('Receipt PNG downloaded.', 'success');
    } else {
      showToast('Could not generate receipt image in this browser.', 'error');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Payment Receipt"
      description="Download as an image or copy text to send directly to the member."
      size="md"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2 w-full">
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={handleCopy}
            data-testid="copy-receipt-text-btn"
            icon={copied ? <Check className="w-3.5 h-3.5" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
          >
            {copied ? 'Copied' : 'Copy for Messenger'}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={handleDownloadPng}
            data-testid="download-receipt-png-btn"
            icon={<Download className="w-3.5 h-3.5" />}
          >
            Download PNG
          </Button>
        </div>
      }
    >
      <div
        data-testid="payment-receipt-card"
        className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 overflow-hidden"
      >
        <div className="h-1.5 bg-emerald-700 dark:bg-emerald-500" />
        <div className="p-5 space-y-4">
          <div>
            <h3 className="font-serif text-lg font-medium text-zinc-950 dark:text-zinc-50 leading-tight">
              {receipt.organizationName}
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
              Official Payment Receipt #{receipt.receiptNumber}
            </p>
          </div>

          <div className="py-3 border-y border-zinc-200/80 dark:border-zinc-800">
            <span className="text-xs text-zinc-500 dark:text-zinc-400 block">Amount paid</span>
            <span className="text-2xl font-semibold tabular-nums tracking-[-0.02em] text-zinc-950 dark:text-zinc-50 mt-0.5 block">
              {formatCurrency(receipt.amount, receipt.currency)}
            </span>
          </div>

          <dl className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-zinc-500 dark:text-zinc-400">Date</dt>
              <dd className="font-medium text-zinc-900 dark:text-zinc-100 tabular-nums">
                {formatDate(receipt.date)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-zinc-500 dark:text-zinc-400">Received from</dt>
              <dd className="font-medium text-zinc-900 dark:text-zinc-100">
                {receipt.memberName}
                {receipt.isNonMember ? ' (Non-Member)' : ''}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-zinc-500 dark:text-zinc-400">Payment for</dt>
              <dd className="font-medium text-zinc-900 dark:text-zinc-100">{receipt.categoryLabel}</dd>
            </div>
            {typeof receipt.interestPortion === 'number' && receipt.interestPortion > 0 && (
              <div className="flex items-center justify-between gap-3">
                <dt className="text-zinc-500 dark:text-zinc-400">Applied to interest</dt>
                <dd className="font-medium text-zinc-900 dark:text-zinc-100 tabular-nums">
                  {formatCurrency(receipt.interestPortion, receipt.currency)}
                </dd>
              </div>
            )}
            {typeof receipt.principalPortion === 'number' && receipt.principalPortion > 0 && (
              <div className="flex items-center justify-between gap-3">
                <dt className="text-zinc-500 dark:text-zinc-400">Applied to principal</dt>
                <dd className="font-medium text-zinc-900 dark:text-zinc-100 tabular-nums">
                  {formatCurrency(receipt.principalPortion, receipt.currency)}
                </dd>
              </div>
            )}
            {typeof receipt.sharesCount === 'number' && receipt.sharesCount > 0 && (
              <div className="flex items-center justify-between gap-3">
                <dt className="text-zinc-500 dark:text-zinc-400">Shares</dt>
                <dd className="font-medium text-zinc-900 dark:text-zinc-100 tabular-nums">
                  {receipt.sharesCount} {receipt.sharesCount === 1 ? 'share' : 'shares'}
                </dd>
              </div>
            )}
            {typeof receipt.remainingBalance === 'number' && (
              <div className="flex items-center justify-between gap-3">
                <dt className="text-zinc-500 dark:text-zinc-400">Remaining balance</dt>
                <dd className="font-medium text-zinc-900 dark:text-zinc-100 tabular-nums">
                  {formatCurrency(receipt.remainingBalance, receipt.currency)}
                </dd>
              </div>
            )}
            {receipt.paymentMethod && (
              <div className="flex items-center justify-between gap-3">
                <dt className="text-zinc-500 dark:text-zinc-400">Method</dt>
                <dd className="font-medium text-zinc-900 dark:text-zinc-100">{receipt.paymentMethod}</dd>
              </div>
            )}
            {receipt.referenceNo && (
              <div className="flex items-center justify-between gap-3">
                <dt className="text-zinc-500 dark:text-zinc-400">Reference #</dt>
                <dd className="font-medium text-zinc-900 dark:text-zinc-100 tabular-nums">
                  {receipt.referenceNo}
                </dd>
              </div>
            )}
            {receipt.recordedBy && (
              <div className="flex items-center justify-between gap-3">
                <dt className="text-zinc-500 dark:text-zinc-400">Recorded by</dt>
                <dd className="font-medium text-zinc-900 dark:text-zinc-100">{receipt.recordedBy}</dd>
              </div>
            )}
            {receipt.notes && (
              <div className="pt-2 border-t border-zinc-200/70 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400">
                {receipt.notes}
              </div>
            )}
          </dl>
        </div>
      </div>
    </Modal>
  );
};
