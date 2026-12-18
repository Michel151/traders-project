// Screener: scans crypto (Binance) and forex (Yahoo via our API) and computes simple technical readings.
import { atr, ema, rsi } from "./indicators";
import type { Candle } from "./binance";

export type ScanMarket = "crypto" | "forex";
export type ScanTf = "1h" | "4h" | "1d";

export type Signal = "breakout" | "breakdown" | "oversold" | "overbought" | "crossUp" | "crossDown" | "volSpike";
export const SIGNAL_LABEL: Record<Signal, string> = {
  breakout: "20-bar breakout",
  breakdown: "20-bar breakdown",
  oversold: "Oversold",
  overbought: "Overbought",
  crossUp: "EMA 20/50 cross up",
  crossDown: "EMA 20/50 cross down",
  volSpike: "Volume spike",
};
export const BULLISH: Signal[] = ["breakout", "oversold", "crossUp"];

export type Trend = "up" | "down" | "mixed";

export type Row = {
  id: string; // chart id: BTCUSDT or EURUSD=X
  symbol: string; // display code: BTCUSDT, EURUSD, XAUUSD
  label: string; // BTC/USDT
  market: ScanMarket;
  price: number;
  chg24h?: number;
  chg7d?: number;
  volume24h?: number; // quote volume (USD), crypto only
  relVol?: number; // last bar volume / 20-bar average, crypto only
  rsi?: number;
  trend: Trend;
  atrPct?: number;
  fromHigh?: number; // % from the prior 20-bar high (negative = below)
  fromLow?: number; // % above the prior 20-bar low
  signals: Signal[];
};

/** Change in % between the last close and the last close at or before `seconds` earlier. */
export function changeOver(c: Candle[], seconds: number): number | undefined {
  const last = c[c.length - 1];
  if (!last) return undefined;
  const target = last.time - seconds;
  let ref: Candle | undefined;
  for (let i = c.length - 2; i >= 0; i--) {
    if (c[i].time <= target) {
      ref = c[i];
      break;
    }
  }
  return ref ? (last.close / ref.close - 1) * 100 : undefined;
}

/** Technical readings from candles of one timeframe (pure, unit-tested). */
export function analyze(c: Candle[], withVolume: boolean): Omit<Row, "id" | "symbol" | "label" | "market" | "volume24h"> | null {
  if (c.length < 30) return null;
  const close = c.map((x) => x.close);
  const n = c.length - 1;
  const price = close[n];
  const r = rsi(close, 14)[n];
  const e20 = ema(close, 20);
  const e50 = ema(close, 50);
  const a = atr(c, 14)[n];
  const prior = c.slice(Math.max(0, n - 20), n); // 20 bars before the current one
  const hi = Math.max(...prior.map((x) => x.high));
  const lo = Math.min(...prior.map((x) => x.low));

  const has50 = Number.isFinite(e50[n]) && c.length >= 50;
  const trend: Trend = has50 && price > e20[n] && e20[n] > e50[n] ? "up" : has50 && price < e20[n] && e20[n] < e50[n] ? "down" : "mixed";

  const signals: Signal[] = [];
  if (price > hi) signals.push("breakout");
  if (price < lo) signals.push("breakdown");
  if (Number.isFinite(r) && r < 30) signals.push("oversold");
  if (Number.isFinite(r) && r > 70) signals.push("overbought");
  if (has50) {
    for (let k = n; k > n - 3 && k > 0; k--) {
      const was = e20[k - 1] - e50[k - 1];
      const now = e20[k] - e50[k];
      if (was <= 0 && now > 0) signals.push("crossUp");
      if (was >= 0 && now < 0) signals.push("crossDown");
    }
  }
  let relVol: number | undefined;
  if (withVolume) {
    // the current bar is still forming, so compare the last closed bar with the 20 before it
    const vols = c.slice(Math.max(0, n - 21), n - 1).map((x) => x.volume);
    const avg = vols.reduce((s, v) => s + v, 0) / (vols.length || 1);
    relVol = avg > 0 ? c[n - 1].volume / avg : undefined;
    if (relVol !== undefined && relVol >= 2) signals.push("volSpike");
  }
  return {
    price,
    chg24h: changeOver(c, 86_400),
    chg7d: changeOver(c, 7 * 86_400),
    relVol,
    rsi: Number.isFinite(r) ? r : undefined,
    trend,
    atrPct: Number.isFinite(a) ? (a / price) * 100 : undefined,
    fromHigh: (price / hi - 1) * 100,
    fromLow: (price / lo - 1) * 100,
    signals: [...new Set(signals)],
  };
}

// ---------- Universes ----------

const CCY = ["EUR", "GBP", "AUD", "NZD", "USD", "CAD", "CHF", "JPY"];
const FX = [...CCY.flatMap((a, i) => CCY.slice(i + 1).map((b) => `${a}${b}`)), "USDSGD", "USDIDR", "USDMXN", "USDZAR", "USDTRY"];
export const FOREX_UNIVERSE: { id: string; symbol: string; label: string }[] = [
  ...FX.map((s) => ({ id: `${s}=X`, symbol: s, label: `${s.slice(0, 3)}/${s.slice(3)}` })),
  { id: "GC=F", symbol: "XAUUSD", label: "XAU/USD Gold" },
  { id: "SI=F", symbol: "XAGUSD", label: "XAG/USD Silver" },
];

// stablecoins and wrapped/pegged assets that would only add noise to a crypto scan
const SKIP = /^(USDC|FDUSD|TUSD|USDP|DAI|BUSD|EUR|EURI|AEUR|USDE|XUSD|PAXG|WBTC|WBETH|BFUSD|RLUSD|USD1)USDT$|(UP|DOWN|BULL|BEAR)USDT$/;

type Ticker24 = { symbol: string; lastPrice: string; quoteVolume: string; priceChangePercent: string };
const BINANCE = "https://data-api.binance.vision/api/v3";

export async function cryptoUniverse(top: number): Promise<{ symbol: string; volume: number; chg24h: number }[]> {
  const res = await fetch(`${BINANCE}/ticker/24hr`);
  if (!res.ok) throw new Error(`Binance tickers ${res.status}`);
  const rows = (await res.json()) as Ticker24[];
  return rows
    .filter((t) => t.symbol.endsWith("USDT") && !SKIP.test(t.symbol) && Number(t.quoteVolume) > 0)
    .map((t) => ({ symbol: t.symbol, volume: Number(t.quoteVolume), chg24h: Number(t.priceChangePercent) }))
    .sort((a, b) => b.volume - a.volume)
    .slice(0, top);
}

export async function cryptoCandles(symbol: string, tf: ScanTf): Promise<Candle[]> {
  const res = await fetch(`${BINANCE}/klines?symbol=${symbol}&interval=${tf}&limit=200`);
  if (!res.ok) throw new Error(`${symbol} ${res.status}`);
  const rows = (await res.json()) as [number, string, string, string, string, string][];
  return rows.map((k) => ({ time: Math.floor(k[0] / 1000), open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] }));
}

export async function forexCandles(id: string, tf: ScanTf): Promise<Candle[]> {
  const res = await fetch(`/api/yahoo/chart?symbol=${encodeURIComponent(id)}&interval=${tf}&lite=1`);
  if (!res.ok) throw new Error(`${id} ${res.status}`);
  const rows = (await res.json()) as Candle[];
  return rows.slice(-200);
}

/** Run async jobs with a concurrency limit; failures are reported, not thrown. */
export async function pool<T, R>(items: T[], limit: number, job: (t: T) => Promise<R>, onDone: (t: T, r: R | undefined, err?: unknown) => void, signal?: AbortSignal) {
  let i = 0;
  const worker = async () => {
    while (i < items.length && !signal?.aborted) {
      const t = items[i++];
      try {
        onDone(t, await job(t));
      } catch (e) {
        onDone(t, undefined, e);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

// ---------- Presets ----------

export type Preset = { id: string; label: string; help: string; test: (r: Row) => boolean; sort?: { key: SortKey; dir: 1 | -1 } };
export type SortKey = "symbol" | "price" | "chg24h" | "chg7d" | "volume24h" | "relVol" | "rsi" | "atrPct" | "fromHigh";

export const PRESETS: Preset[] = [
  { id: "all", label: "All", help: "Everything in the scan.", test: () => true },
  { id: "gainers", label: "Top gainers", help: "Biggest rises over 24 hours.", test: (r) => (r.chg24h ?? 0) > 0, sort: { key: "chg24h", dir: -1 } },
  { id: "losers", label: "Top losers", help: "Biggest falls over 24 hours.", test: (r) => (r.chg24h ?? 0) < 0, sort: { key: "chg24h", dir: 1 } },
  { id: "breakouts", label: "Breakouts", help: "Price closed above the highest high of the previous 20 bars.", test: (r) => r.signals.includes("breakout"), sort: { key: "fromHigh", dir: -1 } },
  { id: "breakdowns", label: "Breakdowns", help: "Price closed below the lowest low of the previous 20 bars.", test: (r) => r.signals.includes("breakdown"), sort: { key: "fromHigh", dir: 1 } },
  { id: "oversold", label: "Oversold", help: "RSI(14) under 30: sold hard, watch for a bounce.", test: (r) => r.signals.includes("oversold"), sort: { key: "rsi", dir: 1 } },
  { id: "overbought", label: "Overbought", help: "RSI(14) over 70: bought hard, watch for a pullback.", test: (r) => r.signals.includes("overbought"), sort: { key: "rsi", dir: -1 } },
  { id: "uptrend", label: "Strong uptrend", help: "Price above EMA 20 above EMA 50.", test: (r) => r.trend === "up", sort: { key: "chg7d", dir: -1 } },
  { id: "downtrend", label: "Strong downtrend", help: "Price below EMA 20 below EMA 50.", test: (r) => r.trend === "down", sort: { key: "chg7d", dir: 1 } },
  { id: "crosses", label: "EMA crosses", help: "EMA 20 crossed EMA 50 in the last 3 bars.", test: (r) => r.signals.includes("crossUp") || r.signals.includes("crossDown") },
  { id: "volume", label: "Volume spikes", help: "Last closed bar traded at least 2x its 20-bar average volume (crypto).", test: (r) => r.signals.includes("volSpike"), sort: { key: "relVol", dir: -1 } },
];
