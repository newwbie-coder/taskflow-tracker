CREATE TABLE IF NOT EXISTS public.recurring_shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_time > start_time)
);

CREATE TABLE IF NOT EXISTS public.attendance_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  attendance_date DATE NOT NULL,
  entry_time TIMESTAMPTZ NOT NULL DEFAULT now(),
  marked_by UUID NOT NULL REFERENCES auth.users(id),
  source TEXT NOT NULL DEFAULT 'manual_employee' CHECK (source IN ('manual_employee', 'manual_manager', 'biometric')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (employee_id, attendance_date)
);

CREATE INDEX IF NOT EXISTS recurring_shifts_employee_id_idx ON public.recurring_shifts (employee_id);
CREATE INDEX IF NOT EXISTS attendance_entries_employee_date_idx ON public.attendance_entries (employee_id, attendance_date);

ALTER TABLE public.recurring_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_entries ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER update_recurring_shifts_updated_at
BEFORE UPDATE ON public.recurring_shifts
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TRIGGER update_attendance_entries_updated_at
BEFORE UPDATE ON public.attendance_entries
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE POLICY "Employees can view own recurring shifts"
ON public.recurring_shifts
FOR SELECT
TO authenticated
USING (auth.uid() = employee_id);

CREATE POLICY "Managers can view team recurring shifts"
ON public.recurring_shifts
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'manager') AND public.is_manager_of(auth.uid(), employee_id));

CREATE POLICY "Owners can view all recurring shifts"
ON public.recurring_shifts
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'owner'));

CREATE POLICY "Managers can manage team recurring shifts"
ON public.recurring_shifts
FOR ALL
TO authenticated
USING (public.has_role(auth.uid(), 'manager') AND public.is_manager_of(auth.uid(), employee_id))
WITH CHECK (public.has_role(auth.uid(), 'manager') AND public.is_manager_of(auth.uid(), employee_id));

CREATE POLICY "Owners can manage all recurring shifts"
ON public.recurring_shifts
FOR ALL
TO authenticated
USING (public.has_role(auth.uid(), 'owner'))
WITH CHECK (public.has_role(auth.uid(), 'owner'));

CREATE POLICY "Employees can view own attendance"
ON public.attendance_entries
FOR SELECT
TO authenticated
USING (auth.uid() = employee_id);

CREATE POLICY "Managers can view team attendance"
ON public.attendance_entries
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'manager') AND public.is_manager_of(auth.uid(), employee_id));

CREATE POLICY "Owners can view all attendance"
ON public.attendance_entries
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'owner'));

CREATE POLICY "Employees can mark own attendance"
ON public.attendance_entries
FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = employee_id AND auth.uid() = marked_by);

CREATE POLICY "Managers can mark team attendance"
ON public.attendance_entries
FOR INSERT
TO authenticated
WITH CHECK (public.has_role(auth.uid(), 'manager') AND auth.uid() = marked_by AND public.is_manager_of(auth.uid(), employee_id));

CREATE POLICY "Owners can mark attendance for anyone"
ON public.attendance_entries
FOR INSERT
TO authenticated
WITH CHECK (public.has_role(auth.uid(), 'owner') AND auth.uid() = marked_by);

CREATE POLICY "Employees can update own attendance"
ON public.attendance_entries
FOR UPDATE
TO authenticated
USING (auth.uid() = employee_id)
WITH CHECK (auth.uid() = employee_id);

CREATE POLICY "Managers can update team attendance"
ON public.attendance_entries
FOR UPDATE
TO authenticated
USING (public.has_role(auth.uid(), 'manager') AND public.is_manager_of(auth.uid(), employee_id))
WITH CHECK (public.has_role(auth.uid(), 'manager') AND public.is_manager_of(auth.uid(), employee_id));

CREATE POLICY "Owners can update all attendance"
ON public.attendance_entries
FOR UPDATE
TO authenticated
USING (public.has_role(auth.uid(), 'owner'))
WITH CHECK (public.has_role(auth.uid(), 'owner'));
