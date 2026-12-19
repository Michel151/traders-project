import type { NextRequest } from "next/server";
import { AiError, analyzeNews, briefing, hasServerKey, predictEvent, weekAhead } from "@/lib/ai/analyst";
import type { AiKind, AiModel } from "@/lib/ai/schemas";
import type { CalEvent } from "@/lib/news/events";
import type { NewsItem } from "@/lib/news/tags";

// Answers are kept in memory so the same question never costs twice within the TTL.
const TTL: Record<AiKind, number> = { news: 12 * 3600_000, briefing: 60 * 60_000, event: 2 * 3600_000, week: 6 * 3600_000 };
const cache = new Map<string, { at: number; body: unknown }>();

/** Whether the server has its own key (ANTHROPIC_API_KEY), so the browser does not need one. */
export async function GET() {
  return Response.json({ serverKey: hasServerKey() });
}

type Body = { tz?: string; kind: AiKind; model: AiModel; cacheKey: string; item?: NewsItem; context?: NewsItem[]; items?: NewsItem[]; events?: CalEvent[]; event?: CalEvent; related?: CalEvent[]; news?: NewsItem[] };

export async function POST(req: NextRequest) {
  // The key is read from the header for this one request only; it is never stored or logged.
  const key = req.headers.get("x-claude-key")?.trim() || undefined;
  let b: Body;
  try {
    b = (await req.json()) as Body;
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  if (!(b.kind in TTL)) return Response.json({ error: "Unknown analysis type" }, { status: 400 });
  const ck = `${b.kind}|${b.model}|${b.cacheKey}`;
  const hit = cache.get(ck);
  if (hit && Date.now() - hit.at < TTL[b.kind]) return Response.json({ ...(hit.body as object), cached: true });

  try {
    let r;
    if (b.kind === "news" && b.item) r = await analyzeNews({ tz: b.tz, key, model: b.model, item: b.item, context: b.context ?? [] });
    else if (b.kind === "briefing" && b.items?.length) r = await briefing({ tz: b.tz, key, model: b.model, items: b.items, events: b.events ?? [] });
    else if (b.kind === "event" && b.event) r = await predictEvent({ tz: b.tz, key, model: b.model, event: b.event, related: b.related ?? [], news: b.news ?? [] });
    else if (b.kind === "week" && b.events?.length) r = await weekAhead({ tz: b.tz, key, model: b.model, events: b.events, news: b.news ?? [] });
    else return Response.json({ error: "Nothing to analyse" }, { status: 400 });
    const body = { ...r, at: Date.now() };
    cache.set(ck, { at: Date.now(), body });
    if (cache.size > 500) cache.delete(cache.keys().next().value!);
    return Response.json(body);
  } catch (e) {
    if (e instanceof AiError) return Response.json({ error: e.message }, { status: e.status });
    return Response.json({ error: "The AI analysis failed. Try again." }, { status: 500 });
  }
}
