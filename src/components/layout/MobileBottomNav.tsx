import React, { useContext } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Wallet,
  HandCoins,
  Users,
  ShieldCheck,
  FileDown,
  Menu,
} from 'lucide-react';
import { AuthContext } from '../../context/AuthContext';
import { DataContext } from '../../context/DataContext';
import { cn } from '../../utils/cn';

export interface MobileBottomNavProps {
  onOpenMenu: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({ onOpenMenu }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const auth = useContext(AuthContext);
  const data = useContext(DataContext);

  const isSuperAdmin = auth?.isSuperAdmin ?? false;
  const isMember = auth?.currentUser?.role === 'member' && !isSuperAdmin;
  const currentUser = auth?.currentUser;
  const applications = data?.applications ?? [];
  const shareRequests = data?.shareRequests ?? [];

  const pendingAppsCount = applications.filter((a) => a.status === 'pending').length;
  const pendingShareRequestsCount = shareRequests.filter((r) => r.status === 'pending').length;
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
    if (path === '/') return location.pathname === '/';
    return location.pathname.startsWith(path);
  };

  const items = isSuperAdmin
    ? [
        { label: 'Admin', to: '/admin', icon: ShieldCheck, badge: 0 },
      ]
    : isMember
      ? [
          { label: 'Home', to: '/', icon: LayoutDashboard, badge: 0 },
          { label: 'Co-Maker', to: '/co-maker', icon: ShieldCheck, badge: pendingCoMakerCount },
          { label: 'Forms', to: '/downloads', icon: FileDown, badge: 0 },
        ]
      : [
          { label: 'Home', to: '/', icon: LayoutDashboard, badge: 0 },
          { label: 'Shares', to: '/shares', icon: Wallet, badge: pendingShareRequestsCount },
          { label: 'Loans', to: '/loans', icon: HandCoins, badge: pendingAppsCount },
          { label: 'Members', to: '/members', icon: Users, badge: 0 },
        ];

  return (
    <nav
      aria-label="Mobile quick navigation"
      data-testid="mobile-bottom-nav"
      className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-zinc-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-sm pb-[env(safe-area-inset-bottom)] print:hidden"
    >
      <div
        className={cn(
          'grid items-stretch max-w-lg mx-auto',
          isSuperAdmin ? 'grid-cols-2' : (isMember ? 'grid-cols-4' : 'grid-cols-5')
        )}
      >
        {items.map((item) => {
          const active = isActive(item.to);
          const Icon = item.icon;
          return (
            <button
              key={item.to}
              type="button"
              onClick={() => navigate(item.to)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'relative flex flex-col items-center justify-center gap-1 min-h-[56px] px-1 text-[11px] font-medium transition-colors select-none cursor-pointer',
                active
                  ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                  : 'text-zinc-500 dark:text-zinc-400 active:text-zinc-900 dark:active:text-zinc-100'
              )}
            >
              <span className="relative">
                <Icon className="w-5 h-5" aria-hidden="true" />
                {item.badge > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white text-[10px] font-mono font-semibold flex items-center justify-center leading-none">
                    {item.badge}
                  </span>
                )}
              </span>
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={onOpenMenu}
          aria-label="More navigation options"
          className="flex flex-col items-center justify-center gap-1 min-h-[56px] px-1 text-[11px] font-medium text-zinc-500 dark:text-zinc-400 active:text-zinc-900 dark:active:text-zinc-100 transition-colors select-none cursor-pointer"
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
          <span>More</span>
        </button>
      </div>
    </nav>
  );
};
