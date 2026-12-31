import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, ClipboardCopy, Check, Scale } from 'lucide-react';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { Button } from '../common/Button';
import { formatCurrency, formatDate } from '../../utils/formatters';
import { roundMoney, subtractMoney, sumMoney } from '../../utils/money';
import { cn } from '../../utils/cn';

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

export const CashCountReconciliationCard: React.FC = () => {
  const { fundEntries, settings } = useData();
  const { showToast } = useToast();

  const [isOpen, setIsOpen] = useState(false);
  const [cashInput, setCashInput] = useState('');
  const [gcashInput, setGcashInput] = useState('');
  const [bankInput, setBankInput] = useState('');
  const [copied, setCopied] = useState(false);

  const currency = settings?.currencySymbol || '₱';
  const orgName = settings?.organizationName || 'Huluga Community Fund';

  const ledgerNetCash = useMemo(() => {
    const inflows = sumMoney(
      fundEntries.filter((e) => e.direction === 'inflow').map((e) => e.amount)
    );
    const outflows = sumMoney(
      fundEntries.filter((e) => e.direction === 'outflow').map((e) => e.amount)
    );
    return subtractMoney(inflows, outflows);
  }, [fundEntries]);

  const parseAmount = (raw: string) => {
    const n = parseFloat(raw);
    return Number.isFinite(n) && n >= 0 ? roundMoney(n) : 0;
  };

  const physicalCash = parseAmount(cashInput);
  const gcashBalance = parseAmount(gcashInput);
  const bankBalance = parseAmount(bankInput);
  const hasAnyInput =
    cashInput.trim() !== '' || gcashInput.trim() !== '' || bankInput.trim() !== '';
  const actualCounted = roundMoney(physicalCash + gcashBalance + bankBalance);
  const variance = subtractMoney(actualCounted, ledgerNetCash);
  const absVariance = Math.abs(variance);
  const isMatched = hasAnyInput && absVariance <= 0.005;

  // When off by a specific amount, immediately surface recent ledger rows matching that exact amount
  const suspectEntries = useMemo(() => {
    if (!hasAnyInput || absVariance <= 0.005) return [];
    const exact = fundEntries
      .filter((e) => Math.abs(e.amount - absVariance) <= 0.01)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 5);
    return exact;
  }, [hasAnyInput, absVariance, fundEntries]);

  const handleCopyCheck = async () => {
    const statusLine = isMatched
      ? 'Status: MATCHED (0.00 variance)'
      : variance > 0
        ? `Status: OVER by +${formatCurrency(variance, currency)}`
        : `Status: SHORT by -${formatCurrency(absVariance, currency)}`;

    const lines = [
      `${orgName} — Cash & E-Wallet Count Check`,
      `Physical Cash: ${formatCurrency(physicalCash, currency)}`,
      `GCash / E-Wallet: ${formatCurrency(gcashBalance, currency)}`,
      ...(bankBalance > 0 ? [`Bank / Other: ${formatCurrency(bankBalance, currency)}`] : []),
      `Actual Counted Total: ${formatCurrency(actualCounted, currency)}`,
      `Ledger Net Cash On Hand: ${formatCurrency(ledgerNetCash, currency)}`,
      statusLine,
    ];
    const ok = await copyText(lines.join('\n'));
    if (ok) {
      setCopied(true);
      showToast('Cash count check copied.', 'success');
      window.setTimeout(() => setCopied(false), 2200);
    }
  };

  return (
    <section
      aria-label="Offline cash and e-wallet reconciliation"
      data-testid="cash-count-reconciliation"
      className="rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xs overflow-hidden"
    >
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        data-testid="toggle-cash-count-btn"
        aria-expanded={isOpen}
        className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-zinc-50/70 dark:hover:bg-zinc-850/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Scale className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0 stroke-[1.7]" aria-hidden="true" />
          <div className="min-w-0">
            <span className="text-sm font-semibold text-zinc-950 dark:text-zinc-50 block">
              Cash &amp; GCash Count Check
            </span>
            <span className="text-xs text-zinc-500 dark:text-zinc-400 block">
              Compare your physical cash, GCash, and bank count against the ledger balance
            </span>
          </div>
        </div>
        {isOpen ? (
          <ChevronUp className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />
        ) : (
          <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />
        )}
      </button>

      {isOpen && (
        <div className="px-4 sm:px-5 pb-5 pt-4 border-t border-zinc-200/80 dark:border-zinc-800 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="recon-physical-cash"
                className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1"
              >
                Physical Cash On Hand ({currency})
              </label>
              <input
                id="recon-physical-cash"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={cashInput}
                onChange={(e) => setCashInput(e.target.value)}
                data-testid="recon-cash-input"
                className="w-full px-3 py-2 text-sm tabular-nums rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-950 dark:text-zinc-50 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
              />
            </div>

            <div>
              <label
                htmlFor="recon-gcash"
                className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1"
              >
                GCash / E-Wallet Balance ({currency})
              </label>
              <input
                id="recon-gcash"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={gcashInput}
                onChange={(e) => setGcashInput(e.target.value)}
                data-testid="recon-gcash-input"
                className="w-full px-3 py-2 text-sm tabular-nums rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-950 dark:text-zinc-50 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
              />
            </div>

            <div>
              <label
                htmlFor="recon-bank"
                className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1"
              >
                Bank / Other ({currency}, optional)
              </label>
              <input
                id="recon-bank"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={bankInput}
                onChange={(e) => setBankInput(e.target.value)}
                data-testid="recon-bank-input"
                className="w-full px-3 py-2 text-sm tabular-nums rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-950 dark:text-zinc-50 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
              />
            </div>
          </div>

          {hasAnyInput && (
            <div
              data-testid="recon-result-panel"
              className={cn(
                'rounded-xl border p-4 space-y-3',
                isMatched
                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/25'
                  : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20'
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-xs">
                  <div>
                    <span className="text-zinc-500 dark:text-zinc-400 block">Counted total</span>
                    <span className="text-base font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">
                      {formatCurrency(actualCounted, currency)}
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-500 dark:text-zinc-400 block">Ledger balance</span>
                    <span className="text-base font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">
                      {formatCurrency(ledgerNetCash, currency)}
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-500 dark:text-zinc-400 block">Variance</span>
                    <span
                      data-testid="recon-variance-value"
                      className={cn(
                        'text-base font-semibold tabular-nums',
                        isMatched
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : variance > 0
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-rose-700 dark:text-rose-400'
                      )}
                    >
                      {isMatched
                        ? 'Exact match (₱0.00)'
                        : `${variance > 0 ? '+' : '-'}${formatCurrency(absVariance, currency)} (${variance > 0 ? 'over' : 'short'})`}
                    </span>
                  </div>
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleCopyCheck}
                  icon={copied ? <Check className="w-3.5 h-3.5" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
                >
                  {copied ? 'Copied' : 'Copy check'}
                </Button>
              </div>

              {!isMatched && suspectEntries.length > 0 && (
                <div
                  data-testid="recon-suspect-entries"
                  className="pt-3 border-t border-amber-200/80 dark:border-amber-900/50 space-y-1.5"
                >
                  <p className="text-xs font-medium text-amber-900 dark:text-amber-200">
                    Ledger entries matching {formatCurrency(absVariance, currency)} (check for possible duplicate or missing entry):
                  </p>
                  <ul className="space-y-1 text-xs text-zinc-700 dark:text-zinc-300">
                    {suspectEntries.map((entry) => (
                      <li key={entry.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">
                          {formatDate(entry.date)} — {entry.memberName || 'General Fund'} ({entry.description})
                        </span>
                        <span className="tabular-nums font-medium shrink-0">
                          {entry.direction === 'inflow' ? '+' : '-'}
                          {formatCurrency(entry.amount, currency)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
