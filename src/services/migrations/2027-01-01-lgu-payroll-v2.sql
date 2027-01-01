-- LGU Payroll v2: Employee Statutory/Bank IDs (LBP ATM, TIN, GSIS BP, Pag-IBIG MID, PhilHealth)
-- + Group-scoped Official LGU Signatories for ObR (Annex A), DV (Annex B), JEV, and LBP Bank Advice.

ALTER TABLE public.payroll_employees
  ADD COLUMN IF NOT EXISTS lbp_account_no text NULL,
  ADD COLUMN IF NOT EXISTS tin text NULL,
  ADD COLUMN IF NOT EXISTS gsis_bp_no text NULL,
  ADD COLUMN IF NOT EXISTS pagibig_mid text NULL,
  ADD COLUMN IF NOT EXISTS philhealth_no text NULL;

CREATE TABLE IF NOT EXISTS public.payroll_signatories (
  group_id uuid PRIMARY KEY REFERENCES public.groups(id) ON DELETE CASCADE,
  lgu_name text NOT NULL DEFAULT 'LOCAL GOVERNMENT OF NAAWAN',
  province text NOT NULL DEFAULT 'Province of Misamis Oriental',
  municipality text NOT NULL DEFAULT 'Naawan, Misamis Oriental',
  bank_name text NOT NULL DEFAULT 'LAND BANK OF THE PHILIPPINES',
  bank_branch text NOT NULL DEFAULT 'Cagayan de Oro City',
  mayor_name text NOT NULL DEFAULT 'DENNIS L. ROA',
  mayor_title text NOT NULL DEFAULT 'Municipal Mayor',
  vice_mayor_name text NOT NULL DEFAULT 'ALLAN B. ROA',
  vice_mayor_title text NOT NULL DEFAULT 'Municipal Vice Mayor',
  budget_officer_name text NOT NULL DEFAULT 'EVELIA G. LARGO',
  budget_officer_title text NOT NULL DEFAULT 'Municipal Budget Officer',
  accountant_name text NOT NULL DEFAULT 'SEIGRED SHANE G. CAUDOR',
  accountant_title text NOT NULL DEFAULT 'Municipal Accountant',
  treasurer_name text NOT NULL DEFAULT 'SUSAN B. RAMOS',
  treasurer_title text NOT NULL DEFAULT 'Municipal Treasurer',
  prepared_by_name text NOT NULL DEFAULT 'EVELIA G. LARGO',
  prepared_by_title text NOT NULL DEFAULT 'Payroll Officer / MBO',
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.payroll_signatories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payroll_signatories_manage_treasurer ON public.payroll_signatories;
CREATE POLICY payroll_signatories_manage_treasurer
  ON public.payroll_signatories FOR ALL
  USING (group_id IS NOT NULL AND is_group_treasurer(group_id))
  WITH CHECK (group_id IS NOT NULL AND is_group_treasurer(group_id));
