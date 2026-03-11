import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import AppLayout from '@/components/AppLayout';
import { useTaskTemplates, useCategories } from '@/hooks/useTasks';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { ListTodo, Plus, Trash2, FolderPlus } from 'lucide-react';

export default function Templates() {
  const { user, isOwner } = useAuth();
  const { data: templates } = useTaskTemplates();
  const { data: categories } = useCategories();
  const qc = useQueryClient();

  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [duration, setDuration] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [showTemplateDialog, setShowTemplateDialog] = useState(false);
  const [showCategoryDialog, setShowCategoryDialog] = useState(false);

  const createTemplate = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('task_templates').insert({
        title,
        category_id: categoryId,
        expected_duration_minutes: duration ? parseInt(duration) : null,
        created_by: user!.id,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success('Template created');
      setTitle('');
      setCategoryId('');
      setDuration('');
      setShowTemplateDialog(false);
      qc.invalidateQueries({ queryKey: ['task-templates'] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const createCategory = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('categories').insert({ name: newCategory });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success('Category created');
      setNewCategory('');
      setShowCategoryDialog(false);
      qc.invalidateQueries({ queryKey: ['categories'] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const deleteTemplate = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('task_templates').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success('Template deleted');
      qc.invalidateQueries({ queryKey: ['task-templates'] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  return (
    <AppLayout>
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-display font-bold flex items-center gap-2">
              <ListTodo className="w-6 h-6" /> Task Templates
            </h1>
            <p className="text-muted-foreground text-sm">Manage standardized task templates</p>
          </div>
          <div className="flex gap-2">
            <Dialog open={showCategoryDialog} onOpenChange={setShowCategoryDialog}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                  <FolderPlus className="w-4 h-4 mr-1" /> Category
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>New Category</DialogTitle>
                </DialogHeader>
                <form onSubmit={(e) => { e.preventDefault(); createCategory.mutate(); }} className="space-y-4">
                  <div className="space-y-2">
                    <Label>Category Name</Label>
                    <Input value={newCategory} onChange={(e) => setNewCategory(e.target.value)} required placeholder="e.g. Packing" />
                  </div>
                  <Button type="submit" className="w-full" disabled={createCategory.isPending}>Create</Button>
                </form>
              </DialogContent>
            </Dialog>

            <Dialog open={showTemplateDialog} onOpenChange={setShowTemplateDialog}>
              <DialogTrigger asChild>
                <Button size="sm">
                  <Plus className="w-4 h-4 mr-1" /> Template
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>New Task Template</DialogTitle>
                </DialogHeader>
                <form onSubmit={(e) => { e.preventDefault(); createTemplate.mutate(); }} className="space-y-4">
                  <div className="space-y-2">
                    <Label>Title</Label>
                    <Input value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="e.g. Packing Small Toy" />
                  </div>
                  <div className="space-y-2">
                    <Label>Category</Label>
                    <Select value={categoryId} onValueChange={setCategoryId} required>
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
                    <Input type="number" value={duration} onChange={(e) => setDuration(e.target.value)} placeholder="Optional" min={1} />
                  </div>
                  <Button type="submit" className="w-full" disabled={!categoryId || createTemplate.isPending}>Create Template</Button>
                </form>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {templates?.map((t: any) => (
            <Card key={t.id}>
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="font-medium text-sm">{t.title}</p>
                  <p className="text-xs text-muted-foreground">{t.categories?.name}</p>
                  {t.expected_duration_minutes && (
                    <p className="text-xs text-muted-foreground">~{t.expected_duration_minutes} min</p>
                  )}
                </div>
                {isOwner && (
                  <Button variant="ghost" size="icon" onClick={() => deleteTemplate.mutate(t.id)}>
                    <Trash2 className="w-4 h-4 text-destructive" />
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}
          {(!templates || templates.length === 0) && (
            <p className="text-muted-foreground col-span-full text-center py-8">No templates yet. Create one to get started.</p>
          )}
        </div>
      </div>
    </AppLayout>
  );
}
