import React, { useState, useEffect } from 'react';
import { Navbar } from './Navbar';
import { Sidebar } from './Sidebar';
import { MobileBottomNav } from './MobileBottomNav';
import { QuickRecordPaymentModal } from '../loans/QuickRecordPaymentModal';
import { RecordPaymentModal } from '../loans/RecordPaymentModal';
import { EnrollMemberModal } from '../members/EnrollMemberModal';
import type { Loan } from '../../types';
import { cn } from '../../utils/cn';

export interface AppShellProps {
  children: React.ReactNode;
  className?: string;
}

export const AppShell: React.FC<AppShellProps> = ({ children, className }) => {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isQuickPaymentOpen, setIsQuickPaymentOpen] = useState(false);
  const [isQuickEnrollOpen, setIsQuickEnrollOpen] = useState(false);
  const [selectedLoanForPayment, setSelectedLoanForPayment] = useState<Loan | null>(null);

  useEffect(() => {
    if (!isMobileMenuOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMobileMenuOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMobileMenuOpen]);

  useEffect(() => {
    if (!isMobileMenuOpen) return;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [isMobileMenuOpen]);

  return (
    <div
      className={cn(
        'min-h-screen flex flex-col bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 print:min-h-0 print:bg-white',
        className
      )}
    >
      <div className="print:hidden">
        <Navbar
          isMobileMenuOpen={isMobileMenuOpen}
          onMenuToggle={() => setIsMobileMenuOpen((prev) => !prev)}
          onQuickRecordPayment={() => setIsQuickPaymentOpen(true)}
          onQuickEnrollMember={() => setIsQuickEnrollOpen(true)}
        />
      </div>

      <div className="flex-1 flex w-full">
        {/* Desktop Committed Navigation Rail */}
        <div className="hidden lg:block w-60 shrink-0 bg-rail dark:bg-rail-deep min-h-[calc(100vh-3.5rem)] print:hidden">
          <div className="sticky top-14 h-[calc(100vh-3.5rem)] overflow-y-auto">
            <Sidebar />
          </div>
        </div>

        {/* Mobile Navigation Drawer */}
        {isMobileMenuOpen && (
          <div
            className="fixed inset-0 z-50 lg:hidden print:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile Navigation Drawer"
          >
            <div
              className="fixed inset-0 bg-zinc-950/50 transition-opacity duration-200"
              onClick={() => setIsMobileMenuOpen(false)}
              data-testid="mobile-drawer-backdrop"
              aria-hidden="true"
            />

            <div className="relative flex flex-col w-64 max-w-xs h-full bg-rail dark:bg-rail-deep shadow-card z-10">
              <Sidebar onClose={() => setIsMobileMenuOpen(false)} className="w-full" />
            </div>
          </div>
        )}

        {/* Content Container */}
        <main
          id="main-content"
          className="flex-1 min-w-0 p-4 pb-24 sm:p-6 sm:pb-24 lg:p-8 lg:pb-8 overflow-x-hidden print:p-0 print:overflow-visible"
        >
          <div className="max-w-6xl mx-auto w-full print:max-w-none print:m-0">
            {children}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <MobileBottomNav onOpenMenu={() => setIsMobileMenuOpen(true)} />

      {isQuickPaymentOpen && (
        <QuickRecordPaymentModal
          isOpen={isQuickPaymentOpen}
          onClose={() => setIsQuickPaymentOpen(false)}
          onSelectLoan={(loan) => setSelectedLoanForPayment(loan)}
        />
      )}

      {selectedLoanForPayment && (
        <RecordPaymentModal
          isOpen={Boolean(selectedLoanForPayment)}
          onClose={() => setSelectedLoanForPayment(null)}
          loan={selectedLoanForPayment}
        />
      )}

      {isQuickEnrollOpen && (
        <EnrollMemberModal
          isOpen={isQuickEnrollOpen}
          onClose={() => setIsQuickEnrollOpen(false)}
        />
      )}
    </div>
  );
};
