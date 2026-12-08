import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { recordLocationPing } from '@/lib/location';
import { toast } from 'sonner';

function mutationErrorToast(fallback: string) {
  return (err: unknown) => {
    const message = err instanceof Error ? err.message : fallback;
    toast.error(message || fallback);
  };
}

async function closeOpenIdleLogs(employeeId: string) {
  const now = new Date().toISOString();
  await supabase
    .from('idle_logs')
    .update({
      idle_end_time: now,
      idle_duration_seconds: null,
    })
    .eq('employee_id', employeeId)
    .is('idle_end_time', null);
}

async function ensureOpenIdleLog(employeeId: string, idleStartTime: string) {
  const { data: openIdle } = await supabase
    .from('idle_logs')
    .select('id')
    .eq('employee_id', employeeId)
    .is('idle_end_time', null)
    .limit(1);

  if (openIdle && openIdle.length > 0) return;

  await supabase.from('idle_logs').insert({
    employee_id: employeeId,
    idle_start_time: idleStartTime,
  });
}

function getPausedSecondsIncrement(pausedAt: string | null, nowIso: string) {
  if (!pausedAt) return 0;
  return Math.max(0, Math.round((new Date(nowIso).getTime() - new Date(pausedAt).getTime()) / 1000));
}

async function closeOpenBusyLogs(employeeId: string, nowIso: string) {
  await supabase
    .from('untracked_work_logs')
    .update({ end_time: nowIso })
    .eq('employee_id', employeeId)
    .is('end_time', null);
}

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

export function useBusyStatus() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['busy-status', user?.id],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from('untracked_work_logs')
        .select('id, start_time, end_time, kind')
        .eq('employee_id', user!.id)
        .is('end_time', null)
        .order('start_time', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!user,
    refetchInterval: 10000,
  });
}

export function useSetBusyMode() {
  const qc = useQueryClient();
  const { user, isOwner } = useAuth();
  return useMutation({
    mutationFn: async ({
      busy,
      note,
      kind = 'busy',
    }: {
      busy: boolean;
      note?: string;
      kind?: 'busy' | 'break';
    }) => {
      const nowIso = new Date().toISOString();

      if (busy) {
        const { error: pauseRunningError } = await supabase
          .from('tasks')
          .update({ status: 'paused', paused_at: nowIso })
          .eq('assigned_to', user!.id)
          .eq('status', 'in_progress');
        if (pauseRunningError) throw pauseRunningError;

        if (!isOwner) {
          await closeOpenIdleLogs(user!.id);
        }

        await closeOpenBusyLogs(user!.id, nowIso);

        const { error: insertError } = await (supabase as any).from('untracked_work_logs').insert({
          employee_id: user!.id,
          start_time: nowIso,
          source: 'manual',
          kind,
          note: note || null,
        });
        if (insertError) throw insertError;
        await recordLocationPing({
          employeeId: user!.id,
          eventType: kind === 'break' ? 'break_start' : 'busy_start',
        });
      } else {
        const { data: openLog } = await (supabase as any)
          .from('untracked_work_logs')
          .select('kind')
          .eq('employee_id', user!.id)
          .is('end_time', null)
          .limit(1)
          .maybeSingle();
        await closeOpenBusyLogs(user!.id, nowIso);
        await recordLocationPing({
          employeeId: user!.id,
          eventType: openLog?.kind === 'break' ? 'break_end' : 'busy_end',
        });

        if (!isOwner) {
          await ensureOpenIdleLog(user!.id, nowIso);
        }
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-tasks'] });
      qc.invalidateQueries({ queryKey: ['team-tasks'] });
      qc.invalidateQueries({ queryKey: ['idle-logs'] });
      qc.invalidateQueries({ queryKey: ['busy-status'] });
      qc.invalidateQueries({ queryKey: ['location-pings'] });
    },
    onError: mutationErrorToast('Could not update busy mode. Please try again.'),
  });
}

export function useStartTask() {
  const qc = useQueryClient();
  const { user, isOwner } = useAuth();
  return useMutation({
    mutationFn: async (taskId: string) => {
      const nowIso = new Date().toISOString();

      await closeOpenBusyLogs(user!.id, nowIso);

      // Ensure only one task is actively running at a time.
      const { error: pauseOthersError } = await supabase
        .from('tasks')
        .update({ status: 'paused' })
        .eq('assigned_to', user!.id)
        .eq('status', 'in_progress')
        .neq('id', taskId);
      if (pauseOthersError) throw pauseOthersError;

      // End any open idle log (skip for owners)
      if (!isOwner) {
        await closeOpenIdleLogs(user!.id);
      }

      const { data: existing, error: existingError } = await supabase
        .from('tasks')
        .select('status, start_time, paused_duration_seconds, paused_at')
        .eq('id', taskId)
        .single();
      if (existingError) throw existingError;

      const update: { status: 'in_progress'; start_time?: string; paused_duration_seconds?: number; paused_at?: null } = {
        status: 'in_progress',
      };
      if (!existing?.start_time) {
        update.start_time = nowIso;
      }
      if (existing?.status === 'paused') {
        const increment = getPausedSecondsIncrement(existing.paused_at || null, nowIso);
        update.paused_duration_seconds = (existing.paused_duration_seconds || 0) + increment;
        update.paused_at = null;
      }

      const { error } = await supabase
        .from('tasks')
        .update(update)
        .eq('id', taskId);
      if (error) throw error;

      await recordLocationPing({
        employeeId: user!.id,
        eventType: 'task_start',
        taskId,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-tasks'] });
      qc.invalidateQueries({ queryKey: ['idle-logs'] });
      qc.invalidateQueries({ queryKey: ['location-pings'] });
    },
    onError: mutationErrorToast('Could not start the task. Please try again.'),
  });
}

export function useEndTask() {
  const qc = useQueryClient();
  const { user, isOwner } = useAuth();
  return useMutation({
    mutationFn: async ({ taskId, startTime }: { taskId: string; startTime: string }) => {
      const endTime = new Date();
      const nowIso = endTime.toISOString();

      const { data: taskRow, error: taskRowError } = await supabase
        .from('tasks')
        .select('paused_duration_seconds, paused_at')
        .eq('id', taskId)
        .single();
      if (taskRowError) throw taskRowError;

      const pausedIncrement = getPausedSecondsIncrement(taskRow.paused_at || null, nowIso);
      const totalPausedSeconds = (taskRow.paused_duration_seconds || 0) + pausedIncrement;
      const rawDuration = Math.round((endTime.getTime() - new Date(startTime).getTime()) / 1000);
      const activeDuration = Math.max(0, rawDuration - totalPausedSeconds);

      const { error } = await supabase
        .from('tasks')
        .update({
          status: 'completed',
          end_time: nowIso,
          duration_seconds: activeDuration,
          paused_duration_seconds: totalPausedSeconds,
          paused_at: null,
        })
        .eq('id', taskId);
      if (error) throw error;

      // Start idle log (skip for owners)
      if (!isOwner) {
        await ensureOpenIdleLog(user!.id, endTime.toISOString());
      }

      await recordLocationPing({
        employeeId: user!.id,
        eventType: 'task_end',
        taskId,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-tasks'] });
      qc.invalidateQueries({ queryKey: ['completed-tasks'] });
      qc.invalidateQueries({ queryKey: ['idle-logs'] });
      qc.invalidateQueries({ queryKey: ['location-pings'] });
    },
    onError: mutationErrorToast('Could not end the task. Please try again.'),
  });
}

export function usePauseTask() {
  const qc = useQueryClient();
  const { user, isOwner } = useAuth();

  return useMutation({
    mutationFn: async (taskId: string) => {
      const nowIso = new Date().toISOString();

      const { error } = await supabase
        .from('tasks')
        .update({ status: 'paused', paused_at: nowIso })
        .eq('id', taskId);
      if (error) throw error;

      // Paused time is treated as idle (except owners).
      if (!isOwner) {
        await ensureOpenIdleLog(user!.id, nowIso);
      }

      await recordLocationPing({
        employeeId: user!.id,
        eventType: 'task_end',
        taskId,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-tasks'] });
      qc.invalidateQueries({ queryKey: ['team-tasks'] });
      qc.invalidateQueries({ queryKey: ['idle-logs'] });
      qc.invalidateQueries({ queryKey: ['location-pings'] });
    },
    onError: mutationErrorToast('Could not pause the task. Please try again.'),
  });
}

export function useResumeTask() {
  const qc = useQueryClient();
  const { user, isOwner } = useAuth();

  return useMutation({
    mutationFn: async (taskId: string) => {
      const nowIso = new Date().toISOString();

      await closeOpenBusyLogs(user!.id, nowIso);

      // Ensure only one task is actively running at a time.
      const { error: pauseOthersError } = await supabase
        .from('tasks')
        .update({ status: 'paused' })
        .eq('assigned_to', user!.id)
        .eq('status', 'in_progress')
        .neq('id', taskId);
      if (pauseOthersError) throw pauseOthersError;

      // Resume should stop any active idle period first.
      if (!isOwner) {
        await closeOpenIdleLogs(user!.id);
      }

      const { data: existing, error: existingError } = await supabase
        .from('tasks')
        .select('paused_duration_seconds, paused_at')
        .eq('id', taskId)
        .single();
      if (existingError) throw existingError;

      const increment = getPausedSecondsIncrement(existing.paused_at || null, nowIso);
      const { error } = await supabase
        .from('tasks')
        .update({
          status: 'in_progress',
          paused_duration_seconds: (existing.paused_duration_seconds || 0) + increment,
          paused_at: null,
        })
        .eq('id', taskId);
      if (error) throw error;

      await recordLocationPing({
        employeeId: user!.id,
        eventType: 'task_start',
        taskId,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-tasks'] });
      qc.invalidateQueries({ queryKey: ['team-tasks'] });
      qc.invalidateQueries({ queryKey: ['idle-logs'] });
      qc.invalidateQueries({ queryKey: ['location-pings'] });
    },
    onError: mutationErrorToast('Could not resume the task. Please try again.'),
  });
}

export function useCancelTask() {
  const qc = useQueryClient();
  const { user, isOwner } = useAuth();
  return useMutation({
    mutationFn: async (taskId: string) => {
      const nowIso = new Date().toISOString();
      const { data: row, error: fetchError } = await supabase
        .from('tasks')
        .select('status, assigned_to, start_time, paused_duration_seconds, paused_at')
        .eq('id', taskId)
        .single();
      if (fetchError) throw fetchError;
      if (row.status === 'completed') throw new Error('Completed tasks cannot be cancelled');

      const { error } = await supabase
        .from('tasks')
        .update({
          status: 'cancelled',
          end_time: nowIso,
          paused_at: null,
        })
        .eq('id', taskId);
      if (error) throw error;

      if (row.status === 'in_progress' && user?.id === row.assigned_to && !isOwner) {
        await ensureOpenIdleLog(user!.id, nowIso);
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-tasks'] });
      qc.invalidateQueries({ queryKey: ['team-tasks'] });
      qc.invalidateQueries({ queryKey: ['overdue-tasks-notifications'] });
    },
    onError: mutationErrorToast('Could not cancel the task.'),
  });
}

export function useReassignTask() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ taskId, assignedTo }: { taskId: string; assignedTo: string }) => {
      const { error } = await supabase
        .from('tasks')
        .update({ assigned_to: assignedTo, status: 'pending', start_time: null, paused_at: null, paused_duration_seconds: 0 })
        .eq('id', taskId)
        .in('status', ['pending', 'paused', 'in_progress']);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-tasks'] });
      qc.invalidateQueries({ queryKey: ['team-tasks'] });
      qc.invalidateQueries({ queryKey: ['overdue-tasks-notifications'] });
    },
    onError: mutationErrorToast('Could not reassign the task.'),
  });
}

export function useUpdateTaskFeedback() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      taskId,
      employeeNote,
      blocked,
    }: {
      taskId: string;
      employeeNote?: string | null;
      blocked?: boolean;
    }) => {
      const update: { employee_note?: string | null; blocked?: boolean } = {};
      if (employeeNote !== undefined) update.employee_note = employeeNote;
      if (blocked !== undefined) update.blocked = blocked;
      const { error } = await supabase.from('tasks').update(update as any).eq('id', taskId);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['my-tasks'] });
      qc.invalidateQueries({ queryKey: ['team-tasks'] });
    },
    onError: mutationErrorToast('Could not save the note.'),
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
    onError: mutationErrorToast('Could not reorder the queue. Please try again.'),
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
