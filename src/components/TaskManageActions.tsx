import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useCancelTask, useReassignTask } from '@/hooks/useTasks';
import { toast } from 'sonner';

type Employee = { id: string; full_name: string | null };

export default function TaskManageActions({
  task,
  employees,
}: {
  task: any;
  employees: Employee[];
}) {
  const cancelTask = useCancelTask();
  const reassignTask = useReassignTask();
  const [assignee, setAssignee] = useState('');
  const others = employees.filter((e) => e.id !== task.assigned_to);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={assignee} onValueChange={setAssignee}>
        <SelectTrigger className="h-8 w-[160px] text-xs">
          <SelectValue placeholder="Reassign to…" />
        </SelectTrigger>
        <SelectContent>
          {others.map((e) => (
            <SelectItem key={e.id} value={e.id}>
              {e.full_name || 'Unnamed'}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        size="sm"
        variant="outline"
        className="h-8 text-xs"
        disabled={!assignee || reassignTask.isPending}
        onClick={() =>
          reassignTask.mutate(
            { taskId: task.id, assignedTo: assignee },
            {
              onSuccess: () => {
                toast.success('Task reassigned');
                setAssignee('');
              },
            },
          )
        }
      >
        {reassignTask.isPending ? 'Moving…' : 'Reassign'}
      </Button>
      <ConfirmDialog
        trigger={
          <Button size="sm" variant="ghost" className="h-8 text-xs text-destructive">
            Cancel task
          </Button>
        }
        title="Cancel this task?"
        description="It will leave the queue and will not count as completed work."
        confirmLabel="Cancel task"
        destructive
        onConfirm={() =>
          cancelTask.mutate(task.id, {
            onSuccess: () => toast.success('Task cancelled'),
          })
        }
      />
    </div>
  );
}
