// Server-side only: signed, read-only requests to Binance USDⓈ-M Futures and Bybit (linear).
// API keys are passed in per request and never stored or logged on the server.
import { createHmac } from "node:crypto";
import { fillsToTrades, type Fill, type SyncedTrade } from "./positions";

export type SyncInput = { apiKey: string; apiSecret: string; sinceMs: number; symbols?: string[] };
export type SyncOutput = { trades: SyncedTrade[]; warnings: string[]; from: number; to: number };

const DAY = 86_400_000;
const WEEK = 7 * DAY;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class ExchangeError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

// ---------------- Binance USDⓈ-M Futures ----------------

const BINANCE_FAPI = "https://fapi.binance.com";

async function binanceGet<T>(path: string, params: Record<string, string | number>, key: string, secret: string): Promise<T> {
  const qs = new URLSearchParams({ ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])), recvWindow: "10000", timestamp: String(Date.now()) });
  const sig = createHmac("sha256", secret).update(qs.toString()).digest("hex");
  const res = await fetch(`${BINANCE_FAPI}${path}?${qs}&signature=${sig}`, { headers: { "X-MBX-APIKEY": key }, cache: "no-store" });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = body?.msg ?? `HTTP ${res.status}`;
    if (res.status === 451 || /restricted location/i.test(msg)) throw new ExchangeError("Binance refused this server's location. Run the app on your own PC, or host it in an allowed region.", 451);
    if (body?.code === -2015 || body?.code === -2014 || body?.code === -1022) throw new ExchangeError(`Binance rejected the API key: ${msg}. Check the key, the secret and that "Enable Futures" read access is on.`, 401);
    throw new ExchangeError(`Binance: ${msg}`, res.status);
  }
  return body as T;
}

type BinanceIncome = { symbol: string; incomeType: string; income: string; time: number };
type BinanceUserTrade = { id: number; symbol: string; side: "BUY" | "SELL"; positionSide: string; price: string; qty: string; realizedPnl: string; commission: string; commissionAsset: string; time: number };

export async function syncBinanceFutures({ apiKey, apiSecret, sinceMs, symbols }: SyncInput): Promise<SyncOutput> {
  const warnings: string[] = [];
  const to = Date.now();
  // Binance keeps futures trades for about 3 months; rebuild that whole window so positions are complete.
  const from = Math.max(sinceMs, to - 89 * DAY);
  const windows: [number, number][] = [];
  for (let s = from; s < to; s += WEEK) windows.push([s, Math.min(s + WEEK - 1, to)]);

  // 1) which symbols were traded: realized P/L and commission income records
  const traded = new Set((symbols ?? []).map((s) => s.toUpperCase()));
  if (!traded.size) {
    for (const [s, e] of windows) {
      for (const incomeType of ["REALIZED_PNL", "COMMISSION"]) {
        const rows = await binanceGet<BinanceIncome[]>("/fapi/v1/income", { incomeType, startTime: s, endTime: e, limit: 1000 }, apiKey, apiSecret);
        rows.forEach((r) => r.symbol && traded.add(r.symbol));
        if (rows.length === 1000) warnings.push("Very active week: some symbols may be missed. Add them by name in the connection settings.");
      }
    }
  }

  // 2) all fills for those symbols, week by week
  const fills: Fill[] = [];
  let bnbFees = false;
  for (const symbol of traded) {
    for (const [s, e] of windows) {
      let start = s;
      for (;;) {
        const rows = await binanceGet<BinanceUserTrade[]>("/fapi/v1/userTrades", { symbol, startTime: start, endTime: e, limit: 1000 }, apiKey, apiSecret);
        for (const r of rows) {
          const quoteFee = r.commissionAsset && symbol.endsWith(r.commissionAsset);
          if (!quoteFee && Number(r.commission)) bnbFees = true;
          fills.push({
            id: String(r.id),
            symbol: r.symbol,
            positionSide: r.positionSide,
            side: r.side,
            price: Number(r.price),
            qty: Number(r.qty),
            realizedPnl: Number(r.realizedPnl),
            commission: quoteFee ? Number(r.commission) : 0,
            time: r.time,
          });
        }
        if (rows.length < 1000) break;
        start = rows[rows.length - 1].time + 1;
      }
    }
    await sleep(50);
  }
  // de-duplicate (page boundaries)
  const unique = [...new Map(fills.map((f) => [`${f.symbol}:${f.id}`, f])).values()];
  if (bnbFees) warnings.push("Some fees were paid in BNB; those fees are not included in P/L.");
  warnings.push("Positions opened before the sync window may show a partial entry.");
  return { trades: fillsToTrades(unique, "binance", "F:"), warnings, from, to };
}

// ---------------- Bybit (USDT/USDC perpetuals, v5) ----------------

const BYBIT = "https://api.bybit.com";

type BybitClosed = {
  symbol: string;
  orderId: string;
  side: "Buy" | "Sell"; // side of the CLOSING order: Sell closes a long
  closedSize: string;
  avgEntryPrice: string;
  avgExitPrice: string;
  closedPnl: string;
  openFee?: string;
  closeFee?: string;
  createdTime: string;
  updatedTime: string;
};

async function bybitGet<T>(path: string, params: Record<string, string | number>, key: string, secret: string): Promise<T> {
  const qs = new URLSearchParams(Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)]))).toString();
  const ts = String(Date.now());
  const recv = "10000";
  const sign = createHmac("sha256", secret).update(ts + key + recv + qs).digest("hex");
  const res = await fetch(`${BYBIT}${path}?${qs}`, {
    headers: { "X-BAPI-API-KEY": key, "X-BAPI-TIMESTAMP": ts, "X-BAPI-RECV-WINDOW": recv, "X-BAPI-SIGN": sign },
    cache: "no-store",
  });
  const body = await res.json().catch(() => null);
  if (res.status === 403) throw new ExchangeError("Bybit refused this server's location (HTTP 403). Run the app on your own PC, or host it in an allowed region.", 403);
  if (!res.ok || !body || body.retCode !== 0) {
    const msg = body?.retMsg ?? `HTTP ${res.status}`;
    if ([10003, 10004, 10005, 33004].includes(body?.retCode)) throw new ExchangeError(`Bybit rejected the API key: ${msg}. Use a read-only key with Contract/Position read access.`, 401);
    throw new ExchangeError(`Bybit: ${msg}`, res.status === 200 ? 400 : res.status);
  }
  return body.result as T;
}

/** Map Bybit closed-PnL records to journal trades (pure, exported for tests). */
export function bybitClosedToTrades(rows: BybitClosed[]): SyncedTrade[] {
  return rows.map((r) => {
    const fees = Number(r.openFee ?? 0) + Number(r.closeFee ?? 0);
    return {
      source: "bybit" as const,
      externalId: `L:${r.orderId}`,
      market: "crypto" as const,
      symbol: r.symbol,
      side: r.side === "Sell" ? ("long" as const) : ("short" as const),
      entryPrice: Number(r.avgEntryPrice),
      exitPrice: Number(r.avgExitPrice),
      quantity: Number(r.closedSize),
      fees: Math.round(fees * 1e8) / 1e8,
      pnl: Number(r.closedPnl), // Bybit's closedPnl is already net of fees
      // createdTime is when the closing record was made; Bybit doesn't return the opening time here
      openedAt: new Date(Number(r.createdTime)).toISOString(),
      closedAt: new Date(Number(r.updatedTime)).toISOString(),
    };
  });
}

export async function syncBybit({ apiKey, apiSecret, sinceMs }: SyncInput): Promise<SyncOutput> {
  const to = Date.now();
  const from = Math.max(sinceMs, to - 729 * DAY); // Bybit keeps closed P/L for 2 years
  const rows: BybitClosed[] = [];
  for (let s = from; s < to; s += WEEK) {
    let cursor = "";
    for (;;) {
      const params: Record<string, string | number> = { category: "linear", startTime: s, endTime: Math.min(s + WEEK - 1, to), limit: 100 };
      if (cursor) params.cursor = cursor;
      const res = await bybitGet<{ list: BybitClosed[]; nextPageCursor?: string }>("/v5/position/closed-pnl", params, apiKey, apiSecret);
      rows.push(...res.list);
      if (!res.nextPageCursor || res.list.length < 100) break;
      cursor = res.nextPageCursor;
    }
  }
  return {
    trades: bybitClosedToTrades(rows),
    warnings: ["Bybit reports each closing order separately, so a position closed in parts shows as several trades. Entry time is approximate."],
    from,
    to,
  };
}
