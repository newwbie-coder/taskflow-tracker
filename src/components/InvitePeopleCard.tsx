import { useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { UserPlus } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { publicAppUrl } from '@/lib/publicAppUrl';

export default function InvitePeopleCard() {
  const { isOwner, isManager } = useAuth();
  const qc = useQueryClient();
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<'employee' | 'manager' | 'owner'>('employee');
  const [pending, setPending] = useState(false);

  if (!isOwner && !isManager) return null;

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setPending(true);
    try {
      const { data, error } = await supabase.functions.invoke('invite-user', {
        body: {
          email,
          full_name: fullName || null,
          role: isOwner ? role : 'employee',
          redirect_to: publicAppUrl(),
        },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      toast.success(`Invite sent to ${email}`);
      setEmail('');
      setFullName('');
      qc.invalidateQueries({ queryKey: ['all-users-with-roles'] });
      qc.invalidateQueries({ queryKey: ['all-employees'] });
    } catch (err: any) {
      toast.error(err?.message || 'Could not send invite');
    } finally {
      setPending(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-display flex items-center gap-2">
          <UserPlus className="w-4 h-4" /> Invite by email
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={send} className="space-y-3">
          <p className="text-xs text-muted-foreground">
            This is the only way people join. They cannot create their own account on the login page.
          </p>
          <div className="space-y-2">
            <Label htmlFor="invite-name">Name</Label>
            <Input id="invite-name" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Priya Sharma" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="invite-email">Email</Label>
            <Input id="invite-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="priya@company.com" />
          </div>
          {isOwner && (
            <div className="space-y-2">
              <Label>Role</Label>
              <Select value={role} onValueChange={(v) => setRole(v as typeof role)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="employee">Employee</SelectItem>
                  <SelectItem value="manager">Manager</SelectItem>
                  <SelectItem value="owner">Owner</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
          <Button type="submit" className="w-full" disabled={pending || !email}>
            {pending ? 'Sending…' : 'Send invite'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
