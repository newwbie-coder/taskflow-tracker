import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import AppLayout from '@/components/AppLayout';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { Users, Shield, UserPlus, X, Network, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import InvitePeopleCard from '@/components/InvitePeopleCard';

export default function ManageUsers() {
  const qc = useQueryClient();

  const { data: users, isLoading: usersLoading, isError: usersError } = useQuery({
    queryKey: ['all-users-with-roles'],
    queryFn: async () => {
      const { data: profiles } = await supabase.from('profiles').select('*').order('full_name');
      const { data: roles } = await supabase.from('user_roles').select('*');
      return (profiles || []).map((p: any) => ({
        ...p,
        roles: (roles || []).filter((r: any) => r.user_id === p.id).map((r: any) => r.role),
      }));
    },
  });

  const { data: teamMembers } = useQuery({
    queryKey: ['team-members'],
    queryFn: async () => {
      const { data } = await supabase.from('team_members').select('*');
      return data || [];
    },
  });

  const removeTeamMember = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('team_members').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success('Team member removed');
      qc.invalidateQueries({ queryKey: ['team-members'] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const [selectedUser, setSelectedUser] = useState('');
  const [selectedRole, setSelectedRole] = useState('');
  const [showAssignTeam, setShowAssignTeam] = useState(false);
  const [managerId, setManagerId] = useState('');
  const [employeeId, setEmployeeId] = useState('');

  const addRole = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('user_roles').insert({
        user_id: selectedUser,
        role: selectedRole as 'owner' | 'manager' | 'employee',
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success('Role added');
      setSelectedUser('');
      setSelectedRole('');
      qc.invalidateQueries({ queryKey: ['all-users-with-roles'] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const removeRole = useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: 'owner' | 'manager' | 'employee' }) => {
      const { error } = await supabase
        .from('user_roles')
        .delete()
        .eq('user_id', userId)
        .eq('role', role);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success('Role removed');
      qc.invalidateQueries({ queryKey: ['all-users-with-roles'] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const assignTeam = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('team_members').insert({
        manager_id: managerId,
        employee_id: employeeId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success('Team member assigned');
      setManagerId('');
      setEmployeeId('');
      setShowAssignTeam(false);
      qc.invalidateQueries();
    },
    onError: (err: any) => toast.error(err.message),
  });

  const managers = users?.filter((u: any) => u.roles.includes('manager') || u.roles.includes('owner')) || [];
  const employees = users?.filter((u: any) => u.roles.includes('employee')) || [];

  return (
    <AppLayout>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl sm:text-2xl font-display font-bold flex items-center gap-2">
              <Users className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" /> Manage Users
            </h1>
            <p className="text-muted-foreground text-sm">Manage roles and team assignments</p>
          </div>
          <Dialog open={showAssignTeam} onOpenChange={setShowAssignTeam}>
            <DialogTrigger asChild>
              <Button size="sm"><UserPlus className="w-4 h-4 mr-1" /> Assign Team</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>Assign Employee to Manager</DialogTitle></DialogHeader>
              <form onSubmit={(e) => { e.preventDefault(); assignTeam.mutate(); }} className="space-y-4">
                <div className="space-y-2">
                  <Label>Manager</Label>
                  <Select value={managerId} onValueChange={setManagerId}>
                    <SelectTrigger><SelectValue placeholder="Select manager" /></SelectTrigger>
                    <SelectContent>
                      {managers.map((m: any) => (
                        <SelectItem key={m.id} value={m.id}>{m.full_name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Employee</Label>
                  <Select value={employeeId} onValueChange={setEmployeeId}>
                    <SelectTrigger><SelectValue placeholder="Select employee" /></SelectTrigger>
                    <SelectContent>
                      {employees.map((e: any) => (
                        <SelectItem key={e.id} value={e.id}>{e.full_name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button type="submit" className="w-full" disabled={!managerId || !employeeId || assignTeam.isPending}>
                {assignTeam.isPending ? 'Assigning…' : 'Assign'}
              </Button>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        <InvitePeopleCard />

        {/* Add role */}
        <Card className="max-w-md">
          <CardHeader>
            <CardTitle className="text-base font-display flex items-center gap-2">
              <Shield className="w-4 h-4" /> Add Role
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => { e.preventDefault(); addRole.mutate(); }} className="space-y-3">
              <Select value={selectedUser} onValueChange={setSelectedUser}>
                <SelectTrigger><SelectValue placeholder="Select user" /></SelectTrigger>
                <SelectContent>
                  {users?.map((u: any) => (
                    <SelectItem key={u.id} value={u.id}>{u.full_name} ({u.email})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={selectedRole} onValueChange={setSelectedRole}>
                <SelectTrigger><SelectValue placeholder="Select role" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="owner">Owner</SelectItem>
                  <SelectItem value="manager">Manager</SelectItem>
                  <SelectItem value="employee">Employee</SelectItem>
                </SelectContent>
              </Select>
              <Button type="submit" disabled={!selectedUser || !selectedRole || addRole.isPending} className="w-full">
                {addRole.isPending ? 'Adding…' : 'Add Role'}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* User list */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-display">All Users</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="text-left py-2 pr-4 font-medium text-muted-foreground">Name</th>
                    <th className="text-left py-2 pr-4 font-medium text-muted-foreground">Email</th>
                    <th className="text-left py-2 pr-4 font-medium text-muted-foreground whitespace-nowrap">Phone</th>
                    <th className="text-left py-2 font-medium text-muted-foreground">Roles</th>
                  </tr>
                </thead>
                <tbody>
                  {usersLoading && (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-muted-foreground">Loading users…</td>
                    </tr>
                  )}
                  {usersError && !usersLoading && (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-destructive">Failed to load users.</td>
                    </tr>
                  )}
                  {!usersLoading && !usersError && users?.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-6 text-center text-muted-foreground">No users found.</td>
                    </tr>
                  )}
                  {users?.map((u: any) => (
                    <tr key={u.id} className="border-b border-border/50">
                      <td className="py-2 pr-4 font-medium whitespace-nowrap">{u.full_name}</td>
                      <td className="py-2 pr-4 text-muted-foreground whitespace-nowrap">{u.email}</td>
                      <td className="py-2 pr-4 text-muted-foreground whitespace-nowrap">{u.phone_e164 || '-'}</td>
                      <td className="py-2">
                        <div className="flex gap-1 flex-wrap">
                          {u.roles.map((r: string) => (
                            <span key={r} className="inline-flex items-center gap-1 px-2 py-0.5 bg-primary/10 text-primary rounded text-xs font-medium capitalize">
                              {r}
                              <ConfirmDialog
                                trigger={
                                  <button
                                    type="button"
                                    aria-label={`Remove ${r} role from ${u.full_name}`}
                                    className="hover:text-destructive transition-colors"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                }
                                title={`Remove “${r}” role?`}
                                description={`${u.full_name} will lose ${r} access. You can add it back later.`}
                                confirmLabel="Remove role"
                                destructive
                                onConfirm={() => removeRole.mutate({ userId: u.id, role: r as 'owner' | 'manager' | 'employee' })}
                              />
                            </span>
                          ))}
                          {u.roles.length === 0 && <span className="text-xs text-muted-foreground">No roles</span>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        {/* Team Assignments */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-display flex items-center gap-2">
              <Network className="w-4 h-4" /> Team Assignments
            </CardTitle>
          </CardHeader>
          <CardContent>
            {(() => {
              // Group team members by manager
              const grouped: Record<string, { managerId: string; managerName: string; members: { id: string; employeeId: string; employeeName: string }[] }> = {};
              (teamMembers || []).forEach((tm: any) => {
                const manager = users?.find((u: any) => u.id === tm.manager_id);
                const employee = users?.find((u: any) => u.id === tm.employee_id);
                if (!grouped[tm.manager_id]) {
                  grouped[tm.manager_id] = {
                    managerId: tm.manager_id,
                    managerName: manager?.full_name || 'Unknown',
                    members: [],
                  };
                }
                grouped[tm.manager_id].members.push({
                  id: tm.id,
                  employeeId: tm.employee_id,
                  employeeName: employee?.full_name || 'Unknown',
                });
              });
              const groups = Object.values(grouped);
              if (groups.length === 0) {
                return <p className="text-sm text-muted-foreground">No team assignments yet. Use "Assign Team" to add members.</p>;
              }
              return (
                <div className="space-y-4">
                  {groups.map((g) => (
                    <div key={g.managerId} className="border border-border rounded-lg p-4">
                      <h3 className="text-sm font-semibold mb-2 flex items-center gap-2">
                        <div className="w-6 h-6 rounded-full bg-primary flex items-center justify-center text-primary-foreground text-xs font-bold">
                          {g.managerName[0]?.toUpperCase()}
                        </div>
                        {g.managerName}
                        <span className="text-xs text-muted-foreground font-normal">
                          — {g.members.length} member{g.members.length !== 1 ? 's' : ''}
                        </span>
                      </h3>
                      <div className="flex flex-wrap gap-2">
                        {g.members.map((m) => (
                          <span key={m.id} className="inline-flex items-center gap-1.5 px-3 py-1 bg-muted rounded-md text-sm">
                            {m.employeeName}
                            <ConfirmDialog
                              trigger={
                                <button
                                  type="button"
                                  aria-label={`Remove ${m.employeeName} from ${g.managerName}'s team`}
                                  className="text-muted-foreground hover:text-destructive transition-colors"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              }
                              title="Remove team member?"
                              description={`${m.employeeName} will no longer report to ${g.managerName}.`}
                              confirmLabel="Remove"
                              destructive
                              onConfirm={() => removeTeamMember.mutate(m.id)}
                            />
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}
          </CardContent>
        </Card>
      </div>
    </AppLayout>
  );
}
