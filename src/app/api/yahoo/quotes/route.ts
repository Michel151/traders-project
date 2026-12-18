import type { NextRequest } from "next/server";
import { getQuote } from "@/lib/yahoo";

export async function GET(req: NextRequest) {
  const symbols = (req.nextUrl.searchParams.get("symbols") ?? "").split(",").filter(Boolean).slice(0, 50);
  const results = await Promise.allSettled(symbols.map(getQuote));
  return Response.json(results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])));
}
