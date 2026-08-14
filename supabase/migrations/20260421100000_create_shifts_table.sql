CREATE TABLE public.shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  shift_start TIMESTAMPTZ NOT NULL,
  shift_end TIMESTAMPTZ,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'biometric_csv', 'biometric_api')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.shifts ENABLE ROW LEVEL SECURITY;

CREATE INDEX shifts_employee_id_date_idx ON public.shifts (employee_id, date);

CREATE POLICY "Employees can view own shifts"
ON public.shifts
FOR SELECT
TO authenticated
USING (auth.uid() = employee_id);

CREATE POLICY "Managers can view team shifts"
ON public.shifts
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'manager')
  AND public.is_manager_of(auth.uid(), employee_id)
);

CREATE POLICY "Owners can view all shifts"
ON public.shifts
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'owner'));

CREATE POLICY "Owners can manage all shifts"
ON public.shifts
FOR ALL
TO authenticated
USING (public.has_role(auth.uid(), 'owner'))
WITH CHECK (public.has_role(auth.uid(), 'owner'));

CREATE POLICY "Managers can insert team shifts"
ON public.shifts
FOR INSERT
TO authenticated
WITH CHECK (
  public.has_role(auth.uid(), 'manager')
  AND public.is_manager_of(auth.uid(), employee_id)
);

CREATE POLICY "Managers can update team shifts"
ON public.shifts
FOR UPDATE
TO authenticated
USING (
  public.has_role(auth.uid(), 'manager')
  AND public.is_manager_of(auth.uid(), employee_id)
)
WITH CHECK (
  public.has_role(auth.uid(), 'manager')
  AND public.is_manager_of(auth.uid(), employee_id)
);
