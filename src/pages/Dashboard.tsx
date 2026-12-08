import { useAuth } from '@/hooks/useAuth';
import { useMyTasks, useCompletedTasks, useBusyStatus, useSetBusyMode } from '@/hooks/useTasks';
import { useMarkPresent, useRecurringShifts, useTeamShiftStatus, useTodayAttendance } from '@/hooks/useShifts';
import { useLiveLocationTracking } from '@/hooks/useLiveLocationTracking';
import AppLayout from '@/components/AppLayout';
import FaceAttendanceCard from '@/components/FaceAttendanceCard';
import TodayLocationCard from '@/components/TodayLocationCard';
import TodaySoFarCard from '@/components/TodaySoFarCard';
import SetupChecklist from '@/components/SetupChecklist';
import InvitePeopleCard from '@/components/InvitePeopleCard';
import TaskTimer from '@/components/TaskTimer';
import TaskQueue from '@/components/TaskQueue';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { CheckCircle2, Clock, Coffee } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';
import { useEffect, useState } from 'react';
import { recordLocationPing } from '@/lib/location';

function getLocalDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function Dashboard() {
  const { profile, user, updatePhone, isEmployee, isOwner, isManager } = useAuth();
  const { data: tasks, isLoading } = useMyTasks();
  const { data: completed } = useCompletedTasks();
  const { data: busyStatus } = useBusyStatus();
  const setBusyMode = useSetBusyMode();
  const markPresent = useMarkPresent();
  const { data: attendanceToday } = useTodayAttendance(user?.id);
  const { data: recurringShifts } = useRecurringShifts(user?.id);
  const { data: teamShiftStatus } = useTeamShiftStatus();
  const [phoneInput, setPhoneInput] = useState('');
  const [isPhoneEditing, setIsPhoneEditing] = useState(false);
  const [showBusyConfirm, setShowBusyConfirm] = useState(false);
  const [showBreakConfirm, setShowBreakConfirm] = useState(false);
  const [savingPhone, setSavingPhone] = useState(false);
  const hasMarkedPresent = !!attendanceToday && attendanceToday.length > 0;
  const markedEntry = hasMarkedPresent ? attendanceToday?.[0] : null;
  const hasExited = !!markedEntry?.exit_time;
  useLiveLocationTracking();
  const markedAtLabel = markedEntry
    ? new Date(markedEntry.entry_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null;
  const myRecurring = recurringShifts && recurringShifts.length > 0 ? recurringShifts[0] : null;
  const now = new Date();
  const today = getLocalDateString(now);
  const shiftStart = myRecurring ? new Date(`${today}T${myRecurring.start_time}`) : null;
  const shiftEnd = myRecurring ? new Date(`${today}T${myRecurring.end_time}`) : null;
  const inShift = !!(hasMarkedPresent && shiftStart && shiftEnd && now >= shiftStart && now <= shiftEnd && !markedEntry?.exit_time);

  useEffect(() => {
    setPhoneInput(profile?.phone_e164 || '');
    setIsPhoneEditing(!(profile?.phone_e164 && profile.phone_e164.length > 0));
  }, [profile?.phone_e164]);

  const activeTask = tasks?.find((t: any) => t.status === 'in_progress');
  const pausedTask = tasks?.find((t: any) => t.status === 'paused');
  const openTasks = tasks?.filter((t: any) => t.status === 'in_progress' || t.status === 'paused') || [];
  const currentTask = activeTask || pausedTask || tasks?.[0];
  const status = activeTask ? 'Working' : pausedTask ? 'Paused' : (tasks && tasks.length > 0) ? 'Waiting' : 'Idle';
  const isBusyMode = busyStatus?.kind === 'busy';
  const isBreakMode = busyStatus?.kind === 'break';
  const statusClass =
    isBusyMode || isBreakMode
      ? 'status-idle'
      : status === 'Working'
      ? 'status-working'
      : status === 'Idle' || status === 'Paused'
      ? 'status-idle'
      : 'status-waiting';

  const canMarkPresent = !hasMarkedPresent || hasExited;

  const applyMode = (kind: 'busy' | 'break' | 'off') => {
    if (kind === 'off') {
      setBusyMode.mutate(
        { busy: false },
        {
          onSuccess: () => toast.success(isBreakMode ? 'Break ended.' : 'Busy mode ended.'),
        },
      );
      return;
    }
    setBusyMode.mutate(
      { busy: true, kind },
      {
        onSuccess: () =>
          toast.success(
            kind === 'break'
              ? 'Break started — any running task was paused. This time is not idle.'
              : 'Busy mode on — any running task was paused and this time logs as untracked work.',
          ),
      },
    );
  };

  const handleBusyClick = () => {
    if (isBusyMode) {
      applyMode('off');
      return;
    }
    if (activeTask) {
      setShowBusyConfirm(true);
      return;
    }
    applyMode('busy');
  };

  const handleBreakClick = () => {
    if (isBreakMode) {
      applyMode('off');
      return;
    }
    if (activeTask) {
      setShowBreakConfirm(true);
      return;
    }
    applyMode('break');
  };

  return (
    <AppLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-xl sm:text-2xl font-display font-bold">
              Hello, {profile?.full_name?.split(' ')[0]}
            </h1>
            <p className="text-muted-foreground text-sm">Here's your work overview</p>
            <p className={`text-sm mt-1 ${hasMarkedPresent ? 'text-muted-foreground' : 'text-destructive'}`}>
              {hasMarkedPresent ? `Marked present at ${markedAtLabel}` : 'Not marked yet'}
            </p>
            <p className="text-sm mt-1 text-muted-foreground">
              {!hasMarkedPresent
                ? 'Not checked in yet'
                : markedEntry?.exit_time
                ? 'Shift over (exit marked)'
                : inShift
                ? 'In working time'
                : 'Outside shift hours'}
            </p>
            {!isEmployee && (
              <p className="text-xs mt-1 text-muted-foreground">
                Owner/Manager view: this attendance status is for your own account. Team attendance is in Shift Settings.
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant={hasMarkedPresent && !hasExited ? 'secondary' : 'default'}
              className="flex-1 sm:flex-none"
              disabled={markPresent.isPending || !canMarkPresent}
              onClick={() =>
                markPresent.mutate(
                  {},
                  {
                    onSuccess: async () => {
                      toast.success('Present marked for today');
                      if (user?.id) {
                        await recordLocationPing({ employeeId: user.id, eventType: 'attendance' });
                      }
                    },
                    onError: (err: any) => toast.error(err.message || 'Failed to mark present'),
                  }
                )
              }
            >
              {hasMarkedPresent && !hasExited
                ? 'Present ✓'
                : hasExited
                ? 'Mark Present Again'
                : 'Mark Present'}
            </Button>
            <Button
              size="sm"
              variant={isBusyMode ? 'destructive' : 'secondary'}
              className="flex-1 sm:flex-none"
              disabled={setBusyMode.isPending || isBreakMode}
              onClick={handleBusyClick}
            >
              {isBusyMode ? 'End Busy' : 'Busy'}
            </Button>
            <Button
              size="sm"
              variant={isBreakMode ? 'destructive' : 'outline'}
              className="flex-1 sm:flex-none"
              disabled={setBusyMode.isPending || isBusyMode}
              onClick={handleBreakClick}
            >
              {isBreakMode ? 'End Break' : 'Break'}
            </Button>
            <Badge className={`text-sm px-4 py-1.5 ${statusClass}`}>
              {isBusyMode ? 'Busy' : isBreakMode ? 'On break' : status}
            </Badge>
          </div>
        </div>

        <SetupChecklist />
        {isManager && !isOwner && <InvitePeopleCard />}
        <FaceAttendanceCard hasMarkedPresent={hasMarkedPresent} hasExited={hasExited} />
        <TodaySoFarCard />
        <TodayLocationCard />

        {isLoading ? (
          <div className="space-y-4">
            <Skeleton className="h-48 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : (
          <>
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-display">WhatsApp Phone</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Your WhatsApp number with country code, digits only — for example 919876543210 for India.
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="919876543210"
                  readOnly={!isPhoneEditing}
                />
                {!isPhoneEditing && profile?.phone_e164 ? (
                  <Button variant="secondary" onClick={() => setIsPhoneEditing(true)}>
                    Edit
                  </Button>
                ) : (
                  <Button
                    disabled={savingPhone || !phoneInput.trim()}
                    onClick={async () => {
                      setSavingPhone(true);
                      try {
                        const { error } = await updatePhone(phoneInput);
                        if (error) {
                          toast.error(error.message || 'Failed to update phone');
                        } else {
                          toast.success('Phone number updated');
                          setIsPhoneEditing(false);
                        }
                      } finally {
                        setSavingPhone(false);
                      }
                    }}
                  >
                    {savingPhone ? 'Saving…' : 'Save'}
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
          {(isOwner || isManager) && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-display">Team Shift Status</CardTitle>
              </CardHeader>
              <CardContent>
                {!teamShiftStatus || teamShiftStatus.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No team shift data available.</p>
                ) : (
                  <div className="space-y-2">
                    {teamShiftStatus.map((row: any) => (
                      <div key={row.employee_id} className="flex items-center justify-between p-2 rounded bg-muted/30">
                        <div className="min-w-0">
                          <p className="text-sm font-medium truncate">{row.name}</p>
                          <p className="text-xs text-muted-foreground">{row.shiftLabel}</p>
                        </div>
                        <Badge variant={row.status === 'In working time' ? 'default' : row.status === 'Shift over' ? 'secondary' : 'outline'}>
                          {row.status}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-6">
            {/* Main area */}
            <div className="lg:col-span-2 space-y-6">
              {/* Open tasks */}
              {currentTask ? (
                <div className="space-y-4">
                  {openTasks.length > 1 && (
                    <p className="text-sm text-muted-foreground">
                      Open tasks ({openTasks.length}) - you can pause one and resume another.
                    </p>
                  )}
                  {(openTasks.length > 0 ? openTasks : [currentTask]).map((task: any) => (
                    <TaskTimer
                      key={task.id}
                      task={task}
                      hasAnotherRunningTask={!!activeTask && activeTask.id !== task.id}
                      runningTaskTitle={activeTask && activeTask.id !== task.id ? activeTask.task_templates?.title : undefined}
                    />
                  ))}
                </div>
              ) : (
                <Card className="border-dashed">
                  <CardContent className="flex flex-col items-center justify-center py-12">
                    <Coffee className="w-12 h-12 text-muted-foreground/40 mb-3" />
                    <p className="text-muted-foreground font-medium">No tasks assigned</p>
                    <p className="text-sm text-muted-foreground/60">
                      {isBusyMode
                        ? 'You’re in Busy mode'
                        : isBreakMode
                        ? 'You’re on a break'
                        : 'Nothing to work on right now'}
                    </p>
                  </CardContent>
                </Card>
              )}

              {/* Task queue */}
              {tasks && tasks.length > 0 && <TaskQueue tasks={tasks} />}
            </div>

            {/* Sidebar - completed tasks */}
            <div>
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base font-display flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-success" />
                    Recent Completed
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {!completed || completed.length === 0 ? (
                    <p className="text-sm text-muted-foreground text-center py-4">No completed tasks yet</p>
                  ) : (
                    <div className="space-y-2">
                      {completed.slice(0, 10).map((task: any) => (
                        <div key={task.id} className="flex items-center justify-between p-2 rounded bg-muted/30">
                          <div className="min-w-0">
                            <p className="text-sm font-medium truncate">{task.task_templates?.title}</p>
                            <p className="text-xs text-muted-foreground">{task.task_templates?.categories?.name}</p>
                          </div>
                          {task.duration_seconds && (
                            <span className="text-xs text-muted-foreground flex items-center gap-1 shrink-0">
                              <Clock className="w-3 h-3" />
                              {Math.round(task.duration_seconds / 60)}m
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
          </>
        )}
      </div>

      <AlertDialog open={showBusyConfirm} onOpenChange={setShowBusyConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Switch to Busy mode?</AlertDialogTitle>
            <AlertDialogDescription>
              You have a task running. Going Busy will pause it and log this time as untracked
              work (not idle). You can resume the task afterwards.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => applyMode('busy')}>Go Busy</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showBreakConfirm} onOpenChange={setShowBreakConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Start a break?</AlertDialogTitle>
            <AlertDialogDescription>
              You have a task running. Starting a break will pause it. Break time is not counted as
              idle and location is not tracked.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => applyMode('break')}>Start break</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
}
