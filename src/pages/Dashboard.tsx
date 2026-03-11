import { useAuth } from '@/hooks/useAuth';
import { useMyTasks, useCompletedTasks } from '@/hooks/useTasks';
import AppLayout from '@/components/AppLayout';
import TaskTimer from '@/components/TaskTimer';
import TaskQueue from '@/components/TaskQueue';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { CheckCircle2, Clock, Coffee } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';

export default function Dashboard() {
  const { profile } = useAuth();
  const { data: tasks, isLoading } = useMyTasks();
  const { data: completed } = useCompletedTasks();

  const activeTask = tasks?.find((t: any) => t.status === 'in_progress');
  const status = activeTask ? 'Working' : (tasks && tasks.length > 0) ? 'Waiting' : 'Idle';
  const statusClass = status === 'Working' ? 'status-working' : status === 'Idle' ? 'status-idle' : 'status-waiting';

  return (
    <AppLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-display font-bold">
              Hello, {profile?.full_name?.split(' ')[0]} 👋
            </h1>
            <p className="text-muted-foreground text-sm">Here's your work overview</p>
          </div>
          <Badge className={`text-sm px-4 py-1.5 ${statusClass}`}>{status}</Badge>
        </div>

        {isLoading ? (
          <div className="space-y-4">
            <Skeleton className="h-48 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Main area */}
            <div className="lg:col-span-2 space-y-6">
              {/* Active task */}
              {activeTask ? (
                <TaskTimer task={activeTask} />
              ) : tasks && tasks.length > 0 ? (
                <TaskTimer task={tasks[0]} />
              ) : (
                <Card className="border-dashed">
                  <CardContent className="flex flex-col items-center justify-center py-12">
                    <Coffee className="w-12 h-12 text-muted-foreground/40 mb-3" />
                    <p className="text-muted-foreground font-medium">No tasks assigned</p>
                    <p className="text-sm text-muted-foreground/60">You're currently idle</p>
                  </CardContent>
                </Card>
              )}

              {/* Task queue */}
              {tasks && tasks.length > 0 && <TaskQueue tasks={tasks} />}
            </div>

            {/* Sidebar - completed tasks */}
            <div>
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base font-display flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-success" />
                    Recent Completed
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {!completed || completed.length === 0 ? (
                    <p className="text-sm text-muted-foreground text-center py-4">No completed tasks yet</p>
                  ) : (
                    <div className="space-y-2">
                      {completed.slice(0, 10).map((task: any) => (
                        <div key={task.id} className="flex items-center justify-between p-2 rounded bg-muted/30">
                          <div className="min-w-0">
                            <p className="text-sm font-medium truncate">{task.task_templates?.title}</p>
                            <p className="text-xs text-muted-foreground">{task.task_templates?.categories?.name}</p>
                          </div>
                          {task.duration_seconds && (
                            <span className="text-xs text-muted-foreground flex items-center gap-1 shrink-0">
                              <Clock className="w-3 h-3" />
                              {Math.round(task.duration_seconds / 60)}m
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
