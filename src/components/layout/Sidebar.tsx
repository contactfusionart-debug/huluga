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
import { Badge } from '../common/Badge';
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
  isCoMakerBadge?: boolean;
  treasurerNotice?: boolean;
  treasurerOnly?: boolean;
}

const NAV_ITEMS: NavItemConfig[] = [
  { name: 'Home', to: '/', icon: LayoutDashboard },
  { name: 'Shares', to: '/shares', icon: Wallet, treasurerOnly: true },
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
  const defaultRate = data?.settings?.defaultMonthlyInterestRate ?? 5.0;
  const pendingCount = applications.filter((a) => a.status === 'pending').length;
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
        'flex flex-col w-64 h-full bg-paper dark:bg-zinc-900 border-r border-zinc-200/95 dark:border-zinc-800 transition-colors',
        className
      )}
      aria-label="Sidebar navigation"
    >
      {/* Navigation Links */}
      <div className="flex-1 px-3 py-5 space-y-6 overflow-y-auto">
        <div>
          <div className="px-3 mb-2 text-[10px] font-mono font-semibold uppercase tracking-[0.12em] text-zinc-400 dark:text-zinc-500 select-none">
            Ledger Menu
          </div>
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
                    'relative group flex items-center justify-between px-3 py-2 rounded-md text-sm font-medium transition-colors select-none',
                    active
                      ? 'bg-emerald-50/90 text-emerald-900 font-semibold dark:bg-emerald-950/50 dark:text-emerald-200 before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-r before:bg-emerald-700 dark:before:bg-emerald-400'
                      : 'text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100/80 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-zinc-800/60'
                  )}
                >
                  <div className="flex items-center gap-3">
                    <Icon
                      className={cn(
                        'w-4 h-4 transition-colors shrink-0',
                        active
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-zinc-400 group-hover:text-zinc-800 dark:text-zinc-500 dark:group-hover:text-zinc-200'
                      )}
                      aria-hidden="true"
                    />
                    <span>{item.name}</span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {item.isPendingBadge && pendingCount > 0 && (
                      <Badge
                        variant="amber"
                        size="sm"
                        dot
                        className="font-mono tabular-nums font-semibold"
                        title={`${pendingCount} pending loan application${pendingCount > 1 ? 's' : ''}`}
                      >
                        {pendingCount}
                      </Badge>
                    )}

                    {item.isCoMakerBadge && pendingCoMakerCount > 0 && (
                      <Badge
                        variant="amber"
                        size="sm"
                        dot
                        className="font-mono tabular-nums font-semibold"
                        title={`${pendingCoMakerCount} pending co-maker request${pendingCoMakerCount > 1 ? 's' : ''}`}
                      >
                        {pendingCoMakerCount}
                      </Badge>
                    )}

                    {item.treasurerNotice && isTreasurer && (
                      <span
                        className="text-[10px] text-emerald-700 dark:text-emerald-400 font-mono uppercase tracking-wider"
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
        </div>

        {/* Compact Credit Score Passbook Card */}
        {creditScore && (
          <button
            type="button"
            onClick={() => setIsCreditScoreModalOpen(true)}
            data-testid="sidebar-credit-score-btn"
            className={cn(
              'w-full text-left p-3.5 rounded-lg border transition-all cursor-pointer group select-none',
              creditScore.tierBg,
              creditScore.tierBorder,
              'hover:shadow-xs'
            )}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-1.5 rounded-md bg-paper/90 dark:bg-zinc-800/80 border border-zinc-200/70 dark:border-zinc-700/70">
                  <Award className={cn('w-4 h-4', creditScore.tierColor)} />
                </div>
                <div>
                  <div className="text-[10px] font-mono uppercase tracking-[0.08em] font-semibold text-zinc-500 dark:text-zinc-400 leading-none">
                    Credit Standing
                  </div>
                  <div className="text-lg font-bold font-mono tabular-nums tracking-tight text-zinc-900 dark:text-zinc-100 flex items-baseline gap-1 mt-0.5">
                    <span>{creditScore.score}</span>
                    <span className="text-[10px] font-normal text-zinc-400 font-sans">pts</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <span
                  className={cn(
                    'text-[10px] font-mono font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded border',
                    creditScore.tierBg,
                    creditScore.tierColor,
                    creditScore.tierBorder
                  )}
                >
                  {creditScore.tier}
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-zinc-400 group-hover:translate-x-0.5 transition-transform" />
              </div>
            </div>

            <div className="mt-2.5 text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center justify-between pt-2 border-t border-zinc-200/60 dark:border-zinc-700/50">
              <span>Inspect factors</span>
              <span className="font-medium text-emerald-700 dark:text-emerald-400">Details &rarr;</span>
            </div>
          </button>
        )}

        {/* Cooperative Rate Schedule Card */}
        <div className="rounded-lg border border-zinc-200/90 dark:border-zinc-800 bg-zinc-50/90 dark:bg-zinc-800/40 p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono font-semibold uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400">
              Rate Schedule
            </span>
            <Badge variant="emerald" size="sm" className="font-mono tabular-nums">
              {defaultRate.toFixed(1)}% / mo
            </Badge>
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
            Strict monthly interest calculated per billing period on remaining principal.
          </p>
          {isTreasurer && (
            <div className="flex items-center gap-1.5 pt-1.5 border-t border-zinc-200/70 dark:border-zinc-700/60 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Treasurer Authority</span>
            </div>
          )}
        </div>
      </div>

      {/* Footer / Ledger Status */}
      <div className="p-3 border-t border-zinc-200/80 dark:border-zinc-800 shrink-0 space-y-2">
        <div className="flex items-center justify-between px-2 py-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
          <span className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" aria-hidden="true" />
            <span>Ledger Synced</span>
          </span>
          <span className="font-mono text-[10px] tabular-nums text-zinc-400">HULUGA v1.0</span>
        </div>
        {auth?.isAuthenticated && (
          <button
            type="button"
            onClick={() => {
              auth.logout();
              onClose?.();
            }}
            aria-label="Log out session"
            className="w-full flex items-center justify-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium text-zinc-600 hover:text-rose-700 hover:bg-rose-50 dark:text-zinc-400 dark:hover:text-rose-400 dark:hover:bg-rose-950/30 transition-colors border border-zinc-200 dark:border-zinc-800 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Log out</span>
          </button>
        )}
      </div>

      {/* Credit Score Details Modal */}
      <CreditScoreModal
        isOpen={isCreditScoreModalOpen}
        onClose={() => setIsCreditScoreModalOpen(false)}
        creditScore={creditScore}
        memberName={auth?.currentUser?.fullName}
      />
    </aside>
  );
};
