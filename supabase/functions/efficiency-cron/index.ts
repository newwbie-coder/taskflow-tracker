import { createAdminClient } from "../_shared/supabaseAdmin.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type TaskRow = {
  assigned_to: string;
  duration_seconds: number | null;
  expected_completion_minutes: number | null;
};

type IdleLogRow = {
  employee_id: string;
  idle_start_time: string;
  idle_end_time: string | null;
  idle_duration_seconds: number | null;
};

type ShiftRow = {
  employee_id: string;
  shift_start: string;
  shift_end: string | null;
};

function toIsoDateString(date: Date) {
  return date.toISOString().slice(0, 10);
}

function getDayWindow(targetDate: string) {
  const start = new Date(`${targetDate}T00:00:00.000Z`);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 1);
  return { fromIso: start.toISOString(), toIso: end.toISOString() };
}

function getOverlapSeconds(startA: number, endA: number, startB: number, endB: number) {
  const overlapStart = Math.max(startA, startB);
  const overlapEnd = Math.min(endA, endB);
  if (overlapEnd <= overlapStart) return 0;
  return Math.floor((overlapEnd - overlapStart) / 1000);
}

function mergeIntervals(intervals: Array<{ startMs: number; endMs: number }>) {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a.startMs - b.startMs);
  const merged: Array<{ startMs: number; endMs: number }> = [sorted[0]];

  for (let i = 1; i < sorted.length; i += 1) {
    const current = sorted[i];
    const last = merged[merged.length - 1];
    if (current.startMs <= last.endMs) {
      last.endMs = Math.max(last.endMs, current.endMs);
    } else {
      merged.push(current);
    }
  }

  return merged;
}

function overlapWithIntervals(
  startMs: number,
  endMs: number,
  intervals: Array<{ startMs: number; endMs: number }>,
) {
  if (endMs <= startMs || intervals.length === 0) return 0;
  let total = 0;
  for (const interval of intervals) {
    total += getOverlapSeconds(startMs, endMs, interval.startMs, interval.endMs);
  }
  return total;
}

function scoreTask(expectedMinutes: number, durationSeconds: number) {
  if (durationSeconds <= 0) return null;
  const actualMinutes = durationSeconds / 60;
  if (actualMinutes <= 0) return null;
  const raw = Math.round((expectedMinutes / actualMinutes) * 100);
  return Math.min(200, Math.max(0, raw));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders });
  }

  try {
    const supabase = createAdminClient();
    const body = await req.json().catch(() => ({}));

    // Default to previous UTC day for nightly scheduling.
    const now = new Date();
    const defaultDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1));
    const targetDate = typeof body?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
      ? body.date
      : toIsoDateString(defaultDate);
    const { fromIso, toIso } = getDayWindow(targetDate);

    const { data: completedTasks, error: tasksError } = await supabase
      .from("tasks")
      .select("assigned_to, duration_seconds, expected_completion_minutes")
      .eq("status", "completed")
      .gte("end_time", fromIso)
      .lt("end_time", toIso);
    if (tasksError) {
      return Response.json({ error: tasksError.message }, { status: 500, headers: corsHeaders });
    }

    const { data: idleLogs, error: idleError } = await supabase
      .from("idle_logs")
      .select("employee_id, idle_start_time, idle_end_time, idle_duration_seconds")
      .lt("idle_start_time", toIso)
      .or(`idle_end_time.gte.${fromIso},idle_end_time.is.null`);
    if (idleError) {
      return Response.json({ error: idleError.message }, { status: 500, headers: corsHeaders });
    }

    const { data: shifts, error: shiftsError } = await supabase
      .from("shifts")
      .select("employee_id, shift_start, shift_end")
      .lt("shift_start", toIso)
      .or(`shift_end.gte.${fromIso},shift_end.is.null`);
    if (shiftsError) {
      return Response.json({ error: shiftsError.message }, { status: 500, headers: corsHeaders });
    }

    const byEmployee = new Map<string, {
      tasks_completed: number;
      tasks_with_expected: number;
      scoreSum: number;
      scoreCount: number;
      total_active_seconds: number;
      total_idle_seconds: number;
    }>();

    const getBucket = (employeeId: string) => {
      const existing = byEmployee.get(employeeId);
      if (existing) return existing;
      const next = {
        tasks_completed: 0,
        tasks_with_expected: 0,
        scoreSum: 0,
        scoreCount: 0,
        total_active_seconds: 0,
        total_idle_seconds: 0,
      };
      byEmployee.set(employeeId, next);
      return next;
    };

    for (const task of (completedTasks || []) as TaskRow[]) {
      const bucket = getBucket(task.assigned_to);
      bucket.tasks_completed += 1;
      bucket.total_active_seconds += Math.max(0, task.duration_seconds || 0);

      if (task.expected_completion_minutes && (task.duration_seconds || 0) > 0) {
        const score = scoreTask(task.expected_completion_minutes, task.duration_seconds || 0);
        if (score !== null) {
          bucket.tasks_with_expected += 1;
          bucket.scoreSum += score;
          bucket.scoreCount += 1;
        }
      }
    }

    const dayStartMs = new Date(fromIso).getTime();
    const dayEndMs = new Date(toIso).getTime();
    const shiftIntervalsByEmployee = new Map<string, Array<{ startMs: number; endMs: number }>>();
    for (const shift of (shifts || []) as ShiftRow[]) {
      const startMs = new Date(shift.shift_start).getTime();
      const rawEndMs = shift.shift_end ? new Date(shift.shift_end).getTime() : dayEndMs;
      const clippedStartMs = Math.max(startMs, dayStartMs);
      const clippedEndMs = Math.min(rawEndMs, dayEndMs);
      if (clippedEndMs <= clippedStartMs) continue;

      const existing = shiftIntervalsByEmployee.get(shift.employee_id) || [];
      existing.push({ startMs: clippedStartMs, endMs: clippedEndMs });
      shiftIntervalsByEmployee.set(shift.employee_id, existing);
    }
    for (const [employeeId, intervals] of shiftIntervalsByEmployee.entries()) {
      shiftIntervalsByEmployee.set(employeeId, mergeIntervals(intervals));
    }

    for (const idle of (idleLogs || []) as IdleLogRow[]) {
      const shiftIntervals = shiftIntervalsByEmployee.get(idle.employee_id) || [];
      if (shiftIntervals.length === 0) continue;

      const bucket = getBucket(idle.employee_id);
      const startMs = new Date(idle.idle_start_time).getTime();
      const endMs = idle.idle_end_time ? new Date(idle.idle_end_time).getTime() : dayEndMs;
      if (endMs <= startMs) continue;

      const overlapShiftSeconds = overlapWithIntervals(startMs, endMs, shiftIntervals);
      if (overlapShiftSeconds <= 0) continue;

      if (idle.idle_duration_seconds !== null && idle.idle_duration_seconds !== undefined && idle.idle_end_time) {
        // Stored duration is canonical; scale it by overlap within shift windows.
        if (overlapShiftSeconds > 0) {
          const full = Math.max(1, Math.floor((endMs - startMs) / 1000));
          bucket.total_idle_seconds += Math.round((idle.idle_duration_seconds * overlapShiftSeconds) / full);
        }
      } else {
        bucket.total_idle_seconds += overlapShiftSeconds;
      }
    }

    const rows = Array.from(byEmployee.entries()).map(([employeeId, stats]) => ({
      employee_id: employeeId,
      date: targetDate,
      tasks_completed: stats.tasks_completed,
      tasks_with_expected: stats.tasks_with_expected,
      avg_score: stats.scoreCount > 0 ? Math.round((stats.scoreSum / stats.scoreCount) * 100) / 100 : null,
      total_active_seconds: stats.total_active_seconds,
      total_idle_seconds: stats.total_idle_seconds,
    }));

    // Rebuild this date deterministically to prevent stale rows.
    const { error: deleteError } = await supabase
      .from("efficiency_scores")
      .delete()
      .eq("date", targetDate);
    if (deleteError) {
      return Response.json({ error: deleteError.message }, { status: 500, headers: corsHeaders });
    }

    if (rows.length > 0) {
      const { error: insertError } = await supabase
        .from("efficiency_scores")
        .insert(rows);
      if (insertError) {
        return Response.json({ error: insertError.message }, { status: 500, headers: corsHeaders });
      }
    }

    return Response.json(
      { ok: true, date: targetDate, employees_processed: rows.length },
      { headers: corsHeaders },
    );
  } catch (error) {
    return Response.json({ error: String(error) }, { status: 500, headers: corsHeaders });
  }
});
