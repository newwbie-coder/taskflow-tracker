import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

export function useMyTasks() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['my-tasks', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tasks')
        .select('*, task_templates(title, category_id, expected_duration_minutes, categories(name))')
        .eq('assigned_to', user!.id)
        .in('status', ['pending', 'in_progress', 'paused'])
        .order('queue_order', { ascending: true });
      if (error) throw error;
      return data;
    },
    enabled: !!user,
    refetchInterval: 10000,
  });
}

export function useCompletedTasks() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['completed-tasks', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tasks')
        .select('*, task_templates(title, category_id, expected_duration_minutes, categories(name))')
        .eq('assigned_to', user!.id)
        .eq('status', 'completed')
        .order('end_time', { ascending: false })
        .limit(20);
      if (error) throw error;
      return data;
    },
    enabled: !!user,
  });
}

export function useStartTask() {
  const qc = useQueryClient();
  const { user, isOwner } = useAuth();
  return useMutation({
    mutationFn: async (taskId: string) => {
      // End any open idle log (skip for owners)
      if (!isOwner) {
        const { data: openIdle } = await supabase
          .from('idle_logs')
          .select('id')
          .eq('employee_id', user!.id)
          .is('idle_end_time', null)
          .limit(1);
        if (openIdle && openIdle.length > 0) {
          const now = new Date().toISOString();
          for (const idle of openIdle) {
            await supabase.from('idle_logs').update({
              idle_end_time: now,
              idle_duration_seconds: null,
            }).eq('id', idle.id);
          }
        }
      }

      const { error } = await supabase
        .from('tasks')
        .update({ status: 'in_progress', start_time: new Date().toISOString() })
        .eq('id', taskId);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-tasks'] });
      qc.invalidateQueries({ queryKey: ['idle-logs'] });
    },
  });
}

export function useEndTask() {
  const qc = useQueryClient();
  const { user, isOwner } = useAuth();
  return useMutation({
    mutationFn: async ({ taskId, startTime }: { taskId: string; startTime: string }) => {
      const endTime = new Date();
      const duration = Math.round((endTime.getTime() - new Date(startTime).getTime()) / 1000);
      const { error } = await supabase
        .from('tasks')
        .update({
          status: 'completed',
          end_time: endTime.toISOString(),
          duration_seconds: duration,
        })
        .eq('id', taskId);
      if (error) throw error;

      // Start idle log (skip for owners)
      if (!isOwner) {
        await supabase.from('idle_logs').insert({
          employee_id: user!.id,
          idle_start_time: endTime.toISOString(),
        });
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-tasks'] });
      qc.invalidateQueries({ queryKey: ['completed-tasks'] });
      qc.invalidateQueries({ queryKey: ['idle-logs'] });
    },
  });
}

export function useTaskTemplates() {
  return useQuery({
    queryKey: ['task-templates'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('task_templates')
        .select('*, categories(name)')
        .order('title');
      if (error) throw error;
      return data;
    },
  });
}

export function useCategories() {
  return useQuery({
    queryKey: ['categories'],
    queryFn: async () => {
      const { data, error } = await supabase.from('categories').select('*').order('name');
      if (error) throw error;
      return data;
    },
  });
}

export function useTeamTasks(managerId?: string) {
  const { user, isOwner } = useAuth();
  return useQuery({
    queryKey: ['team-tasks', managerId || user?.id, isOwner],
    queryFn: async () => {
      let query = supabase
        .from('tasks')
        .select('*, task_templates(title, categories(name))')
        .in('status', ['pending', 'in_progress', 'paused'])
        .order('updated_at', { ascending: false });

      if (!isOwner) {
        // Get team member IDs
        const { data: team } = await supabase
          .from('team_members')
          .select('employee_id')
          .eq('manager_id', user!.id);
        const ids = team?.map((t: any) => t.employee_id) || [];
        if (ids.length === 0) return [];
        query = query.in('assigned_to', ids);
      }

      const { data, error } = await query;
      if (error) throw error;
      
      // Fetch profile names for assigned employees
      if (data && data.length > 0) {
        const employeeIds = [...new Set(data.map((t: any) => t.assigned_to))];
        const { data: profiles } = await supabase
          .from('profiles')
          .select('id, full_name')
          .in('id', employeeIds);
        const profileMap = new Map(profiles?.map((p: any) => [p.id, p.full_name]) || []);
        return data.map((t: any) => ({ ...t, employee_name: profileMap.get(t.assigned_to) || 'Unknown' }));
      }
      return data;
    },
    enabled: !!user,
    refetchInterval: 10000,
  });
}

export function useReorderTasks() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (tasks: { id: string; queue_order: number }[]) => {
      for (const t of tasks) {
        const { error } = await supabase
          .from('tasks')
          .update({ queue_order: t.queue_order })
          .eq('id', t.id);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-tasks'] });
      qc.invalidateQueries({ queryKey: ['team-tasks'] });
    },
  });
}

export function useAllEmployees() {
  const { user, isOwner } = useAuth();
  return useQuery({
    queryKey: ['all-employees', isOwner],
    queryFn: async () => {
      if (isOwner) {
        const { data, error } = await supabase
          .from('profiles')
          .select('id, full_name, email')
          .order('full_name');
        if (error) throw error;
        return data;
      }
      // Manager: get team members
      const { data: team, error } = await supabase
        .from('team_members')
        .select('employee_id')
        .eq('manager_id', user!.id);
      if (error) throw error;
      const ids = team?.map((t: any) => t.employee_id) || [];
      if (ids.length === 0) return [];
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, full_name, email')
        .in('id', ids);
      return profiles || [];
    },
    enabled: !!user,
  });
}
