import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Play, Square, AlertTriangle } from 'lucide-react';
import { useStartTask, useEndTask } from '@/hooks/useTasks';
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

interface TaskTimerProps {
  task: any;
}

export default function TaskTimer({ task }: TaskTimerProps) {
  const startTask = useStartTask();
  const endTask = useEndTask();
  const [elapsed, setElapsed] = useState(0);
  const [showWarning, setShowWarning] = useState(false);
  const isRunning = task.status === 'in_progress';
  const limitSeconds = (task.auto_pause_limit_minutes || 180) * 60;

  useEffect(() => {
    if (!isRunning || !task.start_time) return;
    const start = new Date(task.start_time).getTime();
    const interval = setInterval(() => {
      const now = Date.now();
      const secs = Math.round((now - start) / 1000);
      setElapsed(secs);
      if (secs >= limitSeconds && !showWarning) {
        setShowWarning(true);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [isRunning, task.start_time, limitSeconds]);

  const formatTime = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const templateTitle = task.task_templates?.title || 'Task';
  const categoryName = task.task_templates?.categories?.name || '';

  return (
    <>
      <Card className="border-2 border-primary/20 shadow-lg">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{categoryName}</p>
              <CardTitle className="text-lg font-display">{templateTitle}</CardTitle>
            </div>
            <div className={`px-3 py-1 rounded-full text-xs font-bold ${isRunning ? 'status-working' : 'status-waiting'}`}>
              {isRunning ? 'Working' : 'Ready'}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {isRunning && (
            <div className="text-center mb-4">
              <p className="font-display text-4xl font-bold tabular-nums tracking-tight">
                {formatTime(elapsed)}
              </p>
              {elapsed >= limitSeconds && (
                <p className="text-destructive text-sm mt-1 flex items-center justify-center gap-1">
                  <AlertTriangle className="w-3 h-3" /> Time limit exceeded
                </p>
              )}
            </div>
          )}
          <div className="flex gap-2">
            {!isRunning ? (
              <Button
                className="flex-1"
                onClick={() => startTask.mutate(task.id)}
                disabled={startTask.isPending}
              >
                <Play className="w-4 h-4 mr-2" /> Start Task
              </Button>
            ) : (
              <Button
                variant="destructive"
                className="flex-1"
                onClick={() => endTask.mutate({ taskId: task.id, startTime: task.start_time })}
                disabled={endTask.isPending}
              >
                <Square className="w-4 h-4 mr-2" /> End Task
              </Button>
            )}
          </div>
          {task.task_templates?.expected_duration_minutes && (
            <p className="text-xs text-muted-foreground mt-2 text-center">
              Expected: {task.task_templates.expected_duration_minutes} min
            </p>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={showWarning} onOpenChange={setShowWarning}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-warning" />
              Task Running Too Long
            </AlertDialogTitle>
            <AlertDialogDescription>
              This task has been running for over {task.auto_pause_limit_minutes || 180} minutes. Would you like to continue or end the task?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Continue Task</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => endTask.mutate({ taskId: task.id, startTime: task.start_time })}
            >
              End Task
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
