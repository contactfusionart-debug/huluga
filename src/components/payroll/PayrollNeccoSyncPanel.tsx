import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  CheckSquare,
  Square,
  ArrowRightLeft,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { calculateLoanSummary } from '../../services/interestEngine';
import { updatePayrollEntryRow, updatePayrollRunStatus } from '../../services/payrollService';
import { formatCurrency } from '../../utils/formatters';
import { roundMoney, sumMoney } from '../../utils/money';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { EmptyState } from '../common/EmptyState';
import type { Loan, PayrollEntry, PayrollRun, UserProfile } from '../../types';
import { cn } from '../../utils/cn';

export interface PayrollNeccoSyncPanelProps {
  run: PayrollRun;
  entries: PayrollEntry[];
  currency: string;
  onSynced: () => Promise<void>;
}

type SyncTargetMode = 'loan' | 'subs_capital' | 'savings';

interface RowPlan {
  mode: SyncTargetMode;
  loanId: string;
  principal: string;
  interest: string;
}

function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function findMatchingMember(entry: PayrollEntry, members: UserProfile[]): UserProfile | undefined {
  if (entry.memberId) {
    const exact = members.find((m) => m.id === entry.memberId);
    if (exact) return exact;
  }
  const target = normalizeName(entry.employeeName);
  const direct = members.find((m) => normalizeName(m.fullName) === target);
  if (direct) return direct;
  const tokens = target.split(' ').filter((t) => t.length > 1);
  if (tokens.length < 2) return undefined;
  const last = tokens[tokens.length - 1];
  const first = tokens[0];
  return members.find((m) => {
    const mt = normalizeName(m.fullName);
    return mt.includes(first) && mt.includes(last);
  });
}

export const PayrollNeccoSyncPanel: React.FC<PayrollNeccoSyncPanelProps> = ({
  run,
  entries,
  currency,
  onSynced,
}) => {
  const { currentUser } = useAuth();
  const { members, loans, dataSource, recordPayment, addFundEntry } = useData();
  const { showToast } = useToast();

  const neccoRows = useMemo(() => {
    return entries
      .filter((e) => (e.neccoDeduction || e.deductions?.necco || 0) > 0)
      .map((entry) => {
        const amount = roundMoney(entry.neccoDeduction || entry.deductions?.necco || 0);
        const member = findMatchingMember(entry, members);
        const memberLoans: Loan[] = member
          ? loans.filter(
              (l) =>
                !l.voided &&
                l.status === 'active' &&
                (l.borrowerId === member.id ||
                  normalizeName(l.borrowerName) === normalizeName(member.fullName))
            )
          : [];
        return { entry, amount, member, memberLoans };
      });
  }, [entries, members, loans]);

  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const r of neccoRows) {
      if (!r.entry.neccoPosted && r.member) init[r.entry.id] = true;
    }
    return init;
  });

  const [plans, setPlans] = useState<Record<string, RowPlan>>({});
  const [isSyncing, setIsSyncing] = useState(false);

  const getPlan = (row: (typeof neccoRows)[number]): RowPlan => {
    if (plans[row.entry.id]) return plans[row.entry.id];
    const defaultLoan = row.memberLoans[0];
    if (defaultLoan) {
      const s = calculateLoanSummary(defaultLoan);
      const prin = Math.min(row.amount, s.remainingPrincipal);
      const intr = Math.min(roundMoney(row.amount - prin), s.unpaidInterest);
      return {
        mode: 'loan',
        loanId: defaultLoan.id,
        principal: String(prin),
        interest: String(intr),
      };
    }
    return {
      mode: 'subs_capital',
      loanId: '',
      principal: String(row.amount),
      interest: '0',
    };
  };

  const updatePlan = (entryId: string, base: RowPlan, patch: Partial<RowPlan>) => {
    setPlans((prev) => ({ ...prev, [entryId]: { ...base, ...patch } }));
  };

  const unpostedRows = neccoRows.filter((r) => !r.entry.neccoPosted);
  const selectedRows = unpostedRows.filter((r) => selectedIds[r.entry.id] && r.member);
  const selectedTotal = sumMoney(selectedRows.map((r) => r.amount));

  const handleSyncToNecco = async () => {
    if (selectedRows.length === 0) {
      showToast('Select at least one matched unposted employee to sync to NECCO.', 'warning');
      return;
    }

    setIsSyncing(true);
    const recordedBy = currentUser?.fullName || currentUser?.username || 'Treasurer';
    let postedCount = 0;

    try {
      for (const row of selectedRows) {
        const plan = getPlan(row);
        const member = row.member!;

        if (plan.mode === 'loan' && plan.loanId) {
          const p = Math.max(0, roundMoney(parseFloat(plan.principal) || 0));
          const i = Math.max(0, roundMoney(parseFloat(plan.interest) || 0));
          const total = roundMoney(p + i);
          if (total <= 0) continue;

          await recordPayment({
            loanId: plan.loanId,
            borrowerId: member.id,
            amount: total,
            principalPortion: p,
            interestPortion: i,
            paymentDate: run.payDate,
            referenceNo: run.periodKey,
            notes: `[Payroll Deduction] ${run.periodLabel} (${row.entry.office})`,
            recordedBy,
          });
        } else if (plan.mode === 'savings') {
          await addFundEntry({
            type: 'deposit',
            category: 'coop_savings_deposit',
            amount: row.amount,
            direction: 'inflow',
            memberId: member.id,
            memberName: member.fullName,
            recordedBy,
            description: `Payroll Savings Deposit (${run.periodLabel})`,
            date: run.payDate,
            referenceNo: run.periodKey,
          });
        } else {
          await addFundEntry({
            type: 'contribution',
            category: 'coop_subs_capital',
            amount: row.amount,
            direction: 'inflow',
            memberId: member.id,
            memberName: member.fullName,
            recordedBy,
            description: `Payroll Subscribed Capital (${run.periodLabel})`,
            date: run.payDate,
            referenceNo: run.periodKey,
          });
        }

        await updatePayrollEntryRow(
          { ...row.entry, memberId: member.id, neccoPosted: true },
          dataSource
        );
        postedCount += 1;
      }

      if (postedCount > 0) {
        await updatePayrollRunStatus(
          run.id,
          { neccoSyncedAt: new Date().toISOString(), neccoSyncedBy: recordedBy },
          dataSource
        );
      }

      await onSynced();
      showToast(
        `Synced ${postedCount} NECCO deduction${postedCount === 1 ? '' : 's'} (${formatCurrency(selectedTotal, currency)}) to Cooperative ledger.`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Failed while syncing NECCO deductions.', 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  if (neccoRows.length === 0) {
    return (
      <EmptyState
        icon={<ArrowRightLeft className="w-6 h-6" />}
        title="No NECCO deductions in this payroll run"
        description="Edit any employee row in General Payroll and enter a NECCO deduction amount to sync it directly into Cooperative loans or share capital."
      />
    );
  }

  return (
    <div className="space-y-4" data-testid="payroll-necco-sync-panel">
      <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-emerald-950 dark:text-emerald-100">
            1-Click Payroll → NECCO Cooperative Ledger Sync
          </h3>
          <p className="text-xs text-emerald-800/80 dark:text-emerald-300/80">
            {neccoRows.length} employee{neccoRows.length === 1 ? '' : 's'} with NECCO deductions totaling{' '}
            <strong className="font-mono">{formatCurrency(sumMoney(neccoRows.map((r) => r.amount)), currency)}</strong>.
            {run.neccoSyncedAt && ` Last synced by ${run.neccoSyncedBy || 'Treasurer'}.`}
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          disabled={selectedRows.length === 0 || isSyncing}
          onClick={handleSyncToNecco}
          data-testid="sync-necco-deductions-btn"
          icon={isSyncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRightLeft className="w-3.5 h-3.5" />}
        >
          {isSyncing
            ? 'Posting to NECCO…'
            : `Post ${selectedRows.length} to NECCO (${formatCurrency(selectedTotal, currency)})`}
        </Button>
      </div>

      <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-950/50 text-[11px] font-semibold uppercase text-zinc-500">
                <th className="py-2.5 px-3 w-9">Pick</th>
                <th className="py-2.5 px-3">Employee &amp; Coop Match</th>
                <th className="py-2.5 px-3 text-right">NECCO Deduction</th>
                <th className="py-2.5 px-3">Post As</th>
                <th className="py-2.5 px-3">Allocation (Principal / Interest)</th>
                <th className="py-2.5 px-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
              {neccoRows.map((row) => {
                const plan = getPlan(row);
                const checked = Boolean(selectedIds[row.entry.id]);

                return (
                  <tr
                    key={row.entry.id}
                    className={cn(
                      row.entry.neccoPosted && 'bg-emerald-50/30 dark:bg-emerald-950/10 opacity-75'
                    )}
                  >
                    <td className="py-2.5 px-3">
                      {!row.entry.neccoPosted && row.member ? (
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedIds((prev) => ({
                              ...prev,
                              [row.entry.id]: !prev[row.entry.id],
                            }))
                          }
                          className="cursor-pointer text-zinc-500 hover:text-emerald-600"
                        >
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      ) : (
                        <span className="text-zinc-300">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                        {row.entry.employeeName}
                      </div>
                      <div className="text-[11px] text-zinc-500 flex items-center gap-1.5">
                        <span>{row.entry.office}</span>
                        {row.member ? (
                          <span className="text-emerald-700 dark:text-emerald-400">
                            · Linked: {row.member.fullName}
                          </span>
                        ) : (
                          <span className="text-amber-700 dark:text-amber-400 inline-flex items-center gap-0.5">
                            · <AlertCircle className="w-3 h-3" /> Not matched to Coop member
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-zinc-900 dark:text-zinc-100">
                      {formatCurrency(row.amount, currency)}
                    </td>
                    <td className="py-2.5 px-3">
                      <select
                        disabled={row.entry.neccoPosted || !row.member}
                        value={plan.mode}
                        onChange={(e) =>
                          updatePlan(row.entry.id, plan, { mode: e.target.value as SyncTargetMode })
                        }
                        className="px-2 py-1 text-xs rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                      >
                        {row.memberLoans.length > 0 && <option value="loan">Loan Amortization</option>}
                        <option value="subs_capital">Subscribed Capital (Subs)</option>
                        <option value="savings">Savings Deposit</option>
                      </select>
                    </td>
                    <td className="py-2.5 px-3">
                      {plan.mode === 'loan' && row.memberLoans.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            disabled={row.entry.neccoPosted}
                            value={plan.loanId}
                            onChange={(e) => updatePlan(row.entry.id, plan, { loanId: e.target.value })}
                            className="px-1.5 py-1 text-[11px] rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 max-w-[140px]"
                          >
                            {row.memberLoans.map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.loanType || 'Regular'} #{l.applicationNo || l.id.slice(-4)}
                              </option>
                            ))}
                          </select>
                          <input
                            type="number"
                            step="any"
                            disabled={row.entry.neccoPosted}
                            value={plan.principal}
                            onChange={(e) =>
                              updatePlan(row.entry.id, plan, { principal: e.target.value })
                            }
                            placeholder="Prin"
                            title="Principal Paid"
                            className="w-20 px-1.5 py-1 text-right font-mono text-[11px] rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                          />
                          <input
                            type="number"
                            step="any"
                            disabled={row.entry.neccoPosted}
                            value={plan.interest}
                            onChange={(e) =>
                              updatePlan(row.entry.id, plan, { interest: e.target.value })
                            }
                            placeholder="Int"
                            title="Interest Paid"
                            className="w-20 px-1.5 py-1 text-right font-mono text-[11px] rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"
                          />
                        </div>
                      ) : (
                        <span className="text-[11px] text-zinc-500">
                          Full {formatCurrency(row.amount, currency)} →{' '}
                          {plan.mode === 'savings' ? 'Member Savings' : 'Subs Share Capital'}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {row.entry.neccoPosted ? (
                        <Badge variant="emerald" size="sm">
                          <CheckCircle2 className="w-3 h-3 mr-1 inline" />
                          Posted
                        </Badge>
                      ) : (
                        <Badge variant="amber" size="sm">Pending</Badge>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
