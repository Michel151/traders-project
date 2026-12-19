import type { NextRequest } from "next/server";
import { netFetch } from "@/lib/sync/exchanges";

// Sends a Telegram message for smart alerts. The bot token comes from the browser on each request
// (stored only there) and is never logged or kept on the server.
const TOKEN = /^\d{5,}:[A-Za-z0-9_-]{30,}$/;
const CHAT = /^(-?\d{3,}|@[A-Za-z0-9_]{5,})$/;

export async function POST(req: NextRequest) {
  const token = req.headers.get("x-telegram-token") ?? "";
  const chat = req.headers.get("x-telegram-chat") ?? "";
  if (!TOKEN.test(token)) return Response.json({ error: "That does not look like a Telegram bot token (it looks like 123456789:ABC…)." }, { status: 400 });
  if (!CHAT.test(chat)) return Response.json({ error: "Chat ID should be a number (e.g. 123456789) or @channelname." }, { status: 400 });
  const { text } = (await req.json().catch(() => ({}))) as { text?: string };
  if (!text || text.length > 4000) return Response.json({ error: "Message is empty or too long." }, { status: 400 });

  try {
    const res = await netFetch(
      `https://api.telegram.org/bot${token}/sendMessage`,
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: chat, text, parse_mode: "HTML", disable_web_page_preview: true }) },
      15_000,
    );
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    if (res.ok && j.ok) return Response.json({ ok: true });
    const why =
      res.status === 401
        ? "Telegram did not accept the bot token. Copy it again from @BotFather."
        : res.status === 400 && /chat not found/i.test(j.description ?? "")
          ? "Chat not found. Send any message to your bot first, then use your chat ID from @userinfobot."
          : res.status === 403
            ? "The bot cannot message this chat. Start a chat with the bot (press Start) or add it to the channel."
            : `Telegram answered ${res.status}: ${j.description ?? "unknown error"}`;
    return Response.json({ error: why }, { status: 502 });
  } catch (e) {
    // the error text from netFetch never contains the URL with the token
    return Response.json({ error: e instanceof Error ? e.message : "Could not reach Telegram." }, { status: 502 });
  }
}
