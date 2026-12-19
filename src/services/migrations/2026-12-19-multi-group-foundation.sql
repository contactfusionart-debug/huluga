-- Multi-Huluga foundation: groups with own share value / interest rate.
begin;

create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  share_value numeric(14,2) not null default 2000.00 check (share_value > 0),
  default_monthly_interest_rate numeric(5,2) not null default 10.00 check (default_monthly_interest_rate >= 0),
  currency_symbol text not null default '?',
  is_active boolean not null default true,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Seed one group from existing settings (keeps current data working).
insert into public.groups (id, name, share_value, default_monthly_interest_rate, currency_symbol, is_active)
select
  '00000000-0000-0000-0000-000000000001'::uuid,
  coalesce(s.organization_name, 'Huluga Community Fund'),
  coalesce(s.share_value, 2000.00),
  coalesce(s.default_monthly_interest_rate, 10.00),
  coalesce(s.currency_symbol, '?'),
  true
from public.app_settings s
where s.id = 1
on conflict (id) do nothing;

-- Fallback if settings row missing.
insert into public.groups (id, name, share_value, default_monthly_interest_rate, currency_symbol, is_active)
values ('00000000-0000-0000-0000-000000000001'::uuid, 'Huluga Community Fund', 2000.00, 10.00, '?', true)
on conflict (id) do nothing;

alter table public.profiles add column if not exists group_id uuid references public.groups(id);
alter table public.fund_entries add column if not exists group_id uuid references public.groups(id);
alter table public.loan_applications add column if not exists group_id uuid references public.groups(id);
alter table public.loans add column if not exists group_id uuid references public.groups(id);
alter table public.loan_payments add column if not exists group_id uuid references public.groups(id);
alter table public.share_requests add column if not exists group_id uuid references public.groups(id);

update public.profiles set group_id = '00000000-0000-0000-0000-000000000001'::uuid where group_id is null;
update public.fund_entries set group_id = '00000000-0000-0000-0000-000000000001'::uuid where group_id is null;
update public.loan_applications set group_id = '00000000-0000-0000-0000-000000000001'::uuid where group_id is null;
update public.loans set group_id = '00000000-0000-0000-0000-000000000001'::uuid where group_id is null;
update public.loan_payments set group_id = '00000000-0000-0000-0000-000000000001'::uuid where group_id is null;
update public.share_requests set group_id = '00000000-0000-0000-0000-000000000001'::uuid where group_id is null;

create index if not exists idx_profiles_group on public.profiles(group_id);
create index if not exists idx_fund_entries_group on public.fund_entries(group_id);
create index if not exists idx_loans_group on public.loans(group_id);
create index if not exists idx_loan_applications_group on public.loan_applications(group_id);
create index if not exists idx_loan_payments_group on public.loan_payments(group_id);
create index if not exists idx_share_requests_group on public.share_requests(group_id);

alter table public.groups enable row level security;
drop policy if exists "All authenticated users view groups" on public.groups;
create policy "All authenticated users view groups" on public.groups for select to authenticated using (true);
drop policy if exists "Treasurers can manage groups" on public.groups;
create policy "Treasurers can manage groups" on public.groups for all to authenticated using (public.is_treasurer());

-- store group presets in settings (used by the app until full per-group data scoping is enabled)
alter table public.app_settings add column if not exists active_group_id uuid;
alter table public.app_settings add column if not exists groups jsonb not null default '[]'::jsonb;

commit;
