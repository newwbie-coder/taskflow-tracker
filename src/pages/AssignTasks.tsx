import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import AppLayout from '@/components/AppLayout';
import { useTaskTemplates, useAllEmployees } from '@/hooks/useTasks';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { ClipboardList, Send } from 'lucide-react';

export default function AssignTasks() {
  const { user } = useAuth();
  const { data: templates } = useTaskTemplates();
  const { data: employees } = useAllEmployees();
  const qc = useQueryClient();

  const [templateId, setTemplateId] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [priority, setPriority] = useState('3');
  const [expectedMinutes, setExpectedMinutes] = useState('');

  const assignMutation = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('tasks').insert({
        template_id: templateId,
        assigned_to: employeeId,
        assigned_by: user!.id,
        priority: parseInt(priority),
        expected_completion_minutes: expectedMinutes ? parseInt(expectedMinutes) : null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success('Task assigned successfully');
      setTemplateId('');
      setEmployeeId('');
      setPriority('3');
      setExpectedMinutes('');
      qc.invalidateQueries({ queryKey: ['team-tasks'] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  return (
    <AppLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-display font-bold flex items-center gap-2">
            <ClipboardList className="w-6 h-6" /> Assign Tasks
          </h1>
          <p className="text-muted-foreground text-sm">Select a template and assign to employees</p>
        </div>

        <Card className="max-w-lg">
          <CardHeader>
            <CardTitle className="text-lg font-display">New Task Assignment</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                assignMutation.mutate();
              }}
              className="space-y-4"
            >
              <div className="space-y-2">
                <Label>Task Template *</Label>
                <Select value={templateId} onValueChange={setTemplateId} required>
                  <SelectTrigger>
                    <SelectValue placeholder="Select a task template" />
                  </SelectTrigger>
                  <SelectContent>
                    {templates?.map((t: any) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.title} ({t.categories?.name})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Assign To *</Label>
                <Select value={employeeId} onValueChange={setEmployeeId} required>
                  <SelectTrigger>
                    <SelectValue placeholder="Select employee" />
                  </SelectTrigger>
                  <SelectContent>
                    {employees?.map((e: any) => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.full_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Priority</Label>
                <Select value={priority} onValueChange={setPriority}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">Urgent</SelectItem>
                    <SelectItem value="2">High</SelectItem>
                    <SelectItem value="3">Normal</SelectItem>
                    <SelectItem value="4">Low</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Expected Duration (minutes)</Label>
                <Input
                  type="number"
                  value={expectedMinutes}
                  onChange={(e) => setExpectedMinutes(e.target.value)}
                  placeholder="Optional"
                  min={1}
                />
              </div>

              <Button type="submit" className="w-full" disabled={!templateId || !employeeId || assignMutation.isPending}>
                <Send className="w-4 h-4 mr-2" /> Assign Task
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </AppLayout>
  );
}
