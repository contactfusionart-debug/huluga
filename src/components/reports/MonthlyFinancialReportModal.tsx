import React, { useMemo, useState } from 'react';
import { Printer, FileSpreadsheet, ClipboardCopy, Check } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import {
  buildMonthlyFinancialReport,
  buildMonthlyReportExcelHtml,
  formatMonthlyMeetingText,
} from '../../utils/monthlyReport';
import { downloadFile } from '../../utils/exportUtils';
import { formatCurrency, formatDate, formatShares } from '../../utils/formatters';

export interface MonthlyFinancialReportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function getDefaultMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export const MonthlyFinancialReportModal: React.FC<MonthlyFinancialReportModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { fundEntries, loans, members, shareRequests = [], settings } = useData();
  const { showToast } = useToast();

  const [monthKey, setMonthKey] = useState<string>(getDefaultMonthKey);
  const [copied, setCopied] = useState(false);

  const report = useMemo(
    () =>
      buildMonthlyFinancialReport({
        monthKey,
        fundEntries,
        loans,
        members,
        shareRequests,
        settings,
      }),
    [monthKey, fundEntries, loans, members, shareRequests, settings]
  );

  const c = report.currency;

  const handleDownloadExcel = () => {
    const html = buildMonthlyReportExcelHtml(report);
    downloadFile(html, `huluga-monthly-report-${report.monthKey}.xls`, 'application/vnd.ms-excel');
    showToast(`Downloaded Excel report for ${report.monthLabel}.`, 'success');
  };

  const handleCopySummary = async () => {
    const text = formatMonthlyMeetingText(report);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        showToast('Monthly meeting report copied.', 'success');
        window.setTimeout(() => setCopied(false), 2200);
      }
    } catch {
      showToast('Could not copy report automatically.', 'error');
    }
  };

  const handlePrintPdf = () => {
    window.print();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Group Monthly Financial Report"
      description="Printable statement and Excel workbook for monthly cooperative meetings."
      size="xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 w-full print:hidden">
          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="report-month-picker" className="text-zinc-500 dark:text-zinc-400">
              Report month
            </label>
            <input
              id="report-month-picker"
              type="month"
              value={monthKey}
              onChange={(e) => setMonthKey(e.target.value)}
              data-testid="monthly-report-month-input"
              className="px-2.5 py-1.5 text-xs tabular-nums rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleCopySummary}
              data-testid="monthly-report-copy-btn"
              icon={copied ? <Check className="w-3.5 h-3.5" /> : <ClipboardCopy className="w-3.5 h-3.5" />}
            >
              {copied ? 'Copied' : 'Copy text'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleDownloadExcel}
              data-testid="monthly-report-excel-btn"
              icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
            >
              Export Excel (.xls)
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handlePrintPdf}
              data-testid="monthly-report-print-btn"
              icon={<Printer className="w-3.5 h-3.5" />}
            >
              Print / Save PDF
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-5" data-testid="monthly-financial-report-content">
        <div className="pb-3 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="font-serif text-xl font-medium text-zinc-950 dark:text-zinc-50">
              {report.organizationName}
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Monthly Financial Statement for {report.monthLabel}
            </p>
          </div>
          <div className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            {report.memberCount} members, {report.nonMemberCount} non-member borrowers
          </div>
        </div>

        {/* Balance Sheet Strip */}
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-zinc-200 dark:divide-zinc-800 overflow-hidden">
          {report.isCoop ? (
            <>
              <div className="p-3.5">
                <span className="text-xs text-zinc-500 dark:text-zinc-400 block">Share Capital</span>
                <span className="text-base font-semibold tabular-nums text-zinc-950 dark:text-zinc-50 mt-0.5 block">
                  {formatCurrency(report.paidShareCapital, c)}
                </span>
                <span className="text-[11px] text-zinc-500">Paid-up + CBU + Subs</span>
              </div>
              <div className="p-3.5">
                <span className="text-xs text-zinc-500 dark:text-zinc-400 block">Net Member Savings</span>
                <span className="text-base font-semibold tabular-nums text-sky-700 dark:text-sky-400 mt-0.5 block">
                  {formatCurrency(report.coopNetSavings, c)}
                </span>
                <span className="text-[11px] text-zinc-500">Deposits net of withdrawals</span>
              </div>
              <div className="p-3.5">
                <span className="text-xs text-zinc-500 dark:text-zinc-400 block">Total Equity &amp; Savings</span>
                <span className="text-base font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5 block">
                  {formatCurrency(report.coopTotalMemberEquity, c)}
                </span>
                <span className="text-[11px] text-zinc-500">{report.memberCount} members</span>
              </div>
              <div className="p-3.5">
                <span className="text-xs text-zinc-500 dark:text-zinc-400 block">Active Loans Principal</span>
                <span className="text-base font-semibold tabular-nums text-zinc-950 dark:text-zinc-50 mt-0.5 block">
                  {formatCurrency(report.activeLoansPrincipal, c)}
                </span>
                <span className="text-[11px] text-zinc-500">{report.activeLoansCount} active · {report.overdueLoans.length} past maturity</span>
              </div>
            </>
          ) : (
            <>
              <div className="p-3.5">
                <span className="text-xs text-zinc-500 dark:text-zinc-400 block">Net Cash On Hand</span>
                <span className="text-base font-semibold tabular-nums text-zinc-950 dark:text-zinc-50 mt-0.5 block">
                  {formatCurrency(report.cashOnHand, c)}
                </span>
              </div>
              <div className="p-3.5">
                <span className="text-xs text-zinc-500 dark:text-zinc-400 block">Paid-Up Shares</span>
                <span className="text-base font-semibold tabular-nums text-zinc-950 dark:text-zinc-50 mt-0.5 block">
                  {formatCurrency(report.paidShareCapital, c)}
                </span>
                <span className="text-[11px] text-zinc-500">{formatShares(report.paidShares)}</span>
              </div>
              <div className="p-3.5">
                <span className="text-xs text-zinc-500 dark:text-zinc-400 block">Active Loans</span>
                <span className="text-base font-semibold tabular-nums text-zinc-950 dark:text-zinc-50 mt-0.5 block">
                  {formatCurrency(report.activeLoansPrincipal, c)}
                </span>
                <span className="text-[11px] text-zinc-500">{report.activeLoansCount} active</span>
              </div>
              <div className="p-3.5">
                <span className="text-xs text-zinc-500 dark:text-zinc-400 block">Committed (Unpaid)</span>
                <span className="text-base font-semibold tabular-nums text-amber-700 dark:text-amber-400 mt-0.5 block">
                  {formatCurrency(report.committedCapital, c)}
                </span>
                <span className="text-[11px] text-zinc-500">{formatShares(report.committedShares)}</span>
              </div>
            </>
          )}
        </div>

        {/* Two-column Activity & Dividend Projection */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-2">
            <h4 className="font-semibold text-zinc-950 dark:text-zinc-50">
              {report.monthLabel} Cash Flow ({report.monthEntryCount} entries)
            </h4>
            <div className="flex justify-between">
              <span className="text-zinc-500 dark:text-zinc-400">Paid share contributions</span>
              <span className="tabular-nums font-medium text-emerald-700 dark:text-emerald-400">
                +{formatCurrency(report.monthContributions, c)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500 dark:text-zinc-400">Share interest collected</span>
              <span className="tabular-nums font-medium text-emerald-700 dark:text-emerald-400">
                +{formatCurrency(report.monthShareInterest, c)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500 dark:text-zinc-400">Loan repayments collected</span>
              <span className="tabular-nums font-medium text-emerald-700 dark:text-emerald-400">
                +{formatCurrency(report.monthLoanRepayments, c)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500 dark:text-zinc-400">Loan disbursements</span>
              <span className="tabular-nums font-medium text-rose-700 dark:text-rose-400">
                -{formatCurrency(report.monthLoanDisbursements, c)}
              </span>
            </div>
            <div className="flex justify-between pt-2 border-t border-zinc-200/80 dark:border-zinc-800 font-semibold">
              <span className="text-zinc-900 dark:text-zinc-100">Net month cash flow</span>
              <span className="tabular-nums text-zinc-950 dark:text-zinc-50">
                {formatCurrency(report.monthInflows - report.monthOutflows, c)}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-2">
            <h4 className="font-semibold text-zinc-950 dark:text-zinc-50">
              Projected Year-End Dividend Pool
            </h4>
            <div className="flex justify-between">
              <span className="text-zinc-500 dark:text-zinc-400">Gross interest collected</span>
              <span className="tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                {formatCurrency(report.projectedGrossInterest, c)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500 dark:text-zinc-400">Net distributable pool</span>
              <span className="tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                {formatCurrency(report.projectedNetDividendPool, c)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500 dark:text-zinc-400">Estimated dividend / share</span>
              <span className="tabular-nums font-medium text-emerald-700 dark:text-emerald-400">
                {formatCurrency(report.projectedDividendPerShare, c)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500 dark:text-zinc-400">Non-member loans outstanding</span>
              <span className="tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                {formatCurrency(report.nonMemberLoansPrincipal, c)} ({report.nonMemberLoansCount})
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500 dark:text-zinc-400">Accrued unpaid loan interest</span>
              <span className="tabular-nums font-medium text-amber-700 dark:text-amber-400">
                {formatCurrency(report.activeLoansUnpaidInterest, c)}
              </span>
            </div>
          </div>
        </div>

        {/* Unpaid Loan Interest / Past-Maturity Loans Table */}
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
            {report.isCoop
              ? `Past-Maturity Cooperative Loans (${report.overdueLoans.length})`
              : `Active Loans with Accrued Unpaid Interest (${report.overdueLoans.length})`}
          </h4>
          {report.overdueLoans.length === 0 ? (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {report.isCoop
                ? 'All active cooperative loans are currently within their maturity dates.'
                : 'All active loan interest is currently paid up.'}
            </p>
          ) : (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-zinc-50 dark:bg-zinc-850 border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400">
                  <tr>
                    <th className="py-2 px-3 text-left font-medium">Borrower</th>
                    <th className="py-2 px-3 text-left font-medium">Start Date</th>
                    <th className="py-2 px-3 text-right font-medium">Remaining Principal</th>
                    <th className="py-2 px-3 text-right font-medium">Unpaid Interest</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
                  {report.overdueLoans.map((l) => (
                    <tr key={l.loanId}>
                      <td className="py-2 px-3 font-medium text-zinc-900 dark:text-zinc-100">
                        {l.borrowerName}
                        {l.isNonMember ? ' (Non-Member)' : ''}
                      </td>
                      <td className="py-2 px-3 text-zinc-500 tabular-nums">{formatDate(l.startDate)}</td>
                      <td className="py-2 px-3 text-right tabular-nums text-zinc-900 dark:text-zinc-100">
                        {formatCurrency(l.remainingPrincipal, c)}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums font-medium text-amber-700 dark:text-amber-400">
                        {formatCurrency(l.unpaidInterest, c)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};
