// Public Binance market data (no API key needed).
// data-api.binance.vision / data-stream.binance.vision are Binance's public market-data mirrors.
const REST = "https://data-api.binance.vision/api/v3";
const WS = "wss://data-stream.binance.vision/stream";

export type Candle = {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type Ticker = {
  symbol: string;
  last: number;
  open: number;
  high: number;
  low: number;
  quoteVolume: number;
  changePct: number;
};

export const INTERVALS = ["1m", "5m", "15m", "30m", "1h", "4h", "1d", "1w", "1M"] as const;
export type Interval = (typeof INTERVALS)[number];

type RawKline = [number, string, string, string, string, string, ...unknown[]];

export async function fetchCandles(symbol: string, interval: Interval, limit = 500, endTimeMs?: number): Promise<Candle[]> {
  const end = endTimeMs ? `&endTime=${endTimeMs}` : "";
  const res = await fetch(`${REST}/klines?symbol=${symbol}&interval=${interval}&limit=${limit}${end}`);
  if (!res.ok) throw new Error(`Binance klines ${res.status}`);
  const rows = (await res.json()) as RawKline[];
  return rows.map((k) => ({
    time: Math.floor(k[0] / 1000),
    open: +k[1],
    high: +k[2],
    low: +k[3],
    close: +k[4],
    volume: +k[5],
  }));
}

type Handler = (msg: { stream: string; data: Record<string, unknown> }) => void;

/** Opens a combined stream and reconnects automatically. Returns a close function. */
export function openStream(streams: string[], onMessage: Handler): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let retry = 0;

  const connect = () => {
    ws = new WebSocket(`${WS}?streams=${streams.join("/")}`);
    ws.onopen = () => (retry = 0);
    ws.onmessage = (ev) => onMessage(JSON.parse(ev.data));
    ws.onclose = () => {
      if (closed) return;
      retry = Math.min(retry + 1, 6);
      setTimeout(connect, 500 * 2 ** retry);
    };
  };
  connect();

  return () => {
    closed = true;
    ws?.close();
  };
}

export function parseMiniTicker(d: Record<string, unknown>): Ticker {
  const last = +(d.c as string);
  const open = +(d.o as string);
  return {
    symbol: d.s as string,
    last,
    open,
    high: +(d.h as string),
    low: +(d.l as string),
    quoteVolume: +(d.q as string),
    changePct: open ? ((last - open) / open) * 100 : 0,
  };
}

export function parseKline(d: Record<string, unknown>): Candle {
  const k = d.k as Record<string, string | number>;
  return {
    time: Math.floor((k.t as number) / 1000),
    open: +k.o,
    high: +k.h,
    low: +k.l,
    close: +k.c,
    volume: +k.v,
  };
}

/** Decimals that keep about 4 significant digits: 2 above 1000, 4 above 1, more for tiny coins (0.002845, 0.00001234). */
export function priceDigits(n: number): number {
  const a = Math.abs(n);
  if (!isFinite(a) || a === 0) return 2;
  if (a >= 1000) return 2;
  if (a >= 1) return 4;
  return Math.min(10, Math.max(6, Math.ceil(-Math.log10(a)) + 3));
}

export function formatPrice(n: number): string {
  if (!isFinite(n)) return "-";
  const digits = priceDigits(n);
  return n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** Round a price to the precision shown in the UI (2 decimals above 1000, 4 above 1, else 6). */
export function roundPrice(n: number): number {
  return Number(n.toFixed(priceDigits(n)));
}
