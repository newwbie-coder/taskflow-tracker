import { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import AppLayout from '@/components/AppLayout';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { BarChart3, Clock, CheckCircle2, Coffee, TrendingUp, Wifi, History, ChevronDown, ChevronRight, Download } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, LineChart, Line } from 'recharts';
import { Badge } from '@/components/ui/badge';
import { startOfDay, startOfWeek, startOfMonth, endOfDay, endOfWeek, endOfMonth, format, subDays, subWeeks, subMonths, eachDayOfInterval, eachWeekOfInterval, eachMonthOfInterval } from 'date-fns';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { toast } from 'sonner';

const COLORS = ['hsl(220,70%,50%)', 'hsl(160,60%,45%)', 'hsl(38,92%,50%)', 'hsl(0,72%,55%)', 'hsl(280,60%,50%)'];

type TimeRange = 'daily' | 'weekly' | 'monthly';
type ShiftWindow = { employee_id: string; shift_start: string; shift_end: string | null };
type RecurringShift = { employee_id: string; start_time: string; end_time: string; is_active: boolean };
type AttendanceEntry = { employee_id: string; attendance_date: string; entry_time: string };
type EffectiveIdleLog = {
  employee_id: string;
  idle_start_time: string;
  idle_end_time: string | null;
  effective_idle_seconds: number;
};

function getLocalDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDateRange(range: TimeRange) {
  const now = new Date();
  switch (range) {
    case 'daily':
      return { from: subDays(now, 7).toISOString(), to: now.toISOString() };
    case 'weekly':
      return { from: subWeeks(now, 4).toISOString(), to: now.toISOString() };
    case 'monthly':
      return { from: subMonths(now, 6).toISOString(), to: now.toISOString() };
  }
}

function getHistoryRangeStart(range: 'day' | 'week' | 'month') {
  const now = new Date();
  if (range === 'day') return startOfDay(now).toISOString();
  if (range === 'week') return startOfWeek(now, { weekStartsOn: 1 }).toISOString();
  return startOfMonth(now).toISOString();
}

function getOverlapSeconds(startA: number, endA: number, startB: number, endB: number) {
  const overlapStart = Math.max(startA, startB);
  const overlapEnd = Math.min(endA, endB);
  if (overlapEnd <= overlapStart) return 0;
  return Math.floor((overlapEnd - overlapStart) / 1000);
}

function buildRecurringShiftWindowForLog(
  log: any,
  recurringByEmployee: Map<string, RecurringShift>,
  attendanceByEmployeeDate: Map<string, string>
) {
  const recurring = recurringByEmployee.get(log.employee_id);
  if (!recurring || !recurring.is_active) return null;

  const logStart = new Date(log.idle_start_time);
  const day = getLocalDateString(logStart);
  const attendanceKey = `${log.employee_id}:${day}`;
  const attendanceEntry = attendanceByEmployeeDate.get(attendanceKey);
  if (!attendanceEntry) return null;

  const shiftStart = new Date(`${day}T${recurring.start_time}`).toISOString();
  const shiftEnd = new Date(`${day}T${recurring.end_time}`).toISOString();
  const effectiveStart = new Date(Math.max(new Date(shiftStart).getTime(), new Date(attendanceEntry).getTime())).toISOString();

  return {
    employee_id: log.employee_id,
    shift_start: effectiveStart,
    shift_end: shiftEnd,
  } as ShiftWindow;
}

function calculateEffectiveIdleSeconds(
  log: any,
  shiftsByEmployee: Map<string, ShiftWindow[]>,
  recurringByEmployee: Map<string, RecurringShift>,
  attendanceByEmployeeDate: Map<string, string>
) {
  const logStartMs = new Date(log.idle_start_time).getTime();
  const logEndMs = new Date(log.idle_end_time || new Date().toISOString()).getTime();
  if (logEndMs <= logStartMs) return 0;

  const employeeShifts = [...(shiftsByEmployee.get(log.employee_id) || [])];
  const recurringWindow = buildRecurringShiftWindowForLog(log, recurringByEmployee, attendanceByEmployeeDate);
  if (recurringWindow) {
    employeeShifts.push(recurringWindow);
  }
  if (employeeShifts.length === 0) return 0;

  let totalSeconds = 0;
  for (const shift of employeeShifts) {
    const shiftStartMs = new Date(shift.shift_start).getTime();
    const shiftEndMs = new Date(shift.shift_end || new Date().toISOString()).getTime();
    if (shiftEndMs <= shiftStartMs) continue;
    totalSeconds += getOverlapSeconds(logStartMs, logEndMs, shiftStartMs, shiftEndMs);
  }

  return totalSeconds;
}

function getActiveShiftNow(
  employeeId: string,
  shiftsByEmployee: Map<string, ShiftWindow[]>,
  recurringByEmployee: Map<string, RecurringShift>,
  attendanceByEmployeeDate: Map<string, string>,
  nowMs: number
) {
  const shifts = shiftsByEmployee.get(employeeId) || [];
  for (const shift of shifts) {
    const shiftStartMs = new Date(shift.shift_start).getTime();
    const shiftEndMs = shift.shift_end ? new Date(shift.shift_end).getTime() : Number.POSITIVE_INFINITY;
    if (nowMs >= shiftStartMs && nowMs <= shiftEndMs) {
      return { startMs: shiftStartMs, endMs: shiftEndMs };
    }
  }

  const recurring = recurringByEmployee.get(employeeId);
  if (!recurring || !recurring.is_active) return null;

  const day = getLocalDateString(new Date(nowMs));
  const shiftStartMs = new Date(`${day}T${recurring.start_time}`).getTime();
  const shiftEndMs = new Date(`${day}T${recurring.end_time}`).getTime();
  const attendanceEntry = attendanceByEmployeeDate.get(`${employeeId}:${day}`);
  const entryMs = attendanceEntry ? new Date(attendanceEntry).getTime() : shiftStartMs;
  const effectiveStartMs = Math.max(shiftStartMs, entryMs);
  if (nowMs >= effectiveStartMs && nowMs <= shiftEndMs) {
    return { startMs: effectiveStartMs, endMs: shiftEndMs };
  }
  return null;
}

function buildTimelineData(idleLogs: EffectiveIdleLog[], range: TimeRange) {
  const now = new Date();
  let intervals: { start: Date; end: Date; label: string }[] = [];

  if (range === 'daily') {
    const days = eachDayOfInterval({ start: subDays(now, 6), end: now });
    intervals = days.map(d => ({ start: startOfDay(d), end: endOfDay(d), label: format(d, 'EEE dd') }));
  } else if (range === 'weekly') {
    const weeks = eachWeekOfInterval({ start: subWeeks(now, 3), end: now }, { weekStartsOn: 1 });
    intervals = weeks.map(w => ({ start: startOfWeek(w, { weekStartsOn: 1 }), end: endOfWeek(w, { weekStartsOn: 1 }), label: format(w, "'W'w") }));
  } else {
    const months = eachMonthOfInterval({ start: subMonths(now, 5), end: now });
    intervals = months.map(m => ({ start: startOfMonth(m), end: endOfMonth(m), label: format(m, 'MMM') }));
  }

  return intervals.map(({ start, end, label }) => {
    let totalIdleMinutes = 0;
    idleLogs.forEach((log: EffectiveIdleLog) => {
      const logStart = new Date(log.idle_start_time);
      const logEnd = log.idle_end_time ? new Date(log.idle_end_time) : new Date();
      // Check overlap
      const overlapStart = Math.max(logStart.getTime(), start.getTime());
      const overlapEnd = Math.min(logEnd.getTime(), end.getTime());
      if (overlapEnd > overlapStart) {
        const overlapSeconds = Math.floor((overlapEnd - overlapStart) / 1000);
        const fullSpanSeconds = Math.max(1, Math.floor((logEnd.getTime() - logStart.getTime()) / 1000));
        const effectiveSeconds = log.effective_idle_seconds || 0;
        // Keep timeline aligned with shift-clamped idle by prorating overlap.
        totalIdleMinutes += ((effectiveSeconds * overlapSeconds) / fullSpanSeconds) / 60;
      }
    });
    return { label, idleMinutes: Math.round(totalIdleMinutes) };
  });
}

function buildEmployeeIdleData(idleLogs: EffectiveIdleLog[], profiles: Map<string, string>) {
  const empMap = new Map<string, number>();
  idleLogs.forEach((log: EffectiveIdleLog) => {
    empMap.set(log.employee_id, (empMap.get(log.employee_id) || 0) + (log.effective_idle_seconds || 0));
  });
  return Array.from(empMap.entries()).map(([id, secs]) => ({
    name: profiles.get(id) || 'Unknown',
    idleMinutes: Math.round(secs / 60),
    idleHours: Math.round(secs / 3600 * 10) / 10,
  })).sort((a, b) => b.idleMinutes - a.idleMinutes);
}

function toCsvValue(value: string | number | boolean | null | undefined) {
  if (value === null || value === undefined) return '';
  const stringValue = String(value);
  if (/[",\n]/.test(stringValue)) {
    return `"${stringValue.replace(/"/g, '""')}"`;
  }
  return stringValue;
}

function buildCsv(rows: Array<Array<string | number | boolean | null | undefined>>) {
  return rows.map((row) => row.map(toCsvValue).join(',')).join('\n');
}

function downloadCsvFile(filename: string, csvContent: string) {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function Analytics() {
  const { user, isOwner } = useAuth();
  const queryClient = useQueryClient();
  const [timeRange, setTimeRange] = useState<TimeRange>('daily');
  const [isRealtime, setIsRealtime] = useState(true);
  const [historyRange, setHistoryRange] = useState<'day' | 'week' | 'month'>('day');

  // Realtime subscription
  useEffect(() => {
    if (!isRealtime) return;
    const channel = supabase
      .channel('analytics-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'idle_logs' }, () => {
        queryClient.invalidateQueries({ queryKey: ['analytics'] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => {
        queryClient.invalidateQueries({ queryKey: ['analytics'] });
        queryClient.invalidateQueries({ queryKey: ['analytics-task-history'] });
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [isRealtime, queryClient]);

  const { data: stats, isLoading: statsLoading, isError: statsError, error: statsErrorObj, refetch: refetchStats } = useQuery({
    queryKey: ['analytics', user?.id, isOwner, timeRange],
    queryFn: async () => {
      const db = supabase as any;
      const dateRange = getDateRange(timeRange);

      // Get all employee IDs (exclude owner)
      let employeeIds: string[] = [];
      const { data: ownerRoles } = await supabase.from('user_roles').select('user_id').eq('role', 'owner');
      const ownerIds = new Set(ownerRoles?.map(r => r.user_id) || []);

      if (isOwner) {
        const { data: allProfiles } = await supabase.from('profiles').select('id');
        employeeIds = (allProfiles || []).map(p => p.id).filter(id => !ownerIds.has(id));
      } else {
        const { data: team } = await supabase.from('team_members').select('employee_id').eq('manager_id', user!.id);
        employeeIds = (team || []).map((t: any) => t.employee_id).filter(id => !ownerIds.has(id));
      }

      if (employeeIds.length === 0) {
        return {
          tasks: [],
          idleLogs: [],
          profiles: new Map(),
          employeeIds: [],
          shiftsByEmployee: new Map(),
          recurringByEmployee: new Map(),
          attendanceByEmployeeDate: new Map(),
        };
      }

      // Fetch profiles
      const { data: profilesData } = await supabase.from('profiles').select('id, full_name').in('id', employeeIds);
      const profileMap = new Map((profilesData || []).map(p => [p.id, p.full_name]));

      // Get completed tasks
      const { data: tasks } = await supabase
        .from('tasks')
        .select('*, task_templates(title, categories(name))')
        .eq('status', 'completed')
        .in('assigned_to', employeeIds)
        .gte('end_time', dateRange.from);

      const tasksWithNames = (tasks || []).map((t: any) => ({
        ...t,
        employee_name: profileMap.get(t.assigned_to) || 'Unknown'
      }));

      // Get idle logs in range
      const { data: idleLogs } = await supabase
        .from('idle_logs')
        .select('*')
        .in('employee_id', employeeIds)
        .gte('idle_start_time', dateRange.from);

      // Fetch shift windows and clamp idle only inside those windows.
      const { data: shifts } = await db
        .from('shifts')
        .select('employee_id, shift_start, shift_end')
        .in('employee_id', employeeIds)
        .lte('shift_start', dateRange.to)
        .or(`shift_end.gte.${dateRange.from},shift_end.is.null`);

      const shiftsByEmployee = new Map<string, ShiftWindow[]>();
      (shifts || []).forEach((s: ShiftWindow) => {
        const list = shiftsByEmployee.get(s.employee_id) || [];
        list.push(s);
        shiftsByEmployee.set(s.employee_id, list);
      });

      const { data: recurringShifts } = await db
        .from('recurring_shifts')
        .select('employee_id, start_time, end_time, is_active')
        .in('employee_id', employeeIds)
        .eq('is_active', true);

      const recurringByEmployee = new Map<string, RecurringShift>();
      (recurringShifts || []).forEach((row: RecurringShift) => {
        recurringByEmployee.set(row.employee_id, row);
      });

      const { data: attendanceRows } = await db
        .from('attendance_entries')
        .select('employee_id, attendance_date, entry_time')
        .in('employee_id', employeeIds)
        .gte('attendance_date', dateRange.from.slice(0, 10))
        .lte('attendance_date', dateRange.to.slice(0, 10));

      const attendanceByEmployeeDate = new Map<string, string>();
      (attendanceRows || []).forEach((row: AttendanceEntry) => {
        const key = `${row.employee_id}:${row.attendance_date}`;
        attendanceByEmployeeDate.set(key, row.entry_time);
      });

      const effectiveIdleLogs: EffectiveIdleLog[] = (idleLogs || []).map((log: any) => ({
        employee_id: log.employee_id,
        idle_start_time: log.idle_start_time,
        idle_end_time: log.idle_end_time,
        effective_idle_seconds: calculateEffectiveIdleSeconds(log, shiftsByEmployee, recurringByEmployee, attendanceByEmployeeDate),
      }));

      return {
        tasks: tasksWithNames,
        idleLogs: effectiveIdleLogs,
        profiles: profileMap,
        employeeIds,
        shiftsByEmployee,
        recurringByEmployee,
        attendanceByEmployeeDate,
      };
    },
    enabled: !!user,
  });

  const tasks = stats?.tasks || [];
  const idleLogs = stats?.idleLogs || [];
  const profiles = stats?.profiles || new Map<string, string>();
  const employeeIds = stats?.employeeIds || [];
  const shiftsByEmployee = stats?.shiftsByEmployee || new Map<string, ShiftWindow[]>();
  const recurringByEmployee = stats?.recurringByEmployee || new Map<string, RecurringShift>();
  const attendanceByEmployeeDate = stats?.attendanceByEmployeeDate || new Map<string, string>();

  const { data: taskHistoryTasks = [], isLoading: isTaskHistoryLoading } = useQuery({
    queryKey: ['analytics-task-history', employeeIds, historyRange],
    queryFn: async () => {
      const historyFrom = getHistoryRangeStart(historyRange);
      const { data } = await supabase
        .from('tasks')
        .select('*, task_templates(title, categories(name))')
        .eq('status', 'completed')
        .in('assigned_to', employeeIds)
        .gte('end_time', historyFrom)
        .order('end_time', { ascending: false })
        .limit(150);

      return data || [];
    },
    enabled: employeeIds.length > 0,
  });
  const totalTasks = tasks.length;
  const avgDuration = totalTasks > 0
    ? Math.round(tasks.reduce((sum: number, t: any) => sum + (t.duration_seconds || 0), 0) / totalTasks / 60)
    : 0;

  // Total idle time
  const totalIdleSeconds = idleLogs.reduce((sum: number, l: EffectiveIdleLog) => sum + (l.effective_idle_seconds || 0), 0);

  // Category breakdown
  const categoryMap = new Map<string, { count: number; totalDuration: number }>();
  tasks.forEach((t: any) => {
    const cat = t.task_templates?.categories?.name || 'Unknown';
    const existing = categoryMap.get(cat) || { count: 0, totalDuration: 0 };
    existing.count++;
    existing.totalDuration += t.duration_seconds || 0;
    categoryMap.set(cat, existing);
  });
  const categoryData = Array.from(categoryMap.entries()).map(([name, v]) => ({
    name, tasks: v.count, avgMinutes: Math.round(v.totalDuration / v.count / 60),
  }));

  // Employee breakdown
  const empMap = new Map<string, { name: string; count: number; totalDuration: number }>();
  tasks.forEach((t: any) => {
    const name = t.employee_name || 'Unknown';
    const existing = empMap.get(t.assigned_to) || { name, count: 0, totalDuration: 0 };
    existing.count++;
    existing.totalDuration += t.duration_seconds || 0;
    empMap.set(t.assigned_to, existing);
  });
  const employeeData = Array.from(empMap.values()).map(v => ({
    name: v.name, tasks: v.count, avgMinutes: Math.round(v.totalDuration / v.count / 60),
  }));

  // Timeline data
  const timelineData = buildTimelineData(idleLogs, timeRange);
  const employeeIdleData = buildEmployeeIdleData(idleLogs, profiles);

  // Currently idle employees (open idle logs)
  const nowMs = Date.now();
  const currentlyIdle = idleLogs
    .filter((l: EffectiveIdleLog) => !l.idle_end_time)
    .map((l: EffectiveIdleLog) => {
      const activeShift = getActiveShiftNow(l.employee_id, shiftsByEmployee, recurringByEmployee, attendanceByEmployeeDate, nowMs);
      if (!activeShift) return null;
      const idleStartMs = new Date(l.idle_start_time).getTime();
      const activeIdleStart = Math.max(idleStartMs, activeShift.startMs);
      const minutes = Math.max(0, Math.round((nowMs - activeIdleStart) / 60000));
      return {
        employee_id: l.employee_id,
        name: profiles.get(l.employee_id) || 'Unknown',
        since: l.idle_start_time,
        minutes,
      };
    })
    .filter((entry): entry is { employee_id: string; name: string; since: string; minutes: number } => !!entry);

  const shiftOver = idleLogs
    .filter((l: EffectiveIdleLog) => !l.idle_end_time)
    .filter((l: EffectiveIdleLog) => !getActiveShiftNow(l.employee_id, shiftsByEmployee, recurringByEmployee, attendanceByEmployeeDate, nowMs))
    .map((l: EffectiveIdleLog) => ({
      employee_id: l.employee_id,
      name: profiles.get(l.employee_id) || 'Unknown',
    }))
    .filter((v, i, arr) => arr.findIndex((x) => x.employee_id === v.employee_id) === i);

  const employeeSummaryRows = employeeData.map((employee) => {
    const idleEntry = employeeIdleData.find((entry) => entry.name === employee.name);
    const currentlyIdleEntry = currentlyIdle.find((entry) => entry.name === employee.name);
    const outOfShift = shiftOver.some((entry) => entry.name === employee.name);

    return {
      employee: employee.name,
      tasksCompleted: employee.tasks,
      averageTaskMinutes: employee.avgMinutes,
      idleMinutes: idleEntry?.idleMinutes || 0,
      idleHours: idleEntry?.idleHours || 0,
      currentlyIdleMinutes: currentlyIdleEntry?.minutes || 0,
      shiftStatus: outOfShift ? 'Shift over' : currentlyIdleEntry ? 'Currently idle' : 'In shift / active',
    };
  });

  const exportOverviewCsv = () => {
    const rows: Array<Array<string | number | boolean | null | undefined>> = [
      ['TaskFlow Analytics Export'],
      ['Generated At', new Date().toISOString()],
      ['Analytics Range', timeRange],
      [],
      ['Summary'],
      ['Metric', 'Value'],
      ['Tasks Completed', totalTasks],
      ['Average Completion Minutes', avgDuration],
      ['Total Idle Minutes', Math.round(totalIdleSeconds / 60)],
      ['Currently Idle Employees', currentlyIdle.length],
      [],
      ['Employee Summary'],
      ['Employee', 'Tasks Completed', 'Avg Task Minutes', 'Idle Minutes', 'Idle Hours', 'Currently Idle Minutes', 'Shift Status'],
      ...employeeSummaryRows.map((row) => [
        row.employee,
        row.tasksCompleted,
        row.averageTaskMinutes,
        row.idleMinutes,
        row.idleHours,
        row.currentlyIdleMinutes,
        row.shiftStatus,
      ]),
      [],
      ['Category Breakdown'],
      ['Category', 'Tasks Completed', 'Avg Minutes'],
      ...categoryData.map((row) => [row.name, row.tasks, row.avgMinutes]),
      [],
      ['Idle Timeline'],
      ['Bucket', 'Idle Minutes'],
      ...timelineData.map((row) => [row.label, row.idleMinutes]),
      [],
      ['Currently Idle'],
      ['Employee', 'Minutes Idle', 'Since'],
      ...currentlyIdle.map((row) => [row.name, row.minutes, row.since]),
      [],
      ['Out Of Shift'],
      ['Employee'],
      ...shiftOver.map((row) => [row.name]),
    ];

    downloadCsvFile(`analytics-overview-${timeRange}-${new Date().toISOString().slice(0, 10)}.csv`, buildCsv(rows));
    toast.success('Analytics overview CSV downloaded');
  };

  const exportTaskHistoryCsv = () => {
    const rows: Array<Array<string | number | boolean | null | undefined>> = [
      ['TaskFlow Task History Export'],
      ['Generated At', new Date().toISOString()],
      ['History Range', historyRange],
      ['Task Count', taskHistoryTasks.length],
      ['Note', 'Task history export uses the same capped dataset shown in the UI.'],
      [],
      ['Employee', 'Task', 'Category', 'Completed At', 'Duration Minutes', 'Expected Minutes', 'Status'],
      ...taskHistoryTasks.map((task: any) => [
        profiles.get(task.assigned_to) || task.employee_name || 'Unknown',
        task.task_templates?.title || 'Untitled',
        task.task_templates?.categories?.name || '',
        task.end_time || '',
        task.duration_seconds ? Math.round(task.duration_seconds / 60) : 0,
        task.expected_completion_minutes || '',
        task.status,
      ]),
    ];

    downloadCsvFile(`analytics-task-history-${historyRange}-${new Date().toISOString().slice(0, 10)}.csv`, buildCsv(rows));
    toast.success('Task history CSV downloaded');
  };

  if (statsLoading && !stats) {
    return (
      <AppLayout>
        <div className="space-y-6">
          <div>
            <h1 className="text-2xl font-display font-bold flex items-center gap-2">
              <BarChart3 className="w-6 h-6" /> Analytics
            </h1>
            <p className="text-muted-foreground text-sm">Loading productivity statistics…</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-20 w-full" />
            ))}
          </div>
          <Skeleton className="h-72 w-full" />
          <Skeleton className="h-72 w-full" />
        </div>
      </AppLayout>
    );
  }

  if (statsError) {
    return (
      <AppLayout>
        <div className="space-y-4">
          <h1 className="text-2xl font-display font-bold flex items-center gap-2">
            <BarChart3 className="w-6 h-6" /> Analytics
          </h1>
          <Card>
            <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
              <p className="text-sm text-muted-foreground">
                Couldn’t load analytics{statsErrorObj instanceof Error ? `: ${statsErrorObj.message}` : '.'}
              </p>
              <Button variant="outline" size="sm" onClick={() => refetchStats()}>
                Retry
              </Button>
            </CardContent>
          </Card>
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-2xl font-display font-bold flex items-center gap-2">
              <BarChart3 className="w-6 h-6" /> Analytics
            </h1>
            <p className="text-muted-foreground text-sm">Productivity statistics and insights</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" className="w-full sm:w-auto" onClick={exportOverviewCsv}>
              <Download className="w-4 h-4 mr-2" />
              Export Overview CSV
            </Button>
            <Button variant="outline" size="sm" className="w-full sm:w-auto" onClick={exportTaskHistoryCsv}>
              <Download className="w-4 h-4 mr-2" />
              Export Task History CSV
            </Button>
            <Badge
              variant={isRealtime ? 'default' : 'outline'}
              className="cursor-pointer flex items-center gap-1.5"
              onClick={() => setIsRealtime(!isRealtime)}
            >
              <Wifi className={`w-3 h-3 ${isRealtime ? 'animate-pulse' : ''}`} />
              {isRealtime ? 'Live' : 'Paused'}
            </Badge>
          </div>
        </div>

        {/* Summary cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card>
            <CardContent className="p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
                <CheckCircle2 className="w-5 h-5 text-primary" />
              </div>
              <div>
                <p className="text-2xl font-display font-bold">{totalTasks}</p>
                <p className="text-xs text-muted-foreground">Tasks Completed</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
                <Clock className="w-5 h-5 text-primary" />
              </div>
              <div>
                <p className="text-2xl font-display font-bold">{avgDuration}m</p>
                <p className="text-xs text-muted-foreground">Avg Completion</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-destructive/10 flex items-center justify-center">
                <Coffee className="w-5 h-5 text-destructive" />
              </div>
              <div>
                <p className="text-2xl font-display font-bold">
                  {totalIdleSeconds >= 3600 ? `${Math.round(totalIdleSeconds / 3600 * 10) / 10}h` : `${Math.round(totalIdleSeconds / 60)}m`}
                </p>
                <p className="text-xs text-muted-foreground">Total Idle Time</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-destructive/10 flex items-center justify-center">
                <TrendingUp className="w-5 h-5 text-destructive" />
              </div>
              <div>
                <p className="text-2xl font-display font-bold">{currentlyIdle.length}</p>
                <p className="text-xs text-muted-foreground">Currently Idle</p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Currently idle employees */}
        {currentlyIdle.length > 0 && (
          <Card className="border-destructive/30">
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-display flex items-center gap-2">
                <Coffee className="w-4 h-4 text-destructive" /> Currently Idle Employees
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap gap-2">
                {currentlyIdle.map((e, i) => (
                  <Badge key={i} variant="outline" className="border-destructive/30 text-destructive">
                    {e.name} — {e.minutes}m idle
                  </Badge>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {shiftOver.length > 0 && (
          <Card className="border-border/60">
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-display flex items-center gap-2">
                <Clock className="w-4 h-4" /> Out of Shift
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap gap-2">
                {shiftOver.map((e, i) => (
                  <Badge key={i} variant="secondary">
                    {e.name} — Shift over
                  </Badge>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Idle Time Timeline */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <CardTitle className="text-base font-display">Idle Time Timeline</CardTitle>
              <Tabs value={timeRange} onValueChange={(v) => setTimeRange(v as TimeRange)}>
                <TabsList className="h-8 w-full sm:w-auto">
                  <TabsTrigger value="daily" className="h-6 flex-1 px-3 text-xs sm:flex-none">Daily</TabsTrigger>
                  <TabsTrigger value="weekly" className="h-6 flex-1 px-3 text-xs sm:flex-none">Weekly</TabsTrigger>
                  <TabsTrigger value="monthly" className="h-6 flex-1 px-3 text-xs sm:flex-none">Monthly</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
          </CardHeader>
          <CardContent>
            {timelineData.length > 0 ? (
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={timelineData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} label={{ value: 'minutes', angle: -90, position: 'insideLeft', style: { fontSize: 11 } }} />
                  <Tooltip formatter={(value: number) => [`${value} min`, 'Idle Time']} />
                  <Bar dataKey="idleMinutes" fill="hsl(var(--destructive))" radius={[4, 4, 0, 0]} name="Idle Time" />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-center text-muted-foreground py-8">No idle data yet</p>
            )}
          </CardContent>
        </Card>

        {/* Idle by employee */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-display">Idle Time by Employee</CardTitle>
          </CardHeader>
          <CardContent>
            {employeeIdleData.length > 0 ? (
              <ResponsiveContainer width="100%" height={250}>
                <BarChart data={employeeIdleData} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis type="number" tick={{ fontSize: 12 }} label={{ value: 'minutes', position: 'insideBottom', style: { fontSize: 11 } }} />
                  <YAxis type="category" dataKey="name" tick={{ fontSize: 12 }} width={100} />
                  <Tooltip formatter={(value: number) => [`${value} min`, 'Idle Time']} />
                  <Bar dataKey="idleMinutes" fill="hsl(var(--destructive))" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-center text-muted-foreground py-8">No idle data yet</p>
            )}
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Tasks by category */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-display">Tasks by Category</CardTitle>
            </CardHeader>
            <CardContent>
              {categoryData.length > 0 ? (
                <ResponsiveContainer width="100%" height={250}>
                  <BarChart data={categoryData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="tasks" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <p className="text-center text-muted-foreground py-8">No data yet</p>
              )}
            </CardContent>
          </Card>

          {/* Tasks by employee */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-display">Tasks by Employee</CardTitle>
            </CardHeader>
            <CardContent>
              {employeeData.length > 0 ? (
                <ResponsiveContainer width="100%" height={250}>
                  <PieChart>
                    <Pie data={employeeData} dataKey="tasks" nameKey="name" cx="50%" cy="50%" outerRadius={80} label={({ name, tasks }) => `${name}: ${tasks}`}>
                      {employeeData.map((_, i) => (
                        <Cell key={i} fill={COLORS[i % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <p className="text-center text-muted-foreground py-8">No data yet</p>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Employee performance table */}
        {employeeData.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-display">Employee Performance</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b">
                      <th className="text-left py-2 font-medium text-muted-foreground">Employee</th>
                      <th className="text-right py-2 font-medium text-muted-foreground">Tasks</th>
                      <th className="text-right py-2 font-medium text-muted-foreground">Avg Time</th>
                      <th className="text-right py-2 font-medium text-muted-foreground">Idle Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {employeeData.map((e, i) => {
                      const idleEntry = employeeIdleData.find(d => d.name === e.name);
                      return (
                        <tr key={i} className="border-b border-border/50">
                          <td className="py-2 font-medium">{e.name}</td>
                          <td className="py-2 text-right">{e.tasks}</td>
                          <td className="py-2 text-right">{e.avgMinutes}m</td>
                          <td className="py-2 text-right text-destructive">{idleEntry ? `${idleEntry.idleMinutes}m` : '0m'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Task History - User-wise */}
        <TaskHistorySection
          tasks={taskHistoryTasks}
          profiles={profiles}
          historyRange={historyRange}
          setHistoryRange={setHistoryRange}
          loading={isTaskHistoryLoading}
        />
      </div>
    </AppLayout>
  );
}

function TaskHistorySection({
  tasks,
  profiles,
  historyRange,
  setHistoryRange,
  loading,
}: {
  tasks: any[];
  profiles: Map<string, string>;
  historyRange: 'day' | 'week' | 'month';
  setHistoryRange: (r: 'day' | 'week' | 'month') => void;
  loading: boolean;
}) {
  const [openEmployees, setOpenEmployees] = useState<Set<string>>(new Set());

  // Group by employee
  const byEmployee = new Map<string, { name: string; tasks: any[] }>();
  tasks.forEach((t: any) => {
    const id = t.assigned_to;
    if (!byEmployee.has(id)) {
      byEmployee.set(id, { name: profiles.get(id) || t.employee_name || 'Unknown', tasks: [] });
    }
    byEmployee.get(id)!.tasks.push(t);
  });

  // Sort employees by task count descending
  const employees = Array.from(byEmployee.entries()).sort((a, b) => b[1].tasks.length - a[1].tasks.length);

  const toggleEmployee = (id: string) => {
    setOpenEmployees(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base font-display flex items-center gap-2">
            <History className="w-4 h-4" /> Task History
          </CardTitle>
          <Tabs value={historyRange} onValueChange={(v) => setHistoryRange(v as any)}>
            <TabsList className="h-8 w-full sm:w-auto">
              <TabsTrigger value="day" className="h-6 flex-1 px-3 text-xs sm:flex-none">Today</TabsTrigger>
              <TabsTrigger value="week" className="h-6 flex-1 px-3 text-xs sm:flex-none">This Week</TabsTrigger>
              <TabsTrigger value="month" className="h-6 flex-1 px-3 text-xs sm:flex-none">This Month</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </CardHeader>
      <CardContent>
        <p className="mb-3 text-xs text-muted-foreground">
          Showing the latest completed tasks in the selected period, capped to keep the page fast.
        </p>
        {loading ? (
          <p className="text-sm text-muted-foreground text-center py-8">Loading task history...</p>
        ) : employees.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-8">No completed tasks in this period</p>
        ) : (
          <div className="space-y-2">
            {employees.map(([empId, { name, tasks: empTasks }]) => {
              const isOpen = openEmployees.has(empId);
              const totalDuration = empTasks.reduce((s: number, t: any) => s + (t.duration_seconds || 0), 0);
              const visibleTasks = empTasks
                .sort((a: any, b: any) => new Date(b.end_time).getTime() - new Date(a.end_time).getTime())
                .slice(0, 8);
              return (
                <Collapsible key={empId} open={isOpen} onOpenChange={() => toggleEmployee(empId)}>
                  <CollapsibleTrigger className="w-full">
                    <div className="flex flex-col gap-2 rounded-lg border border-border/50 bg-muted/50 p-3 transition-colors hover:bg-muted/80 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-center gap-3 min-w-0">
                        {isOpen ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
                        <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary text-sm font-bold">
                          {name[0]}
                        </div>
                        <span className="font-medium text-sm">{name}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <Badge variant="secondary">{empTasks.length} task{empTasks.length !== 1 ? 's' : ''}</Badge>
                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {totalDuration >= 3600 ? `${Math.round(totalDuration / 3600 * 10) / 10}h` : `${Math.round(totalDuration / 60)}m`}
                        </span>
                      </div>
                    </div>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="ml-11 mt-1 space-y-1">
                      {visibleTasks.map((task: any) => (
                          <div key={task.id} className="flex flex-col gap-2 rounded border border-border/30 bg-background p-2 pl-4 text-sm sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0">
                              <p className="font-medium truncate">{task.task_templates?.title || 'Untitled'}</p>
                              <p className="text-xs text-muted-foreground">
                                {task.task_templates?.categories?.name} • Completed {format(new Date(task.end_time), 'MMM d, h:mm a')}
                              </p>
                            </div>
                            {task.duration_seconds && (
                              <span className="text-xs text-muted-foreground flex items-center gap-1 shrink-0 ml-2">
                                <Clock className="w-3 h-3" />
                                {Math.round(task.duration_seconds / 60)}m
                              </span>
                            )}
                          </div>
                        ))}
                      {empTasks.length > visibleTasks.length && (
                        <p className="px-1 py-2 text-xs text-muted-foreground">
                          Showing latest {visibleTasks.length} of {empTasks.length} tasks for {name}.
                        </p>
                      )}
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
