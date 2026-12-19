// Server-side helpers for Yahoo Finance's public chart endpoint (no API key, unofficial).
import type { Candle, Interval } from "./binance";

const BASE = "https://query1.finance.yahoo.com/v8/finance/chart";
const HEADERS = { "User-Agent": "Mozilla/5.0 (compatible; TradeDesk/0.1)" };

// Yahoo has no 4h bars, so 4h is built from 1h bars.
const PLAN: Record<Interval, { interval: string; range: string; group?: number }> = {
  "1m": { interval: "1m", range: "5d" },
  "5m": { interval: "5m", range: "1mo" },
  "15m": { interval: "15m", range: "1mo" },
  "30m": { interval: "30m", range: "1mo" },
  "1h": { interval: "60m", range: "6mo" },
  "4h": { interval: "60m", range: "2y", group: 4 * 3600 },
  "1d": { interval: "1d", range: "5y" },
  "1w": { interval: "1wk", range: "10y" },
  "1M": { interval: "1mo", range: "max" },
};

type ChartResult = {
  meta: { regularMarketDayHigh?: number; regularMarketDayLow?: number; regularMarketPrice?: number; chartPreviousClose?: number; previousClose?: number; symbol: string; currency?: string };
  timestamp?: number[];
  indicators: { quote: { open: (number | null)[]; high: (number | null)[]; low: (number | null)[]; close: (number | null)[]; volume: (number | null)[] }[] };
};

async function chart(symbol: string, interval: string, range: string, revalidate: number): Promise<ChartResult> {
  const url = `${BASE}/${encodeURIComponent(symbol)}?interval=${interval}&range=${range}&includePrePost=false`;
  const res = await fetch(url, { headers: HEADERS, next: { revalidate } });
  if (!res.ok) throw new Error(`Yahoo ${symbol} ${res.status}`);
  const json = await res.json();
  const result = json?.chart?.result?.[0];
  if (!result) throw new Error(json?.chart?.error?.description ?? `No data for ${symbol}`);
  return result as ChartResult;
}

function aggregate(candles: Candle[], seconds: number): Candle[] {
  const out: Candle[] = [];
  for (const c of candles) {
    const bucket = Math.floor(c.time / seconds) * seconds;
    const last = out[out.length - 1];
    if (last && last.time === bucket) {
      last.high = Math.max(last.high, c.high);
      last.low = Math.min(last.low, c.low);
      last.close = c.close;
      last.volume += c.volume;
    } else {
      out.push({ ...c, time: bucket });
    }
  }
  return out;
}

function toCandles(r: ChartResult): Candle[] {
  const q = r.indicators.quote[0];
  const candles: Candle[] = [];
  (r.timestamp ?? []).forEach((t, i) => {
    const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
    if (o == null || h == null || l == null || c == null) return;
    const prev = candles[candles.length - 1];
    const candle = { time: t, open: o, high: h, low: l, close: c, volume: q.volume[i] ?? 0 };
    // Yahoo sometimes repeats the live bar with the same timestamp; keep the latest one.
    if (prev && prev.time >= t) candles[candles.length - 1] = { ...candle, time: prev.time };
    else candles.push(candle);
  });
  return candles;
}

// Shorter history for scans (the screener needs ~200 bars, not years).
const LITE_RANGE: Partial<Record<Interval, string>> = { "1h": "1mo", "4h": "6mo", "1d": "2y", "1w": "5y" };

export async function getCandles(symbol: string, interval: Interval, lite = false): Promise<Candle[]> {
  const base = PLAN[interval];
  const plan = lite && LITE_RANGE[interval] ? { ...base, range: LITE_RANGE[interval]! } : base;
  const candles = toCandles(await chart(symbol, plan.interval, plan.range, 10));
  return plan.group ? aggregate(candles, plan.group) : candles;
}

export type Quote = { symbol: string; last: number; prevClose: number; changePct: number; high?: number; low?: number; currency?: string };

export async function getQuote(symbol: string): Promise<Quote> {
  const r = await chart(symbol, "1d", "5d", 5);
  const last = r.meta.regularMarketPrice ?? NaN;
  const prevClose = r.meta.chartPreviousClose ?? r.meta.previousClose ?? NaN;
  // chartPreviousClose for a 5d range is 5 days back, so use the previous daily close instead when available.
  const closes = toCandles(r).map((c) => c.close);
  const prev = closes.length >= 2 ? closes[closes.length - 2] : prevClose;
  return {
    symbol,
    last,
    prevClose: prev,
    changePct: prev ? ((last - prev) / prev) * 100 : 0,
    high: r.meta.regularMarketDayHigh,
    low: r.meta.regularMarketDayLow,
    currency: r.meta.currency,
  };
}
