// Server-side only: signed, read-only requests to Binance USDⓈ-M Futures and Bybit (linear).
// API keys are passed in per request and never stored or logged on the server.
import { createHmac } from "node:crypto";
import { fillsToTrades, type Fill, type SyncedTrade } from "./positions";
import { fetchViaSecureDns, looksBlocked } from "./secureDns";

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

/** Explain a low-level network failure (DNS block, reset, timeout, TLS) in plain words. */
export function explainNetworkError(e: unknown, host: string): string {
  const err = e as { cause?: { code?: string; message?: string }; code?: string; message?: string; name?: string };
  const code = err?.cause?.code ?? err?.code ?? "";
  const detail = err?.cause?.message ?? err?.message ?? String(e);
  if (code === "ENOTFOUND" || code === "EAI_AGAIN")
    return `Your computer could not find ${host} (DNS: ${code}). Your internet provider may be blocking it. Try changing your Windows DNS to 1.1.1.1 or 8.8.8.8, or turn on a VPN for the whole PC, then sync again.`;
  if (code === "ECONNRESET" || code === "ECONNREFUSED" || code === "EPIPE")
    return `The connection to ${host} was cut (${code}). This usually means the internet provider or a firewall blocks it. Try a VPN for the whole PC (not only a browser extension) or another network, then sync again.`;
  if (code === "UND_ERR_CONNECT_TIMEOUT" || code === "ETIMEDOUT" || err?.name === "TimeoutError")
    return `Connecting to ${host} timed out (${code || "timeout"}). The site may be blocked on this network. Try a VPN for the whole PC or another network.`;
  if (/certificate|self.signed|CERT_|SSL|TLS/i.test(code + detail))
    return `The secure connection to ${host} was intercepted (${code || "TLS error"}). Your provider or antivirus may be redirecting it. Try a VPN or another network.`;
  return `Could not reach ${host}: ${code || detail}.`;
}

/** Hosts where the normal route failed and secure DNS worked: go straight to secure DNS next time. */
const useSecureDns = new Set<string>();

/**
 * fetch with a fallback for blocked networks: if the normal connection fails the way DNS blocking does
 * (e.g. ERR_TLS_CERT_ALTNAME_INVALID from an ISP block page), retry through secure DNS.
 */
export async function netFetch(url: string, init: { method?: string; body?: string; headers?: Record<string, string>; cache?: RequestCache }, timeoutMs = 20_000): Promise<Response> {
  const host = new URL(url).host;
  if (!useSecureDns.has(host)) {
    try {
      return await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      if (!looksBlocked(e)) throw new ExchangeError(explainNetworkError(e, host), 502);
      try {
        const res = await fetchViaSecureDns(url, { method: init.method, headers: init.headers, body: init.body }, timeoutMs);
        useSecureDns.add(host);
        return res;
      } catch (e2) {
        throw new ExchangeError(`${explainNetworkError(e, host)} (The secure DNS workaround also failed: ${explainNetworkError(e2, host)})`, 502);
      }
    }
  }
  try {
    return await fetchViaSecureDns(url, { method: init.method, headers: init.headers, body: init.body }, timeoutMs);
  } catch (e) {
    useSecureDns.delete(host);
    throw new ExchangeError(explainNetworkError(e, host), 502);
  }
}

/** Quick reachability check of the exchange hosts from this server (no keys needed). */
export async function diagnose() {
  const targets = [
    { name: "Binance Futures API", url: "https://fapi.binance.com/fapi/v1/time" },
    { name: "Binance public data (charts)", url: "https://data-api.binance.vision/api/v3/time" },
    { name: "Bybit API", url: "https://api.bybit.com/v5/market/time" },
    { name: "Bybit API (backup host)", url: "https://api.bytick.com/v5/market/time" },
  ];
  return Promise.all(
    targets.map(async (t) => {
      const started = Date.now();
      const host = new URL(t.url).host;
      try {
        const res = await netFetch(t.url, { cache: "no-store" }, 10_000);
        const ms = Date.now() - started;
        const via = useSecureDns.has(host) ? " via secure DNS (your network blocks the normal route)" : "";
        if (res.status === 451 || res.status === 403)
          return { ...t, ok: false, message: `HTTP ${res.status}${via}: the exchange refuses this location. Use a VPN set to another country, or run the app elsewhere.` };
        return { ...t, ok: res.ok, message: res.ok ? `OK (${ms} ms)${via}` : `HTTP ${res.status}${via}` };
      } catch (e) {
        return { ...t, ok: false, message: e instanceof ExchangeError ? e.message : explainNetworkError(e, host) };
      }
    }),
  );
}

// ---------------- Binance USDⓈ-M Futures ----------------

const BINANCE_FAPI = "https://fapi.binance.com";

async function binanceGet<T>(path: string, params: Record<string, string | number>, key: string, secret: string): Promise<T> {
  const qs = new URLSearchParams({ ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])), recvWindow: "10000", timestamp: String(Date.now()) });
  const sig = createHmac("sha256", secret).update(qs.toString()).digest("hex");
  const res = await netFetch(`${BINANCE_FAPI}${path}?${qs}&signature=${sig}`, { headers: { "X-MBX-APIKEY": key }, cache: "no-store" });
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

// api.bytick.com is Bybit's official backup host for networks where api.bybit.com is blocked
const BYBIT_HOSTS = ["https://api.bybit.com", "https://api.bytick.com"];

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
  const init = { headers: { "X-BAPI-API-KEY": key, "X-BAPI-TIMESTAMP": ts, "X-BAPI-RECV-WINDOW": recv, "X-BAPI-SIGN": sign }, cache: "no-store" as const };
  let res: Response | null = null;
  let lastErr: unknown = null;
  for (const host of BYBIT_HOSTS) {
    try {
      res = await netFetch(`${host}${path}?${qs}`, init);
      break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (!res) throw lastErr;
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
