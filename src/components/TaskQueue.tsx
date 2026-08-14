import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Clock, ListOrdered, ArrowUp, ArrowDown } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useReorderTasks, useStartTask } from '@/hooks/useTasks';
import TaskAudioPlayer from '@/components/TaskAudioPlayer';
import { toast } from 'sonner';
import { useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

interface TaskQueueProps {
  tasks: any[];
}

const priorityLabels: Record<number, { label: string; className: string }> = {
  1: { label: 'Urgent', className: 'bg-destructive text-destructive-foreground' },
  2: { label: 'High', className: 'bg-warning text-warning-foreground' },
  3: { label: 'Normal', className: 'bg-secondary text-secondary-foreground' },
  4: { label: 'Low', className: 'bg-muted text-muted-foreground' },
};

export default function TaskQueue({ tasks }: TaskQueueProps) {
  const { isOwner, isManager } = useAuth();
  const reorderMutation = useReorderTasks();
  const startTaskMutation = useStartTask();
  const canReorder = isOwner || isManager;
  const [pendingSwitchTask, setPendingSwitchTask] = useState<any | null>(null);

  const pendingTasks = tasks.filter((t) => t.status === 'pending');
  const runningTask = tasks.find((t) => t.status === 'in_progress');

  const moveTask = (index: number, direction: 'up' | 'down') => {
    const swapIndex = direction === 'up' ? index - 1 : index + 1;
    if (swapIndex < 0 || swapIndex >= pendingTasks.length) return;

    const reordered = [...pendingTasks];
    [reordered[index], reordered[swapIndex]] = [reordered[swapIndex], reordered[index]];

    const updates = reordered.map((t, i) => ({ id: t.id, queue_order: i }));
    reorderMutation.mutate(updates, {
      onError: (err: any) => toast.error('Failed to reorder: ' + err.message),
    });
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-display flex items-center gap-2">
          <ListOrdered className="w-4 h-4" />
          Task Queue ({pendingTasks.length})
        </CardTitle>
      </CardHeader>
      <CardContent>
        {pendingTasks.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-4">No upcoming tasks</p>
        ) : (
          <div className="space-y-2">
            {pendingTasks.map((task, i) => {
              const p = priorityLabels[task.priority] || priorityLabels[3];
              return (
                <div
                  key={task.id}
                  className="flex flex-col gap-2 p-3 rounded-lg bg-muted/50 border border-border/50 sm:flex-row sm:items-center sm:gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span className="text-xs font-bold text-muted-foreground w-5 shrink-0">{i + 1}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{task.task_templates?.title}</p>
                      <p className="text-xs text-muted-foreground">{task.task_templates?.categories?.name}</p>
                    </div>
                    <Badge variant="secondary" className={p.className}>
                      {p.label}
                    </Badge>
                    {task.expected_completion_minutes && (
                      <span className="text-xs text-muted-foreground flex items-center gap-1 shrink-0">
                        <Clock className="w-3 h-3" />
                        {task.expected_completion_minutes}m
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap pl-8 sm:pl-0">
                    <TaskAudioPlayer audioPath={task.audio_path} />
                    <Button
                      size="sm"
                      className="flex-1 sm:flex-none"
                      variant={runningTask ? 'outline' : 'default'}
                      disabled={startTaskMutation.isPending}
                      onClick={() => {
                        if (runningTask) {
                          setPendingSwitchTask(task);
                          return;
                        }
                        startTaskMutation.mutate(task.id, {
                          onError: (err: any) => toast.error(err.message || 'Failed to start task'),
                        });
                      }}
                    >
                      {runningTask ? 'Switch & Start' : 'Start'}
                    </Button>
                    {canReorder && (
                      <div className="flex flex-col gap-0.5">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          disabled={i === 0 || reorderMutation.isPending}
                          onClick={() => moveTask(i, 'up')}
                        >
                          <ArrowUp className="w-3 h-3" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          disabled={i === pendingTasks.length - 1 || reorderMutation.isPending}
                          onClick={() => moveTask(i, 'down')}
                        >
                          <ArrowDown className="w-3 h-3" />
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>

      <AlertDialog open={!!pendingSwitchTask} onOpenChange={(open) => !open && setPendingSwitchTask(null)}>
        <AlertDialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>Switch active task?</AlertDialogTitle>
            <AlertDialogDescription>
              {runningTask?.task_templates?.title || 'Current task'} is in progress. Do you want to pause it and start{' '}
              {pendingSwitchTask?.task_templates?.title || 'this task'}?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!pendingSwitchTask) return;
                startTaskMutation.mutate(pendingSwitchTask.id, {
                  onError: (err: any) => toast.error(err.message || 'Failed to switch task'),
                });
                setPendingSwitchTask(null);
              }}
            >
              Switch & Start
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
