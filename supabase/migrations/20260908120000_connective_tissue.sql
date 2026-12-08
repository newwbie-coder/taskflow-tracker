-- Cancelled tasks, employee notes/blockers, sanctioned break, privacy consent, invites.

ALTER TABLE public.tasks DROP CONSTRAINT IF EXISTS tasks_status_check;
ALTER TABLE public.tasks
  ADD CONSTRAINT tasks_status_check
  CHECK (status IN ('pending', 'in_progress', 'completed', 'paused', 'cancelled'));

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS employee_note TEXT,
  ADD COLUMN IF NOT EXISTS blocked BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.untracked_work_logs
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'busy';

ALTER TABLE public.untracked_work_logs DROP CONSTRAINT IF EXISTS untracked_work_logs_kind_check;
ALTER TABLE public.untracked_work_logs
  ADD CONSTRAINT untracked_work_logs_kind_check
  CHECK (kind IN ('busy', 'break'));

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS privacy_consented_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  full_name TEXT,
  role TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'employee')),
  invited_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  manager_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'failed')),
  error_text TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS invites_email_idx ON public.invites (email);
CREATE INDEX IF NOT EXISTS invites_invited_by_idx ON public.invites (invited_by, created_at DESC);

ALTER TABLE public.invites ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners can view all invites"
ON public.invites FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'owner'));

CREATE POLICY "Managers can view own invites"
ON public.invites FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'manager') AND invited_by = auth.uid());

CREATE POLICY "Owners can insert invites"
ON public.invites FOR INSERT TO authenticated
WITH CHECK (public.has_role(auth.uid(), 'owner'));

CREATE POLICY "Managers can insert employee invites"
ON public.invites FOR INSERT TO authenticated
WITH CHECK (
  public.has_role(auth.uid(), 'manager')
  AND invited_by = auth.uid()
  AND role = 'employee'
);
