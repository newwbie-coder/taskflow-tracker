import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useCompletedTasks, useMyTasks } from '@/hooks/useTasks';
import { Target } from 'lucide-react';

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function formatMinutes(seconds: number) {
  const m = Math.max(0, Math.round(seconds / 60));
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export default function TodaySoFarCard() {
  const { data: completed } = useCompletedTasks();
  const { data: openTasks } = useMyTasks();
  const today = startOfToday().getTime();

  const doneToday = (completed || []).filter((t: any) => {
    if (!t.end_time) return false;
    return new Date(t.end_time).getTime() >= today;
  });
  const activeSeconds = doneToday.reduce((n: number, t: any) => n + (t.duration_seconds || 0), 0);
  const openCount = (openTasks || []).filter((t: any) => t.status !== 'cancelled').length;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-display flex items-center gap-2">
          <Target className="w-4 h-4" /> Today so far
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-3 gap-3 text-center">
          <div>
            <p className="text-2xl font-display font-bold">{doneToday.length}</p>
            <p className="text-xs text-muted-foreground">Done</p>
          </div>
          <div>
            <p className="text-2xl font-display font-bold">{formatMinutes(activeSeconds)}</p>
            <p className="text-xs text-muted-foreground">Active</p>
          </div>
          <div>
            <p className="text-2xl font-display font-bold">{openCount}</p>
            <p className="text-xs text-muted-foreground">Still open</p>
          </div>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Scorecard still updates overnight. This is just today’s live snapshot.
        </p>
      </CardContent>
    </Card>
  );
}
