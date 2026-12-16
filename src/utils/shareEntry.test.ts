import { describe, expect, it } from 'vitest';
import type { FundEntry, ShareRequest } from '../types';
import { SHARE_LEDGER_CATEGORY } from '../services/shareInterestEngine';
import {
  PENDING_INTEREST_NOTE,
  amountForShares,
  findPendingCommitment,
  findSimilarPayment,
  getSettlementDateError,
  noteAfterPayment,
  parseAmountInput,
  previewCommitment,
  sharesForAmount,
  validatePaymentDate,
} from './shareEntry';

const price = { totalShares: 1, capital: 5000 };
const member = {
  id: 'm1',
  fullName: 'Juan Cruz',
  joinedDate: '2026-01-01',
  committedShares: 4,
  committedCapital: 20000,
};
const entry = (over: Partial<FundEntry>): FundEntry => ({
  id: 'e1',
  type: 'contribution',
  amount: 10000,
  direction: 'inflow',
  memberId: 'm1',
  memberName: 'Juan Cruz',
  recordedBy: 'T',
  description: '',
  date: '2026-10-10',
  ...over,
});
const advance = entry({
  id: 'adv',
  type: 'deposit',
  category: SHARE_LEDGER_CATEGORY.advanceInterest,
  amount: 2000,
  sharesCount: 4,
});

describe('share entry rules', () => {
  it('accepts today and past days, and rejects future or impossible dates', () => {
    expect(validatePaymentDate('2026-12-16', '2026-12-16')).toBeNull();
    expect(validatePaymentDate('2026-02-28', '2026-12-16')).toBeNull();
    expect(validatePaymentDate('2026-12-17', '2026-12-16')).toContain('future');
    expect(validatePaymentDate('2026-02-30', '2026-12-16')).toContain('valid');
    expect(validatePaymentDate('', '2026-12-16')).toBe('Choose the date.');
  });

  it('keeps shares and pesos in step', () => {
    expect(amountForShares(2.5, price)).toBe(12500);
    expect(sharesForAmount(12500, price)).toEqual({ shares: 2.5, isExact: true, nearest: [] });
    const off = sharesForAmount(12520, price);
    expect(off.isExact).toBe(false);
    expect(off.nearest).toEqual([12500, 12550]);
    expect(sharesForAmount(20, price).nearest).toEqual([50]);
  });

  it('uses the committed price, not the current one, when paying committed shares', () => {
    const committed = { totalShares: 3, capital: 13000 };
    expect(amountForShares(3, committed)).toBe(13000);
    expect(amountForShares(1, committed)).toBe(4333.33);
    expect(sharesForAmount(4333.33, committed)).toMatchObject({ shares: 1, isExact: true });
  });

  it('reads typed amounts and refuses anything unclear', () => {
    expect(parseAmountInput('₱10,000.50')).toBe(10000.5);
    for (const bad of ['', '10k', '-500', '1.234', '1e5']) {
      expect(Number.isNaN(parseAmountInput(bad))).toBe(true);
    }
  });

  it('refuses a share payment dated before the shares were committed', () => {
    const base = { member, fundEntries: [advance], shares: 4, shareValue: 5000, today: '2026-12-16' };
    expect(getSettlementDateError({ ...base, date: '2026-10-09' })).toContain('cannot be earlier');
    expect(getSettlementDateError({ ...base, date: '2026-10-10' })).toBeNull();
    expect(getSettlementDateError({ ...base, date: '2026-12-17' })).toContain('future');
  });

  it('shows interest already due on a commitment dated in the past', () => {
    const preview = previewCommitment({
      member,
      shares: 2,
      capital: 10000,
      monthlyRate: 10,
      date: '2026-10-10',
      today: '2026-12-16',
    });
    expect(preview.owed).toBe(2000);
  });

  it('spots a likely double entry but not a different payment', () => {
    const input = {
      fundEntries: [entry({ referenceNo: 'OR-15' })],
      member,
      kind: 'capital' as const,
      amount: 10000,
      date: '2026-10-11',
    };
    expect(findSimilarPayment(input)?.id).toBe('e1');
    expect(findSimilarPayment({ ...input, amount: 5000 })).toBeNull();
    expect(findSimilarPayment({ ...input, date: '2026-11-10' })).toBeNull();
    expect(findSimilarPayment({ ...input, kind: 'monthly_interest' })).toBeNull();
    // The same receipt number is suspicious whatever the amount or member.
    expect(findSimilarPayment({ ...input, amount: 1, referenceNo: ' or-15 ' })?.id).toBe('e1');
    expect(
      findSimilarPayment({ ...input, fundEntries: [entry({ voided: true, referenceNo: 'OR-15' })] })
    ).toBeNull();
  });

  it('finds a waiting commitment of the same size', () => {
    const request = {
      id: 'r1',
      memberId: 'm1',
      status: 'pending',
      requestType: 'committed',
      sharesCount: 4,
    } as ShareRequest;
    expect(findPendingCommitment([request], 'm1', 4)?.id).toBe('r1');
    expect(findPendingCommitment([request], 'm1', 2)).toBeNull();
    expect(findPendingCommitment([{ ...request, status: 'approved' }], 'm1', 4)).toBeNull();
  });

  it('drops the automatic pending note once interest is paid', () => {
    expect(noteAfterPayment(PENDING_INTEREST_NOTE)).toBeUndefined();
    expect(noteAfterPayment(' GCash ')).toBe('GCash');
  });
});
