CREATE TABLE IF NOT EXISTS public.efficiency_scores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  tasks_completed INTEGER NOT NULL DEFAULT 0,
  tasks_with_expected INTEGER NOT NULL DEFAULT 0,
  avg_score NUMERIC,
  total_active_seconds INTEGER NOT NULL DEFAULT 0,
  total_idle_seconds INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (employee_id, date)
);

CREATE INDEX IF NOT EXISTS efficiency_scores_date_idx
ON public.efficiency_scores (date DESC);

CREATE INDEX IF NOT EXISTS efficiency_scores_employee_idx
ON public.efficiency_scores (employee_id, date DESC);

ALTER TABLE public.efficiency_scores ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Employees can view own efficiency scores"
ON public.efficiency_scores
FOR SELECT
TO authenticated
USING (auth.uid() = employee_id);

CREATE POLICY "Managers can view team efficiency scores"
ON public.efficiency_scores
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'manager')
  AND EXISTS (
    SELECT 1
    FROM public.team_members tm
    WHERE tm.manager_id = auth.uid()
      AND tm.employee_id = efficiency_scores.employee_id
  )
);

CREATE POLICY "Owners can view all efficiency scores"
ON public.efficiency_scores
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'owner'));
