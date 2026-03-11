import { useEffect, useState } from 'react';
import AppLayout from '@/components/AppLayout';
import { useTeamTasks } from '@/hooks/useTasks';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Activity, Clock } from 'lucide-react';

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
  const { data: tasks, isLoading } = useTeamTasks();

  // Group by employee
  const byEmployee = new Map<string, { name: string; tasks: any[] }>();
  tasks?.forEach((t: any) => {
    const name = t.profiles?.full_name || 'Unknown';
    const id = t.assigned_to;
    if (!byEmployee.has(id)) byEmployee.set(id, { name, tasks: [] });
    byEmployee.get(id)!.tasks.push(t);
  });

  return (
    <AppLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-display font-bold flex items-center gap-2">
            <Activity className="w-6 h-6" /> Live Activity Board
          </h1>
          <p className="text-muted-foreground text-sm">Real-time employee activity</p>
        </div>

        {isLoading ? (
          <p className="text-muted-foreground">Loading...</p>
        ) : byEmployee.size === 0 ? (
          <Card className="border-dashed">
            <CardContent className="py-12 text-center text-muted-foreground">
              No active employees found
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {Array.from(byEmployee.entries()).map(([id, { name, tasks }]) => {
              const activeTask = tasks.find((t: any) => t.status === 'in_progress');
              const status = activeTask ? 'Working' : tasks.length > 0 ? 'Waiting' : 'Idle';
              const statusClass = status === 'Working' ? 'status-working' : status === 'Idle' ? 'status-idle' : 'status-waiting';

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
                    {activeTask && (
                      <div className="mt-2 p-2 rounded bg-muted/50 flex items-center justify-between">
                        <div>
                          <p className="text-sm font-medium">{activeTask.task_templates?.title}</p>
                          <p className="text-xs text-muted-foreground">{activeTask.task_templates?.categories?.name}</p>
                        </div>
                        <div className="flex items-center gap-1 text-muted-foreground">
                          <Clock className="w-3 h-3" />
                          <LiveTimer startTime={activeTask.start_time} />
                        </div>
                      </div>
                    )}
                    <p className="text-xs text-muted-foreground mt-2">{tasks.length} task(s) in queue</p>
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
