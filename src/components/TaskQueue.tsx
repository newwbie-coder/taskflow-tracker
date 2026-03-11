import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Clock, ListOrdered } from 'lucide-react';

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
  const pendingTasks = tasks.filter((t) => t.status === 'pending');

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
                  className="flex items-center gap-3 p-3 rounded-lg bg-muted/50 border border-border/50"
                >
                  <span className="text-xs font-bold text-muted-foreground w-5">{i + 1}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{task.task_templates?.title}</p>
                    <p className="text-xs text-muted-foreground">{task.task_templates?.categories?.name}</p>
                  </div>
                  <Badge variant="secondary" className={p.className}>
                    {p.label}
                  </Badge>
                  {task.expected_completion_minutes && (
                    <span className="text-xs text-muted-foreground flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {task.expected_completion_minutes}m
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
