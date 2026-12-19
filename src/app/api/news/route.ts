import type { NextRequest } from "next/server";
import { loadCalendar, loadNews } from "@/lib/news/feeds";

// Feeds are shared by every open tab and cached in memory: news for 5 minutes, the calendar for an hour
// (the Forex Factory file blocks clients that fetch it too often).
const TTL = { news: 5 * 60_000, calendar: 60 * 60_000 } as const;
type Part = keyof typeof TTL;
const cache = new Map<Part, { at: number; body: unknown }>();
const inflight = new Map<Part, Promise<unknown>>();

export async function GET(req: NextRequest) {
  const part = req.nextUrl.searchParams.get("part") as Part;
  if (!(part in TTL)) return Response.json({ error: "unknown part" }, { status: 400 });
  const hit = cache.get(part);
  if (hit && Date.now() - hit.at < TTL[part]) return Response.json(hit.body);

  let p = inflight.get(part);
  if (!p) {
    p = (part === "news" ? loadNews() : loadCalendar()).then((r) => {
      const body = { ...r, updated: Date.now() };
      const empty = "items" in r ? r.items.length === 0 : r.events.length === 0;
      // keep good answers for the full time; retry a failed or partial one after a minute
      if (!empty) cache.set(part, { at: r.errors.length ? Date.now() - TTL[part] + 60_000 : Date.now(), body });
      return body;
    });
    inflight.set(part, p);
    p.finally(() => inflight.delete(part));
  }
  return Response.json(await p);
}
