// Technical indicators. Each returns one value per input candle (NaN until enough data),
// so results line up index-for-index with the candles.
import type { Candle } from "./binance";

export function sma(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

/** EMA seeded with the SMA of the first `period` values (same as TradingView). NaN inputs are skipped. */
export function ema(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  const k = 2 / (period + 1);
  let prev = NaN;
  let seedSum = 0;
  let seedCount = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (isNaN(v)) continue;
    if (seedCount < period) {
      seedSum += v;
      seedCount++;
      if (seedCount === period) out[i] = prev = seedSum / period;
      continue;
    }
    out[i] = prev = v * k + prev * (1 - k);
  }
  return out;
}

export function bollinger(values: number[], period = 20, mult = 2) {
  const mid = sma(values, period);
  const upper = new Array<number>(values.length).fill(NaN);
  const lower = new Array<number>(values.length).fill(NaN);
  for (let i = period - 1; i < values.length; i++) {
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) sq += (values[j] - mid[i]) ** 2;
    const sd = Math.sqrt(sq / period);
    upper[i] = mid[i] + mult * sd;
    lower[i] = mid[i] - mult * sd;
  }
  return { mid, upper, lower };
}

/** Wilder's RSI. */
export function rsi(values: number[], period = 14): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  if (values.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1];
    if (d > 0) gain += d;
    else loss -= d;
  }
  gain /= period;
  loss /= period;
  out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

export function macd(values: number[], fast = 12, slow = 26, signal = 9) {
  const f = ema(values, fast);
  const s = ema(values, slow);
  const line = values.map((_, i) => f[i] - s[i]);
  const sig = ema(line, signal);
  const hist = line.map((v, i) => v - sig[i]);
  return { line, signal: sig, hist };
}

export const closes = (candles: Candle[]) => candles.map((c) => c.close);

export function wma(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  const denom = (period * (period + 1)) / 2;
  for (let i = period - 1; i < values.length; i++) {
    let sum = 0;
    for (let j = 0; j < period; j++) sum += values[i - j] * (period - j);
    out[i] = sum / denom;
  }
  return out;
}

/** Wilder's ATR. */
export function atr(candles: Candle[], period = 14): number[] {
  const out = new Array<number>(candles.length).fill(NaN);
  let prev = NaN;
  let seed = 0;
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const pc = candles[i - 1].close;
    const tr = Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc));
    if (i <= period) {
      seed += tr;
      if (i === period) out[i] = prev = seed / period;
    } else out[i] = prev = (prev * (period - 1) + tr) / period;
  }
  return out;
}

/** Slow stochastic: %K smoothed, %D = SMA of %K. */
export function stochastic(candles: Candle[], kLen = 14, kSmooth = 3, dLen = 3) {
  const raw = candles.map((_, i) => {
    if (i < kLen - 1) return NaN;
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - kLen + 1; j <= i; j++) {
      hh = Math.max(hh, candles[j].high);
      ll = Math.min(ll, candles[j].low);
    }
    return hh === ll ? 50 : ((candles[i].close - ll) / (hh - ll)) * 100;
  });
  const smaSkip = (v: number[], p: number) => {
    const first = v.findIndex((x) => !isNaN(x));
    if (first < 0) return v.map(() => NaN);
    const part = sma(v.slice(first), p);
    return [...new Array<number>(first).fill(NaN), ...part];
  };
  const k = smaSkip(raw, kSmooth);
  const d = smaSkip(k, dLen);
  return { k, d };
}

// ---- Period helpers (UTC) used by VWAP and pivot points ----

/** Key that changes when a new day (1), week (2, Monday start) or month (3) begins, in UTC. */
export function periodKey(timeSec: number, period: number): number {
  if (period === 1) return Math.floor(timeSec / 86400);
  if (period === 2) return Math.floor((Math.floor(timeSec / 86400) + 3) / 7); // 1970-01-01 was a Thursday
  const d = new Date(timeSec * 1000);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
}

/** Typical candle spacing in seconds (median of the last gaps). */
export function candleStep(candles: Candle[]): number {
  const gaps: number[] = [];
  for (let i = Math.max(1, candles.length - 50); i < candles.length; i++) gaps.push(candles[i].time - candles[i - 1].time);
  if (!gaps.length) return 3600;
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)];
}

/** Anchored VWAP with standard-deviation bands. Volume 0 (e.g. forex from Yahoo) counts as 1 so it still works. */
export function vwap(candles: Candle[], anchor = 1, mult = 1) {
  const n = candles.length;
  const value = new Array<number>(n).fill(NaN);
  const upper = new Array<number>(n).fill(NaN);
  const lower = new Array<number>(n).fill(NaN);
  const noVolume = candles.every((c) => !c.volume);
  let key = NaN;
  let pv = 0;
  let vol = 0;
  let pv2 = 0;
  for (let i = 0; i < n; i++) {
    const c = candles[i];
    const k = periodKey(c.time, anchor);
    if (k !== key) {
      key = k;
      pv = vol = pv2 = 0;
    }
    const tp = (c.high + c.low + c.close) / 3;
    const v = noVolume ? 1 : c.volume;
    pv += tp * v;
    pv2 += tp * tp * v;
    vol += v;
    if (vol <= 0) continue;
    const vw = pv / vol;
    value[i] = vw;
    if (mult > 0) {
      const sd = Math.sqrt(Math.max(0, pv2 / vol - vw * vw));
      upper[i] = vw + mult * sd;
      lower[i] = vw - mult * sd;
    }
  }
  return { value, upper, lower };
}

/** Supertrend (ATR based). Returns the line split into an up-trend and a down-trend output. */
export function supertrend(candles: Candle[], period = 10, mult = 3) {
  const n = candles.length;
  const a = atr(candles, period);
  const up = new Array<number>(n).fill(NaN);
  const down = new Array<number>(n).fill(NaN);
  let finalUpper = NaN;
  let finalLower = NaN;
  let dir = 1;
  for (let i = 0; i < n; i++) {
    if (isNaN(a[i])) continue;
    const c = candles[i];
    const hl2 = (c.high + c.low) / 2;
    const basicUpper = hl2 + mult * a[i];
    const basicLower = hl2 - mult * a[i];
    const prevClose = i > 0 ? candles[i - 1].close : c.close;
    const prevUpper = finalUpper;
    const prevLower = finalLower;
    finalUpper = isNaN(prevUpper) || basicUpper < prevUpper || prevClose > prevUpper ? basicUpper : prevUpper;
    finalLower = isNaN(prevLower) || basicLower > prevLower || prevClose < prevLower ? basicLower : prevLower;
    if (isNaN(prevUpper)) dir = 1;
    else if (dir === -1 && c.close > prevUpper) dir = 1;
    else if (dir === 1 && c.close < prevLower) dir = -1;
    if (dir === 1) up[i] = finalLower;
    else down[i] = finalUpper;
  }
  return { up, down };
}

const midRange = (candles: Candle[], i: number, len: number) => {
  if (i < len - 1) return NaN;
  let hh = -Infinity;
  let ll = Infinity;
  for (let j = i - len + 1; j <= i; j++) {
    hh = Math.max(hh, candles[j].high);
    ll = Math.min(ll, candles[j].low);
  }
  return (hh + ll) / 2;
};

/**
 * Ichimoku Cloud, plotted the way TradingView does (offset = displacement - 1).
 * Leading spans are longer than the candle array: the extra values are future bars.
 */
export function ichimoku(candles: Candle[], conv = 9, base = 26, spanBLen = 52, disp = 26) {
  const n = candles.length;
  const off = Math.max(0, disp - 1);
  const tenkan = candles.map((_, i) => midRange(candles, i, conv));
  const kijun = candles.map((_, i) => midRange(candles, i, base));
  const spanA = new Array<number>(n + off).fill(NaN);
  const spanB = new Array<number>(n + off).fill(NaN);
  const lagging = new Array<number>(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    spanA[i + off] = (tenkan[i] + kijun[i]) / 2;
    spanB[i + off] = midRange(candles, i, spanBLen);
    if (i - off >= 0) lagging[i - off] = candles[i].close;
  }
  return { tenkan, kijun, lagging, spanA, spanB };
}

/**
 * Pivot points from the previous day / week / month (UTC).
 * period 0 picks automatically: daily for intraday charts, weekly for 1d, monthly for 1w.
 * kind 1 = classic, 2 = Fibonacci, 3 = Camarilla.
 */
export function pivots(candles: Candle[], period = 0, kind = 1) {
  const n = candles.length;
  const keys = ["p", "r1", "r2", "r3", "s1", "s2", "s3"] as const;
  const out = Object.fromEntries(keys.map((k) => [k, new Array<number>(n).fill(NaN)])) as Record<(typeof keys)[number], number[]>;
  if (!n) return out;
  const step = candleStep(candles);
  const per = period || (step < 86400 ? 1 : step < 7 * 86400 ? 2 : 3);
  let key = NaN;
  let cur = { h: -Infinity, l: Infinity, c: NaN };
  let lv: Record<string, number> | null = null;
  for (let i = 0; i < n; i++) {
    const c = candles[i];
    const k = periodKey(c.time, per);
    if (k !== key) {
      if (!isNaN(key)) lv = pivotLevels(cur.h, cur.l, cur.c, kind);
      key = k;
      cur = { h: -Infinity, l: Infinity, c: NaN };
    }
    cur.h = Math.max(cur.h, c.high);
    cur.l = Math.min(cur.l, c.low);
    cur.c = c.close;
    if (lv) for (const kk of keys) out[kk][i] = lv[kk];
  }
  return out;
}

export function pivotLevels(h: number, l: number, c: number, kind = 1): Record<string, number> {
  const r = h - l;
  const p = (h + l + c) / 3;
  if (kind === 2) return { p, r1: p + 0.382 * r, r2: p + 0.618 * r, r3: p + r, s1: p - 0.382 * r, s2: p - 0.618 * r, s3: p - r };
  if (kind === 3)
    return { p, r1: c + (r * 1.1) / 12, r2: c + (r * 1.1) / 6, r3: c + (r * 1.1) / 4, s1: c - (r * 1.1) / 12, s2: c - (r * 1.1) / 6, s3: c - (r * 1.1) / 4 };
  return { p, r1: 2 * p - l, r2: p + r, r3: h + 2 * (p - l), s1: 2 * p - h, s2: p - r, s3: l - 2 * (h - p) };
}

export type ProfileRow = { lo: number; hi: number; up: number; down: number; inValueArea: boolean };

/** Volume profile of the given candles: volume spread evenly over each candle's high-low range. */
export function volumeProfile(candles: Candle[], rows = 24, valueAreaPct = 70) {
  if (!candles.length) return null;
  let lo = Infinity;
  let hi = -Infinity;
  for (const c of candles) {
    lo = Math.min(lo, c.low);
    hi = Math.max(hi, c.high);
  }
  if (!(hi > lo)) return null;
  const size = (hi - lo) / rows;
  const tickBased = candles.every((c) => !c.volume);
  const out: ProfileRow[] = Array.from({ length: rows }, (_, i) => ({ lo: lo + i * size, hi: lo + (i + 1) * size, up: 0, down: 0, inValueArea: false }));
  for (const c of candles) {
    const v = tickBased ? 1 : c.volume;
    const a = Math.min(rows - 1, Math.floor((c.low - lo) / size));
    const b = Math.min(rows - 1, Math.floor((c.high - lo) / size));
    const range = c.high - c.low;
    for (let r = a; r <= b; r++) {
      const share = range > 0 ? (Math.min(out[r].hi, c.high) - Math.max(out[r].lo, c.low)) / range : 1 / (b - a + 1);
      if (share <= 0) continue;
      if (c.close >= c.open) out[r].up += v * share;
      else out[r].down += v * share;
    }
  }
  const tot = (r: ProfileRow) => r.up + r.down;
  let poc = 0;
  out.forEach((r, i) => tot(r) > tot(out[poc]) && (poc = i));
  const total = out.reduce((s, r) => s + tot(r), 0);
  let acc = tot(out[poc]);
  let a = poc;
  let b = poc;
  out[poc].inValueArea = true;
  while (acc < (total * valueAreaPct) / 100 && (a > 0 || b < rows - 1)) {
    const below = a > 0 ? tot(out[a - 1]) : -1;
    const above = b < rows - 1 ? tot(out[b + 1]) : -1;
    if (above >= below) acc += tot(out[++b]);
    else acc += tot(out[--a]);
    out[a].inValueArea = out[b].inValueArea = true;
  }
  return { rows: out, poc, max: Math.max(...out.map(tot)), tickBased };
}

// ---- Indicator registry (what the "Indicators" dialog offers) ----

export type IndicatorType =
  | "ema"
  | "sma"
  | "wma"
  | "bb"
  | "vwap"
  | "supertrend"
  | "ichimoku"
  | "pivots"
  | "vp"
  | "rsi"
  | "macd"
  | "stoch"
  | "atr"
  | "signals"
  | "sd";

export type ParamDef = {
  key: string;
  label: string;
  default: number;
  min: number;
  max: number;
  step?: number;
  /** Show a dropdown instead of a number box. */
  options?: { value: number; label: string }[];
};
export type OutputDef = {
  key: string;
  label: string;
  color: string;
  kind: "line" | "histogram";
  dashed?: boolean;
  /** Break the line where there is no value (e.g. Supertrend switching sides). */
  gaps?: boolean;
  /** Draw as steps (pivot levels). */
  step?: boolean;
  /** Thin line even on the price pane. */
  thin?: boolean;
  /** Don't stretch the price scale to fit this line (far pivot levels). */
  noScale?: boolean;
};

export type IndicatorDef = {
  type: IndicatorType;
  name: string;
  short: string;
  description: string;
  pane: "price" | "own";
  params: ParamDef[];
  outputs: OutputDef[];
  levels?: number[]; // horizontal guide lines, e.g. RSI 70/30
  range?: [number, number]; // fixed scale, e.g. RSI 0-100
  /** Shade between two outputs: green where a >= b, red otherwise (Ichimoku cloud). */
  fill?: { a: string; b: string; up: string; down: string };
  /** Draws a volume profile of the visible candles instead of time series. */
  profile?: boolean;
  /** Draws TradeDesk signal markers, results and the latest setup's levels (computed by the chart). */
  signals?: boolean;
  /** Draws the Supply & Demand strategy (zones, structure, Fibonacci, key levels, entries); needs higher-timeframe candles. */
  sd?: boolean;
  /** Legend shows only the short name, not the parameter values. */
  plainTitle?: boolean;
  compute: (candles: Candle[], p: Record<string, number>) => Record<string, number[]>;
};

const len = (d: number): ParamDef => ({ key: "length", label: "Length", default: d, min: 1, max: 500 });
const toggle = (key: string, label: string, on = true): ParamDef => ({ key, label, default: on ? 1 : 0, min: 0, max: 1, options: [{ value: 1, label: "On" }, { value: 0, label: "Off" }] });

export const INDICATOR_DEFS: IndicatorDef[] = [
  {
    type: "ema",
    name: "Moving Average Exponential",
    short: "EMA",
    description: "Trend line that reacts faster to recent prices.",
    pane: "price",
    params: [len(20)],
    outputs: [{ key: "value", label: "EMA", color: "#f59e0b", kind: "line" }],
    compute: (c, p) => ({ value: ema(closes(c), p.length) }),
  },
  {
    type: "sma",
    name: "Moving Average Simple",
    short: "SMA",
    description: "Average close over the last N candles.",
    pane: "price",
    params: [len(50)],
    outputs: [{ key: "value", label: "SMA", color: "#3b82f6", kind: "line" }],
    compute: (c, p) => ({ value: sma(closes(c), p.length) }),
  },
  {
    type: "wma",
    name: "Moving Average Weighted",
    short: "WMA",
    description: "Average that gives more weight to recent candles.",
    pane: "price",
    params: [len(20)],
    outputs: [{ key: "value", label: "WMA", color: "#14b8a6", kind: "line" }],
    compute: (c, p) => ({ value: wma(closes(c), p.length) }),
  },
  {
    type: "bb",
    name: "Bollinger Bands",
    short: "BB",
    description: "Moving average with bands two standard deviations away.",
    pane: "price",
    params: [len(20), { key: "mult", label: "StdDev", default: 2, min: 0.1, max: 10, step: 0.1 }],
    outputs: [
      { key: "upper", label: "Upper", color: "#38bdf8", kind: "line" },
      { key: "mid", label: "Basis", color: "#f97316", kind: "line", dashed: true },
      { key: "lower", label: "Lower", color: "#38bdf8", kind: "line" },
    ],
    compute: (c, p) => bollinger(closes(c), p.length, p.mult),
  },
  {
    type: "vwap",
    name: "VWAP",
    short: "VWAP",
    description: "Volume-weighted average price, reset each session (UTC day), week or month, with bands.",
    pane: "price",
    params: [
      {
        key: "anchor",
        label: "Anchor period",
        default: 1,
        min: 1,
        max: 3,
        options: [
          { value: 1, label: "Session" },
          { value: 2, label: "Week" },
          { value: 3, label: "Month" },
        ],
      },
      { key: "mult", label: "Bands multiplier (0 = off)", default: 1, min: 0, max: 10, step: 0.1 },
    ],
    outputs: [
      { key: "value", label: "VWAP", color: "#2563eb", kind: "line" },
      { key: "upper", label: "Upper", color: "#22c55e", kind: "line", thin: true },
      { key: "lower", label: "Lower", color: "#22c55e", kind: "line", thin: true },
    ],
    compute: (c, p) => vwap(c, p.anchor, p.mult),
  },
  {
    type: "supertrend",
    name: "Supertrend",
    short: "Supertrend",
    description: "ATR trailing line: green below price in an up-trend, red above it in a down-trend.",
    pane: "price",
    params: [
      { key: "length", label: "ATR length", default: 10, min: 1, max: 200 },
      { key: "mult", label: "Factor", default: 3, min: 0.1, max: 20, step: 0.1 },
    ],
    outputs: [
      { key: "up", label: "Up trend", color: "#22c55e", kind: "line", gaps: true },
      { key: "down", label: "Down trend", color: "#ef4444", kind: "line", gaps: true },
    ],
    compute: (c, p) => supertrend(c, p.length, p.mult),
  },
  {
    type: "ichimoku",
    name: "Ichimoku Cloud",
    short: "Ichimoku",
    description: "Conversion and base lines, lagging span and the cloud projected 26 bars ahead.",
    pane: "price",
    params: [
      { key: "conv", label: "Conversion line length", default: 9, min: 1, max: 200 },
      { key: "base", label: "Base line length", default: 26, min: 1, max: 200 },
      { key: "spanB", label: "Leading span B length", default: 52, min: 1, max: 400 },
      { key: "disp", label: "Displacement", default: 26, min: 1, max: 200 },
    ],
    outputs: [
      { key: "tenkan", label: "Conversion", color: "#2962ff", kind: "line", thin: true },
      { key: "kijun", label: "Base", color: "#b71c1c", kind: "line", thin: true },
      { key: "lagging", label: "Lagging", color: "#43a047", kind: "line", thin: true },
      { key: "spanA", label: "Span A", color: "#a5d6a7", kind: "line", thin: true },
      { key: "spanB", label: "Span B", color: "#ef9a9a", kind: "line", thin: true },
    ],
    fill: { a: "spanA", b: "spanB", up: "rgba(67,160,71,0.18)", down: "rgba(244,67,54,0.18)" },
    compute: (c, p) => ichimoku(c, p.conv, p.base, p.spanB, p.disp),
  },
  {
    type: "pivots",
    name: "Pivot Points Standard",
    short: "Pivots",
    description: "Support and resistance from the previous day, week or month (UTC).",
    pane: "price",
    params: [
      {
        key: "period",
        label: "Pivots timeframe",
        default: 0,
        min: 0,
        max: 3,
        options: [
          { value: 0, label: "Auto" },
          { value: 1, label: "Daily" },
          { value: 2, label: "Weekly" },
          { value: 3, label: "Monthly" },
        ],
      },
      {
        key: "kind",
        label: "Type",
        default: 1,
        min: 1,
        max: 3,
        options: [
          { value: 1, label: "Classic" },
          { value: 2, label: "Fibonacci" },
          { value: 3, label: "Camarilla" },
        ],
      },
    ],
    outputs: [
      { key: "r3", label: "R3", noScale: true, color: "#ef4444", kind: "line", step: true, thin: true },
      { key: "r2", label: "R2", noScale: true, color: "#f87171", kind: "line", step: true, thin: true },
      { key: "r1", label: "R1", color: "#fca5a5", kind: "line", step: true, thin: true },
      { key: "p", label: "P", color: "#f59e0b", kind: "line", step: true, thin: true },
      { key: "s1", label: "S1", color: "#86efac", kind: "line", step: true, thin: true },
      { key: "s2", label: "S2", noScale: true, color: "#4ade80", kind: "line", step: true, thin: true },
      { key: "s3", label: "S3", noScale: true, color: "#22c55e", kind: "line", step: true, thin: true },
    ],
    compute: (c, p) => pivots(c, p.period, p.kind),
  },
  {
    type: "vp",
    name: "Volume Profile Visible Range",
    short: "VPVR",
    description: "Volume traded at each price for the candles on screen, with point of control and value area.",
    pane: "price",
    params: [
      { key: "rows", label: "Rows", default: 24, min: 5, max: 200 },
      { key: "va", label: "Value area %", default: 70, min: 10, max: 100 },
      { key: "width", label: "Width % of chart", default: 30, min: 5, max: 80 },
    ],
    outputs: [],
    profile: true,
    compute: () => ({}),
  },
  {
    type: "rsi",
    name: "Relative Strength Index",
    short: "RSI",
    description: "Momentum from 0 to 100; above 70 overbought, below 30 oversold.",
    pane: "own",
    params: [len(14)],
    outputs: [{ key: "value", label: "RSI", color: "#c084fc", kind: "line" }],
    levels: [70, 50, 30],
    range: [0, 100],
    compute: (c, p) => ({ value: rsi(closes(c), p.length) }),
  },
  {
    type: "macd",
    name: "MACD",
    short: "MACD",
    description: "Trend and momentum from two EMAs and a signal line.",
    pane: "own",
    params: [
      { key: "fast", label: "Fast length", default: 12, min: 1, max: 200 },
      { key: "slow", label: "Slow length", default: 26, min: 1, max: 400 },
      { key: "signal", label: "Signal", default: 9, min: 1, max: 100 },
    ],
    outputs: [
      { key: "hist", label: "Histogram", color: "#10b981", kind: "histogram" },
      { key: "line", label: "MACD", color: "#3b82f6", kind: "line" },
      { key: "signal", label: "Signal", color: "#f59e0b", kind: "line" },
    ],
    levels: [0],
    compute: (c, p) => macd(closes(c), p.fast, p.slow, p.signal),
  },
  {
    type: "stoch",
    name: "Stochastic",
    short: "Stoch",
    description: "Where the close sits in the recent high-low range.",
    pane: "own",
    params: [
      { key: "k", label: "%K length", default: 14, min: 1, max: 200 },
      { key: "smooth", label: "%K smoothing", default: 3, min: 1, max: 50 },
      { key: "d", label: "%D smoothing", default: 3, min: 1, max: 50 },
    ],
    outputs: [
      { key: "k", label: "%K", color: "#3b82f6", kind: "line" },
      { key: "d", label: "%D", color: "#f97316", kind: "line" },
    ],
    levels: [80, 20],
    range: [0, 100],
    compute: (c, p) => stochastic(c, p.k, p.smooth, p.d),
  },
  {
    type: "atr",
    name: "Average True Range",
    short: "ATR",
    description: "Volatility: average candle range, useful for stop-loss sizing.",
    pane: "own",
    params: [len(14)],
    outputs: [{ key: "value", label: "ATR", color: "#ef4444", kind: "line" }],
    compute: (c, p) => ({ value: atr(c, p.length) }),
  },
  {
    type: "signals",
    name: "TradeDesk Signals",
    short: "Signals",
    description: "Buy and sell arrows from the Signals page rules (trend pullback, breakout, RSI reversal, EMA cross), each past setup's result in R, and the stop and targets of the latest setup.",
    pane: "price",
    plainTitle: true,
    signals: true,
    params: [
      toggle("pullback", "Trend pullback"),
      toggle("breakout", "Breakout"),
      toggle("reversal", "RSI reversal"),
      toggle("cross", "EMA cross"),
      toggle("levels", "Stop and targets of the latest setup"),
      toggle("results", "Result of each past setup"),
    ],
    outputs: [],
    compute: () => ({}),
  },
  {
    type: "sd",
    name: "Supply & Demand (my strategy)",
    short: "S&D",
    description:
      "Order-flow strategy: market structure (HH/HL, BOS, CHoCH) with Monthly/Weekly/Daily/4H bias, supply and demand zones (order blocks), Fibonacci discount/premium, previous month/week/day levels, an auto trendline, and entries with RR at least 1:2, stop under the zone and break-even.",
    pane: "price",
    plainTitle: true,
    sd: true,
    params: [
      {
        key: "view",
        label: "View",
        default: 0,
        min: 0,
        max: 1,
        options: [
          { value: 0, label: "Clean" },
          { value: 1, label: "Detailed" },
        ],
      },
      {
        key: "bias",
        label: "Bias from structure on",
        default: 1,
        min: 0,
        max: 2,
        options: [
          { value: 1, label: "M / W / D / 4H" },
          { value: 0, label: "This chart" },
          { value: 2, label: "Off" },
        ],
      },
      {
        key: "entry",
        label: "Entry in the zone",
        default: 0,
        min: 0,
        max: 1,
        options: [
          { value: 0, label: "Rejection candle" },
          { value: 1, label: "Limit at zone" },
        ],
      },
      {
        key: "swing",
        label: "Swing length (bars each side)",
        default: 5,
        min: 2,
        max: 20,
      },
      {
        key: "minRR",
        label: "Minimum RR (1:x)",
        default: 2,
        min: 1,
        max: 10,
        step: 0.5,
      },
      {
        key: "beR",
        label: "Move stop to BE at (R)",
        default: 1,
        min: 0.5,
        max: 5,
        step: 0.5,
      },
      toggle("discount", "Only buy in discount / sell in premium (Fib 50%)"),
      toggle("fresh", "Only fresh zones (first touch)"),
      {
        key: "zones",
        label: "Zones per side (detailed view)",
        default: 3,
        min: 0,
        max: 10,
      },
      toggle("major", "Swing structure, big picture (HH/HL, BOS, CHoCH)"),
      { key: "majorLen", label: "Swing structure length (bars each side)", default: 20, min: 6, max: 100 },
      toggle("structure", "Internal structure (detailed view)"),
      toggle("fib", "Fibonacci of the current leg"),
      toggle("keys", "Previous month / week / day high, low, close"),
      toggle("trendline", "Auto trendline (detailed view)"),
      toggle("plan", "Trading plan (entry, SL, TP, BE) with prices"),
      toggle("signals", "Entry arrows"),
      toggle("results", "Result of each past entry"),
    ],
    outputs: [],
    compute: () => ({}),
  },
];

export const defOf = (type: IndicatorType) => INDICATOR_DEFS.find((d) => d.type === type)!;

/** One indicator on the chart. Several instances of the same type are allowed (e.g. EMA 20 and EMA 200). */
export type IndicatorInstance = {
  id: string;
  type: IndicatorType;
  params: Record<string, number>;
  colors: Record<string, string>;
  visible: boolean;
};

export function newInstance(type: IndicatorType, overrides: Partial<IndicatorInstance> = {}): IndicatorInstance {
  const def = defOf(type);
  return {
    id: Math.random().toString(36).slice(2, 10),
    type,
    params: Object.fromEntries(def.params.map((p) => [p.key, p.default])),
    colors: Object.fromEntries(def.outputs.map((o) => [o.key, o.color])),
    visible: true,
    ...overrides,
  };
}

/** Instance params with defaults filled in (older saved charts may miss newer params). */
export function paramsOf(inst: IndicatorInstance): Record<string, number> {
  const def = defOf(inst.type);
  return Object.fromEntries(def.params.map((p) => [p.key, Number.isFinite(inst.params?.[p.key]) ? inst.params[p.key] : p.default]));
}

export function instanceTitle(inst: IndicatorInstance) {
  const def = defOf(inst.type);
  if (def.plainTitle) return def.short;
  const vals = def.params.map((p) => {
    const v = inst.params[p.key] ?? p.default;
    return p.options?.find((o) => o.value === v)?.label ?? v;
  });
  return `${def.short} ${vals.join(" ")}`;
}

// ---- Indicator templates (saved sets, like TradingView's "Indicator templates") ----

export type IndicatorTemplate = { id: string; name: string; indicators: Omit<IndicatorInstance, "id">[]; builtIn?: boolean };

const tpl = (name: string, list: Omit<IndicatorInstance, "id">[]): IndicatorTemplate => ({
  id: `builtin-${name.toLowerCase().replace(/\W+/g, "-")}`,
  name,
  indicators: list,
  builtIn: true,
});
const base = (type: IndicatorType, params: Record<string, number> = {}, colors: Record<string, string> = {}) => {
  const { id: _id, ...rest } = newInstance(type);
  void _id;
  return { ...rest, params: { ...rest.params, ...params }, colors: { ...rest.colors, ...colors } };
};

export const BUILTIN_TEMPLATES: IndicatorTemplate[] = [
  tpl("Trend: EMA 20/50/200", [base("ema", { length: 20 }), base("ema", { length: 50 }, { value: "#3b82f6" }), base("ema", { length: 200 }, { value: "#e5e7eb" })]),
  tpl("Momentum: RSI + MACD", [base("rsi"), base("macd")]),
  tpl("Intraday: VWAP + Pivots + Volume profile", [base("vwap"), base("pivots"), base("vp")]),
  tpl("Ichimoku", [base("ichimoku")]),
  tpl("Supertrend + EMA 200", [base("supertrend"), base("ema", { length: 200 }, { value: "#e5e7eb" })]),
];

const TEMPLATES_KEY = "tradedesk.indicator-templates.v1";

export function loadTemplates(): IndicatorTemplate[] {
  try {
    const raw = JSON.parse(localStorage.getItem(TEMPLATES_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((t) => t && typeof t.name === "string" && Array.isArray(t.indicators)) : [];
  } catch {
    return [];
  }
}

export function saveTemplates(list: IndicatorTemplate[]) {
  localStorage.setItem(TEMPLATES_KEY, JSON.stringify(list.filter((t) => !t.builtIn)));
}

/** Turn a template into fresh chart instances (new ids, unknown types dropped, missing params filled). */
export function applyTemplate(t: IndicatorTemplate): IndicatorInstance[] {
  return t.indicators
    .filter((i) => INDICATOR_DEFS.some((d) => d.type === i.type))
    .map((i) => {
      const fresh = newInstance(i.type);
      return { ...fresh, visible: i.visible ?? true, params: { ...fresh.params, ...i.params }, colors: { ...fresh.colors, ...i.colors } };
    });
}

export const DEFAULT_INDICATORS: IndicatorInstance[] = [
  newInstance("ema", { params: { length: 20 } }),
  newInstance("ema", { params: { length: 50 }, colors: { value: "#3b82f6" } }),
  newInstance("rsi"),
];
