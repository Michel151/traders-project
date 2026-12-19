import type { NextRequest } from "next/server";
import { correlation, dollar, smartMoney, unlocks, whales } from "@/lib/flows/sources";
import type { FlowPart } from "@/lib/flows/types";

// Free sources have rate limits, so each part is kept in memory and shared by all tabs.
const TTL: Record<FlowPart, number> = {
  whales: 5 * 60_000,
  smart: 30 * 60_000,
  corr: 60 * 60_000,
  unlocks: 6 * 3600_000,
  dollar: 15 * 60_000,
};
const LOADERS: Record<FlowPart, () => Promise<{ data: unknown; errors: string[] }>> = { whales, smart: smartMoney, corr: correlation, unlocks, dollar };
const cache = new Map<FlowPart, { at: number; body: unknown }>();
const inflight = new Map<FlowPart, Promise<unknown>>();

export async function GET(req: NextRequest) {
  const part = req.nextUrl.searchParams.get("part") as FlowPart;
  if (!(part in TTL)) return Response.json({ error: "unknown part" }, { status: 400 });
  const hit = cache.get(part);
  if (hit && Date.now() - hit.at < TTL[part] && req.nextUrl.searchParams.get("fresh") !== "1") return Response.json(hit.body);

  let p = inflight.get(part);
  if (!p) {
    p = LOADERS[part]()
      .catch((e: unknown) => ({ data: null, errors: [e instanceof Error ? e.message : String(e)] }))
      .then((r) => {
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
