import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createAdminClient } from "../_shared/supabaseAdmin.ts";

type Payload = {
  email?: string;
  full_name?: string;
  role?: "owner" | "manager" | "employee";
  manager_id?: string | null;
  redirect_to?: string | null;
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
      global: { headers: { Authorization: authHeader } },
    });
    const admin = createAdminClient();

    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) {
      return Response.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });
    }

    const { data: roles, error: roleError } = await admin
      .from("user_roles")
      .select("role")
      .eq("user_id", authData.user.id);
    if (roleError) {
      return Response.json({ error: roleError.message }, { status: 500, headers: corsHeaders });
    }
    const callerRoles = (roles || []).map((r: { role: string }) => r.role);
    const isOwner = callerRoles.includes("owner");
    const isManager = callerRoles.includes("manager");
    if (!isOwner && !isManager) {
      return Response.json({ error: "Forbidden" }, { status: 403, headers: corsHeaders });
    }

    const body = (await req.json()) as Payload;
    const email = body.email?.trim().toLowerCase();
    const fullName = body.full_name?.trim() || null;
    const role = body.role || "employee";
    if (!email || !email.includes("@")) {
      return Response.json({ error: "A valid email is required" }, { status: 400, headers: corsHeaders });
    }
    if (!["owner", "manager", "employee"].includes(role)) {
      return Response.json({ error: "Invalid role" }, { status: 400, headers: corsHeaders });
    }
    if (!isOwner && role !== "employee") {
      return Response.json({ error: "Managers can only invite employees" }, { status: 403, headers: corsHeaders });
    }

    const managerId = isManager ? authData.user.id : (body.manager_id || null);
    const redirectTo = body.redirect_to || Deno.env.get("SITE_URL") || undefined;

    const { error: inviteRowError } = await admin.from("invites").insert({
      email,
      full_name: fullName,
      role,
      invited_by: authData.user.id,
      manager_id: managerId,
      status: "pending",
    });
    if (inviteRowError) {
      return Response.json({ error: inviteRowError.message }, { status: 400, headers: corsHeaders });
    }

    const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
      data: { full_name: fullName || email },
      redirectTo,
    });

    if (inviteError) {
      await admin
        .from("invites")
        .update({ status: "failed", error_text: inviteError.message })
        .eq("email", email)
        .eq("invited_by", authData.user.id)
        .eq("status", "pending");
      return Response.json({ error: inviteError.message }, { status: 400, headers: corsHeaders });
    }

    const userId = invited.user?.id;
    if (userId) {
      await admin.from("user_roles").upsert(
        { user_id: userId, role },
        { onConflict: "user_id,role" },
      );
      if (fullName) {
        await admin.from("profiles").update({ full_name: fullName }).eq("id", userId);
      }
      if (managerId && role === "employee") {
        const { data: existingTeam } = await admin
          .from("team_members")
          .select("id")
          .eq("manager_id", managerId)
          .eq("employee_id", userId)
          .maybeSingle();
        if (!existingTeam?.id) {
          await admin.from("team_members").insert({
            manager_id: managerId,
            employee_id: userId,
          });
        }
      }
      await admin
        .from("invites")
        .update({ status: "accepted" })
        .eq("email", email)
        .eq("invited_by", authData.user.id)
        .eq("status", "pending");
    }

    return Response.json({ ok: true, user_id: userId || null }, { headers: corsHeaders });
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 500, headers: corsHeaders });
  }
});
