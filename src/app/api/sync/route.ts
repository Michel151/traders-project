// POST /api/sync  { exchange: "binance-futures" | "bybit", apiKey, apiSecret, sinceMs?, symbols? }
// Read-only: fetches closed trades from the exchange with the user's key. Keys are used for this
// request only; they are not stored or logged on the server.
import { ExchangeError, diagnose, syncBinanceFutures, syncBybit } from "@/lib/sync/exchanges";

export const maxDuration = 60;

/** GET /api/sync: can this server reach the exchanges? */
export async function GET() {
  return Response.json({ checks: await diagnose() });
}

export async function POST(req: Request) {
  let body: { exchange?: string; apiKey?: string; apiSecret?: string; sinceMs?: number; symbols?: string[] };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const apiKey = body.apiKey?.trim();
  const apiSecret = body.apiSecret?.trim();
  if (!apiKey || !apiSecret) return Response.json({ error: "API key and secret are required." }, { status: 400 });
  const input = {
    apiKey,
    apiSecret,
    sinceMs: Number.isFinite(body.sinceMs) ? Number(body.sinceMs) : 0,
    symbols: Array.isArray(body.symbols) ? body.symbols.filter((s) => typeof s === "string" && /^[A-Z0-9]{2,20}$/i.test(s)).slice(0, 100) : undefined,
  };
  try {
    if (body.exchange === "binance-futures") return Response.json(await syncBinanceFutures(input));
    if (body.exchange === "bybit") return Response.json(await syncBybit(input));
    return Response.json({ error: "Unknown exchange." }, { status: 400 });
  } catch (e) {
    if (e instanceof ExchangeError) return Response.json({ error: e.message }, { status: e.status });
    console.error("[sync] unexpected error:", e instanceof Error ? e.message : e);
    return Response.json({ error: `Sync failed: ${e instanceof Error ? e.message : String(e)}` }, { status: 500 });
  }
}
