import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import AppLayout from '@/components/AppLayout';
import { useTeamTasks, useReorderTasks } from '@/hooks/useTasks';
import { useAuth } from '@/hooks/useAuth';
import TodayLocationCard from '@/components/TodayLocationCard';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Activity, Clock, ArrowUp, ArrowDown, ChevronDown, ChevronRight } from 'lucide-react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { toast } from 'sonner';

const priorityLabels: Record<number, { label: string; className: string }> = {
  1: { label: 'Urgent', className: 'bg-destructive text-destructive-foreground' },
  2: { label: 'High', className: 'bg-warning text-warning-foreground' },
  3: { label: 'Normal', className: 'bg-secondary text-secondary-foreground' },
  4: { label: 'Low', className: 'bg-muted text-muted-foreground' },
};

function LiveTimer({ startTime }: { startTime: string }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = new Date(startTime).getTime();
    const interval = setInterval(() => setElapsed(Math.round((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(interval);
  }, [startTime]);
  const m = Math.floor(elapsed / 60);
  return (
    <span className="text-sm font-mono font-medium tabular-nums">
      {m} min
    </span>
  );
}

export default function ActivityBoard() {
  const { user, isOwner } = useAuth();
  const { data: tasks, isLoading } = useTeamTasks();
  const reorderMutation = useReorderTasks();
  const [openQueues, setOpenQueues] = useState<Set<string>>(new Set());

  const { data: busyStatus } = useQuery({
    queryKey: ['team-busy-status', user?.id, isOwner],
    queryFn: async () => {
      let employeeIds: string[] = [];
      if (isOwner) {
        const { data: allProfiles, error: profileError } = await supabase.from('profiles').select('id');
        if (profileError) throw profileError;
        employeeIds = (allProfiles || []).map((p: any) => p.id);
      } else {
        const { data: team, error: teamError } = await supabase
          .from('team_members')
          .select('employee_id')
          .eq('manager_id', user!.id);
        if (teamError) throw teamError;
        employeeIds = (team || []).map((t: any) => t.employee_id);
      }

      if (employeeIds.length === 0) return [];
      const { data: busyRows, error: busyError } = await supabase
        .from('untracked_work_logs')
        .select('employee_id')
        .in('employee_id', employeeIds)
        .is('end_time', null);
      if (busyError) throw busyError;

      const busyIds = [...new Set((busyRows || []).map((row: any) => row.employee_id))];
      if (busyIds.length === 0) return { busyIds: [], busyProfiles: [] as Array<{ id: string; full_name: string | null }> };

      const { data: profiles, error: profilesError } = await supabase
        .from('profiles')
        .select('id, full_name')
        .in('id', busyIds);
      if (profilesError) throw profilesError;

      return { busyIds, busyProfiles: profiles || [] };
    },
    enabled: !!user,
    refetchInterval: 10000,
  });

  const toggleQueue = (id: string) => {
    setOpenQueues(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Group by employee
  const byEmployee = new Map<string, { name: string; tasks: any[] }>();
  tasks?.forEach((t: any) => {
    const name = t.employee_name || 'Unknown';
    const id = t.assigned_to;
    if (!byEmployee.has(id)) byEmployee.set(id, { name, tasks: [] });
    byEmployee.get(id)!.tasks.push(t);
  });

  for (const p of busyStatus?.busyProfiles || []) {
    if (!byEmployee.has(p.id)) {
      byEmployee.set(p.id, { name: p.full_name || 'Unknown', tasks: [] });
    }
  }

  // Sort each employee's tasks by queue_order
  byEmployee.forEach((v) => {
    v.tasks.sort((a: any, b: any) => (a.queue_order || 0) - (b.queue_order || 0));
  });

  const moveTask = (employeeId: string, index: number, direction: 'up' | 'down') => {
    const empData = byEmployee.get(employeeId);
    if (!empData) return;
    const pending = empData.tasks.filter((t: any) => t.status === 'pending');
    const swapIndex = direction === 'up' ? index - 1 : index + 1;
    if (swapIndex < 0 || swapIndex >= pending.length) return;

    const reordered = [...pending];
    [reordered[index], reordered[swapIndex]] = [reordered[swapIndex], reordered[index]];

    const updates = reordered.map((t, i) => ({ id: t.id, queue_order: i }));
    reorderMutation.mutate(updates, {
      onError: (err: any) => toast.error('Failed to reorder: ' + err.message),
    });
  };

  return (
    <AppLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-display font-bold flex items-center gap-2">
            <Activity className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" /> Live Activity Board
          </h1>
          <p className="text-muted-foreground text-sm">Real-time employee activity — click to manage task queue</p>
        </div>

        <TodayLocationCard title="Today location (on duty + working)" />

        {isLoading ? (
          <p className="text-muted-foreground">Loading...</p>
        ) : byEmployee.size === 0 ? (
          <Card className="border-dashed">
            <CardContent className="py-12 text-center text-muted-foreground">
              No active employees found
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {Array.from(byEmployee.entries()).map(([id, { name, tasks: empTasks }]) => {
              const activeTask = empTasks.find((t: any) => t.status === 'in_progress');
              const pausedTask = empTasks.find((t: any) => t.status === 'paused');
              const currentTask = activeTask || pausedTask;
              const pendingTasks = empTasks.filter((t: any) => t.status === 'pending');
              const isBusy = !!busyStatus?.busyIds?.includes(id);
              const status = activeTask
                ? 'Working'
                : isBusy
                ? 'Busy'
                : pausedTask
                ? 'Paused'
                : empTasks.length > 0
                ? 'Waiting'
                : 'Idle';
              const statusClass =
                status === 'Working'
                  ? 'status-working'
                  : status === 'Busy' || status === 'Paused' || status === 'Idle'
                  ? 'status-idle'
                  : 'status-waiting';
              const isOpen = openQueues.has(id);

              return (
                <Card key={id}>
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary text-sm font-bold">
                          {name[0]}
                        </div>
                        <span className="font-medium text-sm">{name}</span>
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${statusClass}`}>
                        {status}
                      </span>
                    </div>

                    {currentTask && (
                      <div className="mt-2 p-2 rounded bg-muted/50 flex items-center justify-between">
                        <div>
                          <p className="text-sm font-medium">{currentTask.task_templates?.title}</p>
                          <p className="text-xs text-muted-foreground">{currentTask.task_templates?.categories?.name}</p>
                        </div>
                        {activeTask ? (
                          <div className="flex items-center gap-1 text-muted-foreground">
                            <Clock className="w-3 h-3" />
                            <LiveTimer startTime={activeTask.start_time} />
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">Paused</span>
                        )}
                      </div>
                    )}

                    {/* Expandable Task Queue */}
                    {pendingTasks.length > 0 && (
                      <Collapsible open={isOpen} onOpenChange={() => toggleQueue(id)} className="mt-3">
                        <CollapsibleTrigger className="w-full">
                          <div className="flex items-center justify-between text-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer py-1">
                            <span className="flex items-center gap-1">
                              {isOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                              {pendingTasks.length} pending task{pendingTasks.length !== 1 ? 's' : ''} in queue
                            </span>
                            <span className="text-[10px]">Click to manage</span>
                          </div>
                        </CollapsibleTrigger>
                        <CollapsibleContent>
                          <div className="space-y-1.5 mt-2">
                            {pendingTasks.map((task: any, i: number) => {
                              const p = priorityLabels[task.priority] || priorityLabels[3];
                              return (
                                <div
                                  key={task.id}
                                  className="flex items-center gap-2 p-2 rounded-lg bg-muted/30 border border-border/40"
                                >
                                  <span className="text-[10px] font-bold text-muted-foreground w-4">{i + 1}</span>
                                  <div className="flex-1 min-w-0">
                                    <p className="text-xs font-medium truncate">{task.task_templates?.title}</p>
                                    <p className="text-[10px] text-muted-foreground">{task.task_templates?.categories?.name}</p>
                                  </div>
                                  <Badge variant="secondary" className={`text-[10px] px-1.5 py-0 ${p.className}`}>
                                    {p.label}
                                  </Badge>
                                  <div className="flex gap-1 sm:flex-col sm:gap-0.5">
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8 sm:h-6 sm:w-6"
                                      aria-label={`Move ${task.task_templates?.title || 'task'} up in the queue`}
                                      disabled={i === 0 || reorderMutation.isPending}
                                      onClick={() => moveTask(id, i, 'up')}
                                    >
                                      <ArrowUp className="w-4 h-4" />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8 sm:h-6 sm:w-6"
                                      aria-label={`Move ${task.task_templates?.title || 'task'} down in the queue`}
                                      disabled={i === pendingTasks.length - 1 || reorderMutation.isPending}
                                      onClick={() => moveTask(id, i, 'down')}
                                    >
                                      <ArrowDown className="w-4 h-4" />
                                    </Button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </CollapsibleContent>
                      </Collapsible>
                    )}

                    {pendingTasks.length === 0 && (
                      <p className="text-xs text-muted-foreground mt-2">No pending tasks</p>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
