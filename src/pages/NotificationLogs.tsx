import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import AppLayout from '@/components/AppLayout';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { BellRing, CheckCircle2, XCircle } from 'lucide-react';

type DeliveryStatus = 'all' | 'sent' | 'failed';
const DELIVERY_FETCH_LIMIT = 500;

export default function NotificationLogs() {
  const [statusFilter, setStatusFilter] = useState<DeliveryStatus>('all');

  const { data, isLoading, error } = useQuery({
    queryKey: ['notification-deliveries', statusFilter],
    queryFn: async () => {
      let query = supabase
        .from('notification_deliveries')
        .select('id, task_id, employee_id, channel, status, message_body, error_text, created_at, provider_response')
        .order('created_at', { ascending: false })
        .limit(DELIVERY_FETCH_LIMIT);

      if (statusFilter !== 'all') {
        query = query.eq('status', statusFilter);
      }

      const { data: rows, error: rowsError } = await query;
      if (rowsError) throw rowsError;

      const employeeIds = [...new Set((rows || []).map((r: any) => r.employee_id).filter(Boolean))];
      let nameMap = new Map<string, string>();
      if (employeeIds.length > 0) {
        const { data: profiles, error: profilesError } = await supabase
          .from('profiles')
          .select('id, full_name, email')
          .in('id', employeeIds);
        if (profilesError) throw profilesError;
        nameMap = new Map((profiles || []).map((p: any) => [p.id, p.full_name || p.email || 'Unknown']));
      }

      return (rows || []).map((row: any) => ({
        ...row,
        employee_name: nameMap.get(row.employee_id) || 'Unknown',
      }));
    },
    refetchInterval: 10000,
  });

  const totals = useMemo(() => {
    const rows = data || [];
    const sent = rows.filter((r: any) => r.status === 'sent').length;
    const failed = rows.filter((r: any) => r.status === 'failed').length;
    return { total: rows.length, sent, failed };
  }, [data]);

  return (
    <AppLayout>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl sm:text-2xl font-display font-bold flex items-center gap-2">
              <BellRing className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" />
              Notification Logs
            </h1>
            <p className="text-muted-foreground text-sm">
              Audit WhatsApp delivery status for task assignments (latest {DELIVERY_FETCH_LIMIT} records).
            </p>
          </div>
          <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as DeliveryStatus)}>
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              <SelectItem value="sent">Sent</SelectItem>
              <SelectItem value="failed">Failed</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">
                {statusFilter === 'all' ? 'Total' : `Matching “${statusFilter}”`}
              </p>
              <p className="text-2xl font-display font-bold">{totals.total}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Sent</p>
                <p className="text-2xl font-display font-bold">{totals.sent}</p>
              </div>
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Failed</p>
                <p className="text-2xl font-display font-bold">{totals.failed}</p>
              </div>
              <XCircle className="w-5 h-5 text-destructive" />
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base font-display">Recent Delivery Attempts</CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <p className="text-sm text-muted-foreground">Loading logs...</p>
            ) : error ? (
              <p className="text-sm text-destructive">Failed to load logs: {(error as Error).message}</p>
            ) : !data || data.length === 0 ? (
              <p className="text-sm text-muted-foreground">No notification logs yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b">
                      <th className="text-left py-2 pr-3 font-medium text-muted-foreground whitespace-nowrap">Time</th>
                      <th className="text-left py-2 pr-3 font-medium text-muted-foreground whitespace-nowrap">Employee</th>
                      <th className="text-left py-2 pr-3 font-medium text-muted-foreground whitespace-nowrap">Status</th>
                      <th className="text-left py-2 pr-3 font-medium text-muted-foreground">Message</th>
                      <th className="text-left py-2 font-medium text-muted-foreground">Error</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.map((row: any) => (
                      <tr key={row.id} className="border-b border-border/40 align-top">
                        <td className="py-3 pr-3 whitespace-nowrap text-muted-foreground">
                          {new Date(row.created_at).toLocaleString()}
                        </td>
                        <td className="py-3 pr-3">
                          <span className="font-medium">{row.employee_name}</span>
                        </td>
                        <td className="py-3 pr-3">
                          <Badge variant={row.status === 'sent' ? 'default' : 'destructive'}>{row.status}</Badge>
                        </td>
                        <td className="py-3 pr-3 max-w-xs">
                          {row.message_body ? (
                            <p className="line-clamp-2 leading-5">{row.message_body}</p>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </td>
                        <td className="py-3 max-w-xl">
                          {row.error_text ? (
                            <details className="group">
                              <summary className="cursor-pointer text-destructive hover:underline marker:text-muted-foreground">
                                View error details
                              </summary>
                              <pre className="mt-2 text-xs whitespace-pre-wrap break-words bg-destructive/5 border border-destructive/20 rounded-md p-2 text-destructive">
                                {row.error_text}
                              </pre>
                            </details>
                          ) : (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </AppLayout>
  );
}
