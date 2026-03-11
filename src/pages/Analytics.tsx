import { useQuery } from '@tanstack/react-query';
import AppLayout from '@/components/AppLayout';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { BarChart3, Clock, CheckCircle2, Coffee, TrendingUp } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';

const COLORS = ['hsl(220,70%,50%)', 'hsl(160,60%,45%)', 'hsl(38,92%,50%)', 'hsl(0,72%,55%)', 'hsl(280,60%,50%)'];

export default function Analytics() {
  const { user, isOwner } = useAuth();

  const { data: stats } = useQuery({
    queryKey: ['analytics', user?.id, isOwner],
    queryFn: async () => {
      // Get completed tasks
      let query = supabase
        .from('tasks')
        .select('*, task_templates(title, categories(name))')
        .eq('status', 'completed');

      if (!isOwner) {
        const { data: team } = await supabase
          .from('team_members')
          .select('employee_id')
          .eq('manager_id', user!.id);
        const ids = team?.map((t: any) => t.employee_id) || [];
        if (ids.length > 0) {
          query = query.in('assigned_to', ids);
        }
      }

      const { data: tasks } = await query;

      // Fetch profile names
      let tasksWithNames = tasks || [];
      if (tasks && tasks.length > 0) {
        const empIds = [...new Set(tasks.map((t: any) => t.assigned_to))];
        const { data: profiles } = await supabase.from('profiles').select('id, full_name').in('id', empIds);
        const profileMap = new Map(profiles?.map((p: any) => [p.id, p.full_name]) || []);
        tasksWithNames = tasks.map((t: any) => ({ ...t, employee_name: profileMap.get(t.assigned_to) || 'Unknown' }));
      }

      // Get idle logs
      let idleQuery = supabase.from('idle_logs').select('*');
      if (!isOwner) {
        const { data: team } = await supabase
          .from('team_members')
          .select('employee_id')
          .eq('manager_id', user!.id);
        const ids = team?.map((t: any) => t.employee_id) || [];
        if (ids.length > 0) {
          idleQuery = idleQuery.in('employee_id', ids);
        }
      }
      const { data: idleLogs } = await idleQuery;

      return { tasks: tasksWithNames, idleLogs: idleLogs || [] };
    },
    enabled: !!user,
  });

  const tasks = stats?.tasks || [];
  const totalTasks = tasks.length;
  const avgDuration = totalTasks > 0
    ? Math.round(tasks.reduce((sum: number, t: any) => sum + (t.duration_seconds || 0), 0) / totalTasks / 60)
    : 0;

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
    name,
    tasks: v.count,
    avgMinutes: Math.round(v.totalDuration / v.count / 60),
  }));

  // Employee breakdown
  const empMap = new Map<string, { name: string; count: number; totalDuration: number }>();
  tasks.forEach((t: any) => {
    const name = t.profiles?.full_name || 'Unknown';
    const existing = empMap.get(t.assigned_to) || { name, count: 0, totalDuration: 0 };
    existing.count++;
    existing.totalDuration += t.duration_seconds || 0;
    empMap.set(t.assigned_to, existing);
  });
  const employeeData = Array.from(empMap.values()).map((v) => ({
    name: v.name,
    tasks: v.count,
    avgMinutes: Math.round(v.totalDuration / v.count / 60),
  }));

  const totalIdleSeconds = (stats?.idleLogs || []).reduce((sum: number, l: any) => sum + (l.idle_duration_seconds || 0), 0);

  return (
    <AppLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-display font-bold flex items-center gap-2">
            <BarChart3 className="w-6 h-6" /> Analytics
          </h1>
          <p className="text-muted-foreground text-sm">Productivity statistics and insights</p>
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
              <div className="w-10 h-10 rounded-lg bg-success/10 flex items-center justify-center">
                <Clock className="w-5 h-5 text-success" />
              </div>
              <div>
                <p className="text-2xl font-display font-bold">{avgDuration}m</p>
                <p className="text-xs text-muted-foreground">Avg Completion</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-warning/10 flex items-center justify-center">
                <Coffee className="w-5 h-5 text-warning" />
              </div>
              <div>
                <p className="text-2xl font-display font-bold">{Math.round(totalIdleSeconds / 3600)}h</p>
                <p className="text-xs text-muted-foreground">Total Idle Time</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
                <TrendingUp className="w-5 h-5 text-primary" />
              </div>
              <div>
                <p className="text-2xl font-display font-bold">{categoryData.length}</p>
                <p className="text-xs text-muted-foreground">Categories</p>
              </div>
            </CardContent>
          </Card>
        </div>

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

        {/* Employee table */}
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
                    </tr>
                  </thead>
                  <tbody>
                    {employeeData.map((e, i) => (
                      <tr key={i} className="border-b border-border/50">
                        <td className="py-2 font-medium">{e.name}</td>
                        <td className="py-2 text-right">{e.tasks}</td>
                        <td className="py-2 text-right">{e.avgMinutes}m</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </AppLayout>
  );
}
