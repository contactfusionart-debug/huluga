-- ============================================================================
-- Migration: Multi-Type Groups (Huluga vs Cooperative / Coop) (2027-01-01)
-- Allows each group to be configured as either:
--   - 'huluga' : Annual Huluga cycle with fixed per-share value & committed shares
--   - 'coop'   : Continuous Credit Cooperative (NECCO model) with Initial/Prior
--                Share, Additional Share, Subscribed Capital (Subs), CBU, and
--                Member Savings Deposits & Withdrawals.
-- Existing groups automatically default to 'huluga' with zero data impact.
-- ============================================================================

alter table public.groups
  add column if not exists group_type text not null default 'huluga';

alter table public.groups
  drop constraint if exists groups_group_type_check;

alter table public.groups
  add constraint groups_group_type_check
  check (group_type in ('huluga', 'coop'));

-- Allow 'withdrawal' in fund_entries.type for Coop member savings withdrawals
-- (stored as direction = 'outflow', category = 'coop_savings_withdrawal').
alter table public.fund_entries
  drop constraint if exists fund_entries_type_check;

alter table public.fund_entries
  add constraint fund_entries_type_check
  check (
    type in (
      'contribution',
      'deposit',
      'withdrawal',
      'loan_disbursement',
      'loan_repayment',
      'expense',
      'adjustment'
    )
  );
