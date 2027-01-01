import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { Wallet, PieChart } from 'lucide-react';
import { Tabs } from '../components/common/Tabs';
import { FundsPage } from './FundsPage';
import { DividendsPage } from './DividendsPage';
import { useData } from '../context/DataContext';

/**
 * Shares hub: member contributions (shares/savings ledger) and year-end dividends in one place.
 */
export const SharesPage: React.FC = () => {
  const { settings } = useData();
  const isCoop = settings?.groupType === 'coop';
  const [params, setParams] = useSearchParams();
  const activeTab = params.get('tab') === 'dividends' ? 'dividends' : 'contributions';

  const tabs = [
    { id: 'contributions', label: isCoop ? 'Capital & Savings' : 'Contributions', icon: Wallet },
    { id: 'dividends', label: isCoop ? 'Surplus & Patronage' : 'Year-End Dividends', icon: PieChart },
  ];

  return (
    <div className="space-y-5" data-testid="shares-page">
      <Tabs
        tabs={tabs}
        activeId={activeTab}
        onChange={(id) => setParams(id === 'contributions' ? {} : { tab: id })}
        ariaLabel="Shares sections"
      />
      <div role="tabpanel" aria-labelledby={`tab-${activeTab}`}>
        {activeTab === 'dividends' ? <DividendsPage /> : <FundsPage />}
      </div>
    </div>
  );
};
