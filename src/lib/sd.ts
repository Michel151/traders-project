// Supply & Demand (order flow) strategy: market structure, order blocks, Fibonacci, key levels, multi-timeframe
// bias and entries by Michel's rules. Pure functions, so the chart indicator, the Signals scan and tests share them.
//
// Rules implemented:
// 1. Bias and direction from market structure on several timeframes (Monthly, Weekly, Daily, 4H) plus the last
//    monthly / weekly / daily candle close, and an automatic trendline.
// 2. Entry only at a supply / demand zone (order block), in the discount area (below the 50% Fibonacci of the
//    current leg) for longs, premium for shorts. Extra points when the zone lines up with the 61.8-78.6% Fib
//    (OTE) or a key level.
// Rules: RR at least 1:2 to the next resistance / support (so no buying into resistance or selling into support),
// stop below the zone or the previous support / resistance, stop moved to break-even at a set R.
import type { Candle } from "./binance";
import { atr } from "./indicators";

export type Trend = "up" | "down" | "range";
export type Swing = {
  index: number;
  time: number;
  price: number;
  kind: "high" | "low";
  label?: "HH" | "HL" | "LH" | "LL";
};
export type StructEvent = {
  kind: "BOS" | "CHoCH";
  dir: "up" | "down";
  level: number;
  fromTime: number;
  time: number;
  index: number;
};
export type Zone = {
  kind: "demand" | "supply";
  top: number;
  bottom: number;
  time: number; // order-block candle
  index: number;
  createdIndex: number; // bar that broke structure and confirmed the zone
  origin: "BOS" | "CHoCH";
  brokenIndex?: number; // closed through: no longer valid
  firstTouchIndex?: number;
  /** set for a zone found on a higher timeframe (4H, Daily) and projected on this chart */
  tf?: string;
};
export type Leg = {
  from: number;
  to: number;
  fromTime: number;
  toTime: number;
  dir: "up" | "down";
};
export type KeyLevel = {
  label: string;
  price: number;
  kind: "high" | "low" | "close";
  time: number;
};
export type Trendline = {
  a: { time: number; price: number };
  b: { time: number; price: number };
  dir: "up" | "down";
  brokenTime?: number;
};

export type Structure = {
  swings: Swing[];
  events: StructEvent[];
  trend: Trend[]; // per bar
  leg: (Leg | null)[]; // current impulse leg per bar (for the Fibonacci)
  zones: Zone[];
  atr: number[];
};

const fin = Number.isFinite;

/** Swing highs / lows: bar higher (lower) than `len` bars on both sides. Known only `len` bars later. */
export function swings(c: Candle[], len: number): Swing[] {
  const out: Swing[] = [];
  for (let i = len; i < c.length - len; i++) {
    let hi = true,
      lo = true;
    for (let k = 1; k <= len; k++) {
      if (c[i - k].high > c[i].high || c[i + k].high >= c[i].high) hi = false;
      if (c[i - k].low < c[i].low || c[i + k].low <= c[i].low) lo = false;
      if (!hi && !lo) break;
    }
    if (hi) out.push({ index: i, time: c[i].time, price: c[i].high, kind: "high" });
    if (lo) out.push({ index: i, time: c[i].time, price: c[i].low, kind: "low" });
  }
  let lastH: Swing | undefined, lastL: Swing | undefined;
  for (const s of out) {
    if (s.kind === "high") {
      s.label = lastH ? (s.price > lastH.price ? "HH" : "LH") : undefined;
      lastH = s;
    } else {
      s.label = lastL ? (s.price > lastL.price ? "HL" : "LL") : undefined;
      lastL = s;
    }
  }
  return out;
}

/**
 * Walk the candles once: break of structure (BOS, with the trend) and change of character (CHoCH, against it),
 * the trend after each bar, the current impulse leg, and the order block behind every break.
 */
export function structure(c: Candle[], len = 5): Structure {
  const n = c.length;
  const a = atr(c, 14);
  const sw = swings(c, len);
  const trend: Trend[] = new Array(n).fill("range");
  const leg: (Leg | null)[] = new Array(n).fill(null);
  const events: StructEvent[] = [];
  const zones: Zone[] = [];
  let cur: Trend = "range";
  let hi: Swing | undefined; // last confirmed swing high not yet broken
  let lo: Swing | undefined;
  let lastLow: Swing | undefined; // last confirmed swing low (for the leg start)
  let lastHigh: Swing | undefined;
  let curLeg: Leg | null = null;
  // bar of the last break: a change of character takes its zone from the true extreme of the old trend
  let lastBreak: number | undefined;
  let si = 0;
  for (let i = 0; i < n; i++) {
    // swings become known `len` bars after they print
    while (si < sw.length && sw[si].index + len <= i) {
      const s = sw[si++];
      if (s.kind === "high") {
        hi = s;
        lastHigh = s;
      } else {
        lo = s;
        lastLow = s;
      }
    }
    const bar = c[i];
    if (hi && bar.close > hi.price) {
      events.push({
        kind: cur === "down" ? "CHoCH" : "BOS",
        dir: "up",
        level: hi.price,
        fromTime: hi.time,
        time: bar.time,
        index: i,
      });
      zones.push(...orderBlock(c, a, cur === "down" && lastBreak !== undefined ? Math.min(hi.index, lastBreak) : hi.index, i, "demand", cur === "down" ? "CHoCH" : "BOS"));
      cur = "up";
      // leg starts at the lowest low between the broken high and now
      let m = hi.index;
      for (let k = hi.index; k <= i; k++) if (c[k].low < c[m].low) m = k;
      const start = lastLow && lastLow.index < m && lastLow.price <= c[m].low ? lastLow : { price: c[m].low, time: c[m].time };
      curLeg = {
        from: start.price,
        to: bar.high,
        fromTime: start.time,
        toTime: bar.time,
        dir: "up",
      };
      hi = undefined;
      lastBreak = i;
    } else if (lo && bar.close < lo.price) {
      events.push({
        kind: cur === "up" ? "CHoCH" : "BOS",
        dir: "down",
        level: lo.price,
        fromTime: lo.time,
        time: bar.time,
        index: i,
      });
      zones.push(...orderBlock(c, a, cur === "up" && lastBreak !== undefined ? Math.min(lo.index, lastBreak) : lo.index, i, "supply", cur === "up" ? "CHoCH" : "BOS"));
      cur = "down";
      let m = lo.index;
      for (let k = lo.index; k <= i; k++) if (c[k].high > c[m].high) m = k;
      const start = lastHigh && lastHigh.index < m && lastHigh.price >= c[m].high ? lastHigh : { price: c[m].high, time: c[m].time };
      curLeg = {
        from: start.price,
        to: bar.low,
        fromTime: start.time,
        toTime: bar.time,
        dir: "down",
      };
      lo = undefined;
      lastBreak = i;
    }
    // extend the leg while price keeps going
    if (curLeg && curLeg.dir === "up" && bar.high > curLeg.to) curLeg = { ...curLeg, to: bar.high, toTime: bar.time };
    if (curLeg && curLeg.dir === "down" && bar.low < curLeg.to) curLeg = { ...curLeg, to: bar.low, toTime: bar.time };
    trend[i] = cur;
    leg[i] = curLeg;
    // zone life: first touch and invalidation (a close through the far side)
    for (const z of zones) {
      if (z.brokenIndex !== undefined || i <= z.createdIndex) continue;
      if (z.kind === "demand") {
        if (z.firstTouchIndex === undefined && bar.low <= z.top) z.firstTouchIndex = i;
        if (bar.close < z.bottom) z.brokenIndex = i;
      } else {
        if (z.firstTouchIndex === undefined && bar.high >= z.bottom) z.firstTouchIndex = i;
        if (bar.close > z.top) z.brokenIndex = i;
      }
    }
  }
  return { swings: sw, events, trend, leg, zones, atr: a };
}

/** The last opposite candle before the move that broke structure (classic order block). */
/**
 * The zone at the origin of the move that broke structure: the base.
 * Demand (drop-base-rally): the small candles where price paused at the low, including the last sell candle,
 * right before the first strong rally candle. Supply is the mirror. Zone = body to wick of the base:
 * demand from the lowest wick up to the highest body, supply from the highest wick down to the lowest body.
 * Without a clear base it falls back to the last opposite candle (order block).
 */
function orderBlock(c: Candle[], a: number[], fromIdx: number, breakIdx: number, kind: "demand" | "supply", origin: Zone["origin"]): Zone[] {
  const up = kind === "demand";
  // extreme of the move: lowest low (demand) / highest high (supply) between the broken swing and the break
  let m = fromIdx;
  for (let k = fromIdx; k <= breakIdx; k++) if (up ? c[k].low < c[m].low : c[k].high > c[m].high) m = k;
  const w = a[m];
  const body = (k: number) => Math.abs(c[k].close - c[k].open);
  const strong = (k: number) => {
    const x = c[k];
    const range = x.high - x.low;
    const dirOk = up ? x.close > x.open : x.close < x.open;
    return dirOk && fin(a[k]) && body(k) >= 0.9 * a[k] && range > 0 && body(k) / range >= 0.5;
  };
  // first strong candle leaving the zone (within 8 bars of the extreme)
  let e = -1;
  for (let k = m + 1; k <= Math.min(breakIdx, m + 8); k++)
    if (strong(k)) {
      e = k;
      break;
    }
  let first = -1, last = -1;
  if (e > 0) {
    // every candle between the extreme and e is quiet (e is the first strong one): up to 6 of them
    last = e - 1;
    first = Math.max(m, e - 6);
    // the last sell candle before the rally (buy before the drop) belongs to the base too
    const opp = (k: number) => k >= 0 && (up ? c[k].close < c[k].open : c[k].close > c[k].open);
    if (first === m && !opp(m) && opp(m - 1) && last - (m - 1) < 6) first = m - 1;
  }
  let top: number, bottom: number, idx: number;
  if (first >= 0) {
    idx = first;
    top = -Infinity;
    bottom = Infinity;
    for (let k = first; k <= last; k++) {
      const x = c[k];
      if (up) {
        bottom = Math.min(bottom, x.low);
        top = Math.max(top, Math.max(x.open, x.close));
      } else {
        top = Math.max(top, x.high);
        bottom = Math.min(bottom, Math.min(x.open, x.close));
      }
    }
    if (up) bottom = Math.min(bottom, c[m].low);
    else top = Math.max(top, c[m].high);
  } else {
    // no clear base: the last down candle (demand) / up candle (supply) at the extreme
    idx = m;
    for (let k = m; k >= Math.max(0, m - 6); k--) {
      const down = c[k].close < c[k].open;
      if (up ? down : !down) {
        idx = k;
        break;
      }
    }
    const x = c[idx];
    top = x.high;
    bottom = x.low;
    if (fin(a[idx]) && top - bottom > 1.5 * a[idx]) {
      if (up) top = Math.max(x.open, x.close);
      else bottom = Math.min(x.open, x.close);
    }
    if (up) bottom = Math.min(bottom, c[m].low);
    else top = Math.max(top, c[m].high);
  }
  // keep it tradeable: at most 2 ATR tall, measured from the extreme (the distal line)
  if (fin(w) && top - bottom > 2 * w) {
    if (up) top = bottom + 2 * w;
    else bottom = top - 2 * w;
  }
  if (!(top > bottom)) return [];
  return [{ kind, top, bottom, time: c[idx].time, index: idx, createdIndex: breakIdx, origin }];
}

// ---------- Fibonacci ----------

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.705, 0.786, 1];
/** Price at a retracement r of the leg (0 = end of the leg, 1 = start). */
export const fibPrice = (l: Leg, r: number) => l.to - (l.to - l.from) * r;
/** 0 at the leg's end, 1 at its start: how deep price has pulled back. */
export const retracement = (l: Leg, price: number) => (l.to === l.from ? 0 : (l.to - price) / (l.to - l.from));

// ---------- key levels ----------

const weekKey = (t: number) => Math.floor((Math.floor(t / 86400) + 3) / 7);
const monthKey = (t: number) => {
  const d = new Date(t * 1000);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
};

/** High, low and close of the last finished day / week / month, from higher-timeframe candles if given. */
export function keyLevels(c: Candle[], htf: Partial<Record<"1M" | "1w" | "1d", Candle[]>> = {}): KeyLevel[] {
  const out: KeyLevel[] = [];
  const from = (list: Candle[] | undefined, groupBy: (t: number) => number, tag: string) => {
    let prev: { high: number; low: number; close: number; time: number } | undefined;
    if (list && list.length >= 2) prev = list[list.length - 2];
    else if (c.length) {
      const curKey = groupBy(c[c.length - 1].time);
      let pk: number | undefined;
      for (let i = c.length - 1; i >= 0; i--) {
        const k = groupBy(c[i].time);
        if (k === curKey) continue;
        if (pk === undefined) pk = k;
        if (k !== pk) break;
        prev = prev
          ? {
              high: Math.max(prev.high, c[i].high),
              low: Math.min(prev.low, c[i].low),
              close: prev.close,
              time: c[i].time,
            }
          : {
              high: c[i].high,
              low: c[i].low,
              close: c[i].close,
              time: c[i].time,
            };
      }
      // only trust a grouped period if the chart covers it from its start
      if (prev && groupBy(c[0].time) === pk) prev = undefined;
    }
    if (!prev) return;
    out.push({
      label: `P${tag}H`,
      price: prev.high,
      kind: "high",
      time: prev.time,
    });
    out.push({
      label: `P${tag}L`,
      price: prev.low,
      kind: "low",
      time: prev.time,
    });
    out.push({
      label: `P${tag}C`,
      price: prev.close,
      kind: "close",
      time: prev.time,
    });
  };
  from(htf["1M"], monthKey, "M");
  from(htf["1w"], weekKey, "W");
  from(htf["1d"], (t) => Math.floor(t / 86400), "D");
  return out;
}

// ---------- trendline ----------

/** Line through the last two higher lows (uptrend) or lower highs (downtrend), and where price closed through it. */
export function autoTrendline(c: Candle[], st: Structure): Trendline | null {
  const t = st.trend[c.length - 1];
  if (t === "range") return null;
  const want = t === "up" ? "low" : "high";
  const pts = st.swings.filter((s) => s.kind === want && s.index + 5 < c.length);
  for (let k = pts.length - 1; k > 0; k--) {
    const b = pts[k],
      a = pts[k - 1];
    if (t === "up" ? b.price > a.price : b.price < a.price) {
      const slope = (b.price - a.price) / (b.time - a.time);
      let brokenTime: number | undefined;
      for (let i = b.index + 1; i < c.length; i++) {
        const lineAt = b.price + slope * (c[i].time - b.time);
        if (t === "up" ? c[i].close < lineAt : c[i].close > lineAt) {
          brokenTime = c[i].time;
          break;
        }
      }
      return {
        a: { time: a.time, price: a.price },
        b: { time: b.time, price: b.price },
        dir: t,
        brokenTime,
      };
    }
  }
  return null;
}

// ---------- multi-timeframe bias ----------

export type BiasTf = "1M" | "1w" | "1d" | "4h";
export const BIAS_NAME: Record<BiasTf, string> = {
  "1M": "Monthly",
  "1w": "Weekly",
  "1d": "Daily",
  "4h": "4H",
};
const WEIGHT: Record<BiasTf, number> = {
  "1M": 1,
  "1w": 1.5,
  "1d": 2,
  "4h": 1.5,
};
export type BiasPart = {
  tf: BiasTf;
  trend: Trend;
  candle?: "bullish close" | "bearish close" | "closed above prior high" | "closed below prior low";
};
export type Bias = {
  dir: "bullish" | "bearish" | "neutral";
  score: number;
  parts: BiasPart[];
};

/** Trend of a timeframe as it was at time t (only bars that had closed by then). */
export function trendTimeline(c: Candle[], len: number, barSec: number): { closeTime: number; trend: Trend }[] {
  if (c.length < len * 2 + 5) return [];
  const st = structure(c, len);
  return c.map((x, i) => ({ closeTime: x.time + barSec, trend: st.trend[i] }));
}

function trendAt(tl: { closeTime: number; trend: Trend }[], t: number): Trend | undefined {
  let lo = 0,
    hi = tl.length - 1,
    ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (tl[mid].closeTime <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans >= 0 ? tl[ans].trend : undefined;
}

const BIAS_SEC: Record<BiasTf, number> = {
  "1M": 2592000,
  "1w": 604800,
  "1d": 86400,
  "4h": 14400,
};

export type BiasInput = Partial<Record<BiasTf, Candle[]>>;
export type BiasModel = { at: (t: number) => Bias; now: Bias };

/** Weighted structure trend of the higher timeframes, available for any past time without look-ahead. */
export function biasModel(htf: BiasInput, len = 3): BiasModel {
  const tfs = (Object.keys(htf) as BiasTf[]).filter((k) => (htf[k]?.length ?? 0) > 10);
  const lines = Object.fromEntries(tfs.map((k) => [k, trendTimeline(htf[k]!, len, BIAS_SEC[k])])) as Record<BiasTf, { closeTime: number; trend: Trend }[]>;
  const at = (t: number): Bias => {
    const parts: BiasPart[] = [];
    let score = 0,
      total = 0;
    for (const k of tfs) {
      const tr = trendAt(lines[k], t);
      if (!tr) continue;
      parts.push({ tf: k, trend: tr });
      total += WEIGHT[k];
      score += tr === "up" ? WEIGHT[k] : tr === "down" ? -WEIGHT[k] : 0;
    }
    const s = total ? score / total : 0;
    return {
      dir: s >= 0.3 ? "bullish" : s <= -0.3 ? "bearish" : "neutral",
      score: s,
      parts,
    };
  };
  const now = at(Number.MAX_SAFE_INTEGER);
  // last closed candle of each timeframe: how it closed
  for (const p of now.parts) {
    const list = htf[p.tf]!;
    const last = list[list.length - 2],
      prev = list[list.length - 3];
    if (!last || !prev) continue;
    p.candle = last.close > prev.high ? "closed above prior high" : last.close < prev.low ? "closed below prior low" : last.close >= last.open ? "bullish close" : "bearish close";
  }
  return { at, now };
}

// ---------- higher-timeframe zones ----------

const HTF_ZONE_TF: { tf: "1d" | "4h"; name: string; sec: number }[] = [
  { tf: "1d", name: "Daily", sec: 86400 },
  { tf: "4h", name: "4H", sec: 14400 },
];

/**
 * Supply / demand zones of the 4H and Daily charts, mapped onto this chart's bars: when each became known
 * (after the higher-timeframe candle that confirmed it closed), when price first came back, when it broke.
 */
export function projectZones(c: Candle[], htf: BiasInput, chartSec: number, len = 3): Zone[] {
  const out: Zone[] = [];
  if (!c.length) return out;
  const idxAt = (t: number) => {
    let lo = 0, hi = c.length - 1, ans = c.length;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (c[mid].time >= t) {
        ans = mid;
        hi = mid - 1;
      } else lo = mid + 1;
    }
    return ans;
  };
  for (const { tf, name, sec } of HTF_ZONE_TF) {
    const list = htf[tf];
    if (!list || list.length < 30 || sec <= chartSec) continue;
    const st = structure(list, len);
    for (const z of st.zones) {
      // broken on its own timeframe before this chart starts: gone
      if (z.brokenIndex !== undefined && list[z.brokenIndex].time + sec <= c[0].time) continue;
      const createdIndex = Math.max(0, idxAt(list[z.createdIndex].time + sec));
      if (createdIndex >= c.length) continue;
      const pz: Zone = { kind: z.kind, top: z.top, bottom: z.bottom, time: z.time, index: Math.max(0, idxAt(z.time)), createdIndex, origin: z.origin, tf: name };
      for (let i = createdIndex + 1; i < c.length; i++) {
        const b = c[i];
        if (pz.kind === "demand") {
          if (pz.firstTouchIndex === undefined && b.low <= pz.top) pz.firstTouchIndex = i;
          if (b.close < pz.bottom) {
            pz.brokenIndex = i;
            break;
          }
        } else {
          if (pz.firstTouchIndex === undefined && b.high >= pz.bottom) pz.firstTouchIndex = i;
          if (b.close > pz.top) {
            pz.brokenIndex = i;
            break;
          }
        }
      }
      out.push(pz);
    }
  }
  return out;
}

const zoneName = (z: Zone) => `${z.tf ? `${z.tf} ` : ""}${z.kind}`;

/**
 * Stop and target for an entry at zone z on bar i. Blocked when a fresh opposite zone sits right above the entry
 * (buying into resistance / selling into support). Target = the first opposite level at least minRR away.
 */
const MAX_RISK_ATR = 6;
function tradeLevels(
  long: boolean,
  entry: number,
  z: Zone,
  i: number,
  a: number,
  st: Structure,
  zones: Zone[],
  levels: KeyLevel[],
  p: SdParams,
): { stop: number; target: number; targetLabel: string; rr: number; behindSwing: boolean } | { blocked: string } {
  let stopBase = long ? z.bottom : z.top;
  let behindSwing = false;
  for (const s of st.swings)
    if (s.index + p.swingLen <= i && s.kind === (long ? "low" : "high") && (long ? s.price <= z.bottom && s.price >= z.bottom - a : s.price >= z.top && s.price <= z.top + a)) {
      stopBase = long ? Math.min(stopBase, s.price) : Math.max(stopBase, s.price);
      behindSwing = true;
    }
  const stop = long ? stopBase - 0.1 * a : stopBase + 0.1 * a;
  const risk = long ? entry - stop : stop - entry;
  if (!(risk > 0)) return { blocked: "no risk" };
  // a stop more than 6 ATR of this chart away is too wide to trade from here (a higher timeframe fits it better)
  if (risk > MAX_RISK_ATR * a) return { blocked: "stop too wide" };
  const ahead = (x: number) => (long ? x - entry : entry - x);
  const live = (o: Zone) => o.kind !== z.kind && o.createdIndex < i && (o.brokenIndex === undefined || o.brokenIndex > i);
  // a fresh opposite zone less than half the risk away: that is buying into resistance
  for (const o of zones)
    if (live(o) && (o.firstTouchIndex === undefined || o.firstTouchIndex > i)) {
      const d = ahead(long ? o.bottom : o.top);
      if (d > 0 && d < 0.5 * risk) return { blocked: "into resistance" };
    }
  const opp: { price: number; label: string }[] = [];
  for (const o of zones) if (live(o)) opp.push({ price: long ? o.bottom : o.top, label: `${zoneName(o)} zone` });
  for (const s of st.swings) if (s.index + p.swingLen <= i && s.index > i - 300 && s.kind === (long ? "high" : "low")) opp.push({ price: s.price, label: long ? "previous high" : "previous low" });
  for (const l of levels) opp.push({ price: l.price, label: l.label });
  const first = opp.filter((o) => ahead(o.price) >= p.minRR * risk).sort((x, y) => ahead(x.price) - ahead(y.price))[0];
  const rrFallback = Math.max(3, p.minRR);
  const target = first ? first.price : long ? entry + rrFallback * risk : entry - rrFallback * risk;
  return { stop, target, targetLabel: first ? first.label : `${rrFallback}R (no level ahead)`, rr: ahead(target) / risk, behindSwing };
}

// ---------- entries ----------

export type SdParams = {
  swingLen: number;
  minRR: number;
  beAtR: number; // move the stop to entry once price has gone this many R
  freshOnly: boolean; // only the first touch of a zone
  needDiscount: boolean; // longs only below the 50% of the leg (shorts above)
  useBias: boolean; // follow the higher-timeframe bias
  limitEntry: boolean; // true: limit order at the zone edge; false: wait for a rejection candle and enter on its close
};
export const SD_DEFAULTS: SdParams = {
  swingLen: 5,
  minRR: 2,
  beAtR: 1,
  freshOnly: true,
  needDiscount: true,
  useBias: true,
  limitEntry: false,
};

export type SdSetup = {
  side: "long" | "short";
  index: number;
  barTime: number;
  entry: number;
  stop: number;
  target: number;
  be: number; // price at which the stop goes to entry
  rr: number;
  zone: Zone;
  targetLabel: string;
  confluence: string[];
  warnings: string[];
  score: number;
  /** limit entry whose fill bar also hit the stop */
  stoppedOnEntry?: boolean;
};

/**
 * Entries by the rules, on every closed bar up to `to` (exclusive). A zone is traded once.
 * `bias` gives the higher-timeframe direction at a time; without it the chart's own trend is used.
 */
export function sdSetups(
  c: Candle[],
  p: SdParams,
  opts: {
    bias?: BiasModel;
    levels?: KeyLevel[];
    to?: number;
    from?: number;
    st?: Structure;
    reasons?: Record<string, number>;
    /** 4H / Daily zones projected on this chart (projectZones) */
    htfZones?: Zone[];
  } = {},
): SdSetup[] {
  const st = opts.st ?? structure(c, p.swingLen);
  const to = opts.to ?? c.length - 1;
  const from = opts.from ?? 30;
  const out: SdSetup[] = [];
  const used = new Set<Zone>();
  const levels = opts.levels ?? [];
  const zones = [...st.zones, ...(opts.htfZones ?? [])];
  const why = (k: string) => {
    if (opts.reasons) opts.reasons[k] = (opts.reasons[k] ?? 0) + 1;
  };
  for (let i = Math.max(30, from); i < to; i++) {
    const bar = c[i];
    const a = st.atr[i];
    if (!fin(a) || a <= 0) continue;
    const bias = opts.bias?.at(bar.time + 1);
    const dir = p.useBias ? (bias && bias.parts.length ? bias.dir : st.trend[i] === "up" ? "bullish" : st.trend[i] === "down" ? "bearish" : "neutral") : "any";
    const leg = st.leg[i];
    for (const z of zones) {
      if (z.createdIndex >= i || used.has(z)) continue;
      // a limit order still fills on the bar that breaks the zone (and is stopped there)
      if (z.brokenIndex !== undefined && (p.limitEntry ? z.brokenIndex < i : z.brokenIndex <= i)) continue;
      // fresh = this is the first visit (a few bars of reaction allowed), not a zone price has already worked
      // (4H / Daily zones may be traded on a retest: they are strong enough)
      if (p.freshOnly && !z.tf && z.firstTouchIndex !== undefined && z.firstTouchIndex < i - 4) continue;
      const long = z.kind === "demand";
      // with the bias; or against it at a 4H / Daily zone once this chart's structure has turned that way
      const withBias = dir === "any" || dir === (long ? "bullish" : "bearish");
      const turned = !!z.tf && st.trend[i] === (long ? "up" : "down");
      if (!withBias && !turned) continue;
      // price taps the zone and the candle rejects it (closes back out in the trade direction)
      const tapped = p.limitEntry
        ? long
          ? bar.low <= z.top
          : bar.high >= z.bottom
        : long
          ? bar.low <= z.top + 0.1 * a && bar.low >= z.bottom - 0.5 * a
          : bar.high >= z.bottom - 0.1 * a && bar.high <= z.top + 0.5 * a;
      const rejected = long ? bar.close > z.bottom && bar.close > bar.open : bar.close < z.top && bar.close < bar.open;
      if (!tapped) continue;
      if (!p.limitEntry && !rejected) {
        why("tapped, no rejection candle");
        continue;
      }
      used.add(z); // one trade per zone

      const confluence: string[] = [];
      const warnings: string[] = [];
      const mid = (z.top + z.bottom) / 2;
      // premium / discount from the leg that this pullback belongs to
      if (leg && leg.dir === (long ? "up" : "down")) {
        const r = retracement(leg, mid);
        if (p.needDiscount && r < 0.5) {
          why("zone not in discount/premium");
          continue;
        }
        if (r >= 0.5) confluence.push(`${long ? "Discount" : "Premium"} area: zone at ${(r * 100).toFixed(0)}% of the leg`);
        const ote1 = fibPrice(leg, 0.618),
          ote2 = fibPrice(leg, 0.786);
        const [lo, hi] = [Math.min(ote1, ote2), Math.max(ote1, ote2)];
        if (z.bottom <= hi && z.top >= lo) confluence.push("Zone lines up with Fib 61.8-78.6% (OTE)");
      } else if (p.needDiscount) {
        why("no leg in trade direction");
        continue;
      }

      const entry = p.limitEntry ? (long ? z.top : z.bottom) : bar.close;
      const tl = tradeLevels(long, entry, z, i, a, st, zones, levels, p);
      if ("blocked" in tl) {
        why(tl.blocked === "into resistance" ? "fresh opposite zone right ahead" : tl.blocked);
        continue;
      }
      const { stop, target, targetLabel, rr } = tl;
      const risk = Math.abs(entry - stop);
      if (tl.behindSwing) confluence.push(`Stop also behind previous ${long ? "support" : "resistance"}`);
      if (z.tf) confluence.push(`${z.tf} ${z.kind} zone`);
      if (!withBias) warnings.push(`Against the ${dir} bias: taken because ${z.tf} ${z.kind} held and this chart turned ${long ? "up" : "down"}`);
      // key level inside the zone = stronger zone
      const inZone = levels.filter((l) => l.price >= z.bottom - 0.2 * a && l.price <= z.top + 0.2 * a);
      if (inZone.length) confluence.push(`Key level in the zone: ${inZone.map((l) => l.label).join(", ")}`);
      if (z.origin === "CHoCH") confluence.push("Zone created by a change of character");
      if (bias && bias.parts.length) {
        const agree = bias.parts.filter((x) => x.trend === (long ? "up" : "down")).map((x) => BIAS_NAME[x.tf]);
        const against = bias.parts.filter((x) => x.trend === (long ? "down" : "up")).map((x) => BIAS_NAME[x.tf]);
        if (agree.length) confluence.push(`Structure ${long ? "bullish" : "bearish"} on ${agree.join(", ")}`);
        if (against.length) warnings.push(`Structure against on ${against.join(", ")}`);
      }
      let score = 50 + confluence.length * 8 - warnings.length * 8 + Math.min(10, (rr - p.minRR) * 4);
      if (bias) score += Math.round(Math.abs(bias.score) * 10);
      score = Math.max(0, Math.min(100, Math.round(score)));
      out.push({
        side: long ? "long" : "short",
        index: i,
        barTime: bar.time,
        entry,
        stop,
        target,
        be: long ? entry + p.beAtR * risk : entry - p.beAtR * risk,
        rr,
        zone: z,
        stoppedOnEntry: p.limitEntry && (long ? bar.low <= stop : bar.high >= stop),
        targetLabel,
        confluence,
        warnings,
        score,
      });
    }
  }
  return out;
}

export type SdResult = {
  status: "open" | "be-armed" | "target" | "stopped" | "breakeven" | "expired" | "missed";
  r: number;
  resolvedTime?: number;
  /** pending limit orders: filled yet? */
  filled?: boolean;
};

/**
 * Follow an entry: stop to entry once the BE level trades, full exit at the target. Stop first if one bar hits both.
 * A pending limit order first waits to be filled; if price reaches the target before that, it is missed.
 */
export function followSd(s: Pick<SdSetup, "side" | "entry" | "stop" | "target" | "be" | "barTime" | "stoppedOnEntry"> & { pending?: boolean }, after: Candle[], maxBars = 120): SdResult {
  if (s.stoppedOnEntry) return { status: "stopped", r: -1, resolvedTime: s.barTime };
  const long = s.side === "long";
  const risk = Math.abs(s.entry - s.stop);
  let stop = s.stop;
  let armed = false;
  let filled = !s.pending;
  let n = 0;
  let waited = 0;
  const tag = s.pending ? { filled: true } : {};
  for (const b of after) {
    if (b.time <= s.barTime) continue;
    if (!filled) {
      if (long ? b.low <= s.entry : b.high >= s.entry) filled = true;
      else if (long ? b.high >= s.target : b.low <= s.target) return { status: "missed", r: 0, resolvedTime: b.time, filled: false };
      else if (++waited >= maxBars) return { status: "missed", r: 0, resolvedTime: b.time, filled: false };
      else continue;
    }
    n++;
    if (long ? b.low <= stop : b.high >= stop) return armed ? { status: "breakeven", r: 0, resolvedTime: b.time, ...tag } : { status: "stopped", r: -1, resolvedTime: b.time, ...tag };
    if (long ? b.high >= s.target : b.low <= s.target) return { status: "target", r: Math.abs(s.target - s.entry) / risk, resolvedTime: b.time, ...tag };
    if (!armed && (long ? b.high >= s.be : b.low <= s.be)) {
      armed = true;
      stop = s.entry;
    }
    if (n >= maxBars) {
      const move = ((long ? 1 : -1) * (b.close - s.entry)) / risk;
      return { status: "expired", r: armed ? Math.max(0, move) : move, resolvedTime: b.time, ...tag };
    }
  }
  return { status: armed ? "be-armed" : "open", r: 0, ...(s.pending ? { filled } : {}) };
}

// ---------- trading plan ----------

export type SdPlan = {
  side: "long" | "short";
  entry: number;
  stop: number;
  target: number;
  be: number;
  rr: number;
  targetLabel: string;
  zone: Zone;
  /** how clear the plan is (0-100): bias, zone timeframe, freshness, RR, OTE, distance */
  score: number;
  withBias: boolean;
  notes: string[];
};

/**
 * The next trade by the rules when none is running: a limit order at the edge of the nearest fresh zone in the
 * bias direction (in discount / premium), stop behind the zone, target the next opposite level, RR at least minRR.
 */
export function sdPlan(
  c: Candle[],
  p: SdParams,
  dir: "bullish" | "bearish" | "neutral" | "any",
  st: Structure,
  levels: KeyLevel[] = [],
  why: Record<string, number> = {},
  htfZones: Zone[] = [],
): SdPlan | null {
  const no = (k: string) => (why[k] = (why[k] ?? 0) + 1);
  const i = c.length - 1;
  if (i < 30) return null;
  const a = st.atr[i];
  if (!fin(a) || a <= 0) return null;
  const price = c[i].close;
  const leg = st.leg[i];
  const plans: SdPlan[] = [];
  const zones = [...st.zones, ...htfZones];
  for (const z of zones) {
    if (z.createdIndex >= i || z.brokenIndex !== undefined || (p.freshOnly && !z.tf && z.firstTouchIndex !== undefined)) continue;
    const long = z.kind === "demand";
    // with the bias, or at a 4H / Daily zone once this chart has turned that way
    if (dir === "neutral" && !z.tf) continue;
    if (dir !== "any" && dir !== (long ? "bullish" : "bearish") && !(z.tf && st.trend[i] === (long ? "up" : "down"))) continue;
    // price must still be on the right side of the zone (waiting for the pullback)
    if (long ? price <= z.top : price >= z.bottom) {
      no("inside");
      continue;
    }
    // too far away to plan for now (more than 10 ATR)
    if (Math.abs(price - (long ? z.top : z.bottom)) > 10 * a) {
      no("far");
      continue;
    }
    if (p.needDiscount) {
      if (!leg || leg.dir !== (long ? "up" : "down") || retracement(leg, (z.top + z.bottom) / 2) < 0.5) {
        no("discount");
        continue;
      }
    }
    no("candidate");
    const entry = long ? z.top : z.bottom;
    const tl = tradeLevels(long, entry, z, i, a, st, zones, levels, p);
    if ("blocked" in tl) {
      no(tl.blocked === "stop too wide" ? "wide" : "rr");
      continue;
    }
    const risk = Math.abs(entry - tl.stop);
    const withBias = dir === "any" || dir === (long ? "bullish" : "bearish");
    const notes: string[] = [];
    let score = 50 + (withBias ? 20 : -10);
    if (z.tf === "Daily") score += 15;
    else if (z.tf === "4H") score += 10;
    if (z.tf) notes.push(`${z.tf} ${z.kind} zone`);
    if (z.firstTouchIndex === undefined) {
      score += 5;
      notes.push("fresh zone");
    }
    if (leg && leg.dir === (long ? "up" : "down")) {
      const o1 = fibPrice(leg, 0.618), o2 = fibPrice(leg, 0.786);
      if (z.bottom <= Math.max(o1, o2) && z.top >= Math.min(o1, o2)) {
        score += 5;
        notes.push("lines up with the OTE");
      }
    }
    if (levels.some((l) => l.price >= z.bottom - 0.2 * a && l.price <= z.top + 0.2 * a)) {
      score += 5;
      notes.push("key level in the zone");
    }
    score += Math.min(10, Math.round((tl.rr - p.minRR) * 3));
    score -= Math.min(20, Math.round((Math.abs(price - entry) / a) * 2));
    // a tighter stop is clearer: lose points past 2 ATR of risk
    score -= Math.round(Math.max(0, risk / a - 2) * 4);
    plans.push({ side: long ? "long" : "short", entry, stop: tl.stop, target: tl.target, be: long ? entry + p.beAtR * risk : entry - p.beAtR * risk, rr: tl.rr, targetLabel: tl.targetLabel, zone: z, score, withBias, notes });
  }
  // the clearest plan first
  plans.sort((x, y) => y.score - x.score);
  return plans[0] ?? null;
}
