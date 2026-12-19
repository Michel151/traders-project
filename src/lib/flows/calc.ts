// Pure helpers for the money-flow tabs (shared by server and client, unit-tested).
import type { Pt } from "@/lib/insights/types";
import type { CotMarket, Dollar, TopTraders, WhaleTx } from "./types";

const DAY = 86_400;

/**
 * UTC calendar day of a daily bar, as unix seconds at midnight.
 * Shifted by 6h so Yahoo FX bars stamped 23:00 UTC (London midnight) land on the right day,
 * while US bars (13:30 UTC) and Binance bars (00:00 UTC) stay on theirs.
 */
export const dayKey = (sec: number) => Math.floor((sec + 6 * 3600) / DAY) * DAY;

/** Well-known exchange hot / cold wallets on Ethereum (lowercase). Not complete: unlabelled does not mean private. */
export const EXCHANGE_WALLETS: Record<string, string> = {
  "0x28c6c06298d514db089934071355e5743bf21d60": "Binance",
  "0x21a31ee1afc51d94c2efccaa2092ad1028285549": "Binance",
  "0xdfd5293d8e347dfe59e90efd55b2956a1343963d": "Binance",
  "0xbe0eb53f46cd790cd13851d5eff43d12404d33e8": "Binance",
  "0xf977814e90da44bfa03b6295a0616a897441acec": "Binance",
  "0x5a52e96bacdabb82fd05763e25335261b270efcb": "Binance",
  "0xa9d1e08c7793af67e9d92fe308d5697fb81d3e43": "Coinbase",
  "0x71660c4005ba85c37ccec55d0c4493e66fe775d3": "Coinbase",
  "0x503828976d22510aad0201ac7ec88293211d23da": "Coinbase",
  "0x267be1c1d684f78cb4f6a176c4911b741e4ffdc0": "Kraken",
  "0x2910543af39aba0cd09dbb2d50200b3e800a63d2": "Kraken",
  "0x6cc5f688a315f3dc28a7781717a9a798a59fda7b": "OKX",
  "0x98ec059dc3adfbdd63429454aeb0c990fba4a128": "OKX",
  "0xf89d7b9c864f589bbf53a82105107622b35eaa40": "Bybit",
  "0x0d0707963952f2fba59dd06f2b425ace40b492fe": "Gate",
  "0x1ab4973a48dc892cd9971ece8e01dcc7688f8f23": "Bitget",
};

// ---------- correlation ----------

/** Pearson correlation of daily log returns over the last `window` days both series traded. */
export function correlate(a: Pt[], b: Pt[], window: number): { r: number; n: number } {
  const mb = new Map(b.map((p) => [p.time, p.value]));
  const joined: [number, number][] = [];
  for (const p of a) {
    const v = mb.get(p.time);
    if (v !== undefined && p.value > 0 && v > 0) joined.push([p.value, v]);
  }
  const rows = joined.slice(-(window + 1));
  const ra: number[] = [];
  const rb: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    ra.push(Math.log(rows[i][0] / rows[i - 1][0]));
    rb.push(Math.log(rows[i][1] / rows[i - 1][1]));
  }
  return { r: pearson(ra, rb), n: ra.length };
}

export function pearson(x: number[], y: number[]): number {
  const n = Math.min(x.length, y.length);
  if (n < 5) return NaN;
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) {
    mx += x[i];
    my += y[i];
  }
  mx /= n;
  my /= n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx, dy = y[i] - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : NaN;
}

/** Rolling correlation for a chart: one point per common day once `window` returns are available. */
export function rollingCorrelation(a: Pt[], b: Pt[], window: number): Pt[] {
  const mb = new Map(b.map((p) => [p.time, p.value]));
  const rows: { time: number; a: number; b: number }[] = [];
  for (const p of a) {
    const v = mb.get(p.time);
    if (v !== undefined && p.value > 0 && v > 0) rows.push({ time: p.time, a: p.value, b: v });
  }
  const ra: number[] = [];
  const rb: number[] = [];
  const out: Pt[] = [];
  for (let i = 1; i < rows.length; i++) {
    ra.push(Math.log(rows[i].a / rows[i - 1].a));
    rb.push(Math.log(rows[i].b / rows[i - 1].b));
    if (ra.length >= window) {
      const r = pearson(ra.slice(-window), rb.slice(-window));
      if (Number.isFinite(r)) out.push({ time: rows[i].time, value: r });
    }
  }
  return out;
}

export function corrWords(r: number): string {
  if (!Number.isFinite(r)) return "not enough data";
  const a = Math.abs(r);
  const strength = a >= 0.7 ? "strong" : a >= 0.4 ? "moderate" : a >= 0.2 ? "weak" : "no real";
  if (strength === "no real") return "no real link";
  return `${strength} ${r > 0 ? "positive (move together)" : "negative (move opposite)"}`;
}

// ---------- COT ----------

export type CotStats = {
  net: number;
  change1w: number;
  change4w: number;
  /** 0-100: where this week's net sits between the 1-year low (0) and high (100) */
  index: number;
  /** what the speculators' position means for the pair as traders quote it */
  pairBias: "long" | "short" | "flat";
  /** at a 1-year extreme: "crowded" when the position itself is stretched, else the most bullish/bearish of the year */
  extreme?: string;
  instNet?: number;
};

export function cotStats(m: CotMarket): CotStats {
  const h = m.history;
  const net = h[h.length - 1]?.specNet ?? 0;
  const ago = (n: number) => h[Math.max(0, h.length - 1 - n)]?.specNet ?? net;
  const nets = h.map((x) => x.specNet);
  const min = Math.min(...nets), max = Math.max(...nets);
  const index = max > min ? ((net - min) / (max - min)) * 100 : 50;
  const contractBias = net > 0 ? "long" : net < 0 ? "short" : "flat";
  const pairBias = contractBias === "flat" ? "flat" : m.invert ? (contractBias === "long" ? "short" : "long") : contractBias;
  return {
    net,
    change1w: net - ago(1),
    change4w: net - ago(4),
    index,
    pairBias,
    extreme: index >= 90 ? (net > 0 ? "crowded long" : "most bullish in a year") : index <= 10 ? (net < 0 ? "crowded short" : "most bearish in a year") : undefined,
    instNet: h[h.length - 1]?.instNet,
  };
}

// ---------- top traders ----------

export type Lean = "bullish" | "bearish" | "neutral";

/** Compare Binance's top traders with the crowd. Big money on the other side of the crowd is the useful signal. */
export function topTraderRead(t: TopTraders): { lean: Lean; text: string } {
  const top = t.topPosition, crowd = t.crowd;
  if (!Number.isFinite(top) || !Number.isFinite(crowd)) return { lean: "neutral", text: "No data." };
  if (top > 1.1 && crowd < 1) return { lean: "bullish", text: "Top traders are net long while most accounts are short. Big money is on the other side of the crowd." };
  if (top < 0.9 && crowd > 1.2) return { lean: "bearish", text: "Top traders are net short while most accounts are long. The crowd may be the exit liquidity." };
  if (top > 1.3 && crowd > 1.3) return { lean: "neutral", text: "Everyone is long, big and small. Trend is up but a flush of longs is possible." };
  if (top < 0.8 && crowd < 0.8) return { lean: "neutral", text: "Everyone is short. Trend is down but a short squeeze is possible." };
  if (top > 1.1) return { lean: "bullish", text: "Top traders lean long." };
  if (top < 0.9) return { lean: "bearish", text: "Top traders lean short." };
  return { lean: "neutral", text: "Top traders are close to balanced." };
}

// ---------- whales ----------

export function whaleFlowSummary(txs: WhaleTx[]) {
  let inflow = 0, outflow = 0;
  for (const t of txs) {
    if (t.flow === "inflow") inflow += t.usd;
    else if (t.flow === "outflow") outflow += t.usd;
  }
  return { inflow, outflow, net: outflow - inflow };
}

// ---------- dollar ----------

const sma = (s: Pt[], n: number) => (s.length >= n ? s.slice(-n).reduce((a, p) => a + p.value, 0) / n : NaN);
const back = (s: Pt[], days: number) => {
  const last = s[s.length - 1];
  if (!last) return undefined;
  const target = last.time - days * DAY;
  for (let i = s.length - 1; i >= 0; i--) if (s[i].time <= target) return s[i].value;
  return undefined;
};
const chg = (now?: number, then?: number) => (now !== undefined && then ? ((now - then) / then) * 100 : NaN);

export type DollarSignal = { label: string; lean: "usd-up" | "usd-down" | "neutral"; text: string };
export type DollarRead = {
  dxy?: number;
  dxy20: number;
  dxySma50: number;
  dxySma200: number;
  yield?: number;
  yield20bp: number;
  usdt?: number;
  usdt7: number;
  usdt30: number;
  usdc30: number;
  usdScore: number; // + = dollar strengthening
  usd: "strengthening" | "weakening" | "sideways";
  liquidity: "inflow" | "outflow" | "flat";
  signals: DollarSignal[];
};

/** Read the dollar (DXY, yields) and crypto dollars (USDT / USDC supply) into simple signals. */
export function dollarRead(d: Dollar): DollarRead {
  const dxy = d.dxy.at(-1)?.value;
  const dxy20 = chg(dxy, back(d.dxy, 28));
  const dxySma50 = sma(d.dxy, 50);
  const dxySma200 = sma(d.dxy, 200);
  const y = d.us10y.at(-1)?.value;
  const y20 = back(d.us10y, 28);
  const yield20bp = y !== undefined && y20 !== undefined ? (y - y20) * 100 : NaN;
  const usdt = d.usdt.at(-1)?.value;
  const usdt7 = chg(usdt, back(d.usdt, 7));
  const usdt30 = chg(usdt, back(d.usdt, 30));
  const usdc30 = chg(d.usdc.at(-1)?.value, back(d.usdc, 30));

  const signals: DollarSignal[] = [];
  let score = 0;
  if (dxy !== undefined && Number.isFinite(dxySma50) && Number.isFinite(dxySma200)) {
    if (dxy > dxySma50 && dxySma50 > dxySma200) {
      score += 2;
      signals.push({ label: "DXY trend", lean: "usd-up", text: "Dollar index is above its 50 and 200 day averages: an uptrend." });
    } else if (dxy < dxySma50 && dxySma50 < dxySma200) {
      score -= 2;
      signals.push({ label: "DXY trend", lean: "usd-down", text: "Dollar index is below its 50 and 200 day averages: a downtrend." });
    } else signals.push({ label: "DXY trend", lean: "neutral", text: "Dollar index is mixed around its averages: no clear trend." });
  }
  if (Number.isFinite(dxy20)) {
    const up = dxy20 > 0.75, down = dxy20 < -0.75;
    if (up) score += 1;
    if (down) score -= 1;
    signals.push({ label: "DXY last 4 weeks", lean: up ? "usd-up" : down ? "usd-down" : "neutral", text: `${dxy20 >= 0 ? "+" : ""}${dxy20.toFixed(2)}% over four weeks.` });
  }
  if (Number.isFinite(yield20bp)) {
    const up = yield20bp > 15, down = yield20bp < -15;
    if (up) score += 1;
    if (down) score -= 1;
    signals.push({
      label: "US 10Y yield",
      lean: up ? "usd-up" : down ? "usd-down" : "neutral",
      text: `${yield20bp >= 0 ? "+" : ""}${yield20bp.toFixed(0)} bp over four weeks. ${up ? "Rising yields pull money into the dollar." : down ? "Falling yields make the dollar less attractive." : "Little change."}`,
    });
  }
  const liquidity = !Number.isFinite(usdt30) ? "flat" : usdt30 > 1 ? "inflow" : usdt30 < -0.5 ? "outflow" : "flat";
  if (Number.isFinite(usdt30))
    signals.push({
      label: "USDT supply",
      lean: "neutral",
      text: `${usdt30 >= 0 ? "+" : ""}${usdt30.toFixed(1)}% in 30 days. ${liquidity === "inflow" ? "New Tether is being minted: fresh dollars entering crypto." : liquidity === "outflow" ? "Tether is being redeemed: dollars leaving crypto." : "Flat: no big new money."}`,
    });
  const usd = score >= 2 ? "strengthening" : score <= -2 ? "weakening" : "sideways";
  return { dxy, dxy20, dxySma50, dxySma200, yield: y, yield20bp, usdt, usdt7, usdt30, usdc30, usdScore: score, usd, liquidity, signals };
}
