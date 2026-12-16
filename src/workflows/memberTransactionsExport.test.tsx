// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '../context/ToastContext';
import { MemberTransactionsPanel } from '../components/dashboard/MemberTransactionsPanel';
import {
  buildTransactionFileName,
  buildTransactionsCsv,
  buildTransactionsJson,
  getTransactionTypeLabel,
  toTransactionExportRows,
} from '../utils/transactionExport';
import {
  buildMemberDataSnapshot,
  buildMemberSnapshotFileName,
} from '../utils/memberDataExport';
import type { FundEntry, Loan, ShareRequest, UserProfile } from '../types';

const ENTRIES: FundEntry[] = [
  {
    id: 'fe-1',
    type: 'contribution',
    amount: 5000,
    sharesCount: 1,
    direction: 'inflow',
    memberId: 'user-2',
    memberName: 'Juan Dela Cruz',
    recordedBy: 'Maria Santos',
    description: 'Share capital contribution',
    date: '2026-01-10',
    referenceNo: 'SH-001',
  },
  {
    id: 'fe-2',
    type: 'loan_disbursement',
    amount: 20000,
    direction: 'outflow',
    memberId: 'user-2',
    memberName: 'Juan Dela Cruz',
    recordedBy: 'Maria Santos',
    description: 'Loan disbursement',
    date: '2026-02-01',
  },
  {
    id: 'fe-3',
    type: 'loan_repayment',
    amount: 2200,
    direction: 'inflow',
    memberId: 'user-2',
    memberName: 'Juan Dela Cruz',
    recordedBy: 'Maria Santos',
    description: 'Loan repayment',
    date: '2026-03-01',
  },
];

describe('member transaction export utilities', () => {
  it('labels unknown and known entry types for humans', () => {
    expect(getTransactionTypeLabel('loan_repayment')).toBe('Loan repayment');
    expect(getTransactionTypeLabel('mystery_type')).toBe('mystery type');
  });

  it('exports CSV rows oldest-first with numeric amounts and sanitized cells', () => {
    const csv = buildTransactionsCsv([...ENTRIES].reverse());
    const lines = csv.split('\r\n');
    expect(lines[0]).toContain('"Date"');
    expect(lines[0]).toContain('"Type"');
    expect(lines[1]).toContain('"Share capital contribution"');
    expect(lines[3]).toContain('"Loan repayment"');
    expect(csv.indexOf('Share capital contribution')).toBeLessThan(csv.indexOf('Loan repayment'));
  });

  it('builds a JSON export with member-perspective totals', () => {
    const parsed = JSON.parse(buildTransactionsJson(ENTRIES, { memberName: 'Juan Dela Cruz' }));
    expect(parsed.exportType).toBe('huluga-transactions');
    expect(parsed.transactionCount).toBe(3);
    // Member received the ₱20,000 loan; paid ₱5,000 capital + ₱2,200 repayment.
    expect(parsed.totals.inflow).toBe(20000);
    expect(parsed.totals.outflow).toBe(7200);
    expect(parsed.totals.net).toBe(12800);
    expect(parsed.memberName).toBe('Juan Dela Cruz');
    expect(parsed.transactions[0]['Fund Flow']).toBe('Inflow');
    expect(parsed.transactions[0]['Member Flow']).toBe('Outflow');
  });

  it('keeps the fund ledger direction alongside the member-facing flow', () => {
    const rows = toTransactionExportRows(ENTRIES);
    const disbursement = rows.find((row) => row.Type === 'Loan disbursement');
    expect(disbursement?.['Fund Flow']).toBe('Outflow');
    expect(disbursement?.['Member Flow']).toBe('Inflow');
  });

  it('creates filesystem-safe filenames', () => {
    const date = new Date('2026-12-16T00:00:00Z');
    expect(buildTransactionFileName('Juan Dela Cruz', 'csv', date)).toBe(
      'huluga-juan-dela-cruz-transactions-2026-12-16.csv'
    );
    expect(buildMemberSnapshotFileName('  ', date)).toBe('huluga-member-data-2026-12-16.json');
  });
});

describe('member data snapshot', () => {
  const member: UserProfile = {
    id: 'user-2',
    username: 'juan',
    fullName: 'Juan Dela Cruz',
    role: 'member',
    joinedDate: '2025-01-01',
    status: 'active',
    committedShares: 2,
    committedCapital: 4000,
    generatedPassword: 'super-secret-password',
  };

  it('includes the member ledger but never exports credentials', () => {
    const snapshot = buildMemberDataSnapshot({
      member,
      entries: ENTRIES,
      loans: [],
      shareRequests: [],
      summary: {
        paidShareCapital: 5000,
        paidShares: 1,
        ownershipPercent: 5,
        estimatedDividend: 225,
        activePrincipal: 0,
        unpaidInterest: 0,
      },
      generatedAt: new Date('2026-12-16T00:00:00Z'),
    });

    expect(snapshot).toContain('huluga-member-data');
    expect(snapshot).toContain('"transactions"');
    expect(snapshot).toContain('"fullName": "Juan Dela Cruz"');
    expect(snapshot).not.toContain('super-secret-password');
    expect(snapshot).not.toContain('generatedPassword');
  });

  it('maps loan and share request details into the snapshot', () => {
    const loan: Loan = {
      id: 'loan-1',
      borrowerId: 'user-2',
      borrowerName: 'Juan Dela Cruz',
      principalAmount: 20000,
      monthlyInterestRate: 10,
      startDate: '2026-10-15',
      status: 'active',
      principalPaid: 0,
      interestPaid: 2000,
      lastPaymentDate: '2026-11-15',
    };
    const request: ShareRequest = {
      id: 'sr-1',
      memberId: 'user-2',
      memberName: 'Juan Dela Cruz',
      sharesCount: 2,
      perShareValue: 5000,
      amount: 10000,
      status: 'pending',
      requestedDate: '2026-12-16',
      requestType: 'committed',
      advanceInterestRate: 10,
      advanceInterestAmount: 1000,
    };

    const parsed = JSON.parse(
      buildMemberDataSnapshot({
        member,
        entries: [],
        loans: [loan],
        shareRequests: [request],
        summary: {
          paidShareCapital: 5000,
          paidShares: 1,
          ownershipPercent: 5,
          estimatedDividend: 225,
          activePrincipal: 20000,
          unpaidInterest: 2000,
        },
      })
    );

    expect(parsed.loans[0].principalAmount).toBe(20000);
    expect(parsed.loans[0].lastPaymentDate).toBe('2026-11-15');
    expect(parsed.shareRequests[0].requestType).toBe('committed');
    expect(parsed.shareRequests[0].advanceInterestAmount).toBe(1000);
  });
});

describe('MemberTransactionsPanel', () => {
  let blobs: Blob[] = [];

  beforeEach(() => {
    blobs = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((obj) => {
      blobs.push(obj as Blob);
      return 'blob:huluga-test';
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const renderPanel = () =>
    render(
      <MemoryRouter>
        <ToastProvider>
          <MemberTransactionsPanel
            entries={ENTRIES}
            currency="₱"
            memberName="Juan Dela Cruz"
          />
        </ToastProvider>
      </MemoryRouter>
    );

  it('shows period totals and every ledger row', () => {
    renderPanel();
    expect(screen.getByTestId('member-transactions-section')).toBeDefined();
    expect(screen.getByText('Financial Transactions')).toBeDefined();
    expect(screen.getByTestId('member-transaction-totals').textContent).toContain('₱20,000.00');
    expect(screen.getByTestId('member-transaction-totals').textContent).toContain('₱7,200.00');
    expect(screen.getAllByTestId(/^member-transaction-fe-/)).toHaveLength(3);

    // Member-facing signs: loan proceeds arrive (+), capital/repayments leave (-).
    expect(screen.getByTestId('member-transaction-fe-2').textContent).toContain('+₱20,000.00');
    expect(screen.getByTestId('member-transaction-fe-1').textContent).toContain('-₱5,000.00');
    expect(screen.getByTestId('member-transaction-fe-3').textContent).toContain('-₱2,200.00');
  });

  it('filters to repayments and exports only the visible rows as CSV', async () => {
    renderPanel();
    fireEvent.click(screen.getByTestId('member-tx-filter-repayments'));

    await waitFor(() => {
      expect(screen.getByTestId('member-transaction-totals').textContent).toContain('₱2,200.00');
    });
    expect(screen.getByTestId('member-transaction-totals').textContent).toContain('₱0.00');

    fireEvent.click(screen.getByTestId('member-export-transactions-csv'));

    expect(blobs).toHaveLength(1);
    const blob = blobs[0];
    const csv = await blob.text();
    expect(csv).toContain('Loan repayment');
    expect(csv).not.toContain('Share capital contribution');
  });

  it('exports a JSON payload with totals for the active filter', async () => {
    renderPanel();
    fireEvent.click(screen.getByTestId('member-tx-filter-contributions'));
    fireEvent.click(screen.getByTestId('member-export-transactions-json'));

    expect(blobs).toHaveLength(1);
    const blob = blobs[0];
    const parsed = JSON.parse(await blob.text());
    expect(parsed.transactionCount).toBe(1);
    expect(parsed.totals.outflow).toBe(5000);
    expect(parsed.totals.inflow).toBe(0);
    expect(parsed.transactions[0].Type).toBe('Share contribution');
  });
});

