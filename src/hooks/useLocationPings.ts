import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

function getLocalDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function useTodayLocationPings() {
  const { user, isOwner, isManager } = useAuth();
  const today = getLocalDateString();

  return useQuery({
    queryKey: ['location-pings', 'today', user?.id, isOwner, isManager, today],
    queryFn: async () => {
      if (!user) return [];
      const start = new Date(`${today}T00:00:00`);
      const end = new Date(`${today}T23:59:59.999`);

      const db = supabase as any;
      let employeeIds: string[] | null = null;

      if (!isOwner) {
        if (isManager) {
          const { data: team } = await db
            .from('team_members')
            .select('employee_id')
            .eq('manager_id', user.id);
          employeeIds = (team || []).map((t: any) => t.employee_id);
          if (employeeIds.length === 0) return [];
        } else {
          employeeIds = [user.id];
        }
      }

      let query = db
        .from('location_pings')
        .select('id, employee_id, task_id, lat, lng, accuracy, captured_at, event_type')
        .gte('captured_at', start.toISOString())
        .lte('captured_at', end.toISOString())
        .order('captured_at', { ascending: false })
        .limit(200);

      if (employeeIds) query = query.in('employee_id', employeeIds);

      const { data, error } = await query;
      if (error) throw error;

      const rows = data || [];
      if (rows.length === 0) return [];

      const ids = [...new Set(rows.map((r: any) => r.employee_id))];
      const { data: profiles } = await supabase.from('profiles').select('id, full_name').in('id', ids);
      const nameMap = new Map((profiles || []).map((p: any) => [p.id, p.full_name || 'Unknown']));

      return rows.map((r: any) => ({
        ...r,
        employee_name: nameMap.get(r.employee_id) || 'Unknown',
      }));
    },
    enabled: !!user,
    refetchInterval: 60_000,
  });
}
