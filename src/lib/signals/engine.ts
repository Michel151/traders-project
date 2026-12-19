// Signal engine: finds trade setups on closed candles, scores them with context, and grades results.
// Pure functions only (no fetching), so the same code runs live, in the backtest and in unit tests.
import type { Candle } from "@/lib/binance";
import { atr, ema, rsi } from "@/lib/indicators";
import { followSd, sdSetups, SD_DEFAULTS } from "@/lib/sd";

export type SigTf = "15m" | "30m" | "1h" | "4h" | "1d";
export type Side = "long" | "short";
export type Strategy = "pullback" | "breakout" | "reversal" | "cross" | "sd";

export const STRATEGIES: { id: Strategy; label: string; help: string }[] = [
  { id: "pullback", label: "Trend pullback", help: "In a clear trend (EMA 20 above EMA 50 for longs), price dips to the EMA 20 and closes back in the trend direction. Buying the dip in an uptrend." },
  { id: "breakout", label: "Breakout", help: "Close above the highest high of the last 20 bars (below the lowest low for shorts) on a big bar or heavy volume." },
  { id: "reversal", label: "RSI reversal", help: "RSI(14) climbs back above 30 after being oversold (or falls back below 70) with a candle in the new direction. Counter-trend, so smaller targets." },
  { id: "cross", label: "EMA cross", help: "EMA 20 crosses EMA 50 and price closes on the same side. Early sign of a new trend." },
  {
    id: "sd",
    label: "Supply & demand",
    help: "Your strategy: Monthly/Weekly/Daily/4H market structure sets the direction; entry when price comes back to a fresh demand zone (order block) in the discount half of the leg (supply in premium for shorts) and rejects it. Stop under the zone or previous support, target the next opposite level with RR at least 1:2, stop to break-even at 1R.",
  },
];
export const STRATEGY_LABEL = Object.fromEntries(STRATEGIES.map((s) => [s.id, s.label])) as Record<Strategy, string>;

/** Targets in R (multiples of the risk) per strategy: half the position at tp1, the rest at tp2. */
const TARGETS: Record<Strategy, [number, number]> = { pullback: [1.5, 3], breakout: [1.5, 3], reversal: [1.5, 2.5], cross: [1.5, 3], sd: [1, 2] };

export type Setup = {
  strategy: Strategy;
  side: Side;
  barTime: number; // the closed bar that triggered it (unix s)
  entry: number;
  stop: number;
  tp1: number;
  tp2: number;
  reasons: string[];
  volumeConfirmed?: boolean;
  /** starting score when the strategy scores itself (S&D confluence) */
  baseScore?: number;
  /** warnings found by the strategy itself */
  warnings?: string[];
  /** a limit order waiting to be filled (S&D trading plan) */
  pending?: boolean;
};

export type Series = { close: number[]; e20: number[]; e50: number[]; rsi: number[]; atr: number[]; avgVol: number[] };

export function series(c: Candle[]): Series {
  const close = c.map((x) => x.close);
  const avgVol: number[] = [];
  let sum = 0;
  c.forEach((x, i) => {
    // average volume of the 20 bars before bar i
    if (i > 0) sum += c[i - 1].volume;
    if (i > 20) sum -= c[i - 21].volume;
    avgVol.push(i >= 20 ? sum / 20 : NaN);
  });
  return { close, e20: ema(close, 20), e50: ema(close, 50), rsi: rsi(close, 14), atr: atr(c, 14), avgVol };
}

const fin = Number.isFinite;

function build(strategy: Strategy, side: Side, bar: Candle, stopRaw: number, a: number, reasons: string[], volumeConfirmed?: boolean): Setup | null {
  const entry = bar.close;
  // keep the stop between 0.8 and 3 ATR away: tighter gets wicked out, wider makes targets unrealistic
  let risk = side === "long" ? entry - stopRaw : stopRaw - entry;
  risk = Math.min(Math.max(risk, 0.8 * a), 3 * a);
  if (!(risk > 0)) return null;
  const [r1, r2] = TARGETS[strategy];
  const dir = side === "long" ? 1 : -1;
  return { strategy, side, barTime: bar.time, entry, stop: entry - dir * risk, tp1: entry + dir * risk * r1, tp2: entry + dir * risk * r2, reasons, volumeConfirmed };
}

/** All setups that trigger on bar i (which must be a closed bar). */
export function detectAt(c: Candle[], s: Series, i: number, withVolume: boolean): Setup[] {
  if (i < 55 || i >= c.length) return [];
  const bar = c[i];
  const a = s.atr[i];
  const r = s.rsi[i];
  const e20 = s.e20[i], e50 = s.e50[i];
  if (![a, r, e20, e50].every(fin) || a <= 0) return [];
  const out: Setup[] = [];
  const range = bar.high - bar.low;
  const relVol = withVolume && s.avgVol[i] > 0 ? bar.volume / s.avgVol[i] : undefined;
  const lows = (n: number) => Math.min(...c.slice(i - n + 1, i + 1).map((x) => x.low));
  const highs = (n: number) => Math.max(...c.slice(i - n + 1, i + 1).map((x) => x.high));
  const rising = e20 > s.e20[i - 3] && e50 > s.e50[i - 3];
  const falling = e20 < s.e20[i - 3] && e50 < s.e50[i - 3];

  // 1) trend pullback to EMA 20
  if (e20 > e50 && rising && bar.low <= e20 + 0.1 * a && bar.close > e20 && bar.close > bar.open && r >= 40 && r <= 65)
    out.push(build("pullback", "long", bar, Math.min(lows(3), e50) - 0.2 * a, a, ["Uptrend: EMA 20 above a rising EMA 50", "Price dipped to the EMA 20 and closed back above it", `RSI ${r.toFixed(0)}: room to run`])!);
  if (e20 < e50 && falling && bar.high >= e20 - 0.1 * a && bar.close < e20 && bar.close < bar.open && r <= 60 && r >= 35)
    out.push(build("pullback", "short", bar, Math.max(highs(3), e50) + 0.2 * a, a, ["Downtrend: EMA 20 below a falling EMA 50", "Price rallied to the EMA 20 and closed back below it", `RSI ${r.toFixed(0)}: room to fall`])!);

  // 2) 20-bar breakout / breakdown with a strong bar or volume
  const prior = c.slice(i - 20, i);
  const hi = Math.max(...prior.map((x) => x.high));
  const lo = Math.min(...prior.map((x) => x.low));
  const strongBar = range >= 1.2 * a;
  const volOk = relVol !== undefined && relVol >= 1.5;
  if (bar.close > hi && (strongBar || volOk) && r < 80)
    out.push(
      build("breakout", "long", bar, Math.max(hi - 0.5 * a, bar.close - 1.5 * a), a, [
        "Closed above the 20-bar high",
        volOk ? `Volume ${relVol!.toFixed(1)}x the average` : "Big bar: range above 1.2x ATR",
      ], volOk)!,
    );
  if (bar.close < lo && (strongBar || volOk) && r > 20)
    out.push(
      build("breakout", "short", bar, Math.min(lo + 0.5 * a, bar.close + 1.5 * a), a, [
        "Closed below the 20-bar low",
        volOk ? `Volume ${relVol!.toFixed(1)}x the average` : "Big bar: range above 1.2x ATR",
      ], volOk)!,
    );

  // 3) RSI reversal out of oversold / overbought
  const rp = s.rsi[i - 1];
  if (fin(rp) && rp < 30 && r >= 30 && bar.close > bar.open)
    out.push(build("reversal", "long", bar, lows(5) - 0.3 * a, a, ["RSI climbed back above 30 after being oversold", "Bullish candle confirms buyers stepping in"])!);
  if (fin(rp) && rp > 70 && r <= 70 && bar.close < bar.open)
    out.push(build("reversal", "short", bar, highs(5) + 0.3 * a, a, ["RSI fell back below 70 after being overbought", "Bearish candle confirms sellers stepping in"])!);

  // 4) EMA 20/50 cross on this bar
  const was = s.e20[i - 1] - s.e50[i - 1];
  const now = e20 - e50;
  if (was <= 0 && now > 0 && bar.close > e20) out.push(build("cross", "long", bar, bar.close - 1.5 * a, a, ["EMA 20 crossed above EMA 50", "Close above both averages"])!);
  if (was >= 0 && now < 0 && bar.close < e20) out.push(build("cross", "short", bar, bar.close + 1.5 * a, a, ["EMA 20 crossed below EMA 50", "Close below both averages"])!);

  return out.filter(Boolean);
}

/**
 * Setups on every closed bar from `from` to `to` (exclusive). The same strategy and side cannot fire again
 * within `cooldown` bars, so a strong move gives one breakout arrow instead of one per bar.
 */
export function detectAll(c: Candle[], withVolume: boolean, to = c.length - 1, from = 55, cooldown = 6): (Setup & { index: number })[] {
  const s = series(c);
  const last = new Map<string, number>();
  const out: (Setup & { index: number })[] = [];
  for (let i = Math.max(55, from - cooldown); i < to; i++) {
    for (const st of detectAt(c, s, i, withVolume)) {
      const key = `${st.strategy}|${st.side}`;
      const prev = last.get(key);
      if (prev !== undefined && i - prev < cooldown) continue;
      last.set(key, i);
      if (i >= from) out.push({ ...st, index: i });
    }
  }
  return out;
}

// ---------- context and score ----------

export type Lean = "long" | "short" | "neutral";
export type SignalContext = {
  htfTrend?: "up" | "down" | "mixed"; // trend on the next higher timeframe
  htfName?: string;
  smart?: { lean: Lean; text: string }; // crypto top traders or forex COT pair bias
  dollar?: { lean: Lean; text: string }; // what the USD direction means for this market
  events?: { title: string; currency: string; time: number; impact: string }[]; // high impact events in the next 24h
  fundingPct?: number;
};

export function trendOf(c: Candle[]): "up" | "down" | "mixed" {
  if (c.length < 55) return "mixed";
  const s = series(c);
  const i = c.length - 2; // last closed bar
  const p = c[i].close;
  if (p > s.e20[i] && s.e20[i] > s.e50[i]) return "up";
  if (p < s.e20[i] && s.e20[i] < s.e50[i]) return "down";
  return "mixed";
}

/** 0-100 score from the setup plus context, with the reasons and warnings that moved it. */
export function scoreSetup(st: Setup, ctx: SignalContext): { score: number; reasons: string[]; warnings: string[] } {
  const reasons = [...st.reasons];
  const warnings: string[] = [...(st.warnings ?? [])];
  let score = st.baseScore ?? { pullback: 55, breakout: 50, reversal: 42, cross: 48, sd: 55 }[st.strategy];
  if (st.volumeConfirmed) score += 5;
  const want = st.side === "long" ? "up" : "down";
  // S&D already follows its own Monthly/Weekly/Daily/4H bias
  if (ctx.htfTrend && st.strategy !== "sd") {
    if (ctx.htfTrend === want) {
      score += 15;
      reasons.push(`${ctx.htfName ?? "Higher timeframe"} trend agrees (${ctx.htfTrend})`);
    } else if (ctx.htfTrend !== "mixed") {
      score -= st.strategy === "reversal" ? 5 : 15;
      warnings.push(`${ctx.htfName ?? "Higher timeframe"} trend is ${ctx.htfTrend}: against this trade`);
    }
  }
  const lean = (l: { lean: Lean; text: string } | undefined, pts: number, what: string) => {
    if (!l || l.lean === "neutral") return;
    if (l.lean === st.side) {
      score += pts;
      reasons.push(`${what}: ${l.text}`);
    } else {
      score -= pts;
      warnings.push(`${what}: ${l.text}`);
    }
  };
  lean(ctx.smart, 10, "Smart money");
  lean(ctx.dollar, 5, "Dollar");
  if (ctx.fundingPct !== undefined && Math.abs(ctx.fundingPct) >= 0.05) {
    const crowdedLong = ctx.fundingPct > 0;
    if ((crowdedLong && st.side === "long") || (!crowdedLong && st.side === "short")) {
      score -= 5;
      warnings.push(`Funding ${ctx.fundingPct.toFixed(3)}%: this side is crowded`);
    }
  }
  for (const e of ctx.events ?? []) {
    score -= 8;
    warnings.push(`High-impact ${e.currency} news soon: ${e.title}`);
  }
  return { score: Math.max(0, Math.min(100, Math.round(score))), reasons, warnings };
}

export const grade = (score: number) => (score >= 75 ? "A" : score >= 60 ? "B" : "C");

// ---------- results ----------

export type Outcome = {
  /** missed: a planned limit order that never filled before price reached the target */
  status: "open" | "stopped" | "tp1" | "tp2" | "breakeven" | "expired" | "missed";
  r: number;
  tp1Hit: boolean;
  resolvedAt?: number;
  bars: number;
  /** for a planned limit order: whether it has filled */
  filled?: boolean;
};

/**
 * Follow a setup through the bars after it. Rules: half closed at tp1 and the stop moves to entry,
 * the rest at tp2. If one bar touches both the stop and a target we assume the stop came first.
 * Expires after `maxBars` bars, closed at the last close.
 */
export function simulate(st: Pick<Setup, "side" | "entry" | "stop" | "tp1" | "tp2" | "barTime" | "strategy" | "pending">, after: Candle[], maxBars = 48): Outcome {
  const long = st.side === "long";
  const risk = Math.abs(st.entry - st.stop);
  if (st.strategy === "sd") {
    // S&D: tp1 is the break-even trigger, the whole position exits at tp2
    const o = followSd({ side: st.side, entry: st.entry, stop: st.stop, be: st.tp1, target: st.tp2, barTime: st.barTime, pending: st.pending }, after, Math.max(maxBars, 120));
    const bars = after.filter((b) => b.time > st.barTime && (o.resolvedTime === undefined || b.time <= o.resolvedTime)).length;
    const status = o.status === "target" ? "tp2" : o.status === "be-armed" ? "tp1" : o.status;
    return { status, r: o.r, tp1Hit: o.status === "be-armed" || o.status === "target" || o.status === "breakeven", resolvedAt: o.resolvedTime, bars, ...(st.pending ? { filled: o.filled } : {}) };
  }
  const [r1, r2] = TARGETS[st.strategy];
  let tp1Hit = false;
  let stop = st.stop;
  let bars = 0;
  for (const b of after) {
    if (b.time <= st.barTime) continue;
    bars++;
    const hitStop = long ? b.low <= stop : b.high >= stop;
    if (hitStop) {
      return tp1Hit ? { status: "breakeven", r: 0.5 * r1, tp1Hit, resolvedAt: b.time, bars } : { status: "stopped", r: -1, tp1Hit, resolvedAt: b.time, bars };
    }
    if (!tp1Hit && (long ? b.high >= st.tp1 : b.low <= st.tp1)) {
      tp1Hit = true;
      stop = st.entry;
    }
    if (tp1Hit && (long ? b.high >= st.tp2 : b.low <= st.tp2)) return { status: "tp2", r: 0.5 * r1 + 0.5 * r2, tp1Hit, resolvedAt: b.time, bars };
    if (bars >= maxBars) {
      const move = ((long ? 1 : -1) * (b.close - st.entry)) / risk;
      return { status: "expired", r: tp1Hit ? 0.5 * r1 + 0.5 * Math.max(0, move) : move, tp1Hit, resolvedAt: b.time, bars };
    }
  }
  return { status: tp1Hit ? "tp1" : "open", r: tp1Hit ? 0.5 * r1 : 0, tp1Hit, bars };
}

export type BtStat = { strategy: Strategy; trades: number; wins: number; totalR: number };

/** Technical-only backtest over the candles we already have: every past setup, followed to its result. */
export function backtest(c: Candle[], withVolume: boolean, maxBars = 48): BtStat[] {
  const by = new Map<Strategy, BtStat>();
  {
    for (const st of detectAll(c, withVolume, c.length - 1)) {
      const o = simulate(st, c.slice(st.index + 1), maxBars);
      if (o.status === "open" || o.status === "tp1") continue; // not finished yet
      const b = by.get(st.strategy) ?? { strategy: st.strategy, trades: 0, wins: 0, totalR: 0 };
      b.trades++;
      if (o.r > 0) b.wins++;
      b.totalR += o.r;
      by.set(st.strategy, b);
    }
    // S&D with this chart's own structure as the bias (the live scan uses Monthly/Weekly/Daily/4H)
    const b: BtStat = { strategy: "sd", trades: 0, wins: 0, totalR: 0 };
    for (const s of sdSetups(c, SD_DEFAULTS, { to: c.length - 1 })) {
      const o = followSd(s, c.slice(s.index + 1), Math.max(maxBars, 120));
      if (o.status === "open" || o.status === "be-armed") continue;
      b.trades++;
      if (o.r > 0) b.wins++;
      b.totalR += o.r;
    }
    if (b.trades) by.set("sd", b);
  }
  return [...by.values()];
}

export function mergeStats(all: BtStat[][]): BtStat[] {
  const by = new Map<Strategy, BtStat>();
  for (const list of all)
    for (const b of list) {
      const m = by.get(b.strategy) ?? { strategy: b.strategy, trades: 0, wins: 0, totalR: 0 };
      m.trades += b.trades;
      m.wins += b.wins;
      m.totalR += b.totalR;
      by.set(b.strategy, m);
    }
  return STRATEGIES.map((s) => by.get(s.id) ?? { strategy: s.id, trades: 0, wins: 0, totalR: 0 });
}

export const HTF: Record<SigTf, { tf: "1h" | "4h" | "1d" | "1w"; name: string }> = {
  "15m": { tf: "1h", name: "1h" },
  "30m": { tf: "4h", name: "4h" },
  "1h": { tf: "4h", name: "4h" },
  "4h": { tf: "1d", name: "Daily" },
  "1d": { tf: "1w", name: "Weekly" },
};
export const TF_SECONDS: Record<SigTf, number> = { "15m": 900, "30m": 1800, "1h": 3600, "4h": 14400, "1d": 86400 };
