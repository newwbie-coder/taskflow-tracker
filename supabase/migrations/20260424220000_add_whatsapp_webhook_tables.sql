CREATE TABLE IF NOT EXISTS public.whatsapp_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  phone_e164 TEXT NOT NULL UNIQUE,
  active_task_id UUID REFERENCES public.tasks(id) ON DELETE SET NULL,
  last_message_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.processed_wa_messages (
  message_id TEXT PRIMARY KEY,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS whatsapp_sessions_phone_e164_idx
ON public.whatsapp_sessions (phone_e164);

CREATE INDEX IF NOT EXISTS whatsapp_sessions_active_task_id_idx
ON public.whatsapp_sessions (active_task_id);

ALTER TABLE public.whatsapp_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.processed_wa_messages ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS update_whatsapp_sessions_updated_at ON public.whatsapp_sessions;
CREATE TRIGGER update_whatsapp_sessions_updated_at
BEFORE UPDATE ON public.whatsapp_sessions
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Read-only diagnostics for leadership roles. No direct client writes.
CREATE POLICY "Owners can view whatsapp sessions"
ON public.whatsapp_sessions
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'owner'));

CREATE POLICY "Managers can view whatsapp sessions"
ON public.whatsapp_sessions
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'manager'));

CREATE POLICY "Owners can view processed wa messages"
ON public.processed_wa_messages
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'owner'));
