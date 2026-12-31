import React, { useContext, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Wallet,
  CalendarClock,
  CalendarDays,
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
  isCommittedBadge?: boolean;
  isCoMakerBadge?: boolean;
  treasurerNotice?: boolean;
  treasurerOnly?: boolean;
}

const NAV_ITEMS: NavItemConfig[] = [
  { name: 'Home', to: '/', icon: LayoutDashboard },
  { name: 'Shares', to: '/shares', icon: Wallet, isShareRequestBadge: true, treasurerOnly: true },
  { name: 'Committed Shares', to: '/committed-shares', icon: CalendarClock, isCommittedBadge: true, treasurerOnly: true },
  { name: 'Loans', to: '/loans', icon: HandCoins, isPendingBadge: true, treasurerOnly: true },
  { name: 'Due Calendar', to: '/calendar', icon: CalendarDays, treasurerOnly: true },
  { name: 'Co-Maker', to: '/co-maker', icon: ShieldCheck, isCoMakerBadge: true },
  { name: 'Members', to: '/members', icon: Users, treasurerOnly: true },
  { name: 'Analytics', to: '/analytics', icon: BarChart3, treasurerOnly: true },
  { name: 'My Groups', to: '/my-groups', icon: Users, treasurerOnly: true },
  { name: 'Downloads', to: '/downloads', icon: FileDown },
  { name: 'Switch Group', to: '/select-group', icon: Users },
  { name: 'Settings', to: '/settings', icon: Settings, treasurerNotice: true, treasurerOnly: true },
];

export const Sidebar: React.FC<SidebarProps> = ({ onClose, className }) => {
  const location = useLocation();
  const auth = useContext(AuthContext);
  const data = useContext(DataContext);

  const isTreasurer = auth?.isTreasurer ?? false;
  const isSuperAdmin = auth?.isSuperAdmin ?? false;
  const isMember = auth?.currentUser?.role === 'member' && !isSuperAdmin;
  const visibleNavItems = isSuperAdmin
    ? [{ name: 'Admin', to: '/admin', icon: ShieldCheck } as NavItemConfig]
    : (isMember ? NAV_ITEMS.filter((item) => !item.treasurerOnly) : NAV_ITEMS);
  const applications = data?.applications ?? [];
  const shareRequests = data?.shareRequests ?? [];
  const defaultRate = data?.settings?.defaultMonthlyInterestRate ?? 5.0;
  const pendingCount = applications.filter((a) => a.status === 'pending').length;
  const pendingShareRequestsCount = shareRequests.filter((r) => r.status === 'pending').length;
  const pendingCommittedCount = shareRequests.filter(
    (r) => r.status === 'pending' && r.requestType === 'committed'
  ).length;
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
        'flex flex-col w-60 h-full bg-white dark:bg-zinc-900 border-r border-zinc-200/80 dark:border-zinc-800 transition-colors',
        className
      )}
      aria-label="Sidebar navigation"
    >
      {/* Navigation Links */}
      <div className="flex-1 px-3 py-5 space-y-6 overflow-y-auto">
        <nav className="space-y-1" aria-label="Main Navigation">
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
                  'group flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-colors select-none',
                  active
                    ? 'bg-zinc-900 text-white font-semibold dark:bg-zinc-100 dark:text-zinc-950 shadow-2xs'
                    : 'text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-zinc-800/70'
                )}
              >
                <div className="flex items-center gap-3">
                  <Icon
                    className={cn(
                      'w-4 h-4 transition-colors shrink-0',
                      active
                        ? 'text-emerald-400 dark:text-emerald-600'
                        : 'text-zinc-400 group-hover:text-zinc-700 dark:text-zinc-500 dark:group-hover:text-zinc-200'
                    )}
                    aria-hidden="true"
                  />
                  <span>{item.name}</span>
                </div>

                <div className="flex items-center gap-1.5">
                  {item.isShareRequestBadge && pendingShareRequestsCount > 0 && (
                    <span
                      className={cn(
                        'inline-flex items-center justify-center min-w-[1.25rem] px-1.5 py-0.5 rounded-full text-[11px] font-mono tabular-nums font-semibold leading-none',
                        active
                          ? 'bg-amber-400 text-zinc-950'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      )}
                      title={`${pendingShareRequestsCount} pending share payment verification${pendingShareRequestsCount > 1 ? 's' : ''}`}
                      data-testid="sidebar-pending-shares-badge"
                    >
                      {pendingShareRequestsCount}
                    </span>
                  )}

                  {item.isCommittedBadge && pendingCommittedCount > 0 && (
                    <span
                      className={cn(
                        'inline-flex items-center justify-center min-w-[1.25rem] px-1.5 py-0.5 rounded-full text-[11px] font-mono tabular-nums font-semibold leading-none',
                        active
                          ? 'bg-amber-400 text-zinc-950'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      )}
                      title={`${pendingCommittedCount} pending committed share payment${pendingCommittedCount > 1 ? 's' : ''}`}
                      data-testid="sidebar-pending-committed-badge"
                    >
                      {pendingCommittedCount}
                    </span>
                  )}

                  {item.isPendingBadge && pendingCount > 0 && (
                    <span
                      className={cn(
                        'inline-flex items-center justify-center min-w-[1.25rem] px-1.5 py-0.5 rounded-full text-[11px] font-mono tabular-nums font-semibold leading-none',
                        active
                          ? 'bg-amber-400 text-zinc-950'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      )}
                      title={`${pendingCount} pending loan application${pendingCount > 1 ? 's' : ''}`}
                    >
                      {pendingCount}
                    </span>
                  )}

                  {item.isCoMakerBadge && pendingCoMakerCount > 0 && (
                    <span
                      className={cn(
                        'inline-flex items-center justify-center min-w-[1.25rem] px-1.5 py-0.5 rounded-full text-[11px] font-mono tabular-nums font-semibold leading-none',
                        active
                          ? 'bg-amber-400 text-zinc-950'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      )}
                      title={`${pendingCoMakerCount} pending co-maker request${pendingCoMakerCount > 1 ? 's' : ''}`}
                    >
                      {pendingCoMakerCount}
                    </span>
                  )}

                  {item.treasurerNotice && isTreasurer && (
                    <span
                      className={cn(
                        'text-[11px]',
                        active ? 'text-zinc-300 dark:text-zinc-600' : 'text-zinc-400'
                      )}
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

        {/* Member Standing Card */}
        {creditScore && (
          <button
            type="button"
            onClick={() => setIsCreditScoreModalOpen(true)}
            data-testid="sidebar-credit-score-btn"
            className="w-full text-left p-3.5 rounded-xl bg-zinc-50 hover:bg-zinc-100 dark:bg-zinc-850 dark:hover:bg-zinc-800 border border-zinc-200/80 dark:border-zinc-800 transition-colors cursor-pointer group select-none"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Award className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs text-zinc-500 dark:text-zinc-400 leading-none">
                    Credit Score
                  </div>
                  <div className="text-sm font-semibold font-mono tabular-nums text-zinc-950 dark:text-zinc-50 flex items-baseline gap-1 mt-1">
                    <span>{creditScore.score}</span>
                    <span className="text-[11px] font-sans font-medium text-emerald-700 dark:text-emerald-400">
                      {creditScore.tier}
                    </span>
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-zinc-400 group-hover:translate-x-0.5 transition-transform shrink-0" />
            </div>
          </button>
        )}
      </div>

      {/* Footer */}
      <div className="p-3.5 border-t border-zinc-200/80 dark:border-zinc-800 shrink-0 space-y-2.5">
        <div className="flex items-center justify-between px-2 text-xs">
          <span className="text-zinc-500 dark:text-zinc-400">Loan rate</span>
          <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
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
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-zinc-600 hover:text-rose-700 hover:bg-rose-50 dark:text-zinc-400 dark:hover:text-rose-400 dark:hover:bg-rose-950/30 transition-colors border border-zinc-200/80 dark:border-zinc-800 cursor-pointer"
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
