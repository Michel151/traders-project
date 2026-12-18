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

// ---- Indicator registry (what the "Indicators" dialog offers) ----

export type IndicatorType = "ema" | "sma" | "wma" | "bb" | "rsi" | "macd" | "stoch" | "atr";

export type ParamDef = { key: string; label: string; default: number; min: number; max: number; step?: number };
export type OutputDef = { key: string; label: string; color: string; kind: "line" | "histogram"; dashed?: boolean };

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
  compute: (candles: Candle[], p: Record<string, number>) => Record<string, number[]>;
};

const len = (d: number): ParamDef => ({ key: "length", label: "Length", default: d, min: 1, max: 500 });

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

export function instanceTitle(inst: IndicatorInstance) {
  const def = defOf(inst.type);
  return `${def.short} ${def.params.map((p) => inst.params[p.key]).join(" ")}`;
}

export const DEFAULT_INDICATORS: IndicatorInstance[] = [
  newInstance("ema", { params: { length: 20 } }),
  newInstance("ema", { params: { length: 50 }, colors: { value: "#3b82f6" } }),
  newInstance("rsi"),
];
