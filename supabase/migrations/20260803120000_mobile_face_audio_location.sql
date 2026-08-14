-- Mobile features: face attendance, task audio, location pings

-- Tasks: optional audio description path in Storage
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS audio_path TEXT;

-- Attendance: face proof + allow mobile_face source
ALTER TABLE public.attendance_entries
  ADD COLUMN IF NOT EXISTS proof_image_path TEXT;

ALTER TABLE public.attendance_entries
  DROP CONSTRAINT IF EXISTS attendance_entries_source_check;

ALTER TABLE public.attendance_entries
  ADD CONSTRAINT attendance_entries_source_check
  CHECK (source IN (
    'manual_employee',
    'manual_manager',
    'biometric',
    'biometric_csv',
    'biometric_api',
    'mobile_face'
  ));

-- Face enrollments (one active enrollment per employee)
CREATE TABLE IF NOT EXISTS public.face_enrollments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  embedding TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS face_enrollments_employee_id_idx
  ON public.face_enrollments (employee_id);

ALTER TABLE public.face_enrollments ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER update_face_enrollments_updated_at
BEFORE UPDATE ON public.face_enrollments
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE POLICY "Employees can view own face enrollment"
ON public.face_enrollments FOR SELECT TO authenticated
USING (auth.uid() = employee_id);

CREATE POLICY "Employees can insert own face enrollment"
ON public.face_enrollments FOR INSERT TO authenticated
WITH CHECK (auth.uid() = employee_id);

CREATE POLICY "Employees can update own face enrollment"
ON public.face_enrollments FOR UPDATE TO authenticated
USING (auth.uid() = employee_id)
WITH CHECK (auth.uid() = employee_id);

CREATE POLICY "Managers can view team face enrollments"
ON public.face_enrollments FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'manager') AND public.is_manager_of(auth.uid(), employee_id));

CREATE POLICY "Owners can view all face enrollments"
ON public.face_enrollments FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'owner'));

CREATE POLICY "Owners can manage all face enrollments"
ON public.face_enrollments FOR ALL TO authenticated
USING (public.has_role(auth.uid(), 'owner'))
WITH CHECK (public.has_role(auth.uid(), 'owner'));

-- Location pings (on-duty working only; enforced in app)
CREATE TABLE IF NOT EXISTS public.location_pings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  task_id UUID REFERENCES public.tasks(id) ON DELETE SET NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  accuracy DOUBLE PRECISION,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  event_type TEXT NOT NULL CHECK (event_type IN ('task_start', 'task_end', 'attendance', 'live_sample', 'busy_start', 'busy_end')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS location_pings_employee_captured_idx
  ON public.location_pings (employee_id, captured_at DESC);

CREATE INDEX IF NOT EXISTS location_pings_task_id_idx
  ON public.location_pings (task_id);

ALTER TABLE public.location_pings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Employees can view own location pings"
ON public.location_pings FOR SELECT TO authenticated
USING (auth.uid() = employee_id);

CREATE POLICY "Employees can insert own location pings"
ON public.location_pings FOR INSERT TO authenticated
WITH CHECK (auth.uid() = employee_id);

CREATE POLICY "Managers can view team location pings"
ON public.location_pings FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'manager') AND public.is_manager_of(auth.uid(), employee_id));

CREATE POLICY "Owners can view all location pings"
ON public.location_pings FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'owner'));

-- Storage buckets
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('task-audio', 'task-audio', false, 10485760, ARRAY['audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/x-m4a']),
  ('face-enrollments', 'face-enrollments', false, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

-- task-audio policies
CREATE POLICY "Authenticated can upload task audio"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'task-audio');

CREATE POLICY "Authenticated can update own task audio uploads"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'task-audio' AND auth.uid()::text = (storage.foldername(name))[1])
WITH CHECK (bucket_id = 'task-audio' AND auth.uid()::text = (storage.foldername(name))[1]);

CREATE POLICY "Authenticated can read task audio"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'task-audio');

CREATE POLICY "Owners can delete task audio"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'task-audio' AND public.has_role(auth.uid(), 'owner'));

-- face-enrollments policies
CREATE POLICY "Employees can upload own face images"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'face-enrollments'
  AND auth.uid()::text = (storage.foldername(name))[1]
);

CREATE POLICY "Employees can update own face images"
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'face-enrollments'
  AND auth.uid()::text = (storage.foldername(name))[1]
)
WITH CHECK (
  bucket_id = 'face-enrollments'
  AND auth.uid()::text = (storage.foldername(name))[1]
);

CREATE POLICY "Employees can read own face images"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'face-enrollments'
  AND auth.uid()::text = (storage.foldername(name))[1]
);

CREATE POLICY "Managers can read team face images"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'face-enrollments'
  AND public.has_role(auth.uid(), 'manager')
  AND public.is_manager_of(auth.uid(), ((storage.foldername(name))[1])::uuid)
);

CREATE POLICY "Owners can read all face images"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'face-enrollments'
  AND public.has_role(auth.uid(), 'owner')
);
