import React, { useState } from 'react';
import { Plus, Receipt } from 'lucide-react';
import { Button } from '../components/common/Button';
import { PageHeader } from '../components/common/PageHeader';
import { FundSummaryStats } from '../components/funds/FundSummaryStats';
import { CashCountReconciliationCard } from '../components/funds/CashCountReconciliationCard';
import { FundLedgerTable } from '../components/funds/FundLedgerTable';
import { AddFundModal } from '../components/funds/AddFundModal';
import { QuickCapitalModal } from '../components/funds/QuickCapitalModal';
import { PendingShareRequestsPanel } from '../components/funds/PendingShareRequestsPanel';
import { ShareRequestHistory } from '../components/funds/ShareRequestHistory';
import { EditFundEntryModal } from '../components/funds/EditFundEntryModal';
import { VoidFundEntryModal } from '../components/funds/VoidFundEntryModal';
import { RestoreFundEntryModal } from '../components/funds/RestoreFundEntryModal';
import { useAuth } from '../context/AuthContext';
import type { FundEntry } from '../types';
import { cn } from '../utils/cn';

export interface FundsPageProps {
  className?: string;
}

export const FundsPage: React.FC<FundsPageProps> = ({ className }) => {
  const { currentUser } = useAuth();
  const isTreasurer = currentUser?.role === 'treasurer';

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isQuickCapitalOpen, setIsQuickCapitalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<FundEntry | null>(null);
  const [voidingEntry, setVoidingEntry] = useState<FundEntry | null>(null);
  const [restoringEntry, setRestoringEntry] = useState<FundEntry | null>(null);

  return (
    <div className={cn('space-y-6', className)} data-testid="funds-page">
      {/* Page Header */}
      <PageHeader
        title="Fund Management & Treasury"
        description="Manage member capital contributions, cash inflows/outflows, and monitor liquid reserves."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="md"
              onClick={() => setIsQuickCapitalOpen(true)}
              icon={<Plus className="w-4 h-4" />}
              data-testid="add-capital-button"
            >
              Add Share Capital
            </Button>
            <Button
              variant="outline"
              size="md"
              onClick={() => setIsAddModalOpen(true)}
              icon={<Receipt className="w-4 h-4" />}
              data-testid="record-fund-entry-button"
            >
              Record Loan Payment
            </Button>
          </div>
        }
      />

      {/* Pending Member Share Verifications */}
      <PendingShareRequestsPanel />

      {/* Summary Metrics Row */}
      <section aria-labelledby="funds-summary-heading" className="space-y-4">
        <h2 id="funds-summary-heading" className="sr-only">
          Fund Pool Summary
        </h2>
        <FundSummaryStats />
        {isTreasurer && <CashCountReconciliationCard />}
      </section>

      {/* Transaction Ledger Section */}
      <section aria-labelledby="ledger-section-heading" className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2
              id="ledger-section-heading"
              className="text-base font-semibold text-zinc-900 dark:text-zinc-100"
            >
              Transaction Ledger
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Historical ledger of capital shares, loans, repayments, and operational expenses.
            </p>
          </div>
        </div>

        <FundLedgerTable
          onRecordClick={() => setIsAddModalOpen(true)}
          showRecordButton
          onEditEntry={isTreasurer ? setEditingEntry : undefined}
          onVoidEntry={isTreasurer ? setVoidingEntry : undefined}
          onRestoreEntry={isTreasurer ? setRestoringEntry : undefined}
        />
      </section>

      {/* Treasurer-only share request corrections */}
      {isTreasurer && <ShareRequestHistory />}

      {/* Record Fund Modal (Loan Payments) */}
      <AddFundModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
      />

      {/* Quick Share Capital Modal (On-the-Spot Cash & Committed Shares) */}
      <QuickCapitalModal
        isOpen={isQuickCapitalOpen}
        onClose={() => setIsQuickCapitalOpen(false)}
      />

      {/* Treasurer-only ledger corrections */}
      <EditFundEntryModal entry={editingEntry} onClose={() => setEditingEntry(null)} />
      <VoidFundEntryModal entry={voidingEntry} onClose={() => setVoidingEntry(null)} />
      <RestoreFundEntryModal entry={restoringEntry} onClose={() => setRestoringEntry(null)} />
    </div>
  );
};
