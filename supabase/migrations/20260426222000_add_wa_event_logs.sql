CREATE TABLE IF NOT EXISTS public.wa_event_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id TEXT,
  employee_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  phone_e164 TEXT,
  command_text TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('processed', 'ignored', 'error')),
  error_text TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS wa_event_logs_message_id_idx
ON public.wa_event_logs (message_id);

CREATE INDEX IF NOT EXISTS wa_event_logs_created_at_idx
ON public.wa_event_logs (created_at DESC);

ALTER TABLE public.wa_event_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners can view wa event logs"
ON public.wa_event_logs
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'owner'));

CREATE POLICY "Managers can view wa event logs"
ON public.wa_event_logs
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'manager'));
