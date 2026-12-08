import { useEffect, useRef } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useBusyStatus, useMyTasks } from '@/hooks/useTasks';
import { useTodayAttendance } from '@/hooks/useShifts';
import { recordLocationPing } from '@/lib/location';

const LIVE_INTERVAL_MS = 2.5 * 60 * 1000;

/** Light live location samples while app is open, on duty, and working (task or BUSY). */
export function useLiveLocationTracking() {
  const { user } = useAuth();
  const { data: tasks } = useMyTasks();
  const { data: busyStatus } = useBusyStatus();
  const { data: attendanceToday } = useTodayAttendance(user?.id);
  const lastSample = useRef(0);

  const attendance = attendanceToday?.[0];
  const onDuty = !!attendance && !attendance.exit_time;
  const activeTask = tasks?.find((t: any) => t.status === 'in_progress');
  const isBusy = busyStatus?.kind === 'busy';
  const working = !!activeTask || isBusy;

  useEffect(() => {
    if (!user || !onDuty || !working) return;

    const tick = async () => {
      const now = Date.now();
      if (now - lastSample.current < LIVE_INTERVAL_MS - 1000) return;
      lastSample.current = now;
      await recordLocationPing({
        employeeId: user.id,
        eventType: 'live_sample',
        taskId: activeTask?.id || null,
      });
    };

    tick();
    const id = window.setInterval(tick, LIVE_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [user, onDuty, working, activeTask?.id, isBusy]);
}
