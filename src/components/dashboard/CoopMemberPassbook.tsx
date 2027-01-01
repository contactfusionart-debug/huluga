import React, { useMemo, useState } from 'react';
import {
  Landmark,
  PiggyBank,
  HandCoins,
  Eye,
  EyeOff,
  FileText,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { buildCoopReconciliation } from '../../services/coopAccounting';
import { calculateLoanSummary } from '../../services/interestEngine';
import { formatCurrency, formatDate, toISODateString } from '../../utils/formatters';
import { addMoney } from '../../utils/money';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../common/Card';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { EmptyState } from '../common/EmptyState';
import { AnnouncementsBoard } from '../common/AnnouncementsBoard';
import { MemberStatementModal } from '../members/MemberStatementModal';
import { LoanLedgerView } from '../loans/LoanLedgerView';
import type { Loan } from '../../types';

function matchesUser(
  userId: string | undefined,
  fullName: string | undefined,
  entryId?: string,
  entryName?: string
): boolean {
  if (userId && entryId === userId) return true;
  if (
    fullName &&
    entryName &&
    entryName.trim().toLowerCase() === fullName.trim().toLowerCase()
  ) {
    return true;
  }
  return false;
}

export const CoopMemberPassbook: React.FC = () => {
  const { currentUser } = useAuth();
  const { members, fundEntries, loans, settings } = useData();

  const [hideBalances, setHideBalances] = useState(false);
  const [isStatementOpen, setIsStatementOpen] = useState(false);
  const [selectedLoan, setSelectedLoan] = useState<Loan | null>(null);

  const currency = settings.currencySymbol || '₱';
  const todayKey = toISODateString(new Date());

  const memberProfile = useMemo(() => {
    if (!currentUser) return undefined;
    return members.find((m) => m.id === currentUser.id) || currentUser;
  }, [members, currentUser]);

  const passbook = useMemo(() => {
    if (!memberProfile) return null;
    const rec = buildCoopReconciliation([memberProfile], fundEntries);
    return rec.rows[0] || null;
  }, [memberProfile, fundEntries]);

  const memberLoans = useMemo(() => {
    if (!memberProfile) return [];
    return loans
      .filter((l) => !l.voided && matchesUser(memberProfile.id, memberProfile.fullName, l.borrowerId, l.borrowerName))
      .map((loan) => ({
        loan,
        summary: calculateLoanSummary(loan),
      }))
      .sort((a, b) => {
        if (a.loan.status === 'active' && b.loan.status !== 'active') return -1;
        if (a.loan.status !== 'active' && b.loan.status === 'active') return 1;
        return (a.loan.dueDate || '9999-12-31').localeCompare(b.loan.dueDate || '9999-12-31');
      });
  }, [loans, memberProfile]);

  const activeLoans = useMemo(
    () => memberLoans.filter(({ loan, summary }) => loan.status === 'active' && !summary.isFullyPaid),
    [memberLoans]
  );

  const totalLoanDue = useMemo(
    () => activeLoans.reduce((sum, { summary }) => addMoney(sum, summary.totalPayoffAmount), 0),
    [activeLoans]
  );

  const recentTransactions = useMemo(() => {
    if (!memberProfile) return [];
    return fundEntries
      .filter((e) => matchesUser(memberProfile.id, memberProfile.fullName, e.memberId, e.memberName))
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 12);
  }, [fundEntries, memberProfile]);

  const maskMoney = (amount: number) =>
    hideBalances ? `${currency} ••••••` : formatCurrency(amount, currency);

  return (
    <div className="space-y-5 sm:space-y-6" data-testid="coop-member-passbook">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
              Member Passbook
            </h1>
            <Badge variant="sky" size="sm">Cooperative</Badge>
          </div>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
            {memberProfile?.fullName || 'Member'} · {settings.organizationName}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setHideBalances((v) => !v)}
            icon={hideBalances ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          >
            {hideBalances ? 'Show' : 'Hide'}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setIsStatementOpen(true)}
            icon={<FileText className="w-3.5 h-3.5" />}
            data-testid="coop-member-open-soa-btn"
          >
            Statement (SOA)
          </Button>
        </div>
      </div>

      {/* 3 Primary Passbook KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <Card className="border-zinc-200/80 dark:border-zinc-800">
          <CardContent className="p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Total Share Capital
              </span>
              <Landmark className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums text-zinc-950 dark:text-zinc-50">
              {maskMoney(passbook?.totalShare ?? 0)}
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
              Init {maskMoney(passbook?.initialShare ?? 0)} · Add&apos;l {maskMoney(passbook?.additionalShare ?? 0)} · Subs{' '}
              {maskMoney(passbook?.subsCapital ?? 0)} · CBU {maskMoney(passbook?.cbu ?? 0)}
            </p>
          </CardContent>
        </Card>

        <Card className="border-zinc-200/80 dark:border-zinc-800">
          <CardContent className="p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Net Savings Balance
              </span>
              <PiggyBank className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums text-zinc-950 dark:text-zinc-50">
              {maskMoney(passbook?.netSavings ?? 0)}
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
              Total Equity + Savings: {maskMoney(passbook?.totalEquity ?? 0)}
            </p>
          </CardContent>
        </Card>

        <Card className="border-zinc-200/80 dark:border-zinc-800">
          <CardContent className="p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Active Loan Balance
              </span>
              <HandCoins className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums text-zinc-950 dark:text-zinc-50">
              {maskMoney(totalLoanDue)}
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {activeLoans.length} active loan account{activeLoans.length === 1 ? '' : 's'}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Loans Statement of Account */}
      <Card className="border-zinc-200/80 dark:border-zinc-800">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">My Loans Statement of Account</CardTitle>
          <CardDescription>Click any loan to inspect its repayment history.</CardDescription>
        </CardHeader>
        <CardContent>
          {memberLoans.length === 0 ? (
            <EmptyState
              icon={<HandCoins className="w-6 h-6" />}
              title="No cooperative loans on record"
              description="Your active and paid cooperative loans will appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-500 uppercase tracking-wider">
                    <th className="py-2 pr-3">Loan Product</th>
                    <th className="py-2 px-2">Due Date</th>
                    <th className="py-2 px-2 text-right">Due Principal</th>
                    <th className="py-2 px-2 text-right">Due Interest</th>
                    <th className="py-2 px-2 text-right">Total Due</th>
                    <th className="py-2 pl-2 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/80">
                  {memberLoans.map(({ loan, summary }) => {
                    const isPaid = loan.status === 'paid' || summary.isFullyPaid;
                    const isPastDue = !isPaid && Boolean(loan.dueDate && loan.dueDate < todayKey);
                    return (
                      <tr
                        key={loan.id}
                        onClick={() => setSelectedLoan(loan)}
                        className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40 cursor-pointer transition-colors"
                      >
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold capitalize text-zinc-900 dark:text-zinc-100">
                            {loan.loanType || 'Regular Loan'}
                          </div>
                          <div className="text-[11px] text-zinc-500 font-mono">
                            {loan.applicationNo ? `App #${loan.applicationNo}` : formatDate(loan.startDate)}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 font-mono text-zinc-600 dark:text-zinc-400">
                          {loan.dueDate ? (
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="w-3 h-3" />
                              {formatDate(loan.dueDate)}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                          {maskMoney(summary.remainingPrincipal)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                          {maskMoney(summary.unpaidInterest)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-zinc-950 dark:text-zinc-50">
                          {maskMoney(summary.totalPayoffAmount)}
                        </td>
                        <td className="py-2.5 pl-2 text-right">
                          {isPaid ? (
                            <Badge variant="emerald" size="sm">Paid</Badge>
                          ) : isPastDue ? (
                            <Badge variant="rose" size="sm">Past Maturity</Badge>
                          ) : (
                            <Badge variant="sky" size="sm">Active</Badge>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Recent Passbook Transactions */}
      <Card className="border-zinc-200/80 dark:border-zinc-800">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Recent Passbook Activity</CardTitle>
          <CardDescription>Share capital contributions, savings, and loan repayments.</CardDescription>
        </CardHeader>
        <CardContent>
          {recentTransactions.length === 0 ? (
            <EmptyState
              icon={<Landmark className="w-6 h-6" />}
              title="No transactions yet"
              description="Your share capital and savings transactions will appear here."
            />
          ) : (
            <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800/80">
              {recentTransactions.map((tx) => {
                const isInflow = tx.direction === 'inflow';
                return (
                  <div key={tx.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={
                          isInflow
                            ? 'w-7 h-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0'
                            : 'w-7 h-7 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 flex items-center justify-center shrink-0'
                        }
                      >
                        {isInflow ? <ArrowDownLeft className="w-3.5 h-3.5" /> : <ArrowUpRight className="w-3.5 h-3.5" />}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                          {tx.description}
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          {formatDate(tx.date)}
                          {tx.referenceNo ? ` · Ref ${tx.referenceNo}` : ''}
                        </p>
                      </div>
                    </div>
                    <span
                      className={
                        isInflow
                          ? 'text-xs font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 shrink-0'
                          : 'text-xs font-mono tabular-nums font-semibold text-rose-700 dark:text-rose-400 shrink-0'
                      }
                    >
                      {isInflow ? '+' : '−'}
                      {maskMoney(tx.amount)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <AnnouncementsBoard mode="member" />

      {memberProfile && (
        <MemberStatementModal
          member={memberProfile}
          isOpen={isStatementOpen}
          onClose={() => setIsStatementOpen(false)}
        />
      )}

      {selectedLoan && (
        <LoanLedgerView
          loan={selectedLoan}
          isOpen={Boolean(selectedLoan)}
          onClose={() => setSelectedLoan(null)}
        />
      )}
    </div>
  );
};
