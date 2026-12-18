import type { NextRequest } from "next/server";
import { derivativesBoth, etfFlows, fearGreed, market, onChain } from "@/lib/insights/sources";
import type { InsightsPart } from "@/lib/insights/types";

// Free sources have rate limits, so each part is kept in memory for a while and shared by all tabs.
const TTL: Record<InsightsPart, number> = { fng: 30 * 60_000, etf: 30 * 60_000, derivs: 5 * 60_000, onchain: 30 * 60_000, market: 10 * 60_000 };
const cache = new Map<InsightsPart, { at: number; body: unknown }>();
const inflight = new Map<InsightsPart, Promise<unknown>>();

async function load(part: InsightsPart): Promise<{ data: unknown; errors: string[] }> {
  switch (part) {
    case "fng":
      try {
        return { data: await fearGreed(), errors: [] };
      } catch (e) {
        return { data: null, errors: [`Fear & Greed (alternative.me): ${e instanceof Error ? e.message : e}`] };
      }
    case "etf":
      return etfFlows();
    case "derivs":
      return derivativesBoth();
    case "onchain":
      return onChain();
    case "market":
      return market();
  }
}

export async function GET(req: NextRequest) {
  const part = req.nextUrl.searchParams.get("part") as InsightsPart;
  if (!(part in TTL)) return Response.json({ error: "unknown part" }, { status: 400 });
  const hit = cache.get(part);
  if (hit && Date.now() - hit.at < TTL[part] && req.nextUrl.searchParams.get("fresh") !== "1") return Response.json(hit.body);

  let p = inflight.get(part);
  if (!p) {
    p = load(part).then((r) => {
      const body = { ...r, updated: Date.now() };
      // full answers are kept for the whole TTL; partial ones are retried after a minute
      if (r.errors.length === 0) cache.set(part, { at: Date.now(), body });
      else if (r.data) cache.set(part, { at: Date.now() - TTL[part] + 60_000, body });
      return body;
    });
    inflight.set(part, p);
    p.finally(() => inflight.delete(part));
  }
  return Response.json(await p);
}
