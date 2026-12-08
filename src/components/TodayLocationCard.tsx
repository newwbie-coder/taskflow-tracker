import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useTodayLocationPings } from '@/hooks/useLocationPings';
import { MapPin } from 'lucide-react';

const EVENT_LABELS: Record<string, string> = {
  attendance: 'Attendance',
  task_start: 'Task started',
  task_end: 'Task ended',
  busy_start: 'Busy started',
  busy_end: 'Busy ended',
  live_sample: 'Working update',
  break_start: 'Break started',
  break_end: 'Break ended',
};

function eventLabel(eventType: string) {
  return EVENT_LABELS[eventType] || String(eventType).replace(/_/g, ' ');
}

export default function TodayLocationCard({ title = 'My location today' }: { title?: string }) {
  const { data: locationPings, isLoading } = useTodayLocationPings();

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-display flex items-center gap-2">
          <MapPin className="w-4 h-4" /> {title}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-xs text-muted-foreground mb-3">
          Saved when you punch in or out, start or finish a task, and every few minutes while you’re working with the app open.
        </p>
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : !locationPings || locationPings.length === 0 ? (
          <p className="text-sm text-muted-foreground">No location updates yet. Punch in or start a task after allowing location.</p>
        ) : (
          <div className="space-y-2 max-h-48 overflow-y-auto">
            {locationPings.slice(0, 20).map((ping: any) => (
              <div
                key={ping.id}
                className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between text-sm border-b border-border/40 py-2"
              >
                <div className="min-w-0">
                  {ping.employee_name && (
                    <span className="font-medium mr-1">{ping.employee_name}</span>
                  )}
                  <span className="text-muted-foreground">{eventLabel(String(ping.event_type))}</span>
                </div>
                <div className="text-xs text-muted-foreground shrink-0">
                  {new Date(ping.captured_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  {' · '}
                  <a
                    className="text-primary underline"
                    href={`https://maps.google.com/?q=${ping.lat},${ping.lng}`}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open location for ${eventLabel(String(ping.event_type))} on Google Maps (opens in new tab)`}
                  >
                    View on map
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
