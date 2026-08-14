import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createAdminClient } from "../_shared/supabaseAdmin.ts";
import { decode as decodeJpeg } from "https://esm.sh/jpeg-js@0.4.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type Payload = {
  action: "enroll" | "verify";
  storage_path: string;
  mode?: "entry" | "exit";
  note?: string | null;
};

const HASH_SIZE = 16;
const MAX_HAMMING = 48; // of 256 bits — tolerant for lighting / angle variance

function getLocalDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function toGrayscaleAHash(bytes: Uint8Array): string {
  // jpeg-js only — convert HEIC/PNG clients should upload JPEG
  const decoded = decodeJpeg(bytes, { useTArray: true });
  const { width, height, data } = decoded;
  const cellW = width / HASH_SIZE;
  const cellH = height / HASH_SIZE;
  const avgs: number[] = [];

  for (let gy = 0; gy < HASH_SIZE; gy++) {
    for (let gx = 0; gx < HASH_SIZE; gx++) {
      let sum = 0;
      let count = 0;
      const x0 = Math.floor(gx * cellW);
      const y0 = Math.floor(gy * cellH);
      const x1 = Math.floor((gx + 1) * cellW);
      const y1 = Math.floor((gy + 1) * cellH);
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * width + x) * 4;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          sum += 0.299 * r + 0.587 * g + 0.114 * b;
          count++;
        }
      }
      avgs.push(count ? sum / count : 0);
    }
  }

  const mean = avgs.reduce((a, b) => a + b, 0) / avgs.length;
  return avgs.map((v) => (v >= mean ? "1" : "0")).join("");
}

function hamming(a: string, b: string) {
  const n = Math.min(a.length, b.length);
  let d = 0;
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) d++;
  d += Math.abs(a.length - b.length);
  return d;
}

async function downloadBytes(admin: ReturnType<typeof createAdminClient>, path: string) {
  const { data, error } = await admin.storage.from("face-enrollments").download(path);
  if (error || !data) throw new Error(error?.message || "Failed to download face image");
  const buf = new Uint8Array(await data.arrayBuffer());
  return buf;
}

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

    const body = (await req.json()) as Payload;
    if (!body.action || !body.storage_path) {
      return Response.json({ error: "action and storage_path are required" }, { status: 400, headers: corsHeaders });
    }

    const employeeId = authData.user.id;
    if (!body.storage_path.startsWith(`${employeeId}/`)) {
      return Response.json({ error: "Invalid storage path" }, { status: 400, headers: corsHeaders });
    }

    const imageBytes = await downloadBytes(admin, body.storage_path);
    let embedding: string;
    try {
      embedding = toGrayscaleAHash(imageBytes);
    } catch (e) {
      return Response.json(
        { error: "Could not read face image. Please capture again as JPEG." , detail: String(e) },
        { status: 400, headers: corsHeaders },
      );
    }

    if (body.action === "enroll") {
      const { error } = await admin.from("face_enrollments").upsert(
        {
          employee_id: employeeId,
          storage_path: body.storage_path,
          embedding,
        },
        { onConflict: "employee_id" },
      );
      if (error) {
        return Response.json({ error: error.message }, { status: 400, headers: corsHeaders });
      }
      return Response.json({ ok: true, enrolled: true }, { headers: corsHeaders });
    }

    // verify
    const { data: enrollment, error: enrollError } = await admin
      .from("face_enrollments")
      .select("embedding, storage_path")
      .eq("employee_id", employeeId)
      .maybeSingle();
    if (enrollError) {
      return Response.json({ error: enrollError.message }, { status: 500, headers: corsHeaders });
    }
    if (!enrollment?.embedding) {
      return Response.json({ error: "Face not enrolled. Enroll first." }, { status: 400, headers: corsHeaders });
    }

    const distance = hamming(enrollment.embedding, embedding);
    if (distance > MAX_HAMMING) {
      return Response.json(
        {
          ok: false,
          matched: false,
          distance,
          error: "Face not recognized. Try again in better light, or ask a manager to mark attendance.",
        },
        { status: 200, headers: corsHeaders },
      );
    }

    const mode = body.mode || "entry";
    const today = getLocalDateString();
    const nowIso = new Date().toISOString();

    if (mode === "entry") {
      const { error } = await admin.from("attendance_entries").upsert(
        {
          employee_id: employeeId,
          attendance_date: today,
          entry_time: nowIso,
          entry_note: body.note?.trim() || null,
          exit_time: null,
          exit_note: null,
          marked_by: employeeId,
          source: "mobile_face",
          proof_image_path: body.storage_path,
        },
        { onConflict: "employee_id,attendance_date" },
      );
      if (error) {
        return Response.json({ error: error.message }, { status: 400, headers: corsHeaders });
      }
    } else {
      const { data: existing, error: fetchError } = await admin
        .from("attendance_entries")
        .select("id")
        .eq("employee_id", employeeId)
        .eq("attendance_date", today)
        .maybeSingle();
      if (fetchError || !existing) {
        return Response.json(
          { error: "No attendance entry found for today. Punch in first." },
          { status: 400, headers: corsHeaders },
        );
      }
      const { error } = await admin
        .from("attendance_entries")
        .update({
          exit_time: nowIso,
          exit_note: body.note?.trim() || null,
          proof_image_path: body.storage_path,
          source: "mobile_face",
        })
        .eq("id", existing.id);
      if (error) {
        return Response.json({ error: error.message }, { status: 400, headers: corsHeaders });
      }
    }

    return Response.json(
      { ok: true, matched: true, distance, mode },
      { headers: corsHeaders },
    );
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 500, headers: corsHeaders });
  }
});
