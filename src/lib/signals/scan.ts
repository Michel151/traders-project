// Browser side of Signals: fetch candles and context, run the engine, keep a history of signals.
import type { Candle, Interval } from "@/lib/binance";
import { cotStats, dollarRead, topTraderRead } from "@/lib/flows/calc";
import type { Dollar, SmartMoney } from "@/lib/flows/types";
import type { CalEvent } from "@/lib/news/events";
import { FOREX_UNIVERSE, cryptoUniverse, pool } from "@/lib/screener";
import { biasModel, keyLevels, projectZones, sdPlan, sdSetups, structure, SD_DEFAULTS, type BiasInput, type BiasTf, type Zone } from "@/lib/sd";
import { formatPrice } from "@/lib/binance";
import {
  HTF,
  backtest,
  detectAll,
  grade,
  scoreSetup,
  simulate,
  trendOf,
  type BtStat,
  type Lean,
  type Outcome,
  type Side,
  type SigTf,
  type SignalContext,
  type Setup,
  type Strategy,
} from "./engine";

export type SigMarket = "crypto" | "forex";

export type TradeSignal = {
  id: string;
  symbol: string; // chart id: BTCUSDT or EURUSD=X
  code: string; // BTCUSDT, EURUSD, XAUUSD
  label: string;
  market: SigMarket;
  tf: SigTf;
  side: Side;
  strategy: Strategy;
  barTime: number;
  createdAt: number; // when TradeDesk first saw it (ms)
  entry: number;
  stop: number;
  tp1: number;
  tp2: number;
  score: number;
  reasons: string[];
  warnings: string[];
  price?: number; // last price at the latest check
  outcome?: Outcome;
  checkedAt?: number;
  /** a planned limit order (S&D trading plan), not filled when first seen */
  pending?: boolean;
};

export const signalGrade = (s: TradeSignal) => grade(s.score);

// ---------- candles ----------

type AnyTf = Interval;
const BINANCE = "https://data-api.binance.vision/api/v3";

export async function candlesFor(market: SigMarket, symbol: string, tf: AnyTf, startMs?: number): Promise<Candle[]> {
  if (market === "crypto") {
    const res = await fetch(`${BINANCE}/klines?symbol=${symbol}&interval=${tf}&limit=${startMs ? 1000 : 300}${startMs ? `&startTime=${startMs}` : ""}`);
    if (!res.ok) throw new Error(`${symbol} ${res.status}`);
    const rows = (await res.json()) as [number, string, string, string, string, string][];
    return rows.map((k) => ({ time: Math.floor(k[0] / 1000), open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] }));
  }
  const res = await fetch(`/api/yahoo/chart?symbol=${encodeURIComponent(symbol)}&interval=${tf}${startMs ? "" : "&lite=1"}`);
  if (!res.ok) throw new Error(`${symbol} ${res.status}`);
  const rows = (await res.json()) as Candle[];
  return startMs ? rows.filter((c) => c.time * 1000 >= startMs - 86_400_000) : rows.slice(-300);
}

const TF_SEC: Record<Interval, number> = {
  "1m": 60,
  "5m": 300,
  "15m": 900,
  "30m": 1800,
  "1h": 3600,
  "4h": 14400,
  "1d": 86400,
  "1w": 604800,
  "1M": 2592000,
};

/** Monthly, weekly, daily and 4H candles at or above a timeframe, for the S&D bias and key levels. */
export async function biasCandlesFor(market: SigMarket, symbol: string, tf: Interval): Promise<BiasInput> {
  const tfs = (["1M", "1w", "1d", "4h"] as BiasTf[]).filter((x) => TF_SEC[x] >= TF_SEC[tf]);
  const out: BiasInput = {};
  await Promise.all(
    tfs.map(async (x) => {
      try {
        out[x] = await candlesFor(market, symbol, x);
      } catch {
        /* a missing timeframe is left out of the bias */
      }
    }),
  );
  return out;
}

// ---------- context ----------

export type MarketContext = { smart?: SmartMoney; dollar?: Dollar; events: CalEvent[]; errors: string[] };

export async function loadContext(): Promise<MarketContext> {
  const get = async <T>(url: string): Promise<T> => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url} ${r.status}`);
    return r.json();
  };
  const [smart, dollar, cal] = await Promise.allSettled([
    get<{ data: SmartMoney | null }>("/api/flows?part=smart"),
    get<{ data: Dollar | null }>("/api/flows?part=dollar"),
    get<{ events: CalEvent[] }>("/api/news?part=calendar"),
  ]);
  const errors: string[] = [];
  if (smart.status === "rejected" || !smart.value.data) errors.push("Smart money data could not load: scores skip it");
  if (dollar.status === "rejected" || !dollar.value.data) errors.push("Dollar data could not load: scores skip it");
  if (cal.status === "rejected") errors.push("Economic calendar could not load: no news warnings");
  return {
    smart: smart.status === "fulfilled" ? (smart.value.data ?? undefined) : undefined,
    dollar: dollar.status === "fulfilled" ? (dollar.value.data ?? undefined) : undefined,
    events: cal.status === "fulfilled" ? (cal.value.events ?? []) : [],
    errors,
  };
}

// CFTC market code per currency / metal, read as "speculators long this currency"
const CCY_COT: Record<string, string> = { EUR: "099741", GBP: "096742", JPY: "097741", AUD: "232741", CAD: "090741", CHF: "092741", NZD: "112741", MXN: "095741", USD: "098662", XAU: "088691", XAG: "084691" };

function splitPair(code: string): [string, string] | null {
  if (code === "XAUUSD" || code === "XAGUSD") return [code.slice(0, 3), "USD"];
  return /^[A-Z]{6}$/.test(code) ? [code.slice(0, 3), code.slice(3)] : null;
}

/** Context for one market: smart money, dollar and upcoming news. Pure given the loaded context. */
export function contextFor(market: SigMarket, code: string, ctx: MarketContext, nowMs: number): SignalContext {
  const out: SignalContext = {};
  const usd = ctx.dollar ? dollarRead(ctx.dollar).usd : undefined;
  const leanText = (l: Lean, t: string) => ({ lean: l, text: t });
  if (market === "crypto") {
    const tt = ctx.smart?.topTraders.find((t) => t.symbol === code);
    if (tt) {
      const r = topTraderRead(tt);
      out.smart = leanText(r.lean === "bullish" ? "long" : r.lean === "bearish" ? "short" : "neutral", `Binance top traders ${tt.topLongPct.toFixed(0)}% long vs crowd ${tt.crowdLongPct.toFixed(0)}%`);
    }
    if (usd === "strengthening") out.dollar = leanText("short", "US dollar strengthening, usually a headwind for crypto");
    if (usd === "weakening") out.dollar = leanText("long", "US dollar weakening, usually a tailwind for crypto");
    out.events = ctx.events.filter((e) => e.currency === "USD" && e.impact === "High" && e.time > nowMs && e.time - nowMs < 24 * 3600_000).slice(0, 2);
    return out;
  }
  const pair = splitPair(code);
  if (!pair) return out;
  const [base, quote] = pair;
  // COT: net speculator position per currency (+1 long, -1 short, 0 unknown or flat)
  const sign = (ccy: string) => {
    const m = ctx.smart?.cot.find((x) => x.code === CCY_COT[ccy]);
    if (!m) return 0;
    const n = cotStats(m).net;
    return n > 0 ? 1 : n < 0 ? -1 : 0;
  };
  const sb = sign(base), sq = sign(quote);
  if (ctx.smart?.cot.length && (sb || sq)) {
    const d = sb - sq;
    const word = (s: number) => (s > 0 ? "long" : s < 0 ? "short" : "flat");
    out.smart = leanText(d > 0 ? "long" : d < 0 ? "short" : "neutral", `COT speculators ${word(sb)} ${base}, ${word(sq)} ${quote}`);
  }
  if (usd && usd !== "sideways" && (base === "USD" || quote === "USD")) {
    const usdUp = usd === "strengthening";
    const l: Lean = base === "USD" ? (usdUp ? "long" : "short") : usdUp ? "short" : "long";
    out.dollar = leanText(l, `US dollar ${usd}`);
  }
  out.events = ctx.events.filter((e) => (e.currency === base || e.currency === quote) && e.impact === "High" && e.time > nowMs && e.time - nowMs < 24 * 3600_000).slice(0, 2);
  return out;
}

// ---------- scan ----------

export type ScanItem = { market: SigMarket; symbol: string; code: string; label: string };

export async function universe(markets: SigMarket[], cryptoTop: number): Promise<ScanItem[]> {
  const items: ScanItem[] = [];
  if (markets.includes("crypto")) {
    const top = await cryptoUniverse(cryptoTop);
    items.push(...top.map((t) => ({ market: "crypto" as const, symbol: t.symbol, code: t.symbol, label: `${t.symbol.replace(/USDT$/, "")}/USDT` })));
  }
  if (markets.includes("forex")) items.push(...FOREX_UNIVERSE.map((f) => ({ market: "forex" as const, symbol: f.id, code: f.symbol, label: f.label })));
  return items;
}

export type ScanResult = { signals: TradeSignal[]; backtest: Record<SigMarket, BtStat[][]>; errors: string[]; scanned: number };

/** How many closed bars back a setup may be and still be listed (if it has not hit its stop or target). */
const LOOKBACK = 5;

export async function scan(opts: {
  tf: SigTf;
  items: ScanItem[];
  ctx: MarketContext;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}): Promise<ScanResult> {
  const { tf, items, ctx } = opts;
  const out: ScanResult = { signals: [], backtest: { crypto: [], forex: [] }, errors: [], scanned: 0 };
  let done = 0;
  const now = Date.now();
  await pool(
    items,
    6,
    async (it) => {
      const c = await candlesFor(it.market, it.symbol, tf);
      if (c.length < 80) return;
      const withVol = it.market === "crypto";
      out.backtest[it.market].push(backtest(c.slice(0, -1), withVol));
      const last = c.length - 1; // still forming
      const found = [];
      for (const st of detectAll(c, withVol, last, last - LOOKBACK)) {
        const o = simulate(st, c.slice(st.index + 1, last + 1));
        if (o.status === "open" || o.status === "tp1") found.push({ st, o });
      }
      // Supply & demand: needs the Monthly/Weekly/Daily/4H candles (bias, key levels, 4H / Daily zones)
      const closed = c.slice(0, last);
      const sdFound: { st: Setup & { index: number }; o: Outcome }[] = [];
      const htf = await biasCandlesFor(it.market, it.symbol, tf);
      const bm = Object.keys(htf).length ? biasModel(htf) : undefined;
      const levels = keyLevels(closed, { "1M": htf["1M"], "1w": htf["1w"], "1d": htf["1d"] });
      const sdSt = structure(closed, SD_DEFAULTS.swingLen);
      const htfZones = projectZones(closed, htf, TF_SEC[tf]);
      const zoneText = (z: Zone) => `${z.tf ? `${z.tf} ` : ""}${z.kind} zone ${formatPrice(z.bottom)} to ${formatPrice(z.top)}`;
      for (const s of sdSetups(closed, SD_DEFAULTS, { from: last - LOOKBACK, to: last, bias: bm, levels, st: sdSt, htfZones })) {
        const st = {
          strategy: "sd" as const,
          side: s.side,
          barTime: s.barTime,
          entry: s.entry,
          stop: s.stop,
          tp1: s.be,
          tp2: s.target,
          reasons: [`Rejection at the ${zoneText(s.zone)}, target ${s.targetLabel} (RR 1:${s.rr.toFixed(1)})`, ...s.confluence],
          warnings: s.warnings,
          baseScore: s.score,
          index: s.index,
        };
        const o = simulate(st, c.slice(s.index + 1, last + 1));
        if (o.status === "open" || o.status === "tp1") sdFound.push({ st, o });
      }
      // nothing running: the trading plan (limit order at the nearest valid zone) as a pending signal
      if (!sdFound.length) {
        const dir = bm && bm.now.parts.length ? bm.now.dir : sdSt.trend[closed.length - 1] === "up" ? "bullish" : sdSt.trend[closed.length - 1] === "down" ? "bearish" : "neutral";
        const plan = sdPlan(closed, SD_DEFAULTS, dir, sdSt, levels, {}, htfZones);
        if (plan) {
          const against = dir !== "neutral" && dir !== (plan.side === "long" ? "bullish" : "bearish");
          sdFound.push({
            st: {
              strategy: "sd",
              side: plan.side,
              barTime: closed[closed.length - 1].time,
              entry: plan.entry,
              stop: plan.stop,
              tp1: plan.be,
              tp2: plan.target,
              reasons: [`Limit ${plan.side === "long" ? "buy" : "sell"} at the ${zoneText(plan.zone)}, target ${plan.targetLabel} (RR 1:${plan.rr.toFixed(1)})`],
              warnings: against ? [`Against the ${dir} bias: ${plan.zone.tf} zone with this chart turned ${plan.side === "long" ? "up" : "down"}`] : dir === "neutral" ? ["Higher timeframes are mixed"] : [],
              baseScore: 50 + (plan.zone.tf ? 8 : 0) + Math.min(10, Math.round((plan.rr - SD_DEFAULTS.minRR) * 4)) - (against ? 8 : 0),
              pending: true,
              index: closed.length - 1,
            },
            o: { status: "open", r: 0, tp1Hit: false, bars: 0, filled: false },
          });
        }
      }
      found.push(...sdFound);
      if (!found.length) return;
      // higher timeframe trend only for markets with a setup (saves requests)
      let htfTrend: SignalContext["htfTrend"];
      try {
        htfTrend = trendOf(await candlesFor(it.market, it.symbol, HTF[tf].tf));
      } catch {
        htfTrend = undefined;
      }
      const base = contextFor(it.market, it.code, ctx, now);
      for (const { st, o } of found) {
        const sc = scoreSetup(st, { ...base, htfTrend, htfName: HTF[tf].name });
        out.signals.push({
          id: st.pending ? `${it.symbol}|${tf}|sd-plan|${st.side}|${st.entry}` : `${it.symbol}|${tf}|${st.strategy}|${st.side}|${st.barTime}`,
          pending: st.pending,
          symbol: it.symbol,
          code: it.code,
          label: it.label,
          market: it.market,
          tf,
          side: st.side,
          strategy: st.strategy,
          barTime: st.barTime,
          createdAt: now,
          entry: st.entry,
          stop: st.stop,
          tp1: st.tp1,
          tp2: st.tp2,
          score: sc.score,
          reasons: sc.reasons,
          warnings: sc.warnings,
          price: c[last].close,
          outcome: o,
          checkedAt: now,
        });
      }
    },
    (it, _r, err) => {
      done++;
      out.scanned++;
      if (err) out.errors.push(`${it.label}: ${err instanceof Error ? err.message : err}`);
      opts.onProgress?.(done, items.length);
    },
    opts.signal,
  );
  out.signals.sort((a, b) => b.score - a.score);
  return out;
}

// ---------- history ----------

const KEY = "tradedesk.signals.v1";
const MAX = 500;

export function loadHistory(): TradeSignal[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}
export function saveHistory(list: TradeSignal[]) {
  localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
}

/** Add new signals to the history (keeping when each was first seen) and return which ids are new. */
export function mergeHistory(history: TradeSignal[], fresh: TradeSignal[]): { list: TradeSignal[]; added: TradeSignal[] } {
  const byId = new Map(history.map((s) => [s.id, s]));
  const added: TradeSignal[] = [];
  for (const s of fresh) {
    const old = byId.get(s.id);
    if (old) byId.set(s.id, { ...s, createdAt: old.createdAt, outcome: s.outcome ?? old.outcome });
    else {
      byId.set(s.id, s);
      added.push(s);
    }
  }
  return { list: [...byId.values()].sort((a, b) => b.barTime - a.barTime || b.createdAt - a.createdAt), added };
}

const finished = (s: TradeSignal) => s.outcome && !["open", "tp1"].includes(s.outcome.status);
// a limit that never filled is not a trade
const traded = (s: TradeSignal) => finished(s) && s.outcome?.status !== "missed";

/** Re-check signals that are still running against new candles. */
export async function refreshOutcomes(history: TradeSignal[], signal?: AbortSignal): Promise<TradeSignal[]> {
  const open = history.filter((s) => !finished(s));
  const groups = new Map<string, TradeSignal[]>();
  for (const s of open) {
    const k = `${s.market}|${s.symbol}|${s.tf}`;
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  const updated = new Map<string, TradeSignal>();
  await pool(
    [...groups.values()],
    4,
    async (list) => {
      const first = Math.min(...list.map((s) => s.barTime));
      const c = await candlesFor(list[0].market, list[0].symbol, list[0].tf, first * 1000);
      const closed = c.slice(0, -1);
      for (const s of list) updated.set(s.id, { ...s, outcome: simulate(s, closed), price: c.at(-1)?.close, checkedAt: Date.now() });
    },
    () => {},
    signal,
  );
  return history.map((s) => updated.get(s.id) ?? s);
}

export type LiveStat = { key: string; trades: number; wins: number; totalR: number };

/** Results of finished signals from the history, grouped by a key (strategy, market, grade…). */
export function liveStats(history: TradeSignal[], keyOf: (s: TradeSignal) => string): LiveStat[] {
  const by = new Map<string, LiveStat>();
  for (const s of history) {
    if (!traded(s)) continue;
    const k = keyOf(s);
    const b = by.get(k) ?? { key: k, trades: 0, wins: 0, totalR: 0 };
    b.trades++;
    if ((s.outcome?.r ?? 0) > 0) b.wins++;
    b.totalR += s.outcome?.r ?? 0;
    by.set(k, b);
  }
  return [...by.values()];
}
