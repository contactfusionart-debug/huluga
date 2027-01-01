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
  ChevronRight,
  FileDown,
  FileSpreadsheet,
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
  coopOnly?: boolean;
  coopSection?: 'payroll' | 'coop' | 'workspace';
}

const NAV_ITEMS: NavItemConfig[] = [
  { name: 'General Payroll', to: '/payroll', icon: FileSpreadsheet, treasurerOnly: true, coopOnly: true, coopSection: 'payroll' },
  { name: 'Home', to: '/', icon: LayoutDashboard, coopSection: 'coop' },
  { name: 'Shares', to: '/shares', icon: Wallet, isShareRequestBadge: true, treasurerOnly: true, coopSection: 'coop' },
  { name: 'Committed Shares', to: '/committed-shares', icon: CalendarClock, isCommittedBadge: true, treasurerOnly: true },
  { name: 'Loans', to: '/loans', icon: HandCoins, isPendingBadge: true, treasurerOnly: true, coopSection: 'coop' },
  { name: 'Due Calendar', to: '/calendar', icon: CalendarDays, treasurerOnly: true, coopSection: 'payroll' },
  { name: 'Co-Maker', to: '/co-maker', icon: ShieldCheck, isCoMakerBadge: true, coopSection: 'coop' },
  { name: 'Members', to: '/members', icon: Users, treasurerOnly: true, coopSection: 'coop' },
  { name: 'Analytics', to: '/analytics', icon: BarChart3, treasurerOnly: true, coopSection: 'coop' },
  { name: 'My Groups', to: '/my-groups', icon: Users, treasurerOnly: true, coopSection: 'workspace' },
  { name: 'Downloads', to: '/downloads', icon: FileDown, coopSection: 'workspace' },
  { name: 'Switch Group', to: '/select-group', icon: Users, coopSection: 'workspace' },
  { name: 'Settings', to: '/settings', icon: Settings, treasurerNotice: true, treasurerOnly: true, coopSection: 'workspace' },
];

export const Sidebar: React.FC<SidebarProps> = ({ onClose, className }) => {
  const location = useLocation();
  const auth = useContext(AuthContext);
  const data = useContext(DataContext);

  const isSuperAdmin = auth?.isSuperAdmin ?? false;
  const isMember = auth?.currentUser?.role === 'member' && !isSuperAdmin;
  const isCoopGroup = data?.settings?.groupType === 'coop';
  const isLockedSingleGroup =
    Boolean(data?.groupRestriction?.isRestricted) &&
    (data?.groupRestriction?.allowedGroupIds?.length ?? 0) <= 1;
  const COOP_NAV_LABELS: Record<string, string> = {
    '/': 'Coop Overview',
    '/shares': 'Capital & Savings',
    '/loans': 'Loans & SOA',
    '/calendar': 'Payroll & Maturities',
    '/analytics': 'Reports & Analytics',
    '/settings': 'Coop Settings',
  };

  const visibleNavItems = isSuperAdmin
    ? [{ name: 'Admin', to: '/admin', icon: ShieldCheck } as NavItemConfig]
    : (isMember ? NAV_ITEMS.filter((item) => !item.treasurerOnly) : NAV_ITEMS)
        .filter((item) => !(isLockedSingleGroup && item.to === '/select-group'))
        .filter((item) => !(isCoopGroup && item.to === '/committed-shares'))
        .filter((item) => !(!isCoopGroup && item.coopOnly))
        .map((item) =>
          isCoopGroup && COOP_NAV_LABELS[item.to]
            ? { ...item, name: COOP_NAV_LABELS[item.to] }
            : item
        );

  const groupedCoopSections = useMemo(() => {
    if (!isCoopGroup || isSuperAdmin || isMember) return null;
    const payrollItems = visibleNavItems.filter((i) => i.coopSection === 'payroll');
    const coopItems = visibleNavItems.filter((i) => i.coopSection === 'coop');
    const workspaceItems = visibleNavItems.filter((i) => i.coopSection === 'workspace');
    return [
      { id: 'payroll', title: 'Payroll', items: payrollItems },
      { id: 'coop', title: 'Cooperative (Sub-Feature)', items: coopItems },
      { id: 'workspace', title: 'Workspace', items: workspaceItems },
    ].filter((s) => s.items.length > 0);
  }, [isCoopGroup, isSuperAdmin, isMember, visibleNavItems]);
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
        'flex flex-col w-60 h-full bg-zinc-50/70 dark:bg-zinc-900 border-r border-zinc-200/80 dark:border-zinc-800/90 transition-colors',
        className
      )}
      aria-label="Sidebar navigation"
    >
      {/* Navigation Links */}
      <div className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
        <nav className="space-y-4" aria-label="Main Navigation">
          {(groupedCoopSections ?? [{ id: 'main', title: '', items: visibleNavItems }]).map((section) => (
            <div key={section.id} className="space-y-0.5">
              {section.title && (
                <div
                  className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 select-none"
                  data-testid={`sidebar-section-${section.id}`}
                >
                  {section.title}
                </div>
              )}
              {section.items.map((item) => {
            const active = isActive(item.to);
            const Icon = item.icon;

            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={onClose}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'group relative flex items-center justify-between px-3 py-2 rounded-lg text-[13.5px] font-medium transition-colors select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600',
                  active
                    ? 'bg-zinc-200/75 text-zinc-950 font-semibold dark:bg-zinc-800/85 dark:text-zinc-50'
                    : 'text-zinc-600 hover:text-zinc-950 hover:bg-zinc-200/40 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-zinc-800/45'
                )}
              >
                {active && (
                  <span
                    className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-full bg-emerald-700 dark:bg-emerald-400"
                    aria-hidden="true"
                  />
                )}
                <div className="flex items-center gap-2.5">
                  <Icon
                    className={cn(
                      'w-[15px] h-[15px] transition-colors shrink-0 stroke-[1.7]',
                      active
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-zinc-400 group-hover:text-zinc-700 dark:text-zinc-500 dark:group-hover:text-zinc-300'
                    )}
                    aria-hidden="true"
                  />
                  <span>{item.name}</span>
                </div>

                <div className="flex items-center gap-1.5">
                  {item.isShareRequestBadge && pendingShareRequestsCount > 0 && (
                    <span
                      className={cn(
                        'inline-flex items-center justify-center min-w-[1.2rem] px-1.5 py-0.5 rounded-md text-[11px] tabular-nums font-medium leading-none',
                        active
                          ? 'bg-amber-200/90 text-amber-900 dark:bg-amber-900/60 dark:text-amber-200'
                          : 'bg-amber-100/80 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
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
                        'inline-flex items-center justify-center min-w-[1.2rem] px-1.5 py-0.5 rounded-md text-[11px] tabular-nums font-medium leading-none',
                        active
                          ? 'bg-amber-200/90 text-amber-900 dark:bg-amber-900/60 dark:text-amber-200'
                          : 'bg-amber-100/80 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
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
                        'inline-flex items-center justify-center min-w-[1.2rem] px-1.5 py-0.5 rounded-md text-[11px] tabular-nums font-medium leading-none',
                        active
                          ? 'bg-amber-200/90 text-amber-900 dark:bg-amber-900/60 dark:text-amber-200'
                          : 'bg-amber-100/80 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                      )}
                      title={`${pendingCount} pending loan application${pendingCount > 1 ? 's' : ''}`}
                    >
                      {pendingCount}
                    </span>
                  )}

                  {item.isCoMakerBadge && pendingCoMakerCount > 0 && (
                    <span
                      className={cn(
                        'inline-flex items-center justify-center min-w-[1.2rem] px-1.5 py-0.5 rounded-md text-[11px] tabular-nums font-medium leading-none',
                        active
                          ? 'bg-amber-200/90 text-amber-900 dark:bg-amber-900/60 dark:text-amber-200'
                          : 'bg-amber-100/80 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                      )}
                      title={`${pendingCoMakerCount} pending co-maker request${pendingCoMakerCount > 1 ? 's' : ''}`}
                    >
                      {pendingCoMakerCount}
                    </span>
                  )}
                </div>
              </Link>
            );
          })}
            </div>
          ))}
        </nav>

        {/* Member Standing Card */}
        {creditScore && (
          <button
            type="button"
            onClick={() => setIsCreditScoreModalOpen(true)}
            data-testid="sidebar-credit-score-btn"
            className="w-full text-left px-3 py-2.5 rounded-lg hover:bg-zinc-200/50 dark:hover:bg-zinc-800/60 border border-zinc-200/70 dark:border-zinc-800 transition-colors cursor-pointer group select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-none">
                  Credit standing
                </div>
                <div className="text-sm font-semibold tabular-nums text-zinc-950 dark:text-zinc-50 flex items-baseline gap-1.5 mt-1">
                  <span>{creditScore.score}</span>
                  <span className="text-xs font-normal text-zinc-500 dark:text-zinc-400">
                    {creditScore.tier}
                  </span>
                </div>
              </div>
              <ChevronRight className="w-3.5 h-3.5 text-zinc-400 group-hover:translate-x-0.5 transition-transform shrink-0" />
            </div>
          </button>
        )}
      </div>

      {/* Footer */}
      <div className="px-3 py-3 border-t border-zinc-200/70 dark:border-zinc-800/90 shrink-0 space-y-2">
        <div className="flex items-center justify-between px-2 text-xs">
          <span className="text-zinc-500 dark:text-zinc-400">Loan rate</span>
          <span className="tabular-nums font-medium text-zinc-800 dark:text-zinc-200">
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
            className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs font-medium text-zinc-500 hover:text-rose-700 hover:bg-rose-50/70 dark:text-zinc-400 dark:hover:text-rose-400 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 stroke-[1.7]" aria-hidden="true" />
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
