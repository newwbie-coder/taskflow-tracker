CREATE TABLE IF NOT EXISTS public.untracked_work_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  start_time TIMESTAMPTZ NOT NULL DEFAULT now(),
  end_time TIMESTAMPTZ,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'whatsapp')),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS untracked_work_logs_employee_id_idx
ON public.untracked_work_logs (employee_id, start_time DESC);

ALTER TABLE public.untracked_work_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Employees can view own untracked logs"
ON public.untracked_work_logs
FOR SELECT
TO authenticated
USING (auth.uid() = employee_id);

CREATE POLICY "Employees can insert own untracked logs"
ON public.untracked_work_logs
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = employee_id);

CREATE POLICY "Employees can update own untracked logs"
ON public.untracked_work_logs
FOR UPDATE
TO authenticated
USING (auth.uid() = employee_id)
WITH CHECK (auth.uid() = employee_id);

CREATE POLICY "Managers can view team untracked logs"
ON public.untracked_work_logs
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'manager')
  AND EXISTS (
    SELECT 1
    FROM public.team_members tm
    WHERE tm.manager_id = auth.uid()
      AND tm.employee_id = untracked_work_logs.employee_id
  )
);

CREATE POLICY "Owners can view all untracked logs"
ON public.untracked_work_logs
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'owner'));
