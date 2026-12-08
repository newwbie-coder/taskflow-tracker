import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { useTaskTemplates, useCategories, useAllEmployees } from '@/hooks/useTasks';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { CheckCircle2, Circle, ListChecks } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useState } from 'react';

const DISMISS_KEY = 'taskflow-setup-dismissed';

export default function SetupChecklist() {
  const { isOwner, isManager, user } = useAuth();
  const navigate = useNavigate();
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISS_KEY) === '1');
  const { data: templates } = useTaskTemplates();
  const { data: categories } = useCategories();
  const { data: employees } = useAllEmployees();

  const { data: shiftCount } = useQuery({
    queryKey: ['setup-shifts'],
    queryFn: async () => {
      const { count, error } = await supabase
        .from('recurring_shifts')
        .select('id', { count: 'exact', head: true });
      if (error) throw error;
      return count || 0;
    },
    enabled: !!user && (isOwner || isManager),
  });

  if (!isOwner && !isManager) return null;
  if (dismissed) return null;

  const teammates = (employees || []).filter((e: any) => e.id !== user?.id);
  const steps = [
    {
      id: 'categories',
      done: (categories?.length || 0) > 0,
      label: 'Create a task category',
      to: '/templates',
    },
    {
      id: 'templates',
      done: (templates?.length || 0) > 0,
      label: 'Create at least one task template',
      to: '/templates',
    },
    {
      id: 'people',
      done: teammates.length > 0,
      label: isOwner ? 'Invite your team by email' : 'Invite employees by email (form on this page)',
      to: isOwner ? '/users' : '/dashboard',
    },
    {
      id: 'shifts',
      done: (shiftCount || 0) > 0,
      label: 'Set a recurring shift',
      to: '/shifts',
    },
  ];

  if (steps.every((s) => s.done)) return null;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-display flex items-center gap-2">
          <ListChecks className="w-4 h-4" /> Get your workspace ready
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-xs text-muted-foreground">
          Do these once so employees can punch in and start work.
        </p>
        {steps.map((step) => (
          <button
            key={step.id}
            type="button"
            onClick={() => navigate(step.to)}
            className="flex w-full items-center gap-2 rounded-md p-2 text-left text-sm hover:bg-muted/50"
          >
            {step.done ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            ) : (
              <Circle className="h-4 w-4 text-muted-foreground shrink-0" />
            )}
            <span className={step.done ? 'text-muted-foreground line-through' : ''}>{step.label}</span>
          </button>
        ))}
        <Button
          variant="ghost"
          size="sm"
          className="w-full"
          onClick={() => {
            localStorage.setItem(DISMISS_KEY, '1');
            setDismissed(true);
          }}
        >
          Hide this list
        </Button>
      </CardContent>
    </Card>
  );
}
