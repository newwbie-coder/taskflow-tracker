import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Bell, AlertTriangle, Clock, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { formatDistanceToNow } from 'date-fns';

export default function OwnerNotifications() {
  const [open, setOpen] = useState(false);

  const { data: overdueTasks } = useQuery({
    queryKey: ['overdue-tasks-notifications'],
    queryFn: async () => {
      const twelveHoursAgo = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString();

      // Get tasks that were started more than 12 hours ago and are not completed
      const { data: tasks } = await supabase
        .from('tasks')
        .select('*, task_templates(title, categories(name))')
        .in('status', ['in_progress', 'paused', 'pending'])
        .lt('created_at', twelveHoursAgo)
        .order('created_at', { ascending: true });

      if (!tasks || tasks.length === 0) return [];

      // Get assignee names
      const userIds = [...new Set(tasks.map((t: any) => t.assigned_to))];
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, full_name')
        .in('id', userIds);

      const profileMap = Object.fromEntries(
        (profiles || []).map((p: any) => [p.id, p.full_name])
      );

      return tasks.map((t: any) => ({
        ...t,
        assignee_name: profileMap[t.assigned_to] || 'Unknown',
      }));
    },
    refetchInterval: 60_000, // check every minute
  });

  const count = overdueTasks?.length || 0;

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
              Overdue Tasks
            </h3>
            <button onClick={() => setOpen(false)} className="text-muted-foreground hover:text-foreground">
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
