import { createAdminClient } from "../_shared/supabaseAdmin.ts";
import { normalizePhone, sendWhatsAppButtons, sendWhatsAppTaskList, sendWhatsAppText } from "../_shared/whatsapp.ts";

type InboundMessage = {
  id: string;
  from: string;
  interactive?: {
    button_reply?: { id?: string; title?: string };
    list_reply?: { id?: string; title?: string };
  };
  text?: { body?: string };
  type?: string;
};

type OutboundResponse =
  | { kind: "text"; body: string }
  | { kind: "buttons"; body: string; buttons: Array<{ id: string; title: string }> }
  | { kind: "list"; body: string; rows: Array<{ id: string; title: string; description?: string }>; buttonText?: string };

async function logWaEvent(supabase: any, input: {
  messageId?: string;
  employeeId?: string | null;
  phone?: string;
  commandText?: string;
  outcome: "processed" | "ignored" | "error";
  errorText?: string;
}) {
  await supabase.from("wa_event_logs").insert({
    message_id: input.messageId ?? null,
    employee_id: input.employeeId ?? null,
    phone_e164: input.phone ?? null,
    command_text: input.commandText ?? null,
    outcome: input.outcome,
    error_text: input.errorText ?? null,
  });
}

function extractMessages(payload: any): InboundMessage[] {
  const entries = payload?.entry ?? [];
  const out: InboundMessage[] = [];
  for (const entry of entries) {
    for (const change of entry?.changes ?? []) {
      const msgs = change?.value?.messages ?? [];
      for (const msg of msgs) out.push(msg);
    }
  }
  return out;
}

function getIncomingCommand(msg: InboundMessage): string {
  const buttonId = msg.interactive?.button_reply?.id?.trim();
  if (buttonId) return buttonId;
  const listId = msg.interactive?.list_reply?.id?.trim();
  if (listId) return listId;
  return msg.text?.body?.trim() ?? "";
}

async function closeOpenIdleLogs(supabase: any, employeeId: string) {
  const nowIso = new Date().toISOString();
  await supabase
    .from("idle_logs")
    .update({ idle_end_time: nowIso, idle_duration_seconds: null })
    .eq("employee_id", employeeId)
    .is("idle_end_time", null);
}

async function ensureOpenIdleLog(supabase: any, employeeId: string, idleStartTime: string) {
  const { data: openIdle } = await supabase
    .from("idle_logs")
    .select("id")
    .eq("employee_id", employeeId)
    .is("idle_end_time", null)
    .limit(1);
  if (openIdle?.length) return;
  await supabase.from("idle_logs").insert({ employee_id: employeeId, idle_start_time: idleStartTime });
}

async function closeOpenBusyLogs(supabase: any, employeeId: string) {
  const nowIso = new Date().toISOString();
  await supabase
    .from("untracked_work_logs")
    .update({ end_time: nowIso })
    .eq("employee_id", employeeId)
    .is("end_time", null);
}

async function ensureOpenBusyLog(supabase: any, employeeId: string, source: "manual" | "whatsapp" = "whatsapp") {
  const { data: openBusy } = await supabase
    .from("untracked_work_logs")
    .select("id")
    .eq("employee_id", employeeId)
    .is("end_time", null)
    .limit(1);
  if (openBusy?.length) return;
  await supabase.from("untracked_work_logs").insert({
    employee_id: employeeId,
    start_time: new Date().toISOString(),
    source,
    note: "BUSY command",
  });
}

function getPausedSecondsIncrement(pausedAt: string | null, nowIso: string) {
  if (!pausedAt) return 0;
  return Math.max(0, Math.round((new Date(nowIso).getTime() - new Date(pausedAt).getTime()) / 1000));
}

async function getPendingTasks(supabase: any, employeeId: string) {
  const { data } = await supabase
    .from("tasks")
    .select("id, status, priority, queue_order, task_templates(title)")
    .eq("assigned_to", employeeId)
    .eq("status", "pending")
    .order("priority", { ascending: true })
    .order("queue_order", { ascending: true });
  return data || [];
}

async function getOpenTasks(supabase: any, employeeId: string) {
  const { data } = await supabase
    .from("tasks")
    .select("id, status, priority, queue_order, task_templates(title)")
    .eq("assigned_to", employeeId)
    .in("status", ["in_progress", "paused"])
    .order("updated_at", { ascending: false });
  return data || [];
}

async function getAllActionableTasks(supabase: any, employeeId: string) {
  const [pending, open] = await Promise.all([getPendingTasks(supabase, employeeId), getOpenTasks(supabase, employeeId)]);
  const map = new Map<string, any>();
  for (const task of [...open, ...pending]) map.set(task.id, task);
  return [...map.values()];
}

async function getTaskTitleById(supabase: any, taskId: string) {
  const { data: taskRow } = await supabase
    .from("tasks")
    .select("task_templates(title)")
    .eq("id", taskId)
    .maybeSingle();
  return taskRow?.task_templates?.title ?? "Task";
}

function toTaskListResponse(tasks: any[]): OutboundResponse {
  if (!tasks.length) return { kind: "text", body: "No pending/open tasks right now.\nReply HELP for commands." };
  return {
    kind: "list",
    body: "Tap a task to select it.",
    buttonText: "View Tasks",
    rows: tasks.slice(0, 10).map((t) => ({
      id: `TASK:${t.id}`,
      title: t.task_templates?.title ?? "Untitled task",
      description: `Status: ${t.status.replace("_", " ")}`,
    })),
  };
}

function actionButtonsForTask(task: any, runningTaskTitle?: string): OutboundResponse {
  if (!task) {
    return {
      kind: "buttons",
      body: "No selected task. Tap LIST to choose one.",
      buttons: [
        { id: "CMD:LIST", title: "LIST" },
        { id: "CMD:HELP", title: "HELP" },
      ],
    };
  }

  if (task.status === "in_progress") {
    return {
      kind: "buttons",
      body: `Selected: ${task.task_templates?.title ?? "Task"}\nChoose action:`,
      buttons: [
        { id: "CMD:PAUSE", title: "PAUSE" },
        { id: "CMD:DONE", title: "DONE" },
        { id: "CMD:BUSY", title: "BUSY" },
      ],
    };
  }

  if (task.status === "paused") {
    return {
      kind: "buttons",
      body: `Selected: ${task.task_templates?.title ?? "Task"}\nChoose action:`,
      buttons: [
        { id: "CMD:RESUME", title: "RESUME" },
        { id: "CMD:DONE", title: "DONE" },
        { id: "CMD:BUSY", title: "BUSY" },
      ],
    };
  }

  if (task.status === "pending" && runningTaskTitle) {
    return {
      kind: "buttons",
      body: `Task in progress: ${runningTaskTitle}\nStart ${task.task_templates?.title ?? "selected task"}?`,
      buttons: [
        { id: "CMD:SWITCH", title: "SWITCH" },
        { id: "CMD:ENDSTART", title: "END&START" },
        { id: "CMD:LIST", title: "LIST" },
      ],
    };
  }

  return {
    kind: "buttons",
    body: `Selected: ${task.task_templates?.title ?? "Task"}\nChoose action:`,
    buttons: [
      { id: "CMD:START", title: "START" },
        { id: "CMD:BUSY", title: "BUSY" },
      { id: "CMD:LIST", title: "LIST" },
    ],
  };
}

async function processCommand(params: {
  supabase: any;
  employeeId: string;
  phone: string;
  text: string;
}) {
  const { supabase, employeeId, phone } = params;
  const raw = params.text.trim();
  const upper = raw.toUpperCase();
  const normalized = upper.startsWith("CMD:") ? upper.slice(4) : upper;
  const nowIso = new Date().toISOString();

  const { data: session } = await supabase
    .from("whatsapp_sessions")
    .select("id, active_task_id")
    .eq("employee_id", employeeId)
    .maybeSingle();

  const activeTaskId = session?.active_task_id ?? null;

  if (normalized === "HELP") {
    return {
      kind: "buttons",
      body: "Tap an action or type command.\nSupported: LIST, START, SWITCH, ENDSTART, PAUSE, RESUME, DONE, BUSY, BACK, STATUS, HELP",
      buttons: [
        { id: "CMD:LIST", title: "LIST" },
        { id: "CMD:BUSY", title: "BUSY" },
        { id: "CMD:STATUS", title: "STATUS" },
      ],
    };
  }

  if (normalized === "LIST" || normalized === "HI" || normalized === "MENU") {
    const allTasks = await getAllActionableTasks(supabase, employeeId);
    return toTaskListResponse(allTasks);
  }

  if (normalized.startsWith("TASK:")) {
    const selectedId = normalized.slice(5).trim();
    if (!selectedId) return { kind: "text", body: "Invalid task selection. Tap LIST and try again." };
    const { data: selectedTask } = await supabase
      .from("tasks")
      .select("id, status, task_templates(title)")
      .eq("id", selectedId)
      .eq("assigned_to", employeeId)
      .maybeSingle();
    if (!selectedTask) return { kind: "text", body: "Task not found. Tap LIST to refresh." };
    await supabase.from("whatsapp_sessions").upsert(
      { employee_id: employeeId, phone_e164: phone, active_task_id: selectedTask.id, last_message_at: nowIso },
      { onConflict: "employee_id" },
    );
    const { data: runningTask } = await supabase
      .from("tasks")
      .select("id")
      .eq("assigned_to", employeeId)
      .eq("status", "in_progress")
      .neq("id", selectedTask.id)
      .limit(1)
      .maybeSingle();
    const runningTaskTitle = runningTask?.id ? await getTaskTitleById(supabase, runningTask.id) : undefined;
    return actionButtonsForTask(selectedTask, runningTaskTitle);
  }

  if (/^\d+$/.test(raw)) {
    const idx = Math.max(1, Number(raw));
    const pending = await getPendingTasks(supabase, employeeId);
    const selected = pending[idx - 1];
    if (!selected) return { kind: "text", body: "Invalid task number. Reply LIST to view tasks." };
    await supabase.from("whatsapp_sessions").upsert(
      { employee_id: employeeId, phone_e164: phone, active_task_id: selected.id, last_message_at: nowIso },
      { onConflict: "employee_id" },
    );
    return actionButtonsForTask(selected);
  }

  if (normalized === "START") {
    if (!activeTaskId) return { kind: "text", body: "No selected task. Tap LIST and choose one first." };
    const { data: task } = await supabase
      .from("tasks")
      .select("status, paused_duration_seconds, paused_at, task_templates(title)")
      .eq("id", activeTaskId)
      .single();
    if (!task) return { kind: "text", body: "Selected task not found. Tap LIST to choose again." };
    if (task.status === "completed") return { kind: "text", body: "That task is already completed. Tap LIST." };
    if (task.status === "in_progress") return actionButtonsForTask(task);

    const { data: runningTask } = await supabase
      .from("tasks")
      .select("id, task_templates(title)")
      .eq("assigned_to", employeeId)
      .eq("status", "in_progress")
      .neq("id", activeTaskId)
      .limit(1)
      .maybeSingle();

    if (runningTask?.id) {
      const runningTitle = runningTask.task_templates?.title ?? "current task";
      const selectedTitle = task.task_templates?.title ?? "selected task";
      return {
        kind: "buttons",
        body: `Task in progress: ${runningTitle}.\nPause it and start ${selectedTitle}?`,
        buttons: [
          { id: "CMD:SWITCH", title: "SWITCH" },
          { id: "CMD:ENDSTART", title: "END&START" },
          { id: "CMD:LIST", title: "LIST" },
        ],
      };
    }

    await closeOpenIdleLogs(supabase, employeeId);
    await closeOpenBusyLogs(supabase, employeeId);
    const update: any = { status: "in_progress" };
    if (task.status === "pending") update.start_time = nowIso;
    if (task.status === "paused") {
      update.paused_duration_seconds = (task.paused_duration_seconds || 0) + getPausedSecondsIncrement(task.paused_at || null, nowIso);
      update.paused_at = null;
    }
    await supabase.from("tasks").update(update).eq("id", activeTaskId);
    return actionButtonsForTask({ ...task, status: "in_progress" });
  }

  if (normalized === "SWITCH") {
    if (!activeTaskId) return { kind: "text", body: "No selected task. Tap LIST and choose one first." };
    const { data: selectedTask } = await supabase
      .from("tasks")
      .select("status, paused_duration_seconds, paused_at, task_templates(title)")
      .eq("id", activeTaskId)
      .single();
    if (!selectedTask) return { kind: "text", body: "Selected task not found. Tap LIST to choose again." };
    if (selectedTask.status === "completed") return { kind: "text", body: "That task is already completed. Tap LIST." };
    if (selectedTask.status === "in_progress") return actionButtonsForTask(selectedTask);

    const { data: runningTask } = await supabase
      .from("tasks")
      .select("id")
      .eq("assigned_to", employeeId)
      .eq("status", "in_progress")
      .neq("id", activeTaskId)
      .limit(1)
      .maybeSingle();

    if (runningTask?.id) {
      await supabase.from("tasks").update({ status: "paused" }).eq("id", runningTask.id);
    }

    await closeOpenIdleLogs(supabase, employeeId);
    await closeOpenBusyLogs(supabase, employeeId);
    const update: any = { status: "in_progress" };
    if (selectedTask.status === "pending") update.start_time = nowIso;
    if (selectedTask.status === "paused") {
      update.paused_duration_seconds = (selectedTask.paused_duration_seconds || 0) + getPausedSecondsIncrement(selectedTask.paused_at || null, nowIso);
      update.paused_at = null;
    }
    await supabase.from("tasks").update(update).eq("id", activeTaskId);
    return actionButtonsForTask({ ...selectedTask, status: "in_progress" });
  }

  if (normalized === "ENDSTART") {
    if (!activeTaskId) return { kind: "text", body: "No selected task. Tap LIST and choose one first." };
    const { data: selectedTask } = await supabase
      .from("tasks")
      .select("status, paused_duration_seconds, paused_at, task_templates(title)")
      .eq("id", activeTaskId)
      .single();
    if (!selectedTask) return { kind: "text", body: "Selected task not found. Tap LIST to choose again." };
    if (selectedTask.status === "completed") return { kind: "text", body: "That task is already completed. Tap LIST." };
    if (selectedTask.status === "in_progress") return actionButtonsForTask(selectedTask);

    const { data: runningTask } = await supabase
      .from("tasks")
      .select("id, start_time")
      .eq("assigned_to", employeeId)
      .eq("status", "in_progress")
      .neq("id", activeTaskId)
      .limit(1)
      .maybeSingle();

    if (runningTask?.id) {
      let runningDuration = 0;
      if (runningTask.start_time) {
        runningDuration = Math.max(0, Math.round((new Date(nowIso).getTime() - new Date(runningTask.start_time).getTime()) / 1000));
      }
      await supabase
        .from("tasks")
        .update({ status: "completed", end_time: nowIso, duration_seconds: runningDuration })
        .eq("id", runningTask.id);
    }

    await closeOpenIdleLogs(supabase, employeeId);
    await closeOpenBusyLogs(supabase, employeeId);
    const update: any = { status: "in_progress" };
    if (selectedTask.status === "pending") update.start_time = nowIso;
    if (selectedTask.status === "paused") {
      update.paused_duration_seconds = (selectedTask.paused_duration_seconds || 0) + getPausedSecondsIncrement(selectedTask.paused_at || null, nowIso);
      update.paused_at = null;
    }
    await supabase.from("tasks").update(update).eq("id", activeTaskId);
    return actionButtonsForTask({ ...selectedTask, status: "in_progress" });
  }

  if (normalized === "PAUSE") {
    if (!activeTaskId) return { kind: "text", body: "No selected task. Tap LIST to choose one." };
    await supabase.from("tasks").update({ status: "paused", paused_at: nowIso }).eq("id", activeTaskId);
    await ensureOpenIdleLog(supabase, employeeId, nowIso);
    const { data: task } = await supabase
      .from("tasks")
      .select("status, task_templates(title)")
      .eq("id", activeTaskId)
      .single();
    return actionButtonsForTask(task);
  }

  if (normalized === "RESUME") {
    if (!activeTaskId) return { kind: "text", body: "No selected task to resume. Tap LIST to choose one." };
    await closeOpenIdleLogs(supabase, employeeId);
    await closeOpenBusyLogs(supabase, employeeId);
    const { data: existingTask } = await supabase
      .from("tasks")
      .select("paused_duration_seconds, paused_at")
      .eq("id", activeTaskId)
      .single();
    const increment = getPausedSecondsIncrement(existingTask?.paused_at || null, nowIso);
    await supabase
      .from("tasks")
      .update({
        status: "in_progress",
        paused_duration_seconds: (existingTask?.paused_duration_seconds || 0) + increment,
        paused_at: null,
      })
      .eq("id", activeTaskId);
    const { data: task } = await supabase
      .from("tasks")
      .select("status, task_templates(title)")
      .eq("id", activeTaskId)
      .single();
    return actionButtonsForTask(task);
  }

  if (normalized === "STATUS") {
    if (!activeTaskId) return { kind: "text", body: "No selected task. Tap LIST to choose one." };
    const { data: task } = await supabase
      .from("tasks")
      .select("status, start_time, task_templates(title)")
      .eq("id", activeTaskId)
      .single();
    if (!task) return { kind: "text", body: "Selected task not found. Tap LIST." };
    return actionButtonsForTask(task);
  }

  if (normalized === "BUSY" || normalized === "OTHER") {
    const { data: runningTask } = await supabase
      .from("tasks")
      .select("id")
      .eq("assigned_to", employeeId)
      .eq("status", "in_progress");
    for (const task of runningTask || []) {
      await supabase.from("tasks").update({ status: "paused" }).eq("id", task.id);
    }
    await closeOpenIdleLogs(supabase, employeeId);
    await ensureOpenBusyLog(supabase, employeeId, "whatsapp");
    return {
      kind: "buttons",
      body: "Marked BUSY as untracked work. Reply BACK when done.",
      buttons: [
        { id: "CMD:BACK", title: "BACK" },
        { id: "CMD:LIST", title: "LIST" },
        { id: "CMD:STATUS", title: "STATUS" },
      ],
    };
  }

  if (normalized === "BACK") {
    await closeOpenBusyLogs(supabase, employeeId);
    await ensureOpenIdleLog(supabase, employeeId, nowIso);
    return {
      kind: "buttons",
      body: "Busy mode ended. Choose next action.",
      buttons: [
        { id: "CMD:LIST", title: "LIST" },
        { id: "CMD:STATUS", title: "STATUS" },
        { id: "CMD:HELP", title: "HELP" },
      ],
    };
  }

  if (normalized === "DONE") {
    if (!activeTaskId) return { kind: "text", body: "No selected task to complete. Tap LIST to choose one." };
    const { data: task } = await supabase
      .from("tasks")
      .select("start_time, paused_duration_seconds, paused_at, task_templates(title)")
      .eq("id", activeTaskId)
      .single();
    if (!task) return { kind: "text", body: "Selected task not found. Tap LIST." };

    let duration = 0;
    const pausedIncrement = getPausedSecondsIncrement(task.paused_at || null, nowIso);
    const totalPaused = (task.paused_duration_seconds || 0) + pausedIncrement;
    if (task.start_time) {
      const rawDuration = Math.max(0, Math.round((new Date(nowIso).getTime() - new Date(task.start_time).getTime()) / 1000));
      duration = Math.max(0, rawDuration - totalPaused);
    }

    await supabase
      .from("tasks")
      .update({
        status: "completed",
        end_time: nowIso,
        duration_seconds: duration,
        paused_duration_seconds: totalPaused,
        paused_at: null,
      })
      .eq("id", activeTaskId);
    await ensureOpenIdleLog(supabase, employeeId, nowIso);
    await supabase.from("whatsapp_sessions").update({ active_task_id: null, last_message_at: nowIso }).eq("employee_id", employeeId);
    await closeOpenBusyLogs(supabase, employeeId);

    const allTasks = await getAllActionableTasks(supabase, employeeId);
    if (!allTasks.length) {
      return { kind: "text", body: `Completed: ${task.task_templates?.title ?? "Task"}.\nNo pending/open tasks left.` };
    }
    return {
      kind: "list",
      body: `Completed: ${task.task_templates?.title ?? "Task"}.\nSelect next task:`,
      buttonText: "Next Task",
      rows: allTasks.slice(0, 10).map((t) => ({
        id: `TASK:${t.id}`,
        title: t.task_templates?.title ?? "Untitled task",
        description: `Status: ${t.status.replace("_", " ")}`,
      })),
    };
  }

  return { kind: "text", body: "I didn't understand that. Tap HELP." };
}

Deno.serve(async (req) => {
  try {
    const supabase = createAdminClient();
    const verifyToken = Deno.env.get("WHATSAPP_VERIFY_TOKEN");
    const waToken = Deno.env.get("WHATSAPP_TOKEN");
    const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");

    if (req.method === "GET") {
      const url = new URL(req.url);
      const mode = url.searchParams.get("hub.mode");
      const token = url.searchParams.get("hub.verify_token");
      const challenge = url.searchParams.get("hub.challenge");

      if (mode === "subscribe" && token && verifyToken && token === verifyToken) {
        return new Response(challenge ?? "", { status: 200 });
      }
      return new Response("Forbidden", { status: 403 });
    }

    if (req.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }

    const payload = await req.json().catch(() => ({}));
    const messages = extractMessages(payload);
    if (!messages.length) return Response.json({ ok: true });
    if (!waToken || !phoneNumberId) return Response.json({ error: "Missing WhatsApp send credentials" }, { status: 500 });

    for (const msg of messages) {
      try {
        if (!msg?.id) {
          await logWaEvent(supabase, { outcome: "ignored", errorText: "missing_message_id" });
          continue;
        }
        const messageId = msg.id;
        const from = normalizePhone(msg.from ?? "");
        const incomingCommand = getIncomingCommand(msg);
        if (!from || !incomingCommand) {
          await logWaEvent(supabase, {
            messageId,
            phone: from || undefined,
            outcome: "ignored",
            errorText: "missing_phone_or_command",
          });
          continue;
        }

        const { data: alreadyProcessed } = await supabase
          .from("processed_wa_messages")
          .select("message_id")
          .eq("message_id", messageId)
          .maybeSingle();
        if (alreadyProcessed) {
          await logWaEvent(supabase, {
            messageId,
            phone: from,
            commandText: incomingCommand,
            outcome: "ignored",
            errorText: "duplicate_message_id",
          });
          continue;
        }

        const { data: profile } = await supabase
          .from("profiles")
          .select("id")
          .eq("phone_e164", from)
          .maybeSingle();

        // Don't reply to unlinked phones unless a pre-approved template is configured.
        if (!profile?.id) {
          console.warn("Unlinked phone attempted command:", from);
          await logWaEvent(supabase, {
            messageId,
            phone: from,
            commandText: incomingCommand,
            outcome: "ignored",
            errorText: "unlinked_phone",
          });
          await supabase.from("processed_wa_messages").insert({ message_id: messageId });
          continue;
        }

        await supabase.from("whatsapp_sessions").upsert(
          { employee_id: profile.id, phone_e164: from, last_message_at: new Date().toISOString() },
          { onConflict: "employee_id" },
        );

        const reply = await processCommand({
          supabase,
          employeeId: profile.id,
          phone: from,
          text: incomingCommand,
        });

        try {
          if (reply.kind === "buttons") {
            await sendWhatsAppButtons({
              token: waToken,
              phoneNumberId,
              to: from,
              body: reply.body,
              buttons: reply.buttons,
            });
          } else if (reply.kind === "list") {
            await sendWhatsAppTaskList({
              token: waToken,
              phoneNumberId,
              to: from,
              body: reply.body,
              rows: reply.rows,
              buttonText: reply.buttonText,
            });
          } else {
            await sendWhatsAppText({
              token: waToken,
              phoneNumberId,
              to: from,
              body: reply.body,
            });
          }
        } catch (sendError) {
          console.error("interactive send failed, falling back to text", sendError);
          let fallbackBody = reply.body;
          if (reply.kind === "buttons" && reply.buttons.length) {
            const actions = reply.buttons.map((b) => b.title).join(", ");
            fallbackBody = `${reply.body}\n\nAvailable actions: ${actions}`;
          }
          if (reply.kind === "list" && reply.rows.length) {
            const rows = reply.rows.map((r, idx) => `${idx + 1}. ${r.title}`).join("\n");
            fallbackBody = `${reply.body}\n\n${rows}\n\nReply with number to select.`;
          }
          await sendWhatsAppText({
            token: waToken,
            phoneNumberId,
            to: from,
            body: fallbackBody,
          });
        }

        await supabase.from("processed_wa_messages").insert({ message_id: messageId });
        await logWaEvent(supabase, {
          messageId,
          employeeId: profile.id,
          phone: from,
          commandText: incomingCommand,
          outcome: "processed",
        });
      } catch (messageError) {
        console.error("whatsapp-webhook message error", messageError);
        const messageId = msg?.id;
        const from = normalizePhone(msg?.from ?? "");
        const incomingCommand = getIncomingCommand(msg);
        await logWaEvent(supabase, {
          messageId,
          phone: from || undefined,
          commandText: incomingCommand || undefined,
          outcome: "error",
          errorText: String(messageError),
        });
        if (from && waToken && phoneNumberId) {
          try {
            await sendWhatsAppText({
              token: waToken,
              phoneNumberId,
              to: from,
              body: "Temporary bot error. Please retry with HELP or LIST.",
            });
          } catch (fallbackError) {
            console.error("webhook error fallback send failed", fallbackError);
          }
        }
      }
    }

    return Response.json({ ok: true });
  } catch (error) {
    console.error("whatsapp-webhook error", error);
    return Response.json({ error: String(error) }, { status: 500 });
  }
});