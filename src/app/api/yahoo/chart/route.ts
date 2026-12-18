import type { NextRequest } from "next/server";
import { INTERVALS, type Interval } from "@/lib/binance";
import { getCandles } from "@/lib/yahoo";

export async function GET(req: NextRequest) {
  const symbol = req.nextUrl.searchParams.get("symbol");
  const interval = (req.nextUrl.searchParams.get("interval") ?? "1h") as Interval;
  if (!symbol || !INTERVALS.includes(interval)) {
    return Response.json({ error: "symbol and a valid interval are required" }, { status: 400 });
  }
  try {
    return Response.json(await getCandles(symbol, interval, req.nextUrl.searchParams.get("lite") === "1"));
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 502 });
  }
}
