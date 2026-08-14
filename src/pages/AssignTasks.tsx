import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import AppLayout from '@/components/AppLayout';
import AudioDescriptionRecorder from '@/components/AudioDescriptionRecorder';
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
import { ClipboardList, Send, Plus } from 'lucide-react';
import { extensionForMime, storageContentType, type AudioRecording } from '@/lib/audioRecorder';

export default function AssignTasks() {
  const { user } = useAuth();
  const { data: templates, isLoading: templatesLoading } = useTaskTemplates();
  const { data: employees, isLoading: employeesLoading } = useAllEmployees();
  const { data: categories } = useCategories();
  const qc = useQueryClient();

  const [templateId, setTemplateId] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [priority, setPriority] = useState('3');
  const [expectedMinutes, setExpectedMinutes] = useState('');
  const [audioRecording, setAudioRecording] = useState<AudioRecording | null>(null);

  const [showAddDialog, setShowAddDialog] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategoryId, setNewCategoryId] = useState('');
  const [newDuration, setNewDuration] = useState('');

  const assignMutation = useMutation({
    mutationFn: async () => {
      const selectedTemplate = templates?.find((t: any) => t.id === templateId);
      const selectedEmployee = employees?.find((e: any) => e.id === employeeId);

      let audioPath: string | null = null;
      if (audioRecording && user) {
        if (!audioRecording.blob?.size) {
          throw new Error('Audio recording is empty. Re-record or upload a file.');
        }
        const ext = extensionForMime(audioRecording.mimeType);
        audioPath = `${user.id}/${Date.now()}.${ext}`;
        const contentType = storageContentType(audioRecording.mimeType);
        const { error: uploadError } = await supabase.storage
          .from('task-audio')
          .upload(audioPath, audioRecording.blob, {
            contentType,
            upsert: false,
          });
        if (uploadError) throw uploadError;
      }

      const { data, error } = await supabase.functions.invoke('assign-task', {
        body: {
          template_id: templateId,
          assigned_to: employeeId,
          priority: parseInt(priority),
          expected_completion_minutes: expectedMinutes ? parseInt(expectedMinutes) : null,
          audio_path: audioPath,
        },
      });
      if (error) throw error;

      if (!data?.ok) {
        throw new Error(data?.error || 'Assignment failed');
      }

      return {
        notified: !!data?.notified,
        notifyErrorMessage: data?.notify_error || null,
        templateTitle: selectedTemplate?.title,
        employeeName: selectedEmployee?.full_name,
      };
    },
    onSuccess: (result) => {
      toast.success('Task assigned successfully');
      if (result?.notified) {
        toast.success(`WhatsApp notification sent to ${result.employeeName || 'employee'}.`);
      } else {
        toast.warning(`Task assigned, but WhatsApp notification could not be sent (${result?.notifyErrorMessage || 'unknown reason'}).`);
      }
      setTemplateId('');
      setEmployeeId('');
      setPriority('3');
      setExpectedMinutes('');
      if (audioRecording?.url) URL.revokeObjectURL(audioRecording.url);
      setAudioRecording(null);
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

  return (
    <AppLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-display font-bold flex items-center gap-2">
            <ClipboardList className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" /> Assign Tasks
          </h1>
          <p className="text-muted-foreground text-sm">Select a template and assign to employees</p>
        </div>

        <Card className="max-w-lg w-full">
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
                <div className="flex items-center justify-between gap-2">
                  <Label>Task Template *</Label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-xs text-primary shrink-0"
                    onClick={() => setShowAddDialog(true)}
                  >
                    <Plus className="w-3 h-3 mr-1" /> Add New
                  </Button>
                </div>
                <Select value={templateId} onValueChange={setTemplateId} required disabled={templatesLoading}>
                  <SelectTrigger>
                    <SelectValue placeholder={templatesLoading ? 'Loading templates…' : 'Select a task template'} />
                  </SelectTrigger>
                  <SelectContent>
                    {templates?.map((t: any) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.title} ({t.categories?.name})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {!templatesLoading && (!templates || templates.length === 0) && (
                  <p className="text-xs text-muted-foreground">
                    No templates yet. Use “Add New” to create your first one.
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label>Assign To *</Label>
                <Select value={employeeId} onValueChange={setEmployeeId} required disabled={employeesLoading}>
                  <SelectTrigger>
                    <SelectValue placeholder={employeesLoading ? 'Loading employees…' : 'Select employee'} />
                  </SelectTrigger>
                  <SelectContent>
                    {employees?.map((e: any) => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.full_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {!employeesLoading && (!employees || employees.length === 0) && (
                  <p className="text-xs text-muted-foreground">
                    No employees available. Assign team members in Manage Users first.
                  </p>
                )}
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

              <AudioDescriptionRecorder recording={audioRecording} onChange={setAudioRecording} />

              <Button type="submit" className="w-full" disabled={!templateId || !employeeId || assignMutation.isPending}>
                <Send className="w-4 h-4 mr-2" /> {assignMutation.isPending ? 'Assigning…' : 'Assign Task'}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <Dialog open={showAddDialog} onOpenChange={setShowAddDialog}>
        <DialogContent className="max-w-[calc(100vw-2rem)] sm:max-w-lg">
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
