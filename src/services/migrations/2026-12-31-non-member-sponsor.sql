-- ==============================================================================
-- 2026-12-31: Non-member sponsor / referrer tracking
-- ==============================================================================
-- Records which cooperative member vouched for or referred a non-member borrower.
-- Safe to run more than once.
-- ==============================================================================

begin;

alter table public.profiles
  add column if not exists sponsor_member_id uuid references public.profiles(id) on delete set null,
  add column if not exists sponsor_member_name text;

commit;
