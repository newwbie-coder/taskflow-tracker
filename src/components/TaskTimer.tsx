import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Play, Square, AlertTriangle, Pause, RotateCcw } from 'lucide-react';
import { useStartTask, useEndTask, usePauseTask, useResumeTask, useUpdateTaskFeedback } from '@/hooks/useTasks';
import TaskAudioPlayer from '@/components/TaskAudioPlayer';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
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
  hasAnotherRunningTask?: boolean;
  runningTaskTitle?: string;
}

export default function TaskTimer({ task, hasAnotherRunningTask = false, runningTaskTitle }: TaskTimerProps) {
  const startTask = useStartTask();
  const endTask = useEndTask();
  const pauseTask = usePauseTask();
  const resumeTask = useResumeTask();
  const updateFeedback = useUpdateTaskFeedback();
  const [elapsed, setElapsed] = useState(0);
  const [note, setNote] = useState(task.employee_note || '');
  const [showWarning, setShowWarning] = useState(false);
  const [showSwitchConfirm, setShowSwitchConfirm] = useState(false);
  const [showEndConfirm, setShowEndConfirm] = useState(false);
  const isRunning = task.status === 'in_progress';
  const isPaused = task.status === 'paused';
  const isPending = task.status === 'pending';
  const limitSeconds = (task.auto_pause_limit_minutes || 180) * 60;

  useEffect(() => {
    setNote(task.employee_note || '');
  }, [task.id, task.employee_note]);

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
  const requiresSwitchConfirm = (isPending || isPaused) && hasAnotherRunningTask;
  const switchLabel = isPending ? 'Switch & Start' : 'Switch & Resume';
  const pausedSeconds = task.paused_duration_seconds || 0;
  const referenceNow = new Date().toISOString();
  const elapsedTotalSeconds = task.start_time
    ? Math.max(
        0,
        Math.round(
          ((isPaused && task.paused_at ? new Date(task.paused_at) : new Date(referenceNow)).getTime() - new Date(task.start_time).getTime()) /
            1000
        )
      )
    : 0;
  const activeSeconds = Math.max(0, elapsedTotalSeconds - pausedSeconds);

  return (
    <>
      <Card className="border-2 border-primary/20 shadow-lg">
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{categoryName}</p>
              <CardTitle className="text-lg font-display">{templateTitle}</CardTitle>
            </div>
            <div
              className={`px-3 py-1 rounded-full text-xs font-bold self-start ${
                isRunning ? 'status-working' : isPaused ? 'status-idle' : 'status-waiting'
              }`}
            >
              {isRunning ? 'Working' : isPaused ? 'Paused' : 'Ready'}
            </div>
          </div>
          {task.audio_path && (
            <div className="mt-2">
              <TaskAudioPlayer audioPath={task.audio_path} />
            </div>
          )}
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
            {isPending ? (
              requiresSwitchConfirm ? (
                <Button
                  className="flex-1"
                  onClick={() => setShowSwitchConfirm(true)}
                  disabled={startTask.isPending}
                >
                  <Play className="w-4 h-4 mr-2" /> {switchLabel}
                </Button>
              ) : (
                <Button
                  className="flex-1"
                  onClick={() => startTask.mutate(task.id)}
                  disabled={startTask.isPending}
                >
                  <Play className="w-4 h-4 mr-2" /> Start Task
                </Button>
              )
            ) : isRunning ? (
              <>
                <Button
                  variant="secondary"
                  className="flex-1"
                  onClick={() => pauseTask.mutate(task.id)}
                  disabled={pauseTask.isPending}
                >
                  <Pause className="w-4 h-4 mr-2" /> Pause
                </Button>
                <Button
                  variant="destructive"
                  className="flex-1"
                  onClick={() => setShowEndConfirm(true)}
                  disabled={endTask.isPending}
                >
                  <Square className="w-4 h-4 mr-2" /> End Task
                </Button>
              </>
            ) : (
              <>
                <Button
                  className="flex-1"
                  onClick={() => {
                    if (requiresSwitchConfirm) {
                      setShowSwitchConfirm(true);
                      return;
                    }
                    resumeTask.mutate(task.id);
                  }}
                  disabled={resumeTask.isPending}
                >
                  <RotateCcw className="w-4 h-4 mr-2" /> {requiresSwitchConfirm ? switchLabel : 'Resume'}
                </Button>
                <Button
                  variant="destructive"
                  className="flex-1"
                  onClick={() => setShowEndConfirm(true)}
                  disabled={endTask.isPending}
                >
                  <Square className="w-4 h-4 mr-2" /> End Task
                </Button>
              </>
            )}
          </div>
          {task.task_templates?.expected_duration_minutes && (
            <p className="text-xs text-muted-foreground mt-2 text-center">
              Expected: {task.task_templates.expected_duration_minutes} min
            </p>
          )}
          {!isPending && task.start_time && (
            <p className="text-xs text-muted-foreground mt-2 text-center tabular-nums">
              Active: {formatTime(activeSeconds)} | Paused: {formatTime(pausedSeconds)} | Total: {formatTime(elapsedTotalSeconds)}
            </p>
          )}
          <div className="mt-3 space-y-2">
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Add a note (printer jammed, waiting on parts…)"
              className="min-h-[64px] text-sm"
            />
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={updateFeedback.isPending}
                onClick={() =>
                  updateFeedback.mutate(
                    { taskId: task.id, employeeNote: note },
                    { onSuccess: () => toast.success('Note saved') },
                  )
                }
              >
                Save note
              </Button>
              <Button
                type="button"
                size="sm"
                variant={task.blocked ? 'destructive' : 'secondary'}
                disabled={updateFeedback.isPending}
                onClick={() =>
                  updateFeedback.mutate(
                    { taskId: task.id, blocked: !task.blocked, employeeNote: note || task.employee_note },
                    {
                      onSuccess: () =>
                        toast.success(task.blocked ? 'Unblocked' : 'Marked as blocked — your manager can see this'),
                    },
                  )
                }
              >
                {task.blocked ? 'Unblock' : "I'm blocked"}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <AlertDialog open={showEndConfirm} onOpenChange={setShowEndConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>End “{templateTitle}”?</AlertDialogTitle>
            <AlertDialogDescription>
              This marks the task complete and records{' '}
              {formatTime(activeSeconds)} of active work. You can’t reopen it afterwards.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep working</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => endTask.mutate({ taskId: task.id, startTime: task.start_time })}
            >
              End task
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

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

      <AlertDialog open={showSwitchConfirm} onOpenChange={setShowSwitchConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Switch active task?</AlertDialogTitle>
            <AlertDialogDescription>
              {runningTaskTitle
                ? `${runningTaskTitle} is currently in progress. Do you want to pause it and continue with ${templateTitle}?`
                : `Another task is currently in progress. Do you want to pause it and continue with ${templateTitle}?`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (isPending) {
                  startTask.mutate(task.id);
                } else {
                  resumeTask.mutate(task.id);
                }
              }}
            >
              Switch
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
