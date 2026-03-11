import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import AppLayout from '@/components/AppLayout';
import { useTaskTemplates, useAllEmployees, useCategories } from '@/hooks/useTasks';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { ClipboardList, Send, Plus, Trash2 } from 'lucide-react';

export default function AssignTasks() {
  const { user, isOwner } = useAuth();
  const { data: templates } = useTaskTemplates();
  const { data: employees } = useAllEmployees();
  const { data: categories } = useCategories();
  const qc = useQueryClient();

  const [templateId, setTemplateId] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [priority, setPriority] = useState('3');
  const [expectedMinutes, setExpectedMinutes] = useState('');

  // New template dialog state
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategoryId, setNewCategoryId] = useState('');
  const [newDuration, setNewDuration] = useState('');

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

  const createTemplate = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.from('task_templates').insert({
        title: newTitle,
        category_id: newCategoryId,
        expected_duration_minutes: newDuration ? parseInt(newDuration) : null,
        created_by: user!.id,
      }).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: (data) => {
      toast.success('Template added to list');
      setNewTitle('');
      setNewCategoryId('');
      setNewDuration('');
      setShowAddDialog(false);
      setTemplateId(data.id);
      qc.invalidateQueries({ queryKey: ['task-templates'] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const deleteTemplate = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('task_templates').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success('Template removed');
      if (templateId) setTemplateId('');
      qc.invalidateQueries({ queryKey: ['task-templates'] });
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
                <div className="flex items-center justify-between">
                  <Label>Task Template *</Label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-xs text-primary"
                    onClick={() => setShowAddDialog(true)}
                  >
                    <Plus className="w-3 h-3 mr-1" /> Add New
                  </Button>
                </div>
                <Select value={templateId} onValueChange={setTemplateId} required>
                  <SelectTrigger>
                    <SelectValue placeholder="Select a task template" />
                  </SelectTrigger>
                  <SelectContent>
                    {templates?.map((t: any) => (
                      <div key={t.id} className="flex items-center">
                        <SelectItem value={t.id} className="flex-1">
                          {t.title} ({t.categories?.name})
                        </SelectItem>
                        {isOwner && (
                          <button
                            type="button"
                            className="p-1 mr-2 text-destructive/60 hover:text-destructive transition-colors"
                            onClick={(e) => {
                              e.stopPropagation();
                              deleteTemplate.mutate(t.id);
                            }}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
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

      {/* Add New Template Dialog */}
      <Dialog open={showAddDialog} onOpenChange={setShowAddDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add New Task Template</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => { e.preventDefault(); createTemplate.mutate(); }} className="space-y-4">
            <div className="space-y-2">
              <Label>Title *</Label>
              <Input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} required placeholder="e.g. Packing Small Toy" />
            </div>
            <div className="space-y-2">
              <Label>Category *</Label>
              <Select value={newCategoryId} onValueChange={setNewCategoryId} required>
                <SelectTrigger><SelectValue placeholder="Select category" /></SelectTrigger>
                <SelectContent>
                  {categories?.map((c: any) => (
                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Expected Duration (min)</Label>
              <Input type="number" value={newDuration} onChange={(e) => setNewDuration(e.target.value)} placeholder="Optional" min={1} />
            </div>
            <Button type="submit" className="w-full" disabled={!newTitle || !newCategoryId || createTemplate.isPending}>
              Add Template
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}
