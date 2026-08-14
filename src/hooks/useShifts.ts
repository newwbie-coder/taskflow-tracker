import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

type ShiftInput = {
  employeeId: string;
  date: string;
  startTime: string;
  endTime?: string;
  source?: 'manual' | 'biometric_csv' | 'biometric_api';
};

type RecurringShiftInput = {
  employeeId: string;
  startTime: string;
  endTime: string;
  isActive?: boolean;
};

function getLocalDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function toIso(date: string, time: string) {
  return new Date(`${date}T${time}`).toISOString();
}

export function useShiftEmployees() {
  const { user, isOwner, isManager } = useAuth();

  return useQuery({
    queryKey: ['shift-employees', user?.id, isOwner],
    queryFn: async () => {
      if (!user) return [];

      if (isOwner) {
        const { data, error } = await supabase.from('profiles').select('id, full_name').order('full_name');
        if (error) throw error;
        return data || [];
      }

      if (isManager) {
        const { data: team, error: teamError } = await supabase
          .from('team_members')
          .select('employee_id')
          .eq('manager_id', user.id);
        if (teamError) throw teamError;

        const ids = (team || []).map((t: any) => t.employee_id);
        if (ids.length === 0) return [];

        const { data, error } = await supabase.from('profiles').select('id, full_name').in('id', ids).order('full_name');
        if (error) throw error;
        return data || [];
      }

      // Employees only need themselves for attendance actions.
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('id, full_name')
        .eq('id', user.id)
        .single();
      if (profileError) throw profileError;
      return profile ? [profile] : [];
    },
    enabled: !!user,
  });
}

export function useShifts(employeeId?: string) {
  const { user, isOwner } = useAuth();
  const shouldFetch = !!user && (isOwner || !!employeeId);

  return useQuery({
    queryKey: ['shifts', user?.id, isOwner, employeeId],
    queryFn: async () => {
      const db = supabase as any;
      let query = db
        .from('shifts')
        .select('id, employee_id, date, shift_start, shift_end, source, created_at')
        .order('date', { ascending: false })
        .order('shift_start', { ascending: false });

      if (employeeId) query = query.eq('employee_id', employeeId);

      const { data, error } = await query.limit(100);
      if (error) throw error;
      return data || [];
    },
    enabled: shouldFetch,
  });
}

export function useRecurringShifts(employeeId?: string) {
  const { user } = useAuth();
  const shouldFetch = !!user;

  return useQuery({
    queryKey: ['recurring-shifts', user?.id, employeeId],
    queryFn: async () => {
      const db = supabase as any;
      let query = db
        .from('recurring_shifts')
        .select('id, employee_id, start_time, end_time, is_active, created_by, created_at, updated_at')
        .order('created_at', { ascending: false });

      if (employeeId) query = query.eq('employee_id', employeeId);

      const { data, error } = await query;
      if (error) throw error;
      return data || [];
    },
    enabled: shouldFetch,
  });
}

export function useUpsertRecurringShift() {
  const qc = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async (input: RecurringShiftInput) => {
      if (!user) throw new Error('You must be logged in');
      if (input.endTime <= input.startTime) {
        throw new Error('Shift end time must be later than start time.');
      }

      const db = supabase as any;
      const { error } = await db.from('recurring_shifts').upsert(
        {
          employee_id: input.employeeId,
          start_time: input.startTime,
          end_time: input.endTime,
          is_active: input.isActive ?? true,
          created_by: user.id,
        },
        { onConflict: 'employee_id' }
      );
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['recurring-shifts'] });
    },
  });
}

export function useTodayAttendance(employeeId?: string) {
  const { user } = useAuth();
  const today = getLocalDateString();

  return useQuery({
    queryKey: ['attendance-today', user?.id, employeeId, today],
    queryFn: async () => {
      const db = supabase as any;
      let query = db
        .from('attendance_entries')
        .select('id, employee_id, attendance_date, entry_time, entry_note, exit_time, exit_note, marked_by, source, created_at, updated_at')
        .eq('attendance_date', today)
        .order('entry_time', { ascending: false });

      if (employeeId) query = query.eq('employee_id', employeeId);

      const { data, error } = await query;
      if (error) throw error;
      return data || [];
    },
    enabled: !!user,
  });
}

export function useMarkPresent() {
  const qc = useQueryClient();
  const { user, isOwner, isManager } = useAuth();

  return useMutation({
    mutationFn: async ({ employeeId, note }: { employeeId?: string; note?: string }) => {
      if (!user) throw new Error('You must be logged in');
      const targetEmployeeId = employeeId || user.id;
      const now = new Date();
      const today = getLocalDateString(now);
      const source = targetEmployeeId === user.id ? 'manual_employee' : isOwner || isManager ? 'manual_manager' : 'manual_employee';

      const db = supabase as any;
      const { error } = await db.from('attendance_entries').upsert(
        {
          employee_id: targetEmployeeId,
          attendance_date: today,
          entry_time: now.toISOString(),
          entry_note: note?.trim() || null,
          marked_by: user.id,
          source,
        },
        { onConflict: 'employee_id,attendance_date' }
      );
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['attendance-today'] });
    },
  });
}

export function useMarkExit() {
  const qc = useQueryClient();
  const { user } = useAuth();

  return useMutation({
    mutationFn: async ({ employeeId, note }: { employeeId?: string; note?: string }) => {
      if (!user) throw new Error('You must be logged in');
      const targetEmployeeId = employeeId || user.id;
      const today = getLocalDateString();

      const db = supabase as any;
      const { data: existing, error: fetchError } = await db
        .from('attendance_entries')
        .select('id')
        .eq('employee_id', targetEmployeeId)
        .eq('attendance_date', today)
        .single();
      if (fetchError || !existing) throw new Error('No attendance entry found for today. Mark present first.');

      const { error } = await db
        .from('attendance_entries')
        .update({
          exit_time: new Date().toISOString(),
          exit_note: note?.trim() || null,
        })
        .eq('id', existing.id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['attendance-today'] });
    },
  });
}

export function useCreateShift() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async (input: ShiftInput) => {
      const db = supabase as any;
      const shiftStart = toIso(input.date, input.startTime);
      const shiftEnd = input.endTime ? toIso(input.date, input.endTime) : null;

      if (shiftEnd && new Date(shiftEnd).getTime() < new Date(shiftStart).getTime()) {
        throw new Error('Shift end time cannot be earlier than start time.');
      }

      const { error } = await db.from('shifts').insert({
        employee_id: input.employeeId,
        date: input.date,
        shift_start: shiftStart,
        shift_end: shiftEnd,
        source: input.source || 'manual',
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['shifts'] });
    },
  });
}

export function useDeleteShift() {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const db = supabase as any;
      const { error } = await db.from('shifts').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['shifts'] });
    },
  });
}

export function useShiftNameMap() {
  const { data: employees } = useShiftEmployees();

  return useMemo(() => {
    return new Map((employees || []).map((e: any) => [e.id, e.full_name]));
  }, [employees]);
}

export function useTeamShiftStatus() {
  const { user, isOwner, isManager } = useAuth();

  return useQuery({
    queryKey: ['team-shift-status', user?.id, isOwner, isManager],
    queryFn: async () => {
      if (!user) return [];
      const db = supabase as any;

      let employeeIds: string[] = [];
      if (isOwner) {
        const { data: ownerRoles } = await db.from('user_roles').select('user_id').eq('role', 'owner');
        const ownerIds = new Set((ownerRoles || []).map((r: any) => r.user_id));
        const { data: allProfiles } = await db.from('profiles').select('id');
        employeeIds = (allProfiles || []).map((p: any) => p.id).filter((id: string) => !ownerIds.has(id));
      } else if (isManager) {
        const { data: team } = await db.from('team_members').select('employee_id').eq('manager_id', user.id);
        employeeIds = (team || []).map((t: any) => t.employee_id);
      } else {
        employeeIds = [user.id];
      }

      if (employeeIds.length === 0) return [];
      const now = new Date();
      const today = getLocalDateString(now);

      const { data: profiles } = await db.from('profiles').select('id, full_name, email').in('id', employeeIds);
      const { data: recurringShifts } = await db
        .from('recurring_shifts')
        .select('employee_id, start_time, end_time, is_active')
        .in('employee_id', employeeIds);
      const { data: attendanceRows } = await db
        .from('attendance_entries')
        .select('employee_id, attendance_date, entry_time, exit_time')
        .in('employee_id', employeeIds)
        .eq('attendance_date', today);

      const shiftByEmployee = new Map<string, any>();
      (recurringShifts || []).forEach((s: any) => shiftByEmployee.set(s.employee_id, s));
      const attendanceByEmployee = new Map<string, any>();
      (attendanceRows || []).forEach((a: any) => attendanceByEmployee.set(a.employee_id, a));

      return (profiles || []).map((p: any) => {
        const shift = shiftByEmployee.get(p.id);
        const attendance = attendanceByEmployee.get(p.id);
        if (!shift || !shift.is_active) {
          return {
            employee_id: p.id,
            name: p.full_name || p.email || 'Unknown',
            status: 'No shift set',
            shiftLabel: '-',
          };
        }

        const start = new Date(`${today}T${shift.start_time}`);
        const end = new Date(`${today}T${shift.end_time}`);
        const hasExited = !!attendance?.exit_time;
        const inShiftWindow = now >= start && now <= end;
        const inShift = inShiftWindow && !hasExited;

        return {
          employee_id: p.id,
          name: p.full_name || p.email || 'Unknown',
          status: inShift ? 'In working time' : hasExited ? 'Shift over (exit marked)' : 'Shift over',
          shiftLabel: `${shift.start_time} - ${shift.end_time}`,
        };
      });
    },
    enabled: !!user,
  });
}
