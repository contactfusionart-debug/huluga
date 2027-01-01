import React, { useMemo, useState } from 'react';
import { ClipboardPaste, Grid3X3, CheckCircle2, AlertCircle } from 'lucide-react';
import {
  DEDUCTION_FIELDS,
  applyEntryDeductionFieldValue,
  getEntryDeductionFieldValue,
  parseBulkDeductionPaste,
  type BulkDeductionTargetField,
} from '../../services/payrollEngine';
import { bulkUpdatePayrollEntries } from '../../services/payrollService';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { formatCurrency } from '../../utils/formatters';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import type { PayrollEntry } from '../../types';
import { cn } from '../../utils/cn';

export interface BulkDeductionUpdateModalProps {
  isOpen: boolean;
  onClose: () => void;
  entries: PayrollEntry[];
  offices: string[];
  currency: string;
  onApplied: (updatedEntries: PayrollEntry[]) => void;
}

const TARGET_OPTIONS: Array<{ value: BulkDeductionTargetField; label: string }> = [
  { value: 'necco', label: 'NECCO Cooperative' },
  { value: 'withholdingTax', label: 'BIR Withholding Tax (1-15)' },
  { value: 'pagibigPs', label: 'Pag-IBIG Premium PS (1-15)' },
  ...DEDUCTION_FIELDS.filter((f) => f.key !== 'necco').map((f) => ({
    value: f.key as BulkDeductionTargetField,
    label: f.label,
  })),
];

export const BulkDeductionUpdateModal: React.FC<BulkDeductionUpdateModalProps> = ({
  isOpen,
  onClose,
  entries,
  offices,
  currency,
  onApplied,
}) => {
  const { dataSource } = useData();
  const { showToast } = useToast();

  const [targetField, setTargetField] = useState<BulkDeductionTargetField>('necco');
  const [mode, setMode] = useState<'paste' | 'grid'>('paste');
  const [pasteText, setPasteText] = useState<string>('');
  const [gridOffice, setGridOffice] = useState<string>('ALL');
  const [gridValues, setGridValues] = useState<Record<string, string>>({});
  const [isApplying, setIsApplying] = useState(false);

  const pastePreview = useMemo(
    () => (mode === 'paste' ? parseBulkDeductionPaste(pasteText, entries, targetField) : []),
    [mode, pasteText, entries, targetField]
  );

  const matchedPasteItems = useMemo(
    () => pastePreview.filter((p) => Boolean(p.entry)),
    [pastePreview]
  );

  const gridRows = useMemo(() => {
    return entries.filter((e) => gridOffice === 'ALL' || e.office === gridOffice);
  }, [entries, gridOffice]);

  const changedGridEntries = useMemo(() => {
    const changed: PayrollEntry[] = [];
    for (const row of entries) {
      if (!(row.id in gridValues)) continue;
      const num = parseFloat(gridValues[row.id]);
      const nextVal = Number.isFinite(num) && num >= 0 ? num : 0;
      const oldVal = getEntryDeductionFieldValue(row, targetField);
      if (Math.abs(nextVal - oldVal) > 0.004) {
        changed.push(applyEntryDeductionFieldValue(row, targetField, nextVal));
      }
    }
    return changed;
  }, [entries, gridValues, targetField]);

  const pendingCount = mode === 'paste' ? matchedPasteItems.length : changedGridEntries.length;

  const handleFieldChange = (nextField: BulkDeductionTargetField) => {
    setTargetField(nextField);
    setGridValues({});
  };

  const handleApply = async () => {
    let toSave: PayrollEntry[] = [];
    if (mode === 'paste') {
      const byId = new Map<string, PayrollEntry>();
      for (const item of matchedPasteItems) {
        if (!item.entry) continue;
        byId.set(item.entry.id, applyEntryDeductionFieldValue(item.entry, targetField, item.amount));
      }
      toSave = Array.from(byId.values());
    } else {
      toSave = changedGridEntries;
    }

    if (toSave.length === 0) {
      showToast('No changes to apply.', 'warning');
      return;
    }

    setIsApplying(true);
    try {
      const saved = await bulkUpdatePayrollEntries(toSave, dataSource);
      onApplied(saved);
      setPasteText('');
      setGridValues({});
      onClose();
      const fieldLabel = TARGET_OPTIONS.find((o) => o.value === targetField)?.label || targetField;
      showToast(`Updated ${fieldLabel} for ${saved.length} employee${saved.length === 1 ? '' : 's'}.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Could not apply bulk deduction updates.', 'error');
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => !isApplying && onClose()}
      title="Bulk Update Deductions"
      description="Paste billing rows directly from Excel/CSV (Name + Amount) or edit a whole column in Quick Grid."
      size="lg"
    >
      <div className="space-y-4 text-xs" data-testid="bulk-deduction-modal">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="bulk-target-field" className="font-medium text-zinc-700 dark:text-zinc-300">
              Deduction Column:
            </label>
            <select
              id="bulk-target-field"
              value={targetField}
              onChange={(e) => handleFieldChange(e.target.value as BulkDeductionTargetField)}
              data-testid="bulk-target-field-select"
              className="px-2.5 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 font-medium"
            >
              {TARGET_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="inline-flex rounded-lg bg-zinc-100 dark:bg-zinc-800 p-0.5">
            <button
              type="button"
              onClick={() => setMode('paste')}
              data-testid="bulk-mode-paste-btn"
              className={cn(
                'inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer',
                mode === 'paste'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 font-semibold shadow-2xs'
                  : 'text-zinc-600 dark:text-zinc-400'
              )}
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              Paste Excel / CSV
            </button>
            <button
              type="button"
              onClick={() => setMode('grid')}
              data-testid="bulk-mode-grid-btn"
              className={cn(
                'inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer',
                mode === 'grid'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-50 font-semibold shadow-2xs'
                  : 'text-zinc-600 dark:text-zinc-400'
              )}
            >
              <Grid3X3 className="w-3.5 h-3.5" />
              Quick Grid
            </button>
          </div>
        </div>

        {mode === 'paste' ? (
          <div className="space-y-3">
            <div>
              <label className="block text-[11px] text-zinc-500 mb-1">
                Paste one employee per line (`Employee Name, Amount` or copy two columns directly from Excel):
              </label>
              <textarea
                rows={5}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                data-testid="bulk-paste-textarea"
                placeholder={'Era Mae V. Macalong, 3500\nRaul S. Dandasan\t1800'}
                className="w-full p-2.5 font-mono text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              />
            </div>

            {pastePreview.length > 0 && (
              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 max-h-56 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-zinc-50 dark:bg-zinc-950 border-b border-zinc-200 dark:border-zinc-800 text-[11px] uppercase text-zinc-500">
                      <th className="py-1.5 px-2.5">Input Name</th>
                      <th className="py-1.5 px-2">Matched Employee</th>
                      <th className="py-1.5 px-2 text-right">Old → New</th>
                      <th className="py-1.5 px-2.5 text-right">New Net Pay</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
                    {pastePreview.map((item, idx) => (
                      <tr key={idx}>
                        <td className="py-1.5 px-2.5 text-zinc-600 dark:text-zinc-400">{item.rawName}</td>
                        <td className="py-1.5 px-2">
                          {item.entry ? (
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="w-3 h-3" />
                              {item.entry.employeeName}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                              <AlertCircle className="w-3 h-3" />
                              No match
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                          {item.entry
                            ? `${formatCurrency(item.oldAmount, currency)} → ${formatCurrency(item.amount, currency)}`
                            : formatCurrency(item.amount, currency)}
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums font-semibold">
                          {item.entry ? formatCurrency(item.newNet, currency) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <select
                value={gridOffice}
                onChange={(e) => setGridOffice(e.target.value)}
                className="px-2.5 py-1 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
              >
                <option value="ALL">All Offices ({entries.length})</option>
                {offices.map((o) => (
                  <option key={o} value={o}>{o}</option>
                ))}
              </select>
              <Badge variant={changedGridEntries.length > 0 ? 'emerald' : 'zinc'} size="sm">
                {changedGridEntries.length} modified
              </Badge>
            </div>

            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 max-h-64 overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-zinc-50 dark:bg-zinc-950 border-b border-zinc-200 dark:border-zinc-800 text-[11px] uppercase text-zinc-500">
                    <th className="py-1.5 px-2.5">Employee</th>
                    <th className="py-1.5 px-2">Office</th>
                    <th className="py-1.5 px-2 text-right">Amount ({currency})</th>
                    <th className="py-1.5 px-2.5 text-right">Preview Net</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
                  {gridRows.map((row) => {
                    const currentVal = getEntryDeductionFieldValue(row, targetField);
                    const inputVal = row.id in gridValues ? gridValues[row.id] : String(currentVal || '');
                    const parsed = parseFloat(inputVal);
                    const previewEntry =
                      row.id in gridValues
                        ? applyEntryDeductionFieldValue(
                            row,
                            targetField,
                            Number.isFinite(parsed) && parsed >= 0 ? parsed : 0
                          )
                        : row;
                    return (
                      <tr key={row.id}>
                        <td className="py-1.5 px-2.5 font-medium text-zinc-900 dark:text-zinc-100">
                          {row.employeeName}
                        </td>
                        <td className="py-1.5 px-2 text-zinc-500">{row.office}</td>
                        <td className="py-1 px-2 text-right">
                          <input
                            type="number"
                            step="any"
                            value={inputVal}
                            onChange={(e) =>
                              setGridValues((prev) => ({ ...prev, [row.id]: e.target.value }))
                            }
                            data-testid={`bulk-grid-input-${row.id}`}
                            className="w-24 px-2 py-1 text-right font-mono rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                          />
                        </td>
                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums font-semibold">
                          {formatCurrency(previewEntry.netReceived, currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
          <span className="text-[11px] text-zinc-500">
            {pendingCount} employee row{pendingCount === 1 ? '' : 's'} ready to update
          </span>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={pendingCount === 0}
              isLoading={isApplying}
              onClick={handleApply}
              data-testid="apply-bulk-deductions-btn"
            >
              Apply {pendingCount} Update{pendingCount === 1 ? '' : 's'}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
