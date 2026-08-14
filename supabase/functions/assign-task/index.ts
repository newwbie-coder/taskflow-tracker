import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createAdminClient } from "../_shared/supabaseAdmin.ts";
import { sendWhatsAppText } from "../_shared/whatsapp.ts";

type AssignTaskPayload = {
  template_id: string;
  assigned_to: string;
  priority: number;
  expected_completion_minutes?: number | null;
  audio_path?: string | null;
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return Response.json({ error: "Missing Authorization header" }, { status: 401, headers: corsHeaders });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const userClient = createClient(supabaseUrl, anonKey, {
      global: {
        headers: { Authorization: authHeader },
      },
    });
    const admin = createAdminClient();

    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) {
      return Response.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });
    }

    const { data: roleRow, error: roleError } = await admin
      .from("user_roles")
      .select("role")
      .eq("user_id", authData.user.id)
      .in("role", ["owner", "manager"])
      .limit(1)
      .maybeSingle();
    if (roleError) {
      return Response.json({ error: roleError.message }, { status: 500, headers: corsHeaders });
    }
    if (!roleRow) {
      return Response.json({ error: "Forbidden" }, { status: 403, headers: corsHeaders });
    }

    const { template_id, assigned_to, priority, expected_completion_minutes, audio_path } =
      (await req.json()) as AssignTaskPayload;
    if (!template_id || !assigned_to || !priority) {
      return Response.json({ error: "template_id, assigned_to, priority are required" }, { status: 400, headers: corsHeaders });
    }

    const { data: task, error: taskError } = await userClient
      .from("tasks")
      .insert({
        template_id,
        assigned_to,
        assigned_by: authData.user.id,
        priority,
        expected_completion_minutes: expected_completion_minutes ?? null,
        audio_path: audio_path ?? null,
      })
      .select("id")
      .single();
    if (taskError) {
      return Response.json({ error: taskError.message }, { status: 400, headers: corsHeaders });
    }

    let notified = false;
    let notifyErrorMessage: string | null = null;
    let providerResponse: unknown = null;

    const [profileRes, templateRes] = await Promise.all([
      admin.from("profiles").select("phone_e164").eq("id", assigned_to).maybeSingle(),
      admin.from("task_templates").select("title").eq("id", template_id).maybeSingle(),
    ]);

    const toPhone = profileRes.data?.phone_e164;
    const templateTitle = templateRes.data?.title ?? "Task";
    const messageBody = audio_path
      ? `New task assigned: ${templateTitle} — audio description available in the TaskFlow app.`
      : `New task assigned: ${templateTitle}`;
    const waToken = Deno.env.get("WHATSAPP_TOKEN");
    const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");

    if (!toPhone) {
      notifyErrorMessage = "Employee phone_e164 is missing";
    } else if (!waToken || !phoneNumberId) {
      notifyErrorMessage = "WhatsApp secrets missing";
    } else {
      try {
        providerResponse = await sendWhatsAppText({
          token: waToken,
          phoneNumberId,
          to: toPhone,
          body: messageBody,
        });
        notified = true;
      } catch (sendError) {
        notifyErrorMessage = String(sendError);
      }
    }

    try {
      await admin.from("notification_deliveries").insert({
        task_id: task.id,
        employee_id: assigned_to,
        channel: "whatsapp",
        status: notified ? "sent" : "failed",
        message_body: messageBody,
        provider_response: providerResponse,
        error_text: notifyErrorMessage,
      });
    } catch (logError) {
      console.error("notification delivery log insert failed", logError);
    }

    return Response.json(
      {
        ok: true,
        task_id: task.id,
        notified,
        notify_error: notifyErrorMessage,
      },
      { headers: corsHeaders },
    );
  } catch (error) {
    return Response.json({ error: String(error) }, { status: 500, headers: corsHeaders });
  }
});
