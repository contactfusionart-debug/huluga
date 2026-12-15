import React, { useContext, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Wallet,
  HandCoins,
  Users,
  BarChart3,
  Settings,
  ShieldCheck,
  LogOut,
  Award,
  ChevronRight,
  FileDown,
} from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import { DataContext } from '../../context/DataContext';
import { CreditScoreModal } from '../common/CreditScoreModal';
import { calculateCreditScore } from '../../utils/creditScore';
import { cn } from '../../utils/cn';

export interface SidebarProps {
  onClose?: () => void;
  className?: string;
}

interface NavItemConfig {
  name: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  isPendingBadge?: boolean;
  isShareRequestBadge?: boolean;
  isCoMakerBadge?: boolean;
  treasurerNotice?: boolean;
  treasurerOnly?: boolean;
}

const NAV_ITEMS: NavItemConfig[] = [
  { name: 'Home', to: '/', icon: LayoutDashboard },
  { name: 'Shares', to: '/shares', icon: Wallet, isShareRequestBadge: true, treasurerOnly: true },
  { name: 'Loans', to: '/loans', icon: HandCoins, isPendingBadge: true, treasurerOnly: true },
  { name: 'Co-Maker', to: '/co-maker', icon: ShieldCheck, isCoMakerBadge: true },
  { name: 'Members', to: '/members', icon: Users, treasurerOnly: true },
  { name: 'Analytics', to: '/analytics', icon: BarChart3, treasurerOnly: true },
  { name: 'Downloads', to: '/downloads', icon: FileDown },
  { name: 'Settings', to: '/settings', icon: Settings, treasurerNotice: true, treasurerOnly: true },
];

export const Sidebar: React.FC<SidebarProps> = ({ onClose, className }) => {
  const location = useLocation();
  const auth = useContext(AuthContext);
  const data = useContext(DataContext);

  const isTreasurer = auth?.isTreasurer ?? false;
  const isMember = auth?.currentUser?.role === 'member';
  const visibleNavItems = isMember
    ? NAV_ITEMS.filter((item) => !item.treasurerOnly)
    : NAV_ITEMS;
  const applications = data?.applications ?? [];
  const shareRequests = data?.shareRequests ?? [];
  const defaultRate = data?.settings?.defaultMonthlyInterestRate ?? 5.0;
  const pendingCount = applications.filter((a) => a.status === 'pending').length;
  const pendingShareRequestsCount = shareRequests.filter((r) => r.status === 'pending').length;
  const currentUser = auth?.currentUser;
  const pendingCoMakerCount = currentUser
    ? applications.filter(
        (a) =>
          a.status === 'pending' &&
          a.coMakerRequired &&
          a.coMakerStatus === 'pending' &&
          (a.coMakerId === currentUser.id ||
            (currentUser.fullName &&
              a.coMakerName?.trim().toLowerCase() === currentUser.fullName.trim().toLowerCase()))
      ).length
    : 0;

  const isActive = (path: string) => {
    if (path === '/') {
      return location.pathname === '/';
    }
    return location.pathname.startsWith(path);
  };

  const [isCreditScoreModalOpen, setIsCreditScoreModalOpen] = useState(false);
  const creditScore = useMemo(() => {
    if (!auth?.currentUser) return null;
    return calculateCreditScore(
      auth.currentUser,
      data?.loans ?? [],
      data?.fundEntries ?? [],
      []
    );
  }, [auth?.currentUser, data?.loans, data?.fundEntries]);

  return (
    <aside
      className={cn(
        'flex flex-col w-60 h-full bg-rail dark:bg-rail-deep text-white/90 border-r border-rail-border transition-colors',
        className
      )}
      aria-label="Sidebar navigation"
    >
      {/* Navigation Links */}
      <div className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
        <nav className="space-y-0.5" aria-label="Main Navigation">
          {visibleNavItems.map((item) => {
            const active = isActive(item.to);
            const Icon = item.icon;

            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={onClose}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'group flex items-center justify-between px-3 py-2 rounded-md text-sm font-medium transition-colors select-none',
                  active
                    ? 'bg-rail-active text-white font-semibold'
                    : 'text-rail-muted hover:text-white hover:bg-rail-hover'
                )}
              >
                <div className="flex items-center gap-2.5">
                  <Icon
                    className={cn(
                      'w-4 h-4 transition-colors shrink-0',
                      active ? 'text-emerald-300' : 'text-rail-muted group-hover:text-white/90'
                    )}
                    aria-hidden="true"
                  />
                  <span>{item.name}</span>
                </div>

                <div className="flex items-center gap-1.5">
                  {item.isShareRequestBadge && pendingShareRequestsCount > 0 && (
                    <span
                      className="inline-flex items-center justify-center min-w-[1.25rem] px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200 border border-amber-300/30 text-[11px] font-mono tabular-nums font-semibold leading-none"
                      title={`${pendingShareRequestsCount} pending share payment verification${pendingShareRequestsCount > 1 ? 's' : ''}`}
                      data-testid="sidebar-pending-shares-badge"
                    >
                      {pendingShareRequestsCount}
                    </span>
                  )}

                  {item.isPendingBadge && pendingCount > 0 && (
                    <span
                      className="inline-flex items-center justify-center min-w-[1.25rem] px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200 border border-amber-300/30 text-[11px] font-mono tabular-nums font-semibold leading-none"
                      title={`${pendingCount} pending loan application${pendingCount > 1 ? 's' : ''}`}
                    >
                      {pendingCount}
                    </span>
                  )}

                  {item.isCoMakerBadge && pendingCoMakerCount > 0 && (
                    <span
                      className="inline-flex items-center justify-center min-w-[1.25rem] px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200 border border-amber-300/30 text-[11px] font-mono tabular-nums font-semibold leading-none"
                      title={`${pendingCoMakerCount} pending co-maker request${pendingCoMakerCount > 1 ? 's' : ''}`}
                    >
                      {pendingCoMakerCount}
                    </span>
                  )}

                  {item.treasurerNotice && isTreasurer && (
                    <span
                      className="text-[11px] text-emerald-300/80"
                      title="Treasurer Controls"
                    >
                      Admin
                    </span>
                  )}
                </div>
              </Link>
            );
          })}
        </nav>

        {/* Credit Standing Button */}
        {creditScore && (
          <button
            type="button"
            onClick={() => setIsCreditScoreModalOpen(true)}
            data-testid="sidebar-credit-score-btn"
            className="w-full text-left p-3 rounded-md bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 transition-colors cursor-pointer group select-none"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Award className="w-4 h-4 text-emerald-300 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-xs text-rail-muted leading-none">
                    Credit Score
                  </div>
                  <div className="text-base font-semibold font-mono tabular-nums text-white flex items-baseline gap-1 mt-1">
                    <span>{creditScore.score}</span>
                    <span className="text-[11px] font-sans font-normal text-rail-muted">
                      · {creditScore.tier}
                    </span>
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-rail-muted group-hover:text-white transition-colors shrink-0" />
            </div>
          </button>
        )}
      </div>

      {/* Compact Cooperative Rate & Session Footer */}
      <div className="p-3 border-t border-rail-border shrink-0 space-y-2.5">
        <div className="flex items-center justify-between px-2 text-xs">
          <span className="text-rail-muted">Interest rate</span>
          <span className="font-mono tabular-nums font-medium text-emerald-200">
            {defaultRate.toFixed(1)}% / mo
          </span>
        </div>

        {auth?.isAuthenticated && (
          <button
            type="button"
            onClick={() => {
              auth.logout();
              onClose?.();
            }}
            aria-label="Log out session"
            className="w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium text-rail-muted hover:text-white hover:bg-rail-hover transition-colors border border-rail-border cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Log out</span>
          </button>
        )}
      </div>

      <CreditScoreModal
        isOpen={isCreditScoreModalOpen}
        onClose={() => setIsCreditScoreModalOpen(false)}
        creditScore={creditScore}
        memberName={auth?.currentUser?.fullName}
      />
    </aside>
  );
};
