import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { captureSelfie } from '@/lib/native';
import { recordLocationPing } from '@/lib/location';

async function uploadFaceImage(userId: string, blob: Blob, kind: 'enroll' | 'punch') {
  const ext = blob.type.includes('png') ? 'png' : 'jpg';
  const path =
    kind === 'enroll'
      ? `${userId}/enroll.${ext}`
      : `${userId}/punches/${Date.now()}.${ext}`;

  const { error } = await supabase.storage.from('face-enrollments').upload(path, blob, {
    contentType: blob.type || 'image/jpeg',
    upsert: kind === 'enroll',
  });
  if (error) throw error;
  return path;
}

export function useFaceEnrollment() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['face-enrollment', user?.id],
    queryFn: async () => {
      const db = supabase as any;
      const { data, error } = await db
        .from('face_enrollments')
        .select('id, employee_id, storage_path, created_at, updated_at')
        .eq('employee_id', user!.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!user,
  });
}

export function useEnrollFace() {
  const qc = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async () => {
      if (!user) throw new Error('You must be logged in');
      const photo = await captureSelfie();
      const path = await uploadFaceImage(user.id, photo.blob, 'enroll');
      const { data, error } = await supabase.functions.invoke('face-verify', {
        body: { action: 'enroll', storage_path: path },
      });
      if (error) throw error;
      if (!data?.ok) throw new Error(data?.error || 'Enrollment failed');
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['face-enrollment'] });
    },
  });
}

export function useFacePunch() {
  const qc = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async ({ mode, note }: { mode: 'entry' | 'exit'; note?: string }) => {
      if (!user) throw new Error('You must be logged in');
      const photo = await captureSelfie();
      const path = await uploadFaceImage(user.id, photo.blob, 'punch');
      const { data, error } = await supabase.functions.invoke('face-verify', {
        body: { action: 'verify', storage_path: path, mode, note: note || null },
      });
      if (error) throw error;
      if (data?.matched === false) {
        throw new Error(data?.error || 'Face not recognized');
      }
      if (!data?.ok) throw new Error(data?.error || 'Face verification failed');

      await recordLocationPing({
        employeeId: user.id,
        eventType: 'attendance',
      });

      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['attendance-today'] });
      qc.invalidateQueries({ queryKey: ['location-pings'] });
    },
  });
}
