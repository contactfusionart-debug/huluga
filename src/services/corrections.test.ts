import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalStorageAdapter } from './localStorageAdapter';
import { SupabaseAdapter } from './supabaseAdapter';
import type { FundEntry } from '../types';

const REASON = 'Recorded by mistake';
const BY = 'Maria Santos';

const cash = (entries: FundEntry[]) =>
  entries
    .filter((e) => !e.voided)
    .reduce((sum, e) => sum + (e.direction === 'inflow' ? e.amount : -e.amount), 0);

describe('corrections in the local data source', () => {
  let adapter: LocalStorageAdapter;

  beforeEach(() => {
    const store = new Map<string, string>();
    adapter = new LocalStorageAdapter({
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    } as Storage);
  });

  const approve = async (requestType: 'paid' | 'committed') => {
    const request = await adapter.createShareRequest({
      memberId: 'user-2',
      memberName: 'Juan Dela Cruz',
      sharesCount: 2,
      perShareValue: 2000,
      requestType,
      interestRate: 10,
      referenceNo: 'OLD-1',
    });
    return adapter.reviewShareRequest(request.id, 'approved', BY);
  };
  const juan = async () => (await adapter.getProfiles()).find((p) => p.id === 'user-2');

  it('returns the books to where they were when a committed request is voided', async () => {
    const cashBefore = cash(await adapter.getFundEntries());
    const before = await juan();
    const request = await approve('committed');
    expect(cash(await adapter.getFundEntries())).toBe(cashBefore + 400);

    const voided = await adapter.voidShareRequest(request.id, { reason: REASON, voidedBy: BY });

    expect(voided).toMatchObject({ voided: true, status: 'approved', voidReason: REASON });
    expect(cash(await adapter.getFundEntries())).toBe(cashBefore);
    const after = await juan();
    expect(after?.committedShares || 0).toBe(before?.committedShares || 0);
    expect(after?.committedCapital || 0).toBe(before?.committedCapital || 0);

    // The row cannot come back without its request, and nothing voids twice.
    await expect(
      adapter.restoreFundEntry(request.fundEntryId!, { reason: 'bring back', restoredBy: BY })
    ).rejects.toThrow(/share request/i);
    await expect(
      adapter.voidShareRequest(request.id, { reason: REASON, voidedBy: BY })
    ).rejects.toThrow(/already voided/i);
  });

  it('refuses to void a committed request whose shares were settled', async () => {
    const request = await approve('committed');
    const shares = (await juan())!.committedShares!;
    await adapter.settleCommittedShares({
      memberId: 'user-2',
      sharesToSettle: shares,
      recordedBy: BY,
    });
    const cashBefore = cash(await adapter.getFundEntries());
    await expect(
      adapter.voidShareRequest(request.id, { reason: REASON, voidedBy: BY })
    ).rejects.toThrow(/settled/i);
    expect(cash(await adapter.getFundEntries())).toBe(cashBefore);
  });

  it('corrects a request reference without touching shares or money', async () => {
    const request = await approve('paid');
    await expect(
      adapter.updateShareRequest(request.id, { referenceNo: 'NEW-1', reason: 'x', editedBy: BY })
    ).rejects.toThrow(/at least/i);
    const edited = await adapter.updateShareRequest(request.id, {
      referenceNo: ' NEW-1 ',
      reason: 'Wrong receipt number',
      editedBy: BY,
    });
    expect(edited).toMatchObject({
      referenceNo: 'NEW-1',
      amount: request.amount,
      sharesCount: request.sharesCount,
      editedBy: BY,
    });
  });

  it('unwinds a paid-off loan payment by payment, then the loan itself', async () => {
    const loan = (await adapter.getLoans()).find((l) => l.id === 'loan-1')!;
    const cashBefore = cash(await adapter.getFundEntries());
    const last = await adapter.recordPayment({
      loanId: loan.id,
      borrowerId: loan.borrowerId,
      recordedBy: 'user-1',
      amount: loan.principalAmount - loan.principalPaid,
      principalPortion: loan.principalAmount - loan.principalPaid,
      interestPortion: 0,
      paymentDate: '2026-11-15',
    });
    expect((await adapter.getLoans()).find((l) => l.id === loan.id)?.status).toBe('paid');

    await expect(
      adapter.voidLoanPayment('payment-1', { reason: REASON, voidedBy: BY })
    ).rejects.toThrow(/newest payment first/i);
    await expect(adapter.voidLoan(loan.id, { reason: REASON, voidedBy: BY })).rejects.toThrow(
      /repayments/i
    );

    await adapter.voidLoanPayment(last.id, { reason: REASON, voidedBy: BY });
    const reopened = (await adapter.getLoans()).find((l) => l.id === loan.id)!;
    expect(reopened).toMatchObject({
      status: 'active',
      principalPaid: loan.principalPaid,
      lastPaymentDate: '2026-10-15',
    });
    expect(cash(await adapter.getFundEntries())).toBe(cashBefore);

    await adapter.voidLoanPayment('payment-1', { reason: REASON, voidedBy: BY });
    await adapter.voidLoan(loan.id, { reason: REASON, voidedBy: BY });
    expect((await adapter.getLoans()).find((l) => l.id === loan.id)?.voided).toBe(true);
    // Seed loan: 20,000 went out and 2,000 interest came in.
    expect(cash(await adapter.getFundEntries())).toBe(cashBefore + 20000 - 2000);
  });

  it('changes nothing when two ledger rows could match a payment', async () => {
    const original = (await adapter.getFundEntries()).find((e) => e.id === 'fund-7')!;
    const { id: _id, ...copy } = original;
    await adapter.addFundEntry(copy);

    await expect(
      adapter.voidLoanPayment('payment-1', { reason: REASON, voidedBy: BY })
    ).rejects.toThrow(/could belong to this payment/i);
    expect((await adapter.getPayments('loan-1'))[0].voided).toBeFalsy();
    expect((await adapter.getFundEntries()).some((e) => e.voided)).toBe(false);
  });
});

describe('corrections in the cloud data source', () => {
  const row = {
    id: 'req-1',
    member_id: 'user-2',
    member_name: 'Juan Dela Cruz',
    shares_count: 2,
    per_share_value: 2000,
    amount: 4000,
    request_type: 'paid',
    status: 'approved',
    requested_date: '2026-01-05',
    voided: true,
    voided_by: BY,
    void_reason: REASON,
  };

  it('voids a share request through one database call', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [row], error: null });
    const adapter = new SupabaseAdapter({ rpc } as any);
    const result = await adapter.voidShareRequest('req-1', { reason: ` ${REASON} `, voidedBy: BY });

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('treasurer_void_share_request', {
      p_request_id: 'req-1',
      p_reason: REASON,
    });
    expect(result).toMatchObject({ voided: true, voidedBy: BY, voidReason: REASON });
  });

  it('never reaches the database without a proper reason', async () => {
    const rpc = vi.fn();
    const adapter = new SupabaseAdapter({ rpc } as any);
    await expect(
      adapter.voidShareRequest('req-1', { reason: 'oops', voidedBy: BY })
    ).rejects.toThrow(/at least/i);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('says what to do when the database update has not been run', async () => {
    const adapter = new SupabaseAdapter({
      rpc: vi.fn().mockResolvedValue({
        data: null,
        error: { code: 'PGRST202', message: 'Could not find the function in the schema cache' },
      }),
    } as any);
    await expect(
      adapter.updateShareRequest('req-1', { reason: 'Wrong receipt', editedBy: BY })
    ).rejects.toThrow(/Nothing was changed.*Database update/i);
  });

  it('does not save a member edit without its audit details', async () => {
    const single = vi.fn().mockResolvedValue({
      data: null,
      error: { code: 'PGRST204', message: "Could not find the 'edited_at' column" },
    });
    const update = vi.fn(() => ({ eq: () => ({ select: () => ({ single }) }) }));
    const adapter = new SupabaseAdapter({ from: () => ({ update }) } as any);
    await expect(
      adapter.updateMemberProfile('user-2', {
        fullName: 'Juan D. Cruz',
        reason: 'Name misspelled',
        editedBy: BY,
      })
    ).rejects.toThrow(/Nothing was changed/i);
    expect(update).toHaveBeenCalledTimes(1);
  });
});
