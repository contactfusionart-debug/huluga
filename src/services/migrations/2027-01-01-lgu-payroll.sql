-- LGU Semi-Monthly General Payroll + Remittance + NECCO Coop Sync tables
-- Group-scoped with strict RLS via is_group_treasurer(group_id)

CREATE TABLE IF NOT EXISTS public.payroll_employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  member_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  employee_no integer NOT NULL DEFAULT 0,
  full_name text NOT NULL,
  position text NULL,
  office text NOT NULL DEFAULT 'Local',
  monthly_salary numeric(14,2) NOT NULL DEFAULT 0,
  pera numeric(14,2) NOT NULL DEFAULT 2000,
  rata numeric(14,2) NOT NULL DEFAULT 0,
  withholding_tax numeric(14,2) NOT NULL DEFAULT 0,
  pagibig_ps numeric(14,2) NOT NULL DEFAULT 200,
  pagibig_gs numeric(14,2) NOT NULL DEFAULT 200,
  gsis_exempt boolean NOT NULL DEFAULT false,
  phic_exempt boolean NOT NULL DEFAULT false,
  recurring_deductions jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payroll_employees_group_office
  ON public.payroll_employees (group_id, office, employee_no);

CREATE TABLE IF NOT EXISTS public.payroll_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  period_key text NOT NULL,
  period_label text NOT NULL,
  payroll_kind text NOT NULL DEFAULT 'semi_monthly' CHECK (payroll_kind IN ('semi_monthly', 'midyear', 'yearend', 'pei', 'praise')),
  cutoff text NOT NULL DEFAULT '1-15' CHECK (cutoff IN ('1-15', '16-31', 'bonus')),
  pay_date date NOT NULL DEFAULT CURRENT_DATE,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'finalized')),
  necco_synced_at timestamptz NULL,
  necco_synced_by text NULL,
  notes text NULL,
  created_by text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payroll_runs_group_date
  ON public.payroll_runs (group_id, pay_date DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS public.payroll_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  run_id uuid NOT NULL REFERENCES public.payroll_runs(id) ON DELETE CASCADE,
  employee_id uuid NULL REFERENCES public.payroll_employees(id) ON DELETE SET NULL,
  member_id uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  employee_no integer NOT NULL DEFAULT 0,
  employee_name text NOT NULL,
  position text NULL,
  office text NOT NULL DEFAULT 'Local',
  monthly_salary numeric(14,2) NOT NULL DEFAULT 0,
  amount_earned numeric(14,2) NOT NULL DEFAULT 0,
  pera numeric(14,2) NOT NULL DEFAULT 0,
  rata numeric(14,2) NOT NULL DEFAULT 0,
  withholding_tax numeric(14,2) NOT NULL DEFAULT 0,
  phic_ps numeric(14,2) NOT NULL DEFAULT 0,
  phic_gs numeric(14,2) NOT NULL DEFAULT 0,
  gsis_ps numeric(14,2) NOT NULL DEFAULT 0,
  gsis_gs numeric(14,2) NOT NULL DEFAULT 0,
  gsis_ecc numeric(14,2) NOT NULL DEFAULT 0,
  pagibig_ps numeric(14,2) NOT NULL DEFAULT 0,
  pagibig_gs numeric(14,2) NOT NULL DEFAULT 0,
  deductions jsonb NOT NULL DEFAULT '{}'::jsonb,
  necco_deduction numeric(14,2) NOT NULL DEFAULT 0,
  total_deductions numeric(14,2) NOT NULL DEFAULT 0,
  net_received numeric(14,2) NOT NULL DEFAULT 0,
  necco_posted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payroll_entries_run_office
  ON public.payroll_entries (run_id, office, employee_no);

ALTER TABLE public.payroll_employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payroll_employees_manage_treasurer ON public.payroll_employees;
CREATE POLICY payroll_employees_manage_treasurer
  ON public.payroll_employees FOR ALL
  USING (group_id IS NOT NULL AND is_group_treasurer(group_id))
  WITH CHECK (group_id IS NOT NULL AND is_group_treasurer(group_id));

DROP POLICY IF EXISTS payroll_runs_manage_treasurer ON public.payroll_runs;
CREATE POLICY payroll_runs_manage_treasurer
  ON public.payroll_runs FOR ALL
  USING (group_id IS NOT NULL AND is_group_treasurer(group_id))
  WITH CHECK (group_id IS NOT NULL AND is_group_treasurer(group_id));

DROP POLICY IF EXISTS payroll_entries_manage_treasurer ON public.payroll_entries;
CREATE POLICY payroll_entries_manage_treasurer
  ON public.payroll_entries FOR ALL
  USING (group_id IS NOT NULL AND is_group_treasurer(group_id))
  WITH CHECK (group_id IS NOT NULL AND is_group_treasurer(group_id));
