-- =============================================================================
-- Cooperative Fixed-Interest Loan Fields (NECCO Statement of Account Support)
-- Date: 2027-01-01
-- Adds optional fixed-schedule loan metadata to public.loans so Cooperative
-- groups can track fixed pre-computed interest (regular, midyear, eyeglass,
-- year-end, OTC, appliance), application numbers, and maturity due dates
-- alongside Huluga's default monthly-accrual loans.
-- Safe to run multiple times (idempotent).
-- =============================================================================

alter table public.loans
  add column if not exists interest_mode text not null default 'monthly'
    check (interest_mode in ('monthly', 'fixed')),
  add column if not exists scheduled_interest numeric(12, 2),
  add column if not exists loan_type text,
  add column if not exists application_no text,
  add column if not exists due_date date;

comment on column public.loans.interest_mode is
  'monthly = ongoing monthly percentage accrual on remaining principal (Huluga default); fixed = pre-computed scheduled interest balance (Cooperative SOA loans).';

comment on column public.loans.scheduled_interest is
  'Total fixed/pre-computed interest due over the life of the loan when interest_mode = ''fixed''.';

comment on column public.loans.loan_type is
  'Cooperative loan product label (e.g. regular, midyear, eyeglass, year end, #2-otc, appliance).';

comment on column public.loans.application_no is
  'External cooperative loan application/reference number from Statement of Account.';

comment on column public.loans.due_date is
  'Loan maturity / target due date (YYYY-MM-DD).';

-- Allow Cooperative fixed-schedule carry-forward loans where principal was already
-- settled in a prior year (principal_amount = 0) while scheduled_interest > 0 remains due.
alter table public.loans
  drop constraint if exists loans_principal_amount_check;

alter table public.loans
  add constraint loans_principal_amount_check
    check (
      principal_amount > 0
      or (interest_mode = 'fixed' and principal_amount >= 0 and coalesce(scheduled_interest, 0) > 0)
    );
