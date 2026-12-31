import { formatCurrency, formatDate } from './formatters';

export interface PaymentReceiptData {
  receiptNumber: string;
  organizationName: string;
  currency: string;
  date: string;
  memberName: string;
  isNonMember?: boolean;
  categoryLabel: string;
  amount: number;
  interestPortion?: number;
  principalPortion?: number;
  remainingBalance?: number;
  sharesCount?: number;
  paymentMethod?: string;
  referenceNo?: string;
  notes?: string;
  recordedBy?: string;
}

/**
 * Formats a clean, Messenger/SMS-ready plain text receipt.
 */
export function formatReceiptText(r: PaymentReceiptData): string {
  const lines: string[] = [
    `OFFICIAL RECEIPT — ${r.organizationName}`,
    `Receipt #: ${r.receiptNumber}`,
    `Date: ${formatDate(r.date)}`,
    `Member: ${r.memberName}${r.isNonMember ? ' (Non-Member)' : ''}`,
    `Type: ${r.categoryLabel}`,
    `Amount Paid: ${formatCurrency(r.amount, r.currency)}`,
  ];

  if (typeof r.interestPortion === 'number' && r.interestPortion > 0) {
    lines.push(`  - Interest: ${formatCurrency(r.interestPortion, r.currency)}`);
  }
  if (typeof r.principalPortion === 'number' && r.principalPortion > 0) {
    lines.push(`  - Principal: ${formatCurrency(r.principalPortion, r.currency)}`);
  }
  if (typeof r.sharesCount === 'number' && r.sharesCount > 0) {
    lines.push(`Shares: ${r.sharesCount} ${r.sharesCount === 1 ? 'share' : 'shares'}`);
  }
  if (typeof r.remainingBalance === 'number') {
    lines.push(`Remaining Balance: ${formatCurrency(r.remainingBalance, r.currency)}`);
  }
  if (r.paymentMethod) {
    lines.push(`Method: ${r.paymentMethod}`);
  }
  if (r.referenceNo) {
    lines.push(`Reference #: ${r.referenceNo}`);
  }
  if (r.notes) {
    lines.push(`Notes: ${r.notes}`);
  }
  if (r.recordedBy) {
    lines.push(`Recorded by: ${r.recordedBy}`);
  }
  lines.push('', 'Thank you for your payment.');
  return lines.join('\n');
}

/**
 * Renders a crisp warm-paper receipt PNG on an offscreen HTML5 Canvas (2x retina)
 * and triggers a download so the treasurer can share it straight to Messenger.
 */
export function downloadReceiptPng(r: PaymentReceiptData): boolean {
  if (typeof document === 'undefined') return false;
  const canvas = document.createElement('canvas');
  const scale = 2;
  const width = 520;

  const rows: Array<[string, string]> = [
    ['Date', formatDate(r.date)],
    ['Received from', `${r.memberName}${r.isNonMember ? ' (Non-Member)' : ''}`],
    ['Payment for', r.categoryLabel],
  ];
  if (typeof r.interestPortion === 'number' && r.interestPortion > 0) {
    rows.push(['Applied to interest', formatCurrency(r.interestPortion, r.currency)]);
  }
  if (typeof r.principalPortion === 'number' && r.principalPortion > 0) {
    rows.push(['Applied to principal', formatCurrency(r.principalPortion, r.currency)]);
  }
  if (typeof r.sharesCount === 'number' && r.sharesCount > 0) {
    rows.push(['Shares', `${r.sharesCount} ${r.sharesCount === 1 ? 'share' : 'shares'}`]);
  }
  if (typeof r.remainingBalance === 'number') {
    rows.push(['Remaining balance', formatCurrency(r.remainingBalance, r.currency)]);
  }
  if (r.paymentMethod) {
    rows.push(['Method', r.paymentMethod]);
  }
  if (r.referenceNo) {
    rows.push(['Reference #', r.referenceNo]);
  }
  if (r.recordedBy) {
    rows.push(['Recorded by', r.recordedBy]);
  }

  const height = 270 + rows.length * 36 + (r.notes ? 44 : 0);
  canvas.width = width * scale;
  canvas.height = height * scale;

  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  ctx.scale(scale, scale);

  // Warm paper background
  ctx.fillStyle = '#FAF9F6';
  ctx.fillRect(0, 0, width, height);

  // Subtle card border
  ctx.strokeStyle = '#E5E1D8';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(16, 16, width - 32, height - 32);

  // Top forest header strip
  ctx.fillStyle = '#1E5941';
  ctx.fillRect(16, 16, width - 32, 6);

  // Organization & title
  ctx.fillStyle = '#181715';
  ctx.font = '600 20px Georgia, serif';
  ctx.fillText(r.organizationName, 40, 62);

  ctx.fillStyle = '#6E6960';
  ctx.font = '500 12px "Instrument Sans", system-ui, sans-serif';
  ctx.fillText(`Official Payment Receipt  |  #${r.receiptNumber}`, 40, 84);

  // Divider
  ctx.strokeStyle = '#E5E1D8';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(40, 102);
  ctx.lineTo(width - 40, 102);
  ctx.stroke();

  // Amount highlight
  ctx.fillStyle = '#6E6960';
  ctx.font = '500 12px "Instrument Sans", system-ui, sans-serif';
  ctx.fillText('Amount paid', 40, 130);

  ctx.fillStyle = '#181715';
  ctx.font = '700 32px "Instrument Sans", system-ui, sans-serif';
  ctx.fillText(formatCurrency(r.amount, r.currency), 40, 168);

  // Divider
  ctx.beginPath();
  ctx.moveTo(40, 188);
  ctx.lineTo(width - 40, 188);
  ctx.stroke();

  // Key-value rows
  let y = 218;
  for (const [label, value] of rows) {
    ctx.fillStyle = '#6E6960';
    ctx.font = '400 13px "Instrument Sans", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(label, 40, y);

    ctx.fillStyle = '#181715';
    ctx.font = '600 13px "Instrument Sans", system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(value.slice(0, 42), width - 40, y);
    y += 36;
  }

  ctx.textAlign = 'left';
  if (r.notes) {
    ctx.fillStyle = '#6E6960';
    ctx.font = '400 12px "Instrument Sans", system-ui, sans-serif';
    ctx.fillText(`Note: ${r.notes.slice(0, 65)}`, 40, y + 4);
    y += 36;
  }

  // Footer
  ctx.strokeStyle = '#E5E1D8';
  ctx.beginPath();
  ctx.moveTo(40, height - 56);
  ctx.lineTo(width - 40, height - 56);
  ctx.stroke();

  ctx.fillStyle = '#6E6960';
  ctx.font = '400 11px "Instrument Sans", system-ui, sans-serif';
  ctx.fillText('Generated by Huluga Community Ledger', 40, height - 34);

  const safeName = r.memberName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24) || 'member';
  const link = document.createElement('a');
  link.download = `receipt-${safeName}-${r.date}.png`;
  link.href = canvas.toDataURL('image/png');
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return true;
}
