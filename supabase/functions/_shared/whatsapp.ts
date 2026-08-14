export function normalizePhone(phone: string): string {
  return (phone || "").replace(/\D/g, "");
}

async function sendWhatsAppPayload(params: {
  token: string;
  phoneNumberId: string;
  to: string;
  payload: Record<string, unknown>;
}) {
  const { token, phoneNumberId, to, payload } = params;
  const response = await fetch(`https://graph.facebook.com/v20.0/${phoneNumberId}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      ...payload,
    }),
  });

  const responsePayload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`WhatsApp send failed: ${response.status} ${JSON.stringify(responsePayload)}`);
  }
  return responsePayload;
}

export async function sendWhatsAppText(params: {
  token: string;
  phoneNumberId: string;
  to: string;
  body: string;
}) {
  return sendWhatsAppPayload({
    ...params,
    payload: {
      type: "text",
      text: { body: params.body },
    },
  });
}

export async function sendWhatsAppButtons(params: {
  token: string;
  phoneNumberId: string;
  to: string;
  body: string;
  buttons: Array<{ id: string; title: string }>;
}) {
  const actions = params.buttons.slice(0, 3).map((button) => ({
    type: "reply",
    reply: { id: button.id, title: button.title.slice(0, 20) },
  }));

  if (!actions.length) {
    return sendWhatsAppText({
      token: params.token,
      phoneNumberId: params.phoneNumberId,
      to: params.to,
      body: params.body,
    });
  }

  return sendWhatsAppPayload({
    token: params.token,
    phoneNumberId: params.phoneNumberId,
    to: params.to,
    payload: {
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: params.body },
        action: { buttons: actions },
      },
    },
  });
}

export async function sendWhatsAppTaskList(params: {
  token: string;
  phoneNumberId: string;
  to: string;
  body: string;
  buttonText?: string;
  rows: Array<{ id: string; title: string; description?: string }>;
}) {
  const rows = params.rows.slice(0, 10).map((row) => ({
    id: row.id,
    title: row.title.slice(0, 24),
    description: (row.description || "").slice(0, 72),
  }));

  if (!rows.length) {
    return sendWhatsAppText({
      token: params.token,
      phoneNumberId: params.phoneNumberId,
      to: params.to,
      body: params.body,
    });
  }

  return sendWhatsAppPayload({
    token: params.token,
    phoneNumberId: params.phoneNumberId,
    to: params.to,
    payload: {
      type: "interactive",
      interactive: {
        type: "list",
        body: { text: params.body },
        action: {
          button: (params.buttonText || "Select Task").slice(0, 20),
          sections: [{ title: "Assigned Tasks", rows }],
        },
      },
    },
  });
}
