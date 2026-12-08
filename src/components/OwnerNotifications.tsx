import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useNavigate } from 'react-router-dom';
import { Bell, AlertTriangle, Clock, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { formatDistanceToNow } from 'date-fns';
import TaskManageActions from '@/components/TaskManageActions';
import { useAllEmployees } from '@/hooks/useTasks';

const FALLBACK_OVERDUE_HOURS = 12;

function getExpectedThresholdSeconds(expectedMinutes: number) {
  const graceMinutes = Math.max(15, Math.round(expectedMinutes * 0.25));
  return (expectedMinutes + graceMinutes) * 60;
}

function getActiveElapsedSeconds(task: any, nowMs: number) {
  if (!task.start_time) return 0;

  const startMs = new Date(task.start_time).getTime();
  const endMs =
    task.status === 'paused' && task.paused_at
      ? new Date(task.paused_at).getTime()
      : nowMs;

  if (endMs <= startMs) return 0;
  const rawSeconds = Math.round((endMs - startMs) / 1000);
  return Math.max(0, rawSeconds - (task.paused_duration_seconds || 0));
}

function getOverdueMeta(task: any, nowMs: number) {
  const ageSeconds = Math.max(0, Math.round((nowMs - new Date(task.created_at).getTime()) / 1000));
  const fallbackSeconds = FALLBACK_OVERDUE_HOURS * 60 * 60;

  if (task.expected_completion_minutes && task.start_time) {
    const activeElapsedSeconds = getActiveElapsedSeconds(task, nowMs);
    const thresholdSeconds = getExpectedThresholdSeconds(task.expected_completion_minutes);
    if (activeElapsedSeconds > thresholdSeconds) {
      return {
        isOverdue: true,
        overdueBySeconds: activeElapsedSeconds - thresholdSeconds,
        detail: `Expected ${task.expected_completion_minutes}m, with grace`,
      };
    }
  }

  if (ageSeconds > fallbackSeconds) {
    return {
      isOverdue: true,
      overdueBySeconds: ageSeconds - fallbackSeconds,
      detail: `Older than ${FALLBACK_OVERDUE_HOURS}h fallback`,
    };
  }

  return {
    isOverdue: false,
    overdueBySeconds: 0,
    detail: null as string | null,
  };
}

export default function OwnerNotifications() {
  const [open, setOpen] = useState(false);
  const { user, highestRole } = useAuth();
  const navigate = useNavigate();
  const { data: employees } = useAllEmployees();

  const { data: overdueTasks } = useQuery({
    queryKey: ['overdue-tasks-notifications', user?.id, highestRole],
    queryFn: async () => {
      if (!user || highestRole === 'employee') return [];

      let scopedEmployeeIds: string[] | null = null;
      if (highestRole === 'manager') {
        const { data: teamRows } = await supabase
          .from('team_members')
          .select('employee_id')
          .eq('manager_id', user.id);

        scopedEmployeeIds = (teamRows || []).map((row: any) => row.employee_id);
        if (scopedEmployeeIds.length === 0) return [];
      }

      let query = supabase
        .from('tasks')
        .select('id, assigned_to, status, created_at, start_time, paused_duration_seconds, paused_at, expected_completion_minutes, task_templates(title, categories(name))')
        .in('status', ['in_progress', 'paused', 'pending'])
        .order('created_at', { ascending: true });

      if (scopedEmployeeIds) {
        query = query.in('assigned_to', scopedEmployeeIds);
      }

      const { data: tasks } = await query;
      if (!tasks || tasks.length === 0) return [];

      const nowMs = Date.now();
      const overdueOnly = tasks
        .map((task: any) => {
          const overdue = getOverdueMeta(task, nowMs);
          if (!overdue.isOverdue) return null;
          return {
            ...task,
            overdue_detail: overdue.detail,
            overdue_by_seconds: overdue.overdueBySeconds,
          };
        })
        .filter((task): task is any => !!task)
        .sort((a, b) => b.overdue_by_seconds - a.overdue_by_seconds)
        .slice(0, 25);

      if (overdueOnly.length === 0) return [];

      const userIds = [...new Set(tasks.map((t: any) => t.assigned_to))];
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, full_name')
        .in('id', userIds);

      const profileMap = Object.fromEntries(
        (profiles || []).map((p: any) => [p.id, p.full_name])
      );

      return overdueOnly.map((t: any) => ({
        ...t,
        assignee_name: profileMap[t.assigned_to] || 'Unknown',
      }));
    },
    enabled: !!user && highestRole !== 'employee',
    refetchInterval: 60_000, // check every minute
  });

  const count = overdueTasks?.length || 0;
  const panelTitle = highestRole === 'manager' ? 'Team Overdue Tasks' : 'Overdue Tasks';

  return (
    <div className="relative">
      <Button
        variant="ghost"
        size="sm"
        className="relative w-full justify-start text-sidebar-foreground/60 hover:text-sidebar-foreground hover:bg-sidebar-accent"
        onClick={() => setOpen(!open)}
      >
        <Bell className="w-4 h-4 mr-2" />
        Notifications
        {count > 0 && (
          <Badge className="ml-auto bg-destructive text-destructive-foreground text-[10px] px-1.5 py-0 min-w-[18px] h-[18px] flex items-center justify-center">
            {count}
          </Badge>
        )}
      </Button>

      {open && (
        <div className="absolute bottom-full left-0 w-80 mb-2 bg-popover text-popover-foreground border border-border rounded-lg shadow-lg z-50">
          <div className="flex items-center justify-between p-3 border-b border-border">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-destructive" />
              {panelTitle}
            </h3>
            <button
              type="button"
              aria-label="Close notifications"
              onClick={() => setOpen(false)}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <ScrollArea className="max-h-72">
            {count === 0 ? (
              <div className="p-4 text-center text-sm text-muted-foreground">
                No overdue tasks 🎉
              </div>
            ) : (
              <div className="p-2 space-y-1">
                {overdueTasks?.map((task: any) => (
                  <div
                    key={task.id}
                    className="p-2.5 rounded-md bg-destructive/5 border border-destructive/10 space-y-1"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-medium leading-tight">
                        {task.task_templates?.title}
                      </p>
                      <Badge variant="outline" className="text-[10px] shrink-0 capitalize">
                        {task.status.replace('_', ' ')}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <span>{task.assignee_name}</span>
                      <span>•</span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {formatDistanceToNow(new Date(task.created_at), { addSuffix: true })}
                      </span>
                    </div>
                    {task.overdue_detail && (
                      <p className="text-[10px] text-destructive/90">
                        {task.overdue_detail}
                      </p>
                    )}
                    <div className="pt-1">
                      <TaskManageActions task={task} employees={employees || []} />
                    </div>
                    <button
                      type="button"
                      className="text-[10px] text-primary underline"
                      onClick={() => {
                        setOpen(false);
                        navigate('/activity');
                      }}
                    >
                      Open activity board
                    </button>
                    {task.task_templates?.categories?.name && (
                      <span className="inline-block text-[10px] px-1.5 py-0.5 bg-muted rounded text-muted-foreground">
                        {task.task_templates.categories.name}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
        </div>
      )}
    </div>
  );
}
