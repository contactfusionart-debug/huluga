-- Huluga: edit, void, restore and suspend audit trail.
-- Paste the whole file into Supabase > SQL Editor and press Run.
-- Safe to run more than once. It adds columns and functions only; no existing
-- amounts, balances or rows are changed.

-- 1. Columns ------------------------------------------------------------------
alter table public.fund_entries
  add column if not exists category text,
  add column if not exists principal_portion numeric(14,2),
  add column if not exists interest_portion numeric(14,2),
  add column if not exists voided boolean not null default false,
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by text,
  add column if not exists void_reason text,
  add column if not exists edited_at timestamptz,
  add column if not exists edited_by text,
  add column if not exists edit_reason text,
  add column if not exists audit_trail jsonb not null default '[]'::jsonb;

alter table public.profiles
  add column if not exists edited_at timestamptz,
  add column if not exists edited_by text,
  add column if not exists edit_reason text,
  add column if not exists suspended_at timestamptz,
  add column if not exists suspended_by text,
  add column if not exists suspend_reason text;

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

alter table public.share_requests
  add column if not exists edited_at timestamptz,
  add column if not exists edited_by text,
  add column if not exists edit_reason text,
  add column if not exists voided boolean not null default false,
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by text,
  add column if not exists void_reason text;

-- 2. Rules --------------------------------------------------------------------
-- "not valid" applies a rule to every new write without re-checking old rows.
alter table public.fund_entries drop constraint if exists fund_entries_split_within_amount;
alter table public.fund_entries add constraint fund_entries_split_within_amount check (
  coalesce(principal_portion, 0) >= 0
  and coalesce(interest_portion, 0) >= 0
  and coalesce(principal_portion, 0) + coalesce(interest_portion, 0) <= amount + 0.005
) not valid;

alter table public.loan_payments drop constraint if exists loan_payments_split_within_amount;
alter table public.loan_payments add constraint loan_payments_split_within_amount check (
  interest_portion >= 0
  and principal_portion >= 0
  and interest_portion + principal_portion <= amount + 0.005
) not valid;

alter table public.fund_entries drop constraint if exists fund_entries_void_has_reason;
alter table public.fund_entries add constraint fund_entries_void_has_reason check (
  not voided
  or (void_reason is not null and length(btrim(void_reason)) >= 10 and voided_by is not null)
) not valid;

alter table public.fund_entries drop constraint if exists fund_entries_edit_has_reason;
alter table public.fund_entries add constraint fund_entries_edit_has_reason check (
  edited_at is null
  or (edit_reason is not null and length(btrim(edit_reason)) >= 5 and edited_by is not null)
) not valid;

create index if not exists idx_fund_entries_member on public.fund_entries (member_id);
create index if not exists idx_fund_entries_date on public.fund_entries (date desc);
create index if not exists idx_fund_entries_reference on public.fund_entries (reference_no);
create index if not exists idx_fund_entries_active on public.fund_entries (date desc) where not voided;
create index if not exists idx_loan_payments_loan on public.loan_payments (loan_id);

-- 3. Multi-table corrections --------------------------------------------------
-- Each function is one transaction: either every linked record changes or none.

-- Internal helper: authorises the caller and returns the name to sign with.
create or replace function public.assert_treasurer_reason(p_reason text, p_min integer)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_name text;
begin
  if not public.is_treasurer() then
    raise exception 'Only the treasurer can make this correction.';
  end if;
  if length(btrim(coalesce(p_reason, ''))) < p_min then
    raise exception 'A reason of at least % characters is required.', p_min;
  end if;
  select coalesce(nullif(btrim(full_name), ''), username) into v_name
  from public.profiles where id = auth.uid();
  return coalesce(v_name, 'Treasurer');
end;
$$;
revoke all on function public.assert_treasurer_reason(text, integer) from public, anon, authenticated;

-- Internal helper: voids one ledger row after checking it is the expected one.
create or replace function public.void_linked_fund_entry(
  p_entry_id uuid, p_type text, p_amount numeric, p_member_id uuid, p_reason text, p_by text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_entry public.fund_entries;
begin
  select * into v_entry from public.fund_entries where id = p_entry_id for update;
  if not found then
    raise exception 'The linked ledger row was not found.';
  end if;
  if v_entry.voided then
    raise exception 'The linked ledger row is already voided.';
  end if;
  if (p_type is null and v_entry.type in ('loan_disbursement', 'loan_repayment'))
     or (p_type is not null and v_entry.type <> p_type)
     or abs(v_entry.amount - p_amount) > 0.01
     or (v_entry.member_id is not null and v_entry.member_id <> p_member_id) then
    raise exception 'The linked ledger row does not match this record.';
  end if;
  update public.fund_entries
  set voided = true,
      voided_at = now(),
      voided_by = p_by,
      void_reason = p_reason,
      audit_trail = coalesce(audit_trail, '[]'::jsonb) || jsonb_build_array(
        jsonb_build_object('action', 'void', 'at', now(), 'by', p_by, 'reason', p_reason)
      )
  where id = p_entry_id;
end;
$$;
revoke all on function public.void_linked_fund_entry(uuid, text, numeric, uuid, text, text)
  from public, anon, authenticated;

create or replace function public.treasurer_void_loan(
  p_loan_id uuid, p_reason text, p_fund_entry_id uuid default null
)
returns setof public.loans
language plpgsql
security definer
set search_path = public
as $$
declare
  v_by text := public.assert_treasurer_reason(p_reason, 10);
  v_loan public.loans;
begin
  select * into v_loan from public.loans where id = p_loan_id for update;
  if not found then raise exception 'Loan not found.'; end if;
  if v_loan.voided then raise exception 'This loan is already voided.'; end if;
  if v_loan.principal_paid > 0 or v_loan.interest_paid > 0 or exists (
    select 1 from public.loan_payments p where p.loan_id = p_loan_id and not p.voided
  ) then
    raise exception 'This loan has recorded repayments. Void the payments first.';
  end if;

  if p_fund_entry_id is not null then
    perform public.void_linked_fund_entry(
      p_fund_entry_id, 'loan_disbursement', v_loan.principal_amount, v_loan.borrower_id,
      'Loan voided: ' || btrim(p_reason), v_by);
  end if;

  update public.loan_applications
  set status = 'cancelled',
      review_notes = 'Loan voided: ' || btrim(p_reason),
      reviewed_at = now()
  where id = v_loan.application_id and status = 'disbursed';

  return query
  update public.loans
  set voided = true, voided_at = now(), voided_by = v_by, void_reason = btrim(p_reason)
  where id = p_loan_id
  returning *;
end;
$$;

create or replace function public.treasurer_void_loan_payment(
  p_payment_id uuid, p_reason text, p_fund_entry_id uuid default null
)
returns setof public.loan_payments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_by text := public.assert_treasurer_reason(p_reason, 10);
  v_payment public.loan_payments;
  v_loan public.loans;
begin
  select * into v_payment from public.loan_payments where id = p_payment_id;
  if not found then raise exception 'Loan payment not found.'; end if;
  select * into v_loan from public.loans where id = v_payment.loan_id for update;
  select * into v_payment from public.loan_payments where id = p_payment_id for update;
  if v_payment.voided then raise exception 'This payment is already voided.'; end if;
  if v_loan.voided then raise exception 'This loan is voided, so its payments are locked.'; end if;
  if exists (
    select 1 from public.loan_payments p
    where p.loan_id = v_payment.loan_id and not p.voided and p.id <> v_payment.id
      and p.created_at > v_payment.created_at
  ) then
    raise exception 'A newer payment exists on this loan. Void the newest payment first.';
  end if;

  if p_fund_entry_id is not null then
    perform public.void_linked_fund_entry(
      p_fund_entry_id, 'loan_repayment', v_payment.amount, v_loan.borrower_id,
      'Loan payment voided: ' || btrim(p_reason), v_by);
  end if;

  update public.loans l
  set principal_paid = greatest(0, l.principal_paid - v_payment.principal_portion),
      interest_paid = greatest(0, l.interest_paid - v_payment.interest_portion),
      last_payment_date = (
        select p.payment_date from public.loan_payments p
        where p.loan_id = l.id and not p.voided and p.id <> v_payment.id
        order by p.created_at desc limit 1
      ),
      status = case when l.status = 'paid' then 'active' else l.status end
  where l.id = v_loan.id;

  return query
  update public.loan_payments
  set voided = true, voided_at = now(), voided_by = v_by, void_reason = btrim(p_reason)
  where id = p_payment_id
  returning *;
end;
$$;

create or replace function public.treasurer_edit_share_request(
  p_request_id uuid, p_reference_no text, p_notes text, p_reason text
)
returns setof public.share_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_by text := public.assert_treasurer_reason(p_reason, 5);
  v_request public.share_requests;
begin
  select * into v_request from public.share_requests where id = p_request_id for update;
  if not found then raise exception 'Share request not found.'; end if;
  if v_request.voided then raise exception 'Voided share requests cannot be edited.'; end if;

  return query
  update public.share_requests
  set reference_no = nullif(btrim(coalesce(p_reference_no, '')), ''),
      notes = nullif(btrim(coalesce(p_notes, '')), ''),
      edited_at = now(), edited_by = v_by, edit_reason = btrim(p_reason)
  where id = p_request_id
  returning *;
end;
$$;

create or replace function public.treasurer_void_share_request(p_request_id uuid, p_reason text)
returns setof public.share_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_by text := public.assert_treasurer_reason(p_reason, 10);
  v_request public.share_requests;
  v_committed numeric;
begin
  select * into v_request from public.share_requests where id = p_request_id for update;
  if not found then raise exception 'Share request not found.'; end if;
  if v_request.voided then raise exception 'This share request is already voided.'; end if;
  if v_request.status not in ('pending', 'approved') then
    raise exception 'A % share request has nothing to void.', v_request.status;
  end if;

  if v_request.status = 'approved' then
    if v_request.fund_entry_id is null then
      raise exception 'This approved request has no linked ledger row, so it cannot be voided safely.';
    end if;

    if v_request.request_type = 'committed' then
      select coalesce(committed_shares, 0) into v_committed
      from public.profiles where id = v_request.member_id for update;
      if coalesce(v_committed, 0) < v_request.shares_count then
        raise exception 'Some of these committed shares were already settled, so this request can no longer be voided.';
      end if;
      update public.profiles
      set committed_shares = committed_shares - v_request.shares_count,
          committed_capital = greatest(
            0, committed_capital - round(v_request.shares_count * v_request.per_share_value, 2))
      where id = v_request.member_id;
    end if;

    perform public.void_linked_fund_entry(
      v_request.fund_entry_id,
      null,
      case when v_request.request_type = 'committed'
        then coalesce(nullif(v_request.advance_interest_amount, 0), v_request.amount)
        else v_request.amount end,
      v_request.member_id,
      'Share request voided: ' || btrim(p_reason), v_by);
  end if;

  return query
  update public.share_requests
  set voided = true, voided_at = now(), voided_by = v_by, void_reason = btrim(p_reason),
      status = case when status = 'pending' then 'cancelled' else status end
  where id = p_request_id
  returning *;
end;
$$;

revoke all on function public.treasurer_void_loan(uuid, text, uuid) from public, anon;
revoke all on function public.treasurer_void_loan_payment(uuid, text, uuid) from public, anon;
revoke all on function public.treasurer_edit_share_request(uuid, text, text, text) from public, anon;
revoke all on function public.treasurer_void_share_request(uuid, text) from public, anon;
grant execute on function public.treasurer_void_loan(uuid, text, uuid) to authenticated;
grant execute on function public.treasurer_void_loan_payment(uuid, text, uuid) to authenticated;
grant execute on function public.treasurer_edit_share_request(uuid, text, text, text) to authenticated;
grant execute on function public.treasurer_void_share_request(uuid, text) to authenticated;

-- 4. Tie-out checks -----------------------------------------------------------
-- Stored loan balances vs the payment ledger. Both drift columns must be 0.00.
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

alter view public.v_loan_reconciliation set (security_invoker = true);
revoke all on public.v_loan_reconciliation from public, anon;
grant select on public.v_loan_reconciliation to authenticated;

-- Every peso collected on loans should appear in the ledger as a repayment.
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
stable
security definer
set search_path = public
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
    round(inflows, 2), round(outflows, 2), round(inflows - outflows, 2),
    round(paid, 2), round(repaid, 2), round(repaid - paid, 2)
  from totals;
end;
$$;
revoke all on function public.treasury_cash_reconciliation() from public, anon;
grant execute on function public.treasury_cash_reconciliation() to authenticated;

-- 5. Tell the API about the new columns straight away.
notify pgrst, 'reload schema';
