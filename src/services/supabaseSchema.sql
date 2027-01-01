-- ==============================================================================
-- Huluga Community Fund - Supabase PostgreSQL Schema & Security DDL
-- ==============================================================================
-- Tables:
--   1. profiles          - User roles (treasurer vs member) and contact info
--   2. fund_entries      - Inflows/outflows ledger (capital, disbursements, repayments)
--   3. loan_applications - Requests submitted by members for loan funding
--   4. loans             - Active & historical loans with 5% monthly accrual
--   5. loan_payments     - Payment history tracking interest and principal portions
--   6. app_settings      - Organization-wide config (name, default rate, limits)
-- ==============================================================================

-- 1. PROFILES TABLE
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  username text unique not null,
  full_name text not null,
  first_name text,
  last_name text,
  address text,
  role text not null check (role in ('treasurer', 'member')),
  avatar_url text,
  phone_number text,
  joined_date date not null default current_date,
  status text not null default 'active' check (status in ('active', 'suspended')),
  committed_shares numeric(10,2) not null default 0,
  committed_capital numeric(14,2) not null default 0,
  credit_limit numeric(14,2),
  generated_password text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Enforce at most one treasurer per group while allowing multiple account-level
-- treasurers across separate groups.
create unique index if not exists one_treasurer_per_group
  on public.profiles (group_id)
  where role = 'treasurer' and group_id is not null;

-- 2. FUND ENTRIES TABLE
create table if not exists public.fund_entries (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('contribution', 'deposit', 'withdrawal', 'loan_disbursement', 'loan_repayment', 'expense', 'adjustment')),
  amount numeric(14,2) not null check (amount > 0),
  shares_count numeric(10,2),
  direction text not null check (direction in ('inflow', 'outflow')),
  member_id uuid references public.profiles(id) on update cascade on delete set null,
  member_name text,
  recorded_by uuid not null references public.profiles(id) on update cascade,
  description text not null,
  date date not null default current_date,
  reference_no text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 3. LOAN APPLICATIONS TABLE
create table if not exists public.loan_applications (
  id uuid primary key default gen_random_uuid(),
  borrower_id uuid not null references public.profiles(id) on update cascade on delete cascade,
  borrower_name text not null,
  requested_amount numeric(14,2) not null check (requested_amount > 0),
  purpose text not null,
  monthly_interest_rate numeric(5,2) not null default 5.00,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'disbursed', 'cancelled')),
  applied_date date not null default current_date,
  reviewed_by uuid references public.profiles(id) on update cascade on delete set null,
  reviewed_at timestamp with time zone,
  review_notes text,
  co_maker_required boolean not null default false,
  co_maker_id uuid references public.profiles(id) on update cascade on delete set null,
  co_maker_name text,
  co_maker_status text not null default 'none' check (co_maker_status in ('none', 'pending', 'accepted', 'declined')),
  co_maker_responded_at timestamp with time zone,
  co_maker_notes text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 4. LOANS TABLE
create table if not exists public.loans (
  id uuid primary key default gen_random_uuid(),
  application_id uuid references public.loan_applications(id) on delete set null,
  borrower_id uuid not null references public.profiles(id) on update cascade on delete cascade,
  borrower_name text not null,
  principal_amount numeric(14,2) not null check (principal_amount > 0),
  monthly_interest_rate numeric(5,2) not null default 5.00,
  start_date date not null default current_date,
  status text not null default 'active' check (status in ('active', 'paid', 'defaulted')),
  principal_paid numeric(14,2) not null default 0.00,
  interest_paid numeric(14,2) not null default 0.00,
  last_payment_date date,
  notes text,
  co_maker_id uuid references public.profiles(id) on update cascade on delete set null,
  co_maker_name text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 5. LOAN PAYMENTS TABLE
create table if not exists public.loan_payments (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans(id) on delete cascade,
  borrower_id uuid not null references public.profiles(id) on update cascade on delete cascade,
  recorded_by uuid not null references public.profiles(id) on update cascade,
  amount numeric(14,2) not null check (amount > 0),
  interest_portion numeric(14,2) not null default 0.00,
  principal_portion numeric(14,2) not null default 0.00,
  payment_date date not null default current_date,
  reference_no text,
  notes text,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 6. APP SETTINGS TABLE
create table if not exists public.app_settings (
  id integer primary key default 1 check (id = 1),
  organization_name text not null default 'Huluga Community Fund',
  currency_symbol text not null default '₱',
  default_monthly_interest_rate numeric(5,2) not null default 5.00,
  share_value numeric(14,2) not null default 2000.00,
  member_loan_limit numeric(14,2) default 50000.00,
  loan_share_multiplier numeric(6,2) not null default 2.00,
  treasury_reserve_percent numeric(5,2) not null default 15.00,
  max_pool_concentration_percent numeric(5,2) not null default 0.00,
  cycle_year integer,
  treasurer_fee_percent numeric(5,2) not null default 10.00,
  custom_dividend_fees jsonb not null default '[]'::jsonb,
  co_maker_loan_threshold numeric(14,2) not null default 20000.00,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- Idempotent migrations for existing app_settings tables
alter table public.app_settings add column if not exists loan_share_multiplier numeric(6,2) not null default 2.00;
alter table public.app_settings add column if not exists treasury_reserve_percent numeric(5,2) not null default 15.00;
alter table public.app_settings add column if not exists max_pool_concentration_percent numeric(5,2) not null default 0.00;
alter table public.app_settings add column if not exists cycle_year integer;
alter table public.app_settings add column if not exists treasurer_fee_percent numeric(5,2) not null default 10.00;
alter table public.app_settings add column if not exists custom_dividend_fees jsonb not null default '[]'::jsonb;
alter table public.app_settings add column if not exists co_maker_loan_threshold numeric(14,2) not null default 20000.00;

-- Seed default application settings
insert into public.app_settings (
  id,
  organization_name,
  currency_symbol,
  default_monthly_interest_rate,
  share_value,
  member_loan_limit,
  co_maker_loan_threshold
)
values (1, 'Huluga Community Fund', '₱', 5.00, 2000.00, 50000.00, 20000.00)
on conflict (id) do nothing;

-- ==============================================================================
-- INDEXES
-- ==============================================================================
create index if not exists idx_fund_entries_date on public.fund_entries(date desc);
create index if not exists idx_loan_applications_borrower on public.loan_applications(borrower_id);
create index if not exists idx_loan_applications_status on public.loan_applications(status);
create index if not exists idx_loans_borrower on public.loans(borrower_id);
create index if not exists idx_loans_status on public.loans(status);
create index if not exists idx_loan_payments_loan_id on public.loan_payments(loan_id);
create index if not exists idx_loan_payments_borrower on public.loan_payments(borrower_id);

-- ==============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ==============================================================================
alter table public.profiles enable row level security;
alter table public.fund_entries enable row level security;
alter table public.loan_applications enable row level security;
alter table public.loans enable row level security;
alter table public.loan_payments enable row level security;
alter table public.app_settings enable row level security;

-- Helper security definer function to check if current authenticated user is a treasurer
create or replace function public.is_treasurer()
returns boolean as $$
begin
  return exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'treasurer'
  );
end;
$$ language plpgsql security definer set search_path = public;

-- PROFILES POLICIES
drop policy if exists "Authenticated users can view profiles" on public.profiles;
drop policy if exists "Users view own profile, treasurers view all" on public.profiles;
create policy "Users view own profile, treasurers view all"
  on public.profiles for select
  to authenticated
  using (id = auth.uid() or public.is_treasurer());

-- Safe non-PII member directory RPC for authenticated members (used for co-maker nomination)
create or replace function public.get_member_directory()
returns table (
  id uuid,
  username text,
  full_name text,
  role text,
  avatar_url text,
  joined_date date,
  status text
)
language sql
security definer
set search_path = public
as $$
  select
    p.id,
    p.username,
    p.full_name,
    p.role,
    p.avatar_url,
    p.joined_date,
    p.status
  from public.profiles p
  order by p.joined_date asc;
$$;

revoke all on function public.get_member_directory() from public, anon;
grant execute on function public.get_member_directory() to authenticated;

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (
    id = auth.uid()
    and role = (select p.role from public.profiles p where p.id = auth.uid())
    and status = (select p.status from public.profiles p where p.id = auth.uid())
    and credit_limit is not distinct from (select p.credit_limit from public.profiles p where p.id = auth.uid())
  );

drop policy if exists "Treasurers can manage all profiles" on public.profiles;
create policy "Treasurers can manage all profiles"
  on public.profiles for all
  to authenticated
  using (public.is_treasurer());

-- FUND ENTRIES POLICIES
drop policy if exists "All authenticated members can view fund ledger" on public.fund_entries;
create policy "All authenticated members can view fund ledger"
  on public.fund_entries for select
  to authenticated
  using (true);

drop policy if exists "Treasurers can insert and manage fund ledger" on public.fund_entries;
create policy "Treasurers can insert and manage fund ledger"
  on public.fund_entries for all
  to authenticated
  using (public.is_treasurer());

-- LOAN APPLICATIONS POLICIES
drop policy if exists "Borrowers and co-makers view their applications, treasurers view all" on public.loan_applications;
create policy "Borrowers and co-makers view their applications, treasurers view all"
  on public.loan_applications for select
  to authenticated
  using (borrower_id = auth.uid() or co_maker_id = auth.uid() or public.is_treasurer());

drop policy if exists "Members can submit loan applications" on public.loan_applications;
create policy "Members can submit loan applications"
  on public.loan_applications for insert
  to authenticated
  with check (borrower_id = auth.uid() or public.is_treasurer());

drop policy if exists "Members can cancel own pending applications" on public.loan_applications;
create policy "Members can cancel own pending applications"
  on public.loan_applications for update
  to authenticated
  using (borrower_id = auth.uid() and status = 'pending')
  with check (borrower_id = auth.uid() and status = 'cancelled');

drop policy if exists "Co-makers can respond to their endorsement requests" on public.loan_applications;
create policy "Co-makers can respond to their endorsement requests"
  on public.loan_applications for update
  to authenticated
  using (co_maker_id = auth.uid() and status = 'pending')
  with check (
    co_maker_id = auth.uid()
    and status = 'pending'
    and co_maker_status in ('accepted', 'declined')
  );

drop policy if exists "Treasurers can review and update applications" on public.loan_applications;
create policy "Treasurers can review and update applications"
  on public.loan_applications for update
  to authenticated
  using (public.is_treasurer());

-- LOANS POLICIES
drop policy if exists "Borrowers and co-makers view their loans, treasurers view all" on public.loans;
create policy "Borrowers and co-makers view their loans, treasurers view all"
  on public.loans for select
  to authenticated
  using (borrower_id = auth.uid() or co_maker_id = auth.uid() or public.is_treasurer());

drop policy if exists "Treasurers can manage loans" on public.loans;
create policy "Treasurers can manage loans"
  on public.loans for all
  to authenticated
  using (public.is_treasurer());

-- LOAN PAYMENTS POLICIES
drop policy if exists "Borrowers view their own payments, treasurers view all" on public.loan_payments;
create policy "Borrowers view their own payments, treasurers view all"
  on public.loan_payments for select
  to authenticated
  using (borrower_id = auth.uid() or public.is_treasurer());

drop policy if exists "Treasurers can record loan payments" on public.loan_payments;
create policy "Treasurers can record loan payments"
  on public.loan_payments for all
  to authenticated
  using (public.is_treasurer());

-- APP SETTINGS POLICIES
drop policy if exists "All authenticated users view settings" on public.app_settings;
create policy "All authenticated users view settings"
  on public.app_settings for select
  to authenticated
  using (true);

drop policy if exists "Treasurers can update app settings" on public.app_settings;
create policy "Treasurers can update app settings"
  on public.app_settings for update
  to authenticated
  using (public.is_treasurer());

-- ENROLLED MEMBER AUTHENTICATION & SECURED RPCS
create or replace function public.member_login(p_username text, p_password text)
returns setof public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.profiles%rowtype;
begin
  select * into rec
  from public.profiles
  where lower(username) = lower(trim(p_username))
    and generated_password is not null
    and generated_password = p_password
    and status = 'active'
  limit 1;

  if found then
    rec.generated_password := null;
    return next rec;
  end if;
end;
$$;

revoke all on function public.member_login(text, text) from public;
grant execute on function public.member_login(text, text) to anon, authenticated;

create or replace function public.member_change_password(p_profile_id uuid, p_new_password text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or (auth.uid() <> p_profile_id and not public.is_treasurer()) then
    raise exception 'Unauthorized password update';
  end if;

  update public.profiles
  set generated_password = p_new_password
  where id = p_profile_id;
end;
$$;

revoke all on function public.member_change_password(uuid, text) from public, anon;
grant execute on function public.member_change_password(uuid, text) to authenticated;

create or replace function public.cancel_loan_application(p_application_id uuid, p_notes text default 'Cancelled by applicant')
returns setof public.loan_applications
language sql
security definer
set search_path = public
as $$
  update public.loan_applications
  set status = 'cancelled',
      review_notes = coalesce(p_notes, 'Cancelled by applicant'),
      reviewed_at = timezone('utc'::text, now())
  where id = p_application_id
    and status = 'pending'
    and (borrower_id = auth.uid() or public.is_treasurer())
  returning *;
$$;

revoke all on function public.cancel_loan_application(uuid, text) from public, anon;
grant execute on function public.cancel_loan_application(uuid, text) to authenticated;

create or replace function public.respond_co_maker_request(
  p_application_id uuid,
  p_co_maker_status text,
  p_notes text default null
)
returns setof public.loan_applications
language sql
security definer
set search_path = public
as $$
  update public.loan_applications
  set co_maker_status = p_co_maker_status,
      co_maker_responded_at = timezone('utc'::text, now()),
      co_maker_notes = coalesce(p_notes, co_maker_notes)
  where id = p_application_id
    and status = 'pending'
    and p_co_maker_status in ('accepted', 'declined')
    and (co_maker_id = auth.uid() or public.is_treasurer())
  returning *;
$$;

revoke all on function public.respond_co_maker_request(uuid, text, text) from public, anon;
grant execute on function public.respond_co_maker_request(uuid, text, text) to authenticated;

-- ==============================================================================
-- AUTH TRIGGER: AUTO-CREATE PROFILE ON SIGNUP
-- ==============================================================================
-- The first user to register in the system is automatically made a 'treasurer',
-- while subsequent users are ALWAYS registered as standard 'member's.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_username text;
  v_full_name text;
  v_role text;
  v_enrolled public.profiles;
begin
  v_username := coalesce(
    nullif(trim(new.raw_user_meta_data->>'username'), ''),
    nullif(split_part(new.email, '@', 1), ''),
    'user_' || substr(new.id::text, 1, 8)
  );

  -- A profile the treasurer enrolled that has no login yet.
  select p.* into v_enrolled
  from public.profiles p
  where lower(p.username) = lower(v_username)
    and not exists (select 1 from auth.users u where u.id = p.id)
  limit 1
  for update;

  if found then
    -- Only the person holding the password the treasurer gave out may take it over.
    if v_enrolled.generated_password is not null
      and coalesce(new.encrypted_password, '') <> ''
      and new.encrypted_password
        = extensions.crypt(v_enrolled.generated_password, new.encrypted_password)
    then
      update public.profiles
      set id = new.id,
          generated_password = null
      where id = v_enrolled.id;
      return new;
    end if;

    -- The registration form always sends a username: stop it, so a stranger can
    -- neither open the member's records nor block the member's own first sign-in.
    if coalesce(trim(new.raw_user_meta_data->>'username'), '') <> '' then
      raise exception 'This username is reserved for an enrolled member.';
    end if;
  end if;

  v_full_name := coalesce(
    nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
    nullif(trim(new.raw_user_meta_data->>'name'), ''),
    v_username
  );

  if exists (select 1 from public.profiles where lower(username) = lower(v_username)) then
    v_username := v_username || '_' || substr(new.id::text, 1, 8);
  end if;

  v_role := case when exists (select 1 from public.profiles) then 'member' else 'treasurer' end;

  insert into public.profiles (
    id, username, full_name, role, avatar_url, phone_number, joined_date, status
  ) values (
    new.id,
    v_username,
    v_full_name,
    v_role,
    new.raw_user_meta_data->>'avatar_url',
    new.raw_user_meta_data->>'phone_number',
    (now() at time zone 'Asia/Manila')::date,
    'active'
  )
  on conflict (id) do nothing;

  return new;
end;
$function$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ==============================================================================
-- MONEY INTEGRITY: structured splits, constraints and tie-out checks
-- ==============================================================================
-- Reporting must never have to parse a human-readable description to find the
-- interest part of a repayment: store the split as data alongside the prose.
alter table public.fund_entries
  add column if not exists category text,
  add column if not exists principal_portion numeric(14,2),
  add column if not exists interest_portion numeric(14,2);

comment on column public.fund_entries.interest_portion is
  'Interest component of a loan repayment. Authoritative source for dividend revenue.';

-- A row may never allocate more money than it actually moved.
alter table public.fund_entries
  drop constraint if exists fund_entries_split_within_amount;
alter table public.fund_entries
  add constraint fund_entries_split_within_amount check (
    coalesce(principal_portion, 0) >= 0
    and coalesce(interest_portion, 0) >= 0
    and coalesce(principal_portion, 0) + coalesce(interest_portion, 0) <= amount + 0.005
  );

alter table public.loan_payments
  drop constraint if exists loan_payments_split_within_amount;
alter table public.loan_payments
  add constraint loan_payments_split_within_amount check (
    interest_portion >= 0
    and principal_portion >= 0
    and interest_portion + principal_portion <= amount + 0.005
  );

create index if not exists idx_fund_entries_member on public.fund_entries (member_id);
create index if not exists idx_fund_entries_date on public.fund_entries (date desc);
create index if not exists idx_fund_entries_reference on public.fund_entries (reference_no);
create index if not exists idx_loan_payments_loan on public.loan_payments (loan_id);

-- ==============================================================================
-- LEDGER EDIT/VOID AUDIT TRAIL
-- ==============================================================================
-- Money rows are never hard-deleted. A treasurer may correct the wording/date/
-- reference of a posted row (amount stays immutable) and may VOID a row, which
-- hides it from every balance while keeping it in the ledger with who/when/why.
alter table public.fund_entries
  add column if not exists voided boolean not null default false,
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by text,
  add column if not exists void_reason text,
  add column if not exists edited_at timestamptz,
  add column if not exists edited_by text,
  add column if not exists edit_reason text,
  add column if not exists audit_trail jsonb not null default '[]'::jsonb;

-- Member profile edit / suspend audit columns
alter table public.profiles
  add column if not exists edited_at timestamptz,
  add column if not exists edited_by text,
  add column if not exists edit_reason text,
  add column if not exists suspended_at timestamptz,
  add column if not exists suspended_by text,
  add column if not exists suspend_reason text;

-- Loans & Loan Payments edit/void audit columns
alter table public.loans
  add column if not exists edited_at timestamptz,
  add column if not exists edited_by text,
  add column if not exists edit_reason text,
  add column if not exists voided boolean not null default false,
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by text,
  add column if not exists void_reason text;

alter table public.loan_payments
  add column if not exists edited_at timestamptz,
  add column if not exists edited_by text,
  add column if not exists edit_reason text,
  add column if not exists voided boolean not null default false,
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by text,
  add column if not exists void_reason text;

comment on column public.fund_entries.voided is
  'Soft delete. Voided rows are excluded from every balance and export total.';
comment on column public.fund_entries.void_reason is
  'Why the treasurer voided the row; required by the app.';

-- A voided row must carry a reason and an author.
alter table public.fund_entries
  drop constraint if exists fund_entries_void_has_reason;
alter table public.fund_entries
  add constraint fund_entries_void_has_reason check (
    not voided
    or (void_reason is not null and length(btrim(void_reason)) >= 10 and voided_by is not null)
  );

-- An edited row must carry a reason and an author.
alter table public.fund_entries
  drop constraint if exists fund_entries_edit_has_reason;
alter table public.fund_entries
  add constraint fund_entries_edit_has_reason check (
    edited_at is null
    or (edit_reason is not null and length(btrim(edit_reason)) >= 5 and edited_by is not null)
  );

create index if not exists idx_fund_entries_active on public.fund_entries (date desc) where not voided;

-- Loan tie-out: stored loan balances vs the payment ledger.
-- Both drift columns must be 0.00 for the books to be trustworthy.
create or replace view public.v_loan_reconciliation as
select
  l.id as loan_id,
  l.borrower_name,
  l.status,
  l.principal_amount,
  l.principal_paid,
  coalesce(sum(p.principal_portion), 0)::numeric(14,2) as payments_principal,
  l.interest_paid,
  coalesce(sum(p.interest_portion), 0)::numeric(14,2) as payments_interest,
  round(l.principal_paid - coalesce(sum(p.principal_portion), 0), 2) as principal_drift,
  round(l.interest_paid - coalesce(sum(p.interest_portion), 0), 2) as interest_drift
from public.loans l
left join public.loan_payments p on p.loan_id = l.id and not p.voided
where not l.voided
group by l.id, l.borrower_name, l.status, l.principal_amount, l.principal_paid, l.interest_paid;

-- Keep the view subject to the caller's RLS (members must not see each other's loans).
alter view public.v_loan_reconciliation set (security_invoker = true);
revoke all on public.v_loan_reconciliation from public, anon;
grant select on public.v_loan_reconciliation to authenticated;

-- Cash tie-out (treasurer only): every peso collected on loans should appear in
-- the ledger as a repayment inflow.
create or replace function public.treasury_cash_reconciliation()
returns table (
  total_inflows numeric,
  total_outflows numeric,
  cash_on_hand numeric,
  payments_recorded numeric,
  repayments_in_ledger numeric,
  ledger_drift numeric
)
language plpgsql
security definer
set search_path = public
stable
as $$
begin
  if not public.is_treasurer() then
    raise exception 'Only the treasurer can view cooperative reconciliation';
  end if;

  return query
  with totals as (
    select
      coalesce((select sum(amount) from public.fund_entries where not voided and direction = 'inflow'), 0) as inflows,
      coalesce((select sum(amount) from public.fund_entries where not voided and direction = 'outflow'), 0) as outflows,
      coalesce((select sum(p.amount) from public.loan_payments p
                join public.loans l on l.id = p.loan_id
                where not p.voided and not l.voided), 0) as paid,
      coalesce((select sum(amount) from public.fund_entries
                where not voided and type = 'loan_repayment' and direction = 'inflow'), 0) as repaid
  )
  select
    round(inflows, 2),
    round(outflows, 2),
    round(inflows - outflows, 2),
    round(paid, 2),
    round(repaid, 2),
    round(repaid - paid, 2)
  from totals;
end;
$$;

revoke all on function public.treasury_cash_reconciliation() from public, anon;
grant execute on function public.treasury_cash_reconciliation() to authenticated;

-- Share request edit/void and the one-transaction loan voids live in
-- src/services/migrations/2026-12-16-edit-void-audit.sql. Run that file next.
-- Then run 2026-12-16-ensure-own-profile.sql from the same folder.
