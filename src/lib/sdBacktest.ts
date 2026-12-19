// Backtest of the Supply & Demand strategy over many pairs and timeframes, run in the browser on Binance history.
// Same rules as the chart and the Signals page (sdSetups + followSd), with the M/W/D/4H bias and 4H/Daily zones
// as they were at each bar. Key levels (PDH/PWH...) are left out because they are only known for "now".
import type { Candle } from "./binance";
import { biasModel, followSd, projectZones, sdSetups, structure, SD_DEFAULTS, type BiasInput, type BiasTf, type SdParams } from "./sd";

const BINANCE = "https://data-api.binance.vision/api/v3";
export const BT_TFS = ["15m", "30m", "1h", "4h"] as const;
export type BtTf = (typeof BT_TFS)[number];
const SEC: Record<BtTf | BiasTf, number> = { "15m": 900, "30m": 1800, "1h": 3600, "4h": 14400, "1d": 86400, "1w": 604800, "1M": 2592000 };
const WARMUP_BARS = 300; // structure and ATR need history before the test starts

export type BtTrade = {
  symbol: string;
  tf: BtTf;
  side: "long" | "short";
  time: number; // signal bar
  closedAt?: number;
  r: number;
  status: string;
  zone: string; // "Chart" | "4H" | "Daily"
  withBias: boolean;
  rr: number;
};

async function klines(symbol: string, tf: string, startMs?: number, limit = 1000): Promise<Candle[]> {
  const res = await fetch(`${BINANCE}/klines?symbol=${symbol}&interval=${tf}&limit=${limit}${startMs ? `&startTime=${startMs}` : ""}`);
  if (!res.ok) throw new Error(`${symbol} ${tf} ${res.status}`);
  const rows = (await res.json()) as [number, string, string, string, string, string][];
  return rows.map((k) => ({ time: Math.floor(k[0] / 1000), open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] }));
}

/** All candles from startMs to now, 1000 per request. */
export async function history(symbol: string, tf: string, startMs: number, signal?: AbortSignal): Promise<Candle[]> {
  const out: Candle[] = [];
  let from = startMs;
  for (let n = 0; n < 60; n++) {
    if (signal?.aborted) throw new Error("stopped");
    const part = await klines(symbol, tf, from);
    if (!part.length) break;
    out.push(...part);
    if (part.length < 1000) break;
    from = (part[part.length - 1].time + 1) * 1000;
  }
  return out;
}

/** Every setup of one pair on the chosen timeframes over the last `days`, followed to its result. */
export async function backtestPair(symbol: string, tfs: BtTf[], days: number, p: SdParams = SD_DEFAULTS, signal?: AbortSignal): Promise<BtTrade[]> {
  const startSec = Math.floor(Date.now() / 1000) - days * 86400;
  // higher timeframes for the bias and the 4H / Daily zones
  const htf: BiasInput = {};
  const [m, w, d, h4] = await Promise.all([
    klines(symbol, "1M", undefined, 200).catch(() => []),
    klines(symbol, "1w", undefined, 500).catch(() => []),
    klines(symbol, "1d", undefined, 1000).catch(() => []),
    history(symbol, "4h", (startSec - WARMUP_BARS * SEC["4h"]) * 1000, signal).catch(() => []),
  ]);
  if (m.length) htf["1M"] = m;
  if (w.length) htf["1w"] = w;
  if (d.length) htf["1d"] = d;
  if (h4.length) htf["4h"] = h4;
  const bm = Object.keys(htf).length ? biasModel(htf) : undefined;
  const out: BtTrade[] = [];
  for (const tf of tfs) {
    if (signal?.aborted) throw new Error("stopped");
    const c = tf === "4h" ? h4 : await history(symbol, tf, (startSec - WARMUP_BARS * SEC[tf]) * 1000, signal);
    if (c.length < WARMUP_BARS / 2) continue;
    const closed = c.slice(0, -1); // the last bar is still forming
    const from = Math.max(30, closed.findIndex((x) => x.time >= startSec));
    const st = structure(closed, p.swingLen);
    const htfZones = projectZones(closed, htf, SEC[tf]);
    for (const s of sdSetups(closed, p, { from, to: closed.length, bias: bm, levels: [], st, htfZones })) {
      const o = followSd(s, closed.slice(s.index + 1));
      out.push({
        symbol,
        tf,
        side: s.side,
        time: s.barTime,
        closedAt: o.resolvedTime,
        r: o.r,
        status: o.status,
        zone: s.zone.tf ?? "Chart",
        withBias: !s.warnings.some((x) => x.startsWith("Against")),
        rr: s.rr,
      });
    }
  }
  return out;
}

export type BtGroup = { key: string; trades: number; wins: number; totalR: number; pf: number; maxDD: number };

const finished = (t: BtTrade) => t.status !== "open" && t.status !== "be-armed" && t.status !== "missed";

/** Win rate, R, profit factor and the deepest drop in R (trades in time order) per group. */
export function groupStats(trades: BtTrade[], keyOf: (t: BtTrade) => string): BtGroup[] {
  const by = new Map<string, BtTrade[]>();
  for (const t of trades.filter(finished)) {
    const k = keyOf(t);
    by.set(k, [...(by.get(k) ?? []), t]);
  }
  return [...by.entries()].map(([key, list]) => {
    list.sort((a, b) => (a.closedAt ?? a.time) - (b.closedAt ?? b.time));
    let eq = 0, peak = 0, maxDD = 0, gain = 0, loss = 0, wins = 0;
    for (const t of list) {
      eq += t.r;
      peak = Math.max(peak, eq);
      maxDD = Math.max(maxDD, peak - eq);
      if (t.r > 0) {
        gain += t.r;
        wins++;
      } else loss -= t.r;
    }
    return { key, trades: list.length, wins, totalR: eq, pf: loss > 0 ? gain / loss : gain > 0 ? Infinity : 0, maxDD };
  });
}

/** Cumulative R after each finished trade, in time order. */
export function equityCurve(trades: BtTrade[]): number[] {
  let eq = 0;
  return trades
    .filter(finished)
    .sort((a, b) => (a.closedAt ?? a.time) - (b.closedAt ?? b.time))
    .map((t) => (eq += t.r));
}
