import React, { useState } from 'react';
import { Plus, Receipt, PiggyBank } from 'lucide-react';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { PageHeader } from '../components/common/PageHeader';
import { FundSummaryStats } from '../components/funds/FundSummaryStats';
import { CashCountReconciliationCard } from '../components/funds/CashCountReconciliationCard';
import { CoopReconciliationSheet } from '../components/funds/CoopReconciliationSheet';
import { CoopTransactionModal } from '../components/funds/CoopTransactionModal';
import { FundLedgerTable } from '../components/funds/FundLedgerTable';
import { AddFundModal } from '../components/funds/AddFundModal';
import { QuickCapitalModal } from '../components/funds/QuickCapitalModal';
import { PendingShareRequestsPanel } from '../components/funds/PendingShareRequestsPanel';
import { ShareRequestHistory } from '../components/funds/ShareRequestHistory';
import { EditFundEntryModal } from '../components/funds/EditFundEntryModal';
import { VoidFundEntryModal } from '../components/funds/VoidFundEntryModal';
import { RestoreFundEntryModal } from '../components/funds/RestoreFundEntryModal';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import type { CoopEntryCategory } from '../services/coopAccounting';
import type { FundEntry } from '../types';
import { cn } from '../utils/cn';

export interface FundsPageProps {
  className?: string;
}

export const FundsPage: React.FC<FundsPageProps> = ({ className }) => {
  const { currentUser } = useAuth();
  const { settings } = useData();
  const isTreasurer = currentUser?.role === 'treasurer';
  const isCoop = settings?.groupType === 'coop';

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isQuickCapitalOpen, setIsQuickCapitalOpen] = useState(false);
  const [coopTxModal, setCoopTxModal] = useState<{
    open: boolean;
    category: CoopEntryCategory;
    memberId?: string;
  }>({ open: false, category: 'coop_additional_share' });
  const [editingEntry, setEditingEntry] = useState<FundEntry | null>(null);
  const [voidingEntry, setVoidingEntry] = useState<FundEntry | null>(null);
  const [restoringEntry, setRestoringEntry] = useState<FundEntry | null>(null);

  return (
    <div className={cn('space-y-6', className)} data-testid="funds-page">
      {/* Page Header */}
      <PageHeader
        title={isCoop ? 'Capital Share & Savings' : 'Fund Management & Treasury'}
        description={
          isCoop
            ? 'Track member share capital (Initial, Additional, Subs Capital, CBU), savings deposits/withdrawals, and cooperative liquidity.'
            : 'Manage member capital contributions, cash inflows/outflows, and monitor liquid reserves.'
        }
        badge={
          isCoop ? (
            <Badge variant="sky" size="sm">
              Cooperative (Coop)
            </Badge>
          ) : undefined
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {isCoop ? (
              <>
                <Button
                  variant="primary"
                  size="md"
                  onClick={() =>
                    setCoopTxModal({ open: true, category: 'coop_additional_share' })
                  }
                  icon={<Plus className="w-4 h-4" />}
                  data-testid="coop-add-share-btn"
                >
                  Record Share / CBU
                </Button>
                <Button
                  variant="outline"
                  size="md"
                  onClick={() =>
                    setCoopTxModal({ open: true, category: 'coop_savings_deposit' })
                  }
                  icon={<PiggyBank className="w-4 h-4" />}
                  data-testid="coop-add-savings-btn"
                >
                  Savings Deposit / Withdraw
                </Button>
              </>
            ) : (
              <Button
                variant="primary"
                size="md"
                onClick={() => setIsQuickCapitalOpen(true)}
                icon={<Plus className="w-4 h-4" />}
                data-testid="add-capital-button"
              >
                Add Share Capital
              </Button>
            )}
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

      {/* Cooperative Capital Share & Savings Reconciliation Sheet */}
      {isCoop && (
        <CoopReconciliationSheet
          onQuickRecord={
            isTreasurer
              ? (memberId, category) => setCoopTxModal({ open: true, category, memberId })
              : undefined
          }
        />
      )}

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
              {isCoop
                ? 'Full chronological ledger of cooperative share capital, subs capital, CBU, savings deposits/withdrawals, and loans.'
                : 'Historical ledger of capital shares, loans, repayments, and operational expenses.'}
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

      {/* Quick Share Capital Modal (Huluga mode: Cash & Committed Shares) */}
      <QuickCapitalModal
        isOpen={isQuickCapitalOpen}
        onClose={() => setIsQuickCapitalOpen(false)}
      />

      {/* Cooperative Share Capital / CBU / Savings Modal */}
      <CoopTransactionModal
        isOpen={coopTxModal.open}
        onClose={() => setCoopTxModal((prev) => ({ ...prev, open: false }))}
        defaultCategory={coopTxModal.category}
        defaultMemberId={coopTxModal.memberId}
      />

      {/* Treasurer-only ledger corrections */}
      <EditFundEntryModal entry={editingEntry} onClose={() => setEditingEntry(null)} />
      <VoidFundEntryModal entry={voidingEntry} onClose={() => setVoidingEntry(null)} />
      <RestoreFundEntryModal entry={restoringEntry} onClose={() => setRestoringEntry(null)} />
    </div>
  );
};
