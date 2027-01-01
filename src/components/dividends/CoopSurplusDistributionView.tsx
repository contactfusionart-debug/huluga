import React, { useMemo, useState } from 'react';
import {
  Coins,
  FileSpreadsheet,
  Search,
  Landmark,
  ShieldCheck,
  Percent,
  CheckCircle2,
  RotateCcw,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import {
  calculateCoopSurplusDistribution,
  buildCoopSurplusExcelHtml,
  DEFAULT_COOP_SURPLUS_POLICY,
  type CoopMemberSurplusRow,
} from '../../services/coopSurplusEngine';
import { downloadFile } from '../../utils/exportUtils';
import { formatCurrency, toISODateString } from '../../utils/formatters';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../common/Card';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { EmptyState } from '../common/EmptyState';

export const CoopSurplusDistributionView: React.FC = () => {
  const { currentUser, isTreasurer } = useAuth();
  const { members, fundEntries, loans, settings, addFundEntry } = useData();
  const { showToast } = useToast();

  const currency = settings?.currencySymbol || '₱';
  const orgName = settings?.organizationName || 'Credit Cooperative';

  const collectedLoanInterest = useMemo(
    () =>
      Math.round(
        loans
          .filter((l) => !l.voided)
          .reduce((sum, l) => sum + (l.interestPaid || 0), 0) * 100
      ) / 100,
    [loans]
  );

  const [customNetSurplus, setCustomNetSurplus] = useState<string>('');
  const [reservePct, setReservePct] = useState<number>(DEFAULT_COOP_SURPLUS_POLICY.reserveFundPercent);
  const [cetfPct, setCetfPct] = useState<number>(DEFAULT_COOP_SURPLUS_POLICY.cetfPercent);
  const [optionalPct, setOptionalPct] = useState<number>(DEFAULT_COOP_SURPLUS_POLICY.optionalFundPercent);
  const [iscSharePct, setIscSharePct] = useState<number>(DEFAULT_COOP_SURPLUS_POLICY.iscSharePercent);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [creditingMemberId, setCreditingMemberId] = useState<string | null>(null);
  const [creditedIds, setCreditedIds] = useState<Record<string, boolean>>({});

  const effectiveNetSurplus =
    customNetSurplus.trim() !== '' && Number.isFinite(parseFloat(customNetSurplus))
      ? Math.max(0, parseFloat(customNetSurplus))
      : collectedLoanInterest;

  const summary = useMemo(
    () =>
      calculateCoopSurplusDistribution({
        members,
        fundEntries,
        loans,
        policy: {
          netSurplus: effectiveNetSurplus,
          reserveFundPercent: reservePct,
          cetfPercent: cetfPct,
          optionalFundPercent: optionalPct,
          iscSharePercent: iscSharePct,
        },
      }),
    [members, fundEntries, loans, effectiveNetSurplus, reservePct, cetfPct, optionalPct, iscSharePct]
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return summary.memberRows;
    return summary.memberRows.filter((r) => r.memberName.toLowerCase().includes(q));
  }, [summary.memberRows, searchQuery]);

  const handleExportExcel = () => {
    const html = buildCoopSurplusExcelHtml(summary, orgName);
    const stamp = toISODateString(new Date());
    downloadFile(html, `coop-surplus-patronage-${stamp}.xls`, 'application/vnd.ms-excel');
    showToast('Exported Cooperative Surplus & Patronage worksheet (.xls).', 'success');
  };

  const handleCreditToCbu = async (row: CoopMemberSurplusRow) => {
    if (!isTreasurer || row.totalPayout <= 0) return;
    setCreditingMemberId(row.memberId);
    try {
      const today = toISODateString(new Date());
      await addFundEntry({
        type: 'contribution',
        category: 'coop_cbu',
        amount: row.totalPayout,
        direction: 'inflow',
        memberId: row.memberId,
        memberName: row.memberName,
        recordedBy: currentUser?.fullName || currentUser?.username || 'Treasurer',
        description: `Surplus Distribution Credited to CBU (ISC ${formatCurrency(row.iscAmount, currency)} + Patronage ${formatCurrency(row.patronageRefund, currency)})`,
        date: today,
        referenceNo: `SURPLUS-${today.slice(0, 4)}`,
      });
      setCreditedIds((prev) => ({ ...prev, [row.memberId]: true }));
      showToast(
        `Credited ${formatCurrency(row.totalPayout, currency)} to ${row.memberName}'s CBU.`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Failed to credit payout to CBU.', 'error');
    } finally {
      setCreditingMemberId(null);
    }
  };

  return (
    <div className="space-y-5" data-testid="coop-surplus-distribution-view">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50">
              Net Surplus &amp; Patronage Refund
            </h1>
            <Badge variant="sky" size="sm">CDA RA 9520</Badge>
          </div>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
            Allocate Cooperative Net Surplus to Statutory Reserves, Interest on Share Capital (ISC), and Loan Patronage Refund.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={handleExportExcel}
          data-testid="coop-surplus-export-btn"
          icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
        >
          Export Excel (.xls)
        </Button>
      </div>

      {/* 4 Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card className="border-zinc-200/80 dark:border-zinc-800">
          <CardContent className="p-4 space-y-1">
            <span className="text-xs text-zinc-500 flex items-center gap-1.5">
              <Coins className="w-3.5 h-3.5 text-emerald-600" />
              Net Surplus Base
            </span>
            <p className="text-xl font-bold font-mono tabular-nums text-zinc-950 dark:text-zinc-50" data-testid="coop-surplus-total">
              {formatCurrency(summary.netSurplus, currency)}
            </p>
            <p className="text-[11px] text-zinc-500">
              Loan interest paid: {formatCurrency(summary.collectedLoanInterest, currency)}
            </p>
          </CardContent>
        </Card>

        <Card className="border-zinc-200/80 dark:border-zinc-800">
          <CardContent className="p-4 space-y-1">
            <span className="text-xs text-zinc-500 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
              Statutory Reserves
            </span>
            <p className="text-xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400" data-testid="coop-statutory-reserves">
              {formatCurrency(summary.totalStatutoryReserves, currency)}
            </p>
            <p className="text-[11px] text-zinc-500">
              {reservePct + cetfPct + optionalPct}% total reserves
            </p>
          </CardContent>
        </Card>

        <Card className="border-zinc-200/80 dark:border-zinc-800">
          <CardContent className="p-4 space-y-1">
            <span className="text-xs text-zinc-500 flex items-center gap-1.5">
              <Landmark className="w-3.5 h-3.5 text-emerald-600" />
              Interest on Share Capital (ISC)
            </span>
            <p className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400" data-testid="coop-isc-pool">
              {formatCurrency(summary.iscPool, currency)}
            </p>
            <p className="text-[11px] text-zinc-500">
              {iscSharePct}% of distributable · {formatCurrency(summary.totalShareCapital, currency)} base
            </p>
          </CardContent>
        </Card>

        <Card className="border-zinc-200/80 dark:border-zinc-800">
          <CardContent className="p-4 space-y-1">
            <span className="text-xs text-zinc-500 flex items-center gap-1.5">
              <Percent className="w-3.5 h-3.5 text-sky-600" />
              Patronage Refund Pool
            </span>
            <p className="text-xl font-bold font-mono tabular-nums text-sky-700 dark:text-sky-400" data-testid="coop-patronage-pool">
              {formatCurrency(summary.patronagePool, currency)}
            </p>
            <p className="text-[11px] text-zinc-500">
              {Math.max(0, 100 - iscSharePct)}% of distributable · by borrower interest paid
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Allocation Policy Controls */}
      <Card className="border-zinc-200/80 dark:border-zinc-800">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Statutory Allocation Parameters</CardTitle>
          <CardDescription>
            Adjust audited Net Surplus, CDA reserve percentages, and ISC vs. Patronage split.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <div>
              <label htmlFor="coop-net-surplus-input" className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Audited Net Surplus ({currency})
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="coop-net-surplus-input"
                  type="number"
                  step="any"
                  min="0"
                  placeholder={String(collectedLoanInterest)}
                  value={customNetSurplus}
                  onChange={(e) => setCustomNetSurplus(e.target.value)}
                  data-testid="coop-net-surplus-input"
                  className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
                />
                {customNetSurplus !== '' && (
                  <button
                    type="button"
                    onClick={() => setCustomNetSurplus('')}
                    title="Reset to collected loan interest"
                    className="p-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-500 hover:text-zinc-900 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div>
              <label htmlFor="coop-reserve-pct" className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Reserve Fund (%)
              </label>
              <input
                id="coop-reserve-pct"
                type="number"
                min="0"
                max="50"
                value={reservePct}
                onChange={(e) => setReservePct(Math.max(0, Math.min(50, Number(e.target.value) || 0)))}
                className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
              />
            </div>

            <div>
              <label htmlFor="coop-cetf-pct" className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                CETF / Education (%)
              </label>
              <input
                id="coop-cetf-pct"
                type="number"
                min="0"
                max="30"
                value={cetfPct}
                onChange={(e) => setCetfPct(Math.max(0, Math.min(30, Number(e.target.value) || 0)))}
                className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
              />
            </div>

            <div>
              <label htmlFor="coop-optional-pct" className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                Optional / Community (%)
              </label>
              <input
                id="coop-optional-pct"
                type="number"
                min="0"
                max="30"
                value={optionalPct}
                onChange={(e) => setOptionalPct(Math.max(0, Math.min(30, Number(e.target.value) || 0)))}
                className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
              />
            </div>

            <div>
              <label htmlFor="coop-isc-pct" className="block font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                ISC Share % (Rest = Patronage)
              </label>
              <input
                id="coop-isc-pct"
                type="number"
                min="0"
                max="100"
                value={iscSharePct}
                onChange={(e) => setIscSharePct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                data-testid="coop-isc-pct-input"
                className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Member Distribution Table */}
      <Card className="border-zinc-200/80 dark:border-zinc-800">
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm">Member ISC &amp; Patronage Schedule ({filteredRows.length})</CardTitle>
              <CardDescription>
                Pro-rata share of ISC by paid Share Capital + Patronage Refund by Loan Interest Paid.
              </CardDescription>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Search member..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {filteredRows.length === 0 ? (
            <EmptyState
              icon={<Coins className="w-6 h-6" />}
              title="No cooperative members found"
              description="Enroll members and record share capital or loan payments to compute surplus distribution."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 dark:border-zinc-800 text-[11px] font-semibold text-zinc-500 uppercase tracking-wider">
                    <th className="py-2 pr-3">Member</th>
                    <th className="py-2 px-2 text-right">Share Capital</th>
                    <th className="py-2 px-2 text-right">Interest Paid</th>
                    <th className="py-2 px-2 text-right">ISC</th>
                    <th className="py-2 px-2 text-right">Patronage</th>
                    <th className="py-2 px-2 text-right">Total Payout</th>
                    {isTreasurer && <th className="py-2 pl-2 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/80">
                  {filteredRows.slice(0, 150).map((row) => (
                    <tr key={row.memberId} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30">
                      <td className="py-2.5 pr-3 font-medium text-zinc-900 dark:text-zinc-100">
                        {row.memberName}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                        {formatCurrency(row.shareCapital, currency)}
                        <span className="block text-[10px] text-zinc-400">{row.sharePercent}%</span>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                        {formatCurrency(row.loanInterestPaid, currency)}
                        <span className="block text-[10px] text-zinc-400">{row.patronagePercent}%</span>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatCurrency(row.iscAmount, currency)}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums text-sky-700 dark:text-sky-400">
                        {formatCurrency(row.patronageRefund, currency)}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono tabular-nums font-bold text-zinc-950 dark:text-zinc-50">
                        {formatCurrency(row.totalPayout, currency)}
                      </td>
                      {isTreasurer && (
                        <td className="py-2.5 pl-2 text-right">
                          {creditedIds[row.memberId] ? (
                            <Badge variant="emerald" size="sm">
                              <CheckCircle2 className="w-3 h-3 mr-1 inline" />
                              Credited
                            </Badge>
                          ) : (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={row.totalPayout <= 0 || creditingMemberId === row.memberId}
                              isLoading={creditingMemberId === row.memberId}
                              onClick={() => handleCreditToCbu(row)}
                              data-testid={`credit-cbu-${row.memberId}`}
                            >
                              Credit to CBU
                            </Button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
