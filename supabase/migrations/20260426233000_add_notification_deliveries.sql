CREATE TABLE IF NOT EXISTS public.notification_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id UUID REFERENCES public.tasks(id) ON DELETE SET NULL,
  employee_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  channel TEXT NOT NULL DEFAULT 'whatsapp' CHECK (channel IN ('whatsapp')),
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed')),
  message_body TEXT,
  provider_response JSONB,
  error_text TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS notification_deliveries_task_id_idx
ON public.notification_deliveries (task_id);

CREATE INDEX IF NOT EXISTS notification_deliveries_employee_id_idx
ON public.notification_deliveries (employee_id);

CREATE INDEX IF NOT EXISTS notification_deliveries_created_at_idx
ON public.notification_deliveries (created_at DESC);

ALTER TABLE public.notification_deliveries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Owners can view notification deliveries"
ON public.notification_deliveries
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'owner'));

CREATE POLICY "Managers can view notification deliveries"
ON public.notification_deliveries
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'manager'));
