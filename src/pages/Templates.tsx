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
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ListTodo, Plus, Trash2, FolderPlus } from 'lucide-react';

export default function Templates() {
  const { user, isOwner } = useAuth();
  const { data: templates, isLoading: templatesLoading } = useTaskTemplates();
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
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl sm:text-2xl font-display font-bold flex items-center gap-2">
              <ListTodo className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" /> Task Templates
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
                  <Button type="submit" className="w-full" disabled={!newCategory.trim() || createCategory.isPending}>
                    {createCategory.isPending ? 'Creating…' : 'Create'}
                  </Button>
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
                  <Button type="submit" className="w-full" disabled={!title.trim() || !categoryId || createTemplate.isPending}>
                    {createTemplate.isPending ? 'Creating…' : 'Create Template'}
                  </Button>
                </form>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {templatesLoading &&
            Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-20 w-full" />)}
          {!templatesLoading && templates?.map((t: any) => (
            <Card key={t.id}>
              <CardContent className="p-4 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-sm break-words">{t.title}</p>
                  <p className="text-xs text-muted-foreground">{t.categories?.name}</p>
                  {t.expected_duration_minutes && (
                    <p className="text-xs text-muted-foreground">~{t.expected_duration_minutes} min</p>
                  )}
                </div>
                {isOwner && (
                  <ConfirmDialog
                    trigger={
                      <Button variant="ghost" size="icon" aria-label={`Delete template ${t.title}`}>
                        <Trash2 className="w-4 h-4 text-destructive" />
                      </Button>
                    }
                    title={`Delete “${t.title}”?`}
                    description="This removes the template permanently. Tasks already assigned from it are not affected."
                    confirmLabel="Delete"
                    destructive
                    onConfirm={() => deleteTemplate.mutate(t.id)}
                  />
                )}
              </CardContent>
            </Card>
          ))}
          {!templatesLoading && (!templates || templates.length === 0) && (
            <p className="text-muted-foreground col-span-full text-center py-8">No templates yet. Create one to get started.</p>
          )}
        </div>
      </div>
    </AppLayout>
  );
}
