-- Huluga group isolation triggers (2026-12-21)
-- Guarantees every finance row created (including via RPCs) gets the right group_id.
-- Run once in Supabase SQL Editor.

begin;

create or replace function public.stamp_group_id_from_member()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member uuid;
  v_group uuid;
begin
  if (to_jsonb(NEW) ->> 'group_id') is not null then
    return NEW;
  end if;
  v_member := nullif(coalesce(to_jsonb(NEW) ->> 'member_id', to_jsonb(NEW) ->> 'borrower_id'), '')::uuid;
  if v_member is not null then
    select group_id into v_group from public.profiles where id = v_member;
  end if;
  NEW.group_id := coalesce(v_group, '00000000-0000-0000-0000-000000000001'::uuid);
  return NEW;
end;
$$;

drop trigger if exists trg_stamp_group_fund_entries on public.fund_entries;
create trigger trg_stamp_group_fund_entries
  before insert on public.fund_entries
  for each row execute function public.stamp_group_id_from_member();

drop trigger if exists trg_stamp_group_share_requests on public.share_requests;
create trigger trg_stamp_group_share_requests
  before insert on public.share_requests
  for each row execute function public.stamp_group_id_from_member();

drop trigger if exists trg_stamp_group_loan_applications on public.loan_applications;
create trigger trg_stamp_group_loan_applications
  before insert on public.loan_applications
  for each row execute function public.stamp_group_id_from_member();

drop trigger if exists trg_stamp_group_loans on public.loans;
create trigger trg_stamp_group_loans
  before insert on public.loans
  for each row execute function public.stamp_group_id_from_member();

drop trigger if exists trg_stamp_group_loan_payments on public.loan_payments;
create trigger trg_stamp_group_loan_payments
  before insert on public.loan_payments
  for each row execute function public.stamp_group_id_from_member();

-- Group scoped policy lookup helper (uses the group's own share value / interest rate).
create or replace function public.group_policy(p_group_id uuid)
returns table (share_value numeric, monthly_interest_rate numeric)
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce((select g.share_value from public.groups g where g.id = p_group_id), s.share_value, 2000.00),
    coalesce((select g.default_monthly_interest_rate from public.groups g where g.id = p_group_id), s.default_monthly_interest_rate, 10.00)
  from (select 1 as k) dummy
  left join public.app_settings s on s.id = 1;
$$;

create or replace function public.group_policy_for_profile(p_profile_id uuid)
returns table (group_id uuid, share_value numeric, monthly_interest_rate numeric)
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce(p.group_id, '00000000-0000-0000-0000-000000000001'::uuid) as group_id,
    gp.share_value,
    gp.monthly_interest_rate
  from public.profiles p
  cross join lateral public.group_policy(coalesce(p.group_id, '00000000-0000-0000-0000-000000000001'::uuid)) gp
  where p.id = p_profile_id;
$$;

grant execute on function public.group_policy(uuid) to authenticated;
grant execute on function public.group_policy_for_profile(uuid) to authenticated;

commit;
