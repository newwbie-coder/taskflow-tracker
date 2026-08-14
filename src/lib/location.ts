import { supabase } from '@/integrations/supabase/client';
import { getCurrentPosition, requestLocationPermission } from '@/lib/native';

export type LocationEventType =
  | 'task_start'
  | 'task_end'
  | 'attendance'
  | 'live_sample'
  | 'busy_start'
  | 'busy_end';

export async function recordLocationPing(params: {
  employeeId: string;
  eventType: LocationEventType;
  taskId?: string | null;
}): Promise<boolean> {
  const allowed = await requestLocationPermission();
  if (!allowed) return false;

  const point = await getCurrentPosition();
  if (!point) return false;

  const db = supabase as any;
  const { error } = await db.from('location_pings').insert({
    employee_id: params.employeeId,
    task_id: params.taskId || null,
    lat: point.lat,
    lng: point.lng,
    accuracy: point.accuracy,
    event_type: params.eventType,
    captured_at: new Date().toISOString(),
  });
  if (error) {
    console.warn('location ping failed', error.message);
    return false;
  }
  return true;
}
