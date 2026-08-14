import { sendWhatsAppText } from "../_shared/whatsapp.ts";

type SendPayload = {
  to: string;
  body: string;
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
    return new Response("Method not allowed", { status: 405, headers: corsHeaders });
  }

  try {
    const token = Deno.env.get("WHATSAPP_TOKEN");
    const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
    if (!token || !phoneNumberId) {
      return Response.json({ error: "Missing WhatsApp secrets" }, { status: 500, headers: corsHeaders });
    }

    const { to, body } = (await req.json()) as SendPayload;
    if (!to || !body) {
      return Response.json({ error: "to and body are required" }, { status: 400, headers: corsHeaders });
    }

    const result = await sendWhatsAppText({ token, phoneNumberId, to, body });
    return Response.json({ ok: true, result }, { headers: corsHeaders });
  } catch (error) {
    return Response.json({ error: String(error) }, { status: 500, headers: corsHeaders });
  }
});
