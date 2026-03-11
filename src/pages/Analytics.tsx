import { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import AppLayout from '@/components/AppLayout';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { BarChart3, Clock, CheckCircle2, Coffee, TrendingUp, Wifi, History, ChevronDown, ChevronRight } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, LineChart, Line } from 'recharts';
import { Badge } from '@/components/ui/badge';
import { startOfDay, startOfWeek, startOfMonth, endOfDay, endOfWeek, endOfMonth, format, subDays, subWeeks, subMonths, eachDayOfInterval, eachWeekOfInterval, eachMonthOfInterval } from 'date-fns';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';

const COLORS = ['hsl(220,70%,50%)', 'hsl(160,60%,45%)', 'hsl(38,92%,50%)', 'hsl(0,72%,55%)', 'hsl(280,60%,50%)'];

type TimeRange = 'daily' | 'weekly' | 'monthly';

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

function buildTimelineData(idleLogs: any[], range: TimeRange) {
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
    idleLogs.forEach((log: any) => {
      const logStart = new Date(log.idle_start_time);
      const logEnd = log.idle_end_time ? new Date(log.idle_end_time) : new Date();
      // Check overlap
      const overlapStart = Math.max(logStart.getTime(), start.getTime());
      const overlapEnd = Math.min(logEnd.getTime(), end.getTime());
      if (overlapEnd > overlapStart) {
        totalIdleMinutes += (overlapEnd - overlapStart) / 60000;
      }
    });
    return { label, idleMinutes: Math.round(totalIdleMinutes) };
  });
}

function buildEmployeeIdleData(idleLogs: any[], profiles: Map<string, string>) {
  const empMap = new Map<string, number>();
  idleLogs.forEach((log: any) => {
    const dur = log.idle_duration_seconds || (log.idle_end_time
      ? Math.round((new Date(log.idle_end_time).getTime() - new Date(log.idle_start_time).getTime()) / 1000)
      : Math.round((Date.now() - new Date(log.idle_start_time).getTime()) / 1000));
    empMap.set(log.employee_id, (empMap.get(log.employee_id) || 0) + dur);
  });
  return Array.from(empMap.entries()).map(([id, secs]) => ({
    name: profiles.get(id) || 'Unknown',
    idleMinutes: Math.round(secs / 60),
    idleHours: Math.round(secs / 3600 * 10) / 10,
  })).sort((a, b) => b.idleMinutes - a.idleMinutes);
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
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [isRealtime, queryClient]);

  const { data: stats } = useQuery({
    queryKey: ['analytics', user?.id, isOwner, timeRange],
    queryFn: async () => {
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

      if (employeeIds.length === 0) return { tasks: [], idleLogs: [], profiles: new Map() };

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

      return { tasks: tasksWithNames, idleLogs: idleLogs || [], profiles: profileMap };
    },
    enabled: !!user,
  });

  const tasks = stats?.tasks || [];
  const idleLogs = stats?.idleLogs || [];
  const profiles = stats?.profiles || new Map<string, string>();
  const totalTasks = tasks.length;
  const avgDuration = totalTasks > 0
    ? Math.round(tasks.reduce((sum: number, t: any) => sum + (t.duration_seconds || 0), 0) / totalTasks / 60)
    : 0;

  // Total idle time
  const totalIdleSeconds = idleLogs.reduce((sum: number, l: any) => {
    if (l.idle_duration_seconds) return sum + l.idle_duration_seconds;
    const end = l.idle_end_time ? new Date(l.idle_end_time).getTime() : Date.now();
    return sum + Math.round((end - new Date(l.idle_start_time).getTime()) / 1000);
  }, 0);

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
  const currentlyIdle = idleLogs
    .filter((l: any) => !l.idle_end_time)
    .map((l: any) => ({
      name: profiles.get(l.employee_id) || 'Unknown',
      since: l.idle_start_time,
      minutes: Math.round((Date.now() - new Date(l.idle_start_time).getTime()) / 60000),
    }));

  return (
    <AppLayout>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-display font-bold flex items-center gap-2">
              <BarChart3 className="w-6 h-6" /> Analytics
            </h1>
            <p className="text-muted-foreground text-sm">Productivity statistics and insights</p>
          </div>
          <Badge
            variant={isRealtime ? 'default' : 'outline'}
            className="cursor-pointer flex items-center gap-1.5"
            onClick={() => setIsRealtime(!isRealtime)}
          >
            <Wifi className={`w-3 h-3 ${isRealtime ? 'animate-pulse' : ''}`} />
            {isRealtime ? 'Live' : 'Paused'}
          </Badge>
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

        {/* Idle Time Timeline */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base font-display">Idle Time Timeline</CardTitle>
              <Tabs value={timeRange} onValueChange={(v) => setTimeRange(v as TimeRange)}>
                <TabsList className="h-8">
                  <TabsTrigger value="daily" className="text-xs px-3 h-6">Daily</TabsTrigger>
                  <TabsTrigger value="weekly" className="text-xs px-3 h-6">Weekly</TabsTrigger>
                  <TabsTrigger value="monthly" className="text-xs px-3 h-6">Monthly</TabsTrigger>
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
        <TaskHistorySection tasks={tasks} profiles={profiles} historyRange={historyRange} setHistoryRange={setHistoryRange} />
      </div>
    </AppLayout>
  );
}

function TaskHistorySection({
  tasks,
  profiles,
  historyRange,
  setHistoryRange,
}: {
  tasks: any[];
  profiles: Map<string, string>;
  historyRange: 'day' | 'week' | 'month';
  setHistoryRange: (r: 'day' | 'week' | 'month') => void;
}) {
  const [openEmployees, setOpenEmployees] = useState<Set<string>>(new Set());

  const now = new Date();
  let rangeStart: Date;
  if (historyRange === 'day') rangeStart = startOfDay(now);
  else if (historyRange === 'week') rangeStart = startOfWeek(now, { weekStartsOn: 1 });
  else rangeStart = startOfMonth(now);

  // Filter tasks within the selected range
  const filteredTasks = tasks.filter((t: any) => t.end_time && new Date(t.end_time) >= rangeStart);

  // Group by employee
  const byEmployee = new Map<string, { name: string; tasks: any[] }>();
  filteredTasks.forEach((t: any) => {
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
        <div className="flex items-center justify-between">
          <CardTitle className="text-base font-display flex items-center gap-2">
            <History className="w-4 h-4" /> Task History
          </CardTitle>
          <Tabs value={historyRange} onValueChange={(v) => setHistoryRange(v as any)}>
            <TabsList className="h-8">
              <TabsTrigger value="day" className="text-xs px-3 h-6">Today</TabsTrigger>
              <TabsTrigger value="week" className="text-xs px-3 h-6">This Week</TabsTrigger>
              <TabsTrigger value="month" className="text-xs px-3 h-6">This Month</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </CardHeader>
      <CardContent>
        {employees.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-8">No completed tasks in this period</p>
        ) : (
          <div className="space-y-2">
            {employees.map(([empId, { name, tasks: empTasks }]) => {
              const isOpen = openEmployees.has(empId);
              const totalDuration = empTasks.reduce((s: number, t: any) => s + (t.duration_seconds || 0), 0);
              return (
                <Collapsible key={empId} open={isOpen} onOpenChange={() => toggleEmployee(empId)}>
                  <CollapsibleTrigger className="w-full">
                    <div className="flex items-center justify-between p-3 rounded-lg bg-muted/50 border border-border/50 hover:bg-muted/80 transition-colors cursor-pointer">
                      <div className="flex items-center gap-3">
                        {isOpen ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
                        <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-primary text-sm font-bold">
                          {name[0]}
                        </div>
                        <span className="font-medium text-sm">{name}</span>
                      </div>
                      <div className="flex items-center gap-3">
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
                      {empTasks
                        .sort((a: any, b: any) => new Date(b.end_time).getTime() - new Date(a.end_time).getTime())
                        .map((task: any) => (
                          <div key={task.id} className="flex items-center justify-between p-2 pl-4 rounded bg-background border border-border/30 text-sm">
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
