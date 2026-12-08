import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import AppLayout from '@/components/AppLayout';
import FaceAttendanceCard from '@/components/FaceAttendanceCard';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useMarkExit, useMarkPresent, useRecurringShifts, useShiftEmployees, useShiftNameMap, useTodayAttendance, useUpsertRecurringShift } from '@/hooks/useShifts';
import { useAuth } from '@/hooks/useAuth';
import { toast } from 'sonner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { CalendarClock } from 'lucide-react';
import { recordLocationPing } from '@/lib/location';
import { useLiveLocationTracking } from '@/hooks/useLiveLocationTracking';

export default function ShiftSettings() {
  const { user, isOwner, isManager, isEmployee } = useAuth();
  const { data: employees } = useShiftEmployees();
  const [employeeId, setEmployeeId] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [entryNote, setEntryNote] = useState('');
  const [exitNote, setExitNote] = useState('');
  const nameMap = useShiftNameMap();
  useLiveLocationTracking();

  const effectiveEmployeeId = isOwner || isManager ? (employeeId || employees?.[0]?.id || '') : (user?.id || '');
  const { data: recurringShifts, isLoading } = useRecurringShifts();
  const { data: attendanceToday, isLoading: attendanceLoading } = useTodayAttendance(isOwner || isManager ? undefined : user?.id);
  const { data: myAttendanceRows } = useTodayAttendance(user?.id);
  const upsertRecurringShift = useUpsertRecurringShift();
  const markPresent = useMarkPresent();
  const markExit = useMarkExit();

  const canSubmit = !!effectiveEmployeeId && !!startTime && !!endTime && !upsertRecurringShift.isPending;
  const canMarkPresent = !!effectiveEmployeeId && !markPresent.isPending;
  const canMarkExit = !!effectiveEmployeeId && !markExit.isPending;
  const myEntry = myAttendanceRows?.[0];
  const hasMarkedPresent = !!myEntry;
  const hasExited = !!myEntry?.exit_time;

  const sortedEmployees = useMemo(() => employees || [], [employees]);

  const targetEntry =
    isOwner || isManager
      ? attendanceToday?.find((r: any) => r.employee_id === effectiveEmployeeId)
      : myEntry;
  const targetAlreadyPresent = !!targetEntry && !targetEntry.exit_time;

  const doMarkPresent = () =>
    markPresent.mutate(
      { employeeId: isOwner || isManager ? effectiveEmployeeId : undefined, note: entryNote },
      {
        onSuccess: async () => {
          toast.success('Present marked for today');
          setEntryNote('');
          const targetId = isOwner || isManager ? effectiveEmployeeId : user?.id;
          if (targetId && targetId === user?.id) {
            await recordLocationPing({ employeeId: targetId, eventType: 'attendance' });
          }
        },
        onError: (err: any) => toast.error(err.message || 'Failed to mark present'),
      }
    );

  return (
    <AppLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-display font-bold flex items-center gap-2">
            <CalendarClock className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" /> {isEmployee ? 'Attendance' : 'Shift Settings'}
          </h1>
          <p className="text-muted-foreground text-sm">
            {isEmployee
              ? 'Mark present with face or manually, and review your shift window.'
              : 'Set recurring daily shifts and mark same-day entry time immediately.'}
          </p>
        </div>

        <FaceAttendanceCard hasMarkedPresent={hasMarkedPresent} hasExited={hasExited} />

        {(isOwner || isManager) && (
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle className="text-lg font-display">Recurring Daily Shift</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              className="grid grid-cols-1 md:grid-cols-2 gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (!effectiveEmployeeId) {
                  toast.error('Please select an employee.');
                  return;
                }

                upsertRecurringShift.mutate(
                  {
                    employeeId: effectiveEmployeeId,
                    startTime,
                    endTime,
                  },
                  {
                    onSuccess: () => {
                      toast.success('Recurring shift saved');
                    },
                    onError: (err: any) => toast.error(err.message || 'Failed to save shift'),
                  }
                );
              }}
            >
              <div className="space-y-2 md:col-span-2">
                <Label>Employee</Label>
                <Select
                  value={effectiveEmployeeId}
                  onValueChange={(val) => setEmployeeId(val)}
                  disabled={(!isOwner && !isManager) || sortedEmployees.length === 0}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={sortedEmployees.length ? 'Select employee' : 'No team members found'} />
                  </SelectTrigger>
                  <SelectContent>
                    {sortedEmployees.map((emp: any) => (
                      <SelectItem key={emp.id} value={emp.id}>
                        {emp.full_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Start time</Label>
                <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} required />
              </div>

              <div className="space-y-2">
                <Label>End time</Label>
                <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} required />
              </div>

              <div className="md:col-span-2">
                <Button type="submit" disabled={!canSubmit} className="w-full">
                  Save Recurring Shift
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
        )}

        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle className="text-lg font-display">Mark Present (Entry Time)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Employee or manager should mark this immediately when the employee enters.
            </p>
            <Textarea
              value={entryNote}
              onChange={(e) => setEntryNote(e.target.value)}
              placeholder="Optional note for late entry or urgency"
            />
            <div className="flex flex-col gap-2 sm:flex-row">
            {targetAlreadyPresent ? (
              <ConfirmDialog
                trigger={
                  <Button disabled={!canMarkPresent} className="w-full sm:w-auto">Mark Present Now</Button>
                }
                title="Already marked present"
                description="An entry time is already recorded for today. Marking present again will overwrite the original punch-in time. Continue?"
                confirmLabel="Overwrite entry time"
                onConfirm={doMarkPresent}
              />
            ) : (
              <Button disabled={!canMarkPresent} onClick={doMarkPresent} className="w-full sm:w-auto">
                Mark Present Now
              </Button>
            )}
            <Button
              variant="secondary"
              disabled={!canMarkExit}
              className="w-full sm:w-auto"
              onClick={() =>
                markExit.mutate(
                  { employeeId: isOwner || isManager ? effectiveEmployeeId : undefined, note: exitNote },
                  {
                    onSuccess: () => {
                      toast.success('Exit marked for today');
                      setExitNote('');
                    },
                    onError: (err: any) => toast.error(err.message || 'Failed to mark exit'),
                  }
                )
              }
            >
              Mark Exit
            </Button>
            </div>
            <Textarea
              value={exitNote}
              onChange={(e) => setExitNote(e.target.value)}
              placeholder="Optional note for early exit or urgency"
            />
          </CardContent>
        </Card>

        {(isOwner || isManager) && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-display">Recurring Shift List</CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <p className="text-sm text-muted-foreground">Loading recurring shifts...</p>
            ) : !recurringShifts || recurringShifts.length === 0 ? (
              <p className="text-sm text-muted-foreground">No recurring shifts found.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b">
                      <th className="text-left py-2 pr-4 font-medium text-muted-foreground">Employee</th>
                      <th className="text-left py-2 pr-4 font-medium text-muted-foreground">Start</th>
                      <th className="text-left py-2 pr-4 font-medium text-muted-foreground">End</th>
                      <th className="text-left py-2 font-medium text-muted-foreground">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recurringShifts.map((shift: any) => (
                      <tr key={shift.id} className="border-b border-border/50">
                        <td className="py-2 pr-4 whitespace-nowrap">{nameMap.get(shift.employee_id) || 'Unknown'}</td>
                        <td className="py-2 pr-4 whitespace-nowrap">{shift.start_time}</td>
                        <td className="py-2 pr-4 whitespace-nowrap">{shift.end_time}</td>
                        <td className="py-2 whitespace-nowrap">{shift.is_active ? 'Active' : 'Inactive'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="text-base font-display">Today Attendance Entries</CardTitle>
          </CardHeader>
          <CardContent>
            {attendanceLoading ? (
              <p className="text-sm text-muted-foreground">Loading today’s attendance…</p>
            ) : !attendanceToday || attendanceToday.length === 0 ? (
              <p className="text-sm text-muted-foreground">No attendance marked today.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b">
                      <th className="text-left py-2 pr-4 font-medium text-muted-foreground">Employee</th>
                      <th className="text-left py-2 pr-4 font-medium text-muted-foreground whitespace-nowrap">Entry Time</th>
                      <th className="text-left py-2 pr-4 font-medium text-muted-foreground whitespace-nowrap">Exit Time</th>
                      <th className="text-left py-2 pr-4 font-medium text-muted-foreground">Source</th>
                      <th className="text-left py-2 font-medium text-muted-foreground">Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {attendanceToday.map((entry: any) => (
                      <tr key={entry.id} className="border-b border-border/50">
                        <td className="py-2 pr-4 whitespace-nowrap">{nameMap.get(entry.employee_id) || 'Unknown'}</td>
                        <td className="py-2 pr-4 whitespace-nowrap">{format(new Date(entry.entry_time), 'p')}</td>
                        <td className="py-2 pr-4 whitespace-nowrap">{entry.exit_time ? format(new Date(entry.exit_time), 'p') : '-'}</td>
                        <td className="py-2 pr-4 capitalize whitespace-nowrap">{entry.source.replace('_', ' ')}</td>
                        <td className="py-2 text-xs text-muted-foreground whitespace-nowrap">
                          {[entry.entry_note, entry.exit_note].filter(Boolean).join(' | ') || '-'}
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
