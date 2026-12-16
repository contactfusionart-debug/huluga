import type { FundEntry, Loan, ShareRequest, UserProfile } from '../types';
import { toTransactionExportRows } from './transactionExport';
import { toISODateString } from './formatters';

export interface MemberSnapshotSummary {
  paidShareCapital: number;
  paidShares: number;
  ownershipPercent: number;
  estimatedDividend: number;
  activePrincipal: number;
  unpaidInterest: number;
}

export interface MemberSnapshotInput {
  member: UserProfile;
  entries: FundEntry[];
  loans: Loan[];
  shareRequests: ShareRequest[];
  summary: MemberSnapshotSummary;
  organizationName?: string;
  currencySymbol?: string;
  generatedAt?: Date;
}

/**
 * Builds a portable JSON snapshot of one member's own records. Deliberately
 * excludes credentials (generated passwords, hashes) and other members' data.
 */
export function buildMemberDataSnapshot(input: MemberSnapshotInput): string {
  const {
    member,
    entries,
    loans,
    shareRequests,
    summary,
    organizationName = 'Huluga Community Fund',
    currencySymbol = '₱',
    generatedAt = new Date(),
  } = input;

  return JSON.stringify(
    {
      exportType: 'huluga-member-data',
      generatedAt: generatedAt.toISOString(),
      organizationName,
      currencySymbol,
      member: {
        id: member.id,
        username: member.username,
        fullName: member.fullName,
        joinedDate: member.joinedDate,
        status: member.status,
        committedShares: member.committedShares ?? 0,
        committedCapital: member.committedCapital ?? 0,
      },
      summary,
      loans: loans.map((loan) => ({
        id: loan.id,
        principalAmount: loan.principalAmount,
        monthlyInterestRate: loan.monthlyInterestRate,
        startDate: loan.startDate,
        status: loan.status,
        principalPaid: loan.principalPaid,
        interestPaid: loan.interestPaid,
        lastPaymentDate: loan.lastPaymentDate ?? null,
        coMakerName: loan.coMakerName ?? null,
      })),
      shareRequests: shareRequests.map((request) => ({
        id: request.id,
        sharesCount: request.sharesCount,
        perShareValue: request.perShareValue,
        amount: request.amount,
        requestType: request.requestType ?? 'paid',
        advanceInterestRate: request.advanceInterestRate ?? null,
        advanceInterestAmount: request.advanceInterestAmount ?? null,
        status: request.status,
        requestedDate: request.requestedDate,
        referenceNo: request.referenceNo ?? null,
      })),
      transactions: toTransactionExportRows(entries),
    },
    null,
    2
  );
}

/** Filesystem-safe member data snapshot filename, e.g. `huluga-juan-dela-cruz-data-2026-12-16.json`. */
export function buildMemberSnapshotFileName(
  memberName: string,
  date: Date = new Date()
): string {
  const slug =
    memberName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'member';
  return `huluga-${slug}-data-${toISODateString(date)}.json`;
}
