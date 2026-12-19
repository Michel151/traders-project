// Server-side only: free public sources for the money-flow tabs of Insights. No API keys.
// Every fetch goes through netFetch, so the secure-DNS fallback also helps on blocked networks.
import { netFetch } from "@/lib/sync/exchanges";
import { getCandles, getQuote } from "@/lib/yahoo";
import type { Pt } from "@/lib/insights/types";
import type { CorrAsset, CorrData, CotGroup, CotMarket, Dollar, TopTraders, Unlock, Unlocks, WhaleBias, WhalePosition, Whales, WhaleTx } from "./types";
import { EXCHANGE_WALLETS, dayKey } from "./calc";

const DAY = 86_400;
const UA = { "user-agent": "Mozilla/5.0 (TradeDesk insights)", accept: "application/json" };
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function getJson<T>(url: string, timeoutMs = 20_000): Promise<T> {
  const res = await netFetch(url, { headers: UA }, timeoutMs);
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return (await res.json()) as T;
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await netFetch(url, { method: "POST", body: JSON.stringify(body), headers: { ...UA, "content-type": "application/json" } }, 15_000);
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return (await res.json()) as T;
}

/** Run jobs side by side, at most `limit` at a time. */
async function pool<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const out: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        try {
          out[i] = { status: "fulfilled", value: await fn(items[i]) };
        } catch (reason) {
          out[i] = { status: "rejected", reason };
        }
      }
    }),
  );
  return out;
}

async function binancePrice(symbol: string): Promise<number> {
  const j = await getJson<{ price: string }>(`https://data-api.binance.vision/api/v3/ticker/price?symbol=${symbol}`);
  return Number(j.price);
}

// ================= Whales =================

const BLOCKCHAIR = "https://api.blockchair.com";
const blockchairTime = (s: string) => Date.parse(s.replace(" ", "T") + "Z") / 1000;

/** Bitcoin transactions moving 100+ BTC (Blockchair, free tier without key). */
async function btcWhales(price: number): Promise<WhaleTx[]> {
  const j = await getJson<{ data: { hash: string; time: string; output_total: number }[] }>(
    `${BLOCKCHAIR}/bitcoin/transactions?q=output_total(10000000000..)&s=id(desc)&limit=30`,
  );
  return j.data.map((t) => {
    const amount = t.output_total / 1e8;
    return { chain: "BTC", hash: t.hash, time: blockchairTime(t.time), amount, usd: amount * price, url: `https://mempool.space/tx/${t.hash}` };
  });
}

/** Ethereum transfers of 1,000+ ETH, labelled when an exchange wallet is on either side. */
async function ethWhales(price: number): Promise<WhaleTx[]> {
  const j = await getJson<{ data: { hash: string; time: string; value: string; sender: string; recipient: string }[] }>(
    `${BLOCKCHAIR}/ethereum/transactions?q=value(1000000000000000000000..)&limit=30`,
  );
  return j.data.map((t) => {
    const amount = Number(t.value) / 1e18;
    const fromLabel = EXCHANGE_WALLETS[t.sender?.toLowerCase()];
    const toLabel = EXCHANGE_WALLETS[t.recipient?.toLowerCase()];
    const flow = fromLabel && toLabel ? "internal" : toLabel ? "inflow" : fromLabel ? "outflow" : undefined;
    return {
      chain: "ETH",
      hash: t.hash,
      time: blockchairTime(t.time),
      amount,
      usd: amount * price,
      from: t.sender,
      to: t.recipient,
      fromLabel,
      toLabel,
      flow,
      url: `https://etherscan.io/tx/${t.hash}`,
    } satisfies WhaleTx;
  });
}

// --- Hyperliquid: on-chain perps, every trader's positions are public ---

const HL_INFO = "https://api.hyperliquid.xyz/info";
type HlRow = { ethAddress: string; accountValue: string; displayName?: string | null; windowPerformances: [string, { pnl: string; roi: string; vlm: string }][] };
let hlBoard: { at: number; rows: { address: string; name?: string; accountValue: number; monthPnl: number; allTimePnl: number }[] } | undefined;

/** The leaderboard file is large, so it is kept for an hour. Picks big accounts with the best month. */
async function hlTopTraders(n: number) {
  if (!hlBoard || Date.now() - hlBoard.at > 3600_000) {
    const j = await getJson<{ leaderboardRows: HlRow[] }>("https://stats-data.hyperliquid.xyz/Mainnet/leaderboard", 45_000);
    const perf = (r: HlRow, w: string) => Number(r.windowPerformances.find(([k]) => k === w)?.[1]?.pnl ?? 0);
    const rows = j.leaderboardRows
      .map((r) => ({ address: r.ethAddress, name: r.displayName ?? undefined, accountValue: Number(r.accountValue), monthPnl: perf(r, "month"), allTimePnl: perf(r, "allTime") }))
      .filter((r) => r.accountValue >= 1_000_000 && r.monthPnl > 0 && r.allTimePnl > 0)
      .sort((a, b) => b.monthPnl - a.monthPnl)
      .slice(0, 60);
    hlBoard = { at: Date.now(), rows };
  }
  return hlBoard.rows.slice(0, n);
}

type HlState = {
  assetPositions: { position: { coin: string; szi: string; entryPx: string; positionValue: string; unrealizedPnl: string; leverage?: { value: number }; liquidationPx: string | null } }[];
};

async function hlWhales(): Promise<{ traders: number; positions: WhalePosition[]; bias: WhaleBias[] }> {
  const top = await hlTopTraders(30);
  const states = await pool(top, 6, (t) => postJson<HlState>(HL_INFO, { type: "clearinghouseState", user: t.address }));
  const positions: WhalePosition[] = [];
  states.forEach((s, i) => {
    if (s.status !== "fulfilled") return;
    const t = top[i];
    for (const { position: p } of s.value.assetPositions ?? []) {
      const size = Number(p.szi);
      if (!size) continue;
      positions.push({
        address: t.address,
        name: t.name,
        accountValue: t.accountValue,
        monthPnl: t.monthPnl,
        allTimePnl: t.allTimePnl,
        coin: p.coin,
        side: size > 0 ? "long" : "short",
        size: Math.abs(size),
        notional: Math.abs(Number(p.positionValue)),
        entry: Number(p.entryPx),
        leverage: p.leverage?.value ?? 1,
        liquidation: p.liquidationPx ? Number(p.liquidationPx) : undefined,
        pnl: Number(p.unrealizedPnl),
      });
    }
  });
  const ok = states.filter((s) => s.status === "fulfilled").length;
  if (!ok && top.length) throw new Error("could not read any trader positions");
  const by = new Map<string, WhaleBias>();
  for (const p of positions) {
    const b = by.get(p.coin) ?? { coin: p.coin, longUsd: 0, shortUsd: 0, longs: 0, shorts: 0 };
    if (p.side === "long") {
      b.longUsd += p.notional;
      b.longs++;
    } else {
      b.shortUsd += p.notional;
      b.shorts++;
    }
    by.set(p.coin, b);
  }
  return {
    traders: ok,
    positions: positions.sort((a, b) => b.notional - a.notional),
    bias: [...by.values()].sort((a, b) => b.longUsd + b.shortUsd - (a.longUsd + a.shortUsd)),
  };
}

export async function whales(): Promise<{ data: Whales; errors: string[] }> {
  const errors: string[] = [];
  const [btcP, ethP] = await Promise.allSettled([binancePrice("BTCUSDT"), binancePrice("ETHUSDT")]);
  const prices = { BTC: btcP.status === "fulfilled" ? btcP.value : undefined, ETH: ethP.status === "fulfilled" ? ethP.value : undefined };
  if (!prices.BTC || !prices.ETH) errors.push("Prices (Binance): could not load, USD values may be missing");
  const [btc, eth, hl] = await Promise.allSettled([btcWhales(prices.BTC ?? 0), ethWhales(prices.ETH ?? 0), hlWhales()]);
  const txs: WhaleTx[] = [];
  if (btc.status === "fulfilled") txs.push(...btc.value);
  else errors.push(`BTC whale transfers (Blockchair): ${msg(btc.reason)}`);
  if (eth.status === "fulfilled") txs.push(...eth.value);
  else errors.push(`ETH whale transfers (Blockchair): ${msg(eth.reason)}`);
  if (hl.status === "rejected") errors.push(`Whale positions (Hyperliquid): ${msg(hl.reason)}`);
  const h = hl.status === "fulfilled" ? hl.value : { traders: 0, positions: [], bias: [] };
  return { data: { txs: txs.sort((a, b) => b.time - a.time), prices, ...h }, errors };
}

// ================= Smart money =================

const FAPI = "https://fapi.binance.com/futures/data";
export const TOP_TRADER_SYMBOLS = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "XRPUSDT", "BNBUSDT", "DOGEUSDT"];
type Ratio = { longShortRatio: string; longAccount: string; shortAccount: string; timestamp: number };

async function topTraders(symbol: string): Promise<TopTraders> {
  const q = (kind: string, period: string, limit: number) => getJson<Ratio[]>(`${FAPI}/${kind}?symbol=${symbol}&period=${period}&limit=${limit}`);
  const [pos, acc, crowd, posHist, crowdHist] = await Promise.all([
    q("topLongShortPositionRatio", "1h", 1),
    q("topLongShortAccountRatio", "1h", 1),
    q("globalLongShortAccountRatio", "1h", 1),
    q("topLongShortPositionRatio", "1d", 30),
    q("globalLongShortAccountRatio", "1d", 30),
  ]);
  const crowdByDay = new Map(crowdHist.map((r) => [dayKey(r.timestamp / 1000), Number(r.longShortRatio)]));
  return {
    symbol,
    topPosition: Number(pos.at(-1)?.longShortRatio),
    topAccount: Number(acc.at(-1)?.longShortRatio),
    crowd: Number(crowd.at(-1)?.longShortRatio),
    topLongPct: Number(pos.at(-1)?.longAccount) * 100,
    crowdLongPct: Number(crowd.at(-1)?.longAccount) * 100,
    history: posHist.map((r) => ({ time: dayKey(r.timestamp / 1000), top: Number(r.longShortRatio), crowd: crowdByDay.get(dayKey(r.timestamp / 1000)) ?? NaN })),
  };
}

type CotDef = { code: string; name: string; group: CotGroup; pair?: string; invert?: boolean; disagg?: boolean };
export const COT_MARKETS: CotDef[] = [
  { code: "099741", name: "Euro", group: "Forex", pair: "EURUSD" },
  { code: "096742", name: "British pound", group: "Forex", pair: "GBPUSD" },
  { code: "097741", name: "Japanese yen", group: "Forex", pair: "USDJPY", invert: true },
  { code: "232741", name: "Australian dollar", group: "Forex", pair: "AUDUSD" },
  { code: "090741", name: "Canadian dollar", group: "Forex", pair: "USDCAD", invert: true },
  { code: "092741", name: "Swiss franc", group: "Forex", pair: "USDCHF", invert: true },
  { code: "112741", name: "New Zealand dollar", group: "Forex", pair: "NZDUSD" },
  { code: "095741", name: "Mexican peso", group: "Forex", pair: "USDMXN", invert: true },
  { code: "098662", name: "US dollar index", group: "Forex", pair: "DXY" },
  { code: "088691", name: "Gold", group: "Metals", pair: "XAUUSD", disagg: true },
  { code: "084691", name: "Silver", group: "Metals", pair: "XAGUSD", disagg: true },
  { code: "133741", name: "Bitcoin (CME)", group: "Crypto", pair: "BTCUSD" },
  { code: "146021", name: "Ether (CME)", group: "Crypto", pair: "ETHUSD" },
  { code: "13874A", name: "S&P 500 e-mini", group: "Index", pair: "SPX" },
  { code: "209742", name: "Nasdaq-100 mini", group: "Index", pair: "NDX" },
];

type CotRow = Record<string, string>;
const CFTC = "https://publicreporting.cftc.gov/resource";

async function cotQuery(dataset: string, fields: string[], codes: string[], since: string): Promise<CotRow[]> {
  const where = `cftc_contract_market_code in(${codes.map((c) => `'${c}'`).join(",")}) AND report_date_as_yyyy_mm_dd > '${since}'`;
  const params = new URLSearchParams({
    $select: ["cftc_contract_market_code", "report_date_as_yyyy_mm_dd", "open_interest_all", ...fields].join(","),
    $where: where,
    $order: "report_date_as_yyyy_mm_dd ASC",
    $limit: "5000",
  });
  return getJson<CotRow[]>(`${CFTC}/${dataset}.json?${params}`, 30_000);
}

/** Weekly CFTC Commitments of Traders (public domain). ~1 year of history for the trend and extremes. */
async function cot(): Promise<CotMarket[]> {
  const since = new Date(Date.now() - 380 * DAY * 1000).toISOString().slice(0, 10);
  const fin = COT_MARKETS.filter((m) => !m.disagg);
  const dis = COT_MARKETS.filter((m) => m.disagg);
  const [a, b] = await Promise.all([
    cotQuery("gpe5-46if", ["lev_money_positions_long", "lev_money_positions_short", "asset_mgr_positions_long", "asset_mgr_positions_short"], fin.map((m) => m.code), since),
    cotQuery("72hh-3qpy", ["m_money_positions_long_all", "m_money_positions_short_all"], dis.map((m) => m.code), since),
  ]);
  const n = (r: CotRow, k: string) => Number(r[k] ?? 0);
  const out: CotMarket[] = [];
  for (const m of COT_MARKETS) {
    const rows = (m.disagg ? b : a).filter((r) => r.cftc_contract_market_code === m.code);
    if (!rows.length) continue;
    const history = rows.map((r) => ({
      time: dayKey(Date.parse(r.report_date_as_yyyy_mm_dd.slice(0, 10) + "T00:00:00Z") / 1000),
      specNet: m.disagg ? n(r, "m_money_positions_long_all") - n(r, "m_money_positions_short_all") : n(r, "lev_money_positions_long") - n(r, "lev_money_positions_short"),
      instNet: m.disagg ? undefined : n(r, "asset_mgr_positions_long") - n(r, "asset_mgr_positions_short"),
    }));
    const lastRow = rows[rows.length - 1];
    out.push({
      code: m.code,
      name: m.name,
      group: m.group,
      pair: m.pair,
      invert: m.invert,
      speculator: m.disagg ? "Managed money" : "Leveraged funds",
      date: history[history.length - 1].time,
      openInterest: n(lastRow, "open_interest_all"),
      history,
    });
  }
  return out;
}

export async function smartMoney() {
  const errors: string[] = [];
  const [tt, c] = await Promise.allSettled([pool(TOP_TRADER_SYMBOLS, 3, topTraders), cot()]);
  const topTradersOk: TopTraders[] = [];
  if (tt.status === "fulfilled")
    tt.value.forEach((r, i) => {
      if (r.status === "fulfilled") topTradersOk.push(r.value);
      else errors.push(`Top traders ${TOP_TRADER_SYMBOLS[i]} (Binance futures): ${msg(r.reason)}`);
    });
  if (c.status === "rejected") errors.push(`Commitments of Traders (CFTC): ${msg(c.reason)}`);
  return { data: { topTraders: topTradersOk, cot: c.status === "fulfilled" ? c.value : [] }, errors };
}

// ================= Correlation =================

export const CORR_ASSETS: (CorrAsset & { src: "binance" | "yahoo"; symbol: string })[] = [
  { id: "BTC", name: "Bitcoin", group: "Crypto", src: "binance", symbol: "BTCUSDT" },
  { id: "ETH", name: "Ether", group: "Crypto", src: "binance", symbol: "ETHUSDT" },
  { id: "SOL", name: "Solana", group: "Crypto", src: "binance", symbol: "SOLUSDT" },
  { id: "DXY", name: "US dollar index", group: "Macro", src: "yahoo", symbol: "DX-Y.NYB" },
  { id: "GOLD", name: "Gold", group: "Macro", src: "yahoo", symbol: "GC=F" },
  { id: "SPX", name: "S&P 500", group: "Macro", src: "yahoo", symbol: "^GSPC" },
  { id: "NDX", name: "Nasdaq", group: "Macro", src: "yahoo", symbol: "^IXIC" },
  { id: "US10Y", name: "US 10Y yield", group: "Macro", src: "yahoo", symbol: "^TNX" },
  { id: "OIL", name: "Crude oil", group: "Macro", src: "yahoo", symbol: "CL=F" },
  { id: "EURUSD", name: "EUR/USD", group: "Forex", src: "yahoo", symbol: "EURUSD=X" },
  { id: "GBPUSD", name: "GBP/USD", group: "Forex", src: "yahoo", symbol: "GBPUSD=X" },
  { id: "USDJPY", name: "USD/JPY", group: "Forex", src: "yahoo", symbol: "USDJPY=X" },
  { id: "AUDUSD", name: "AUD/USD", group: "Forex", src: "yahoo", symbol: "AUDUSD=X" },
];

async function dailyCloses(a: (typeof CORR_ASSETS)[number]): Promise<Pt[]> {
  if (a.src === "binance") {
    const k = await getJson<[number, string, string, string, string][]>(`https://data-api.binance.vision/api/v3/klines?symbol=${a.symbol}&interval=1d&limit=400`);
    return k.map((r) => ({ time: dayKey(r[0] / 1000), value: Number(r[4]) }));
  }
  const c = await getCandles(a.symbol, "1d", true);
  return c.slice(-400).map((r) => ({ time: dayKey(r.time), value: r.close }));
}

export async function correlation(): Promise<{ data: CorrData; errors: string[] }> {
  const res = await pool(CORR_ASSETS, 5, dailyCloses);
  const closes: Record<string, Pt[]> = {};
  const errors: string[] = [];
  res.forEach((r, i) => {
    if (r.status === "fulfilled" && r.value.length) closes[CORR_ASSETS[i].id] = r.value;
    else errors.push(`${CORR_ASSETS[i].name}: ${r.status === "rejected" ? msg(r.reason) : "no data"}`);
  });
  return { data: { assets: CORR_ASSETS.filter((a) => closes[a.id]).map(({ id, name, group }) => ({ id, name, group })), closes }, errors };
}

// ================= Token unlocks =================

type LlamaEvent = { timestamp: number; noOfTokens?: number[]; description?: string; category?: string; unlockType?: string };
type LlamaProtocol = {
  name: string;
  token?: string;
  gecko_id?: string;
  mcap?: number;
  tokenPrice?: { price?: number; symbol?: string }[];
  events?: LlamaEvent[];
};

/** Turn DefiLlama's emissions index into a flat list of unlock events between `from` and `to` (unix s). Pure, exported for tests. */
export function parseUnlocks(protocols: LlamaProtocol[], from: number, to: number): Unlock[] {
  const out: Unlock[] = [];
  for (const p of protocols) {
    const price = p.tokenPrice?.[0]?.price;
    const symbol = p.tokenPrice?.[0]?.symbol ?? p.name;
    // events can repeat (one per allocation); merge same-day events of the same kind
    const merged = new Map<string, Unlock>();
    for (const e of p.events ?? []) {
      if (!(e.timestamp >= from && e.timestamp <= to) || !e.noOfTokens?.length) continue;
      const linear = e.noOfTokens.length > 1 || /linear|per (day|week|month)/i.test(`${e.unlockType ?? ""} ${e.description ?? ""}`);
      const tokens = Math.max(0, linear ? e.noOfTokens[e.noOfTokens.length - 1] : e.noOfTokens[0]);
      if (!tokens) continue;
      const kind = linear ? "linear" : "cliff";
      const key = `${dayKey(e.timestamp)}|${kind}`;
      const prev = merged.get(key);
      const desc = e.category ?? e.description?.replace(/\{[^}]*\}/g, "").replace(/\s+/g, " ").trim();
      if (prev) {
        prev.tokens += tokens;
        if (desc && prev.description && !prev.description.includes(desc) && prev.description.length < 120) prev.description += `, ${desc}`;
      } else merged.set(key, { name: p.name, symbol, time: e.timestamp, tokens, kind, description: desc, mcap: p.mcap, price });
    }
    for (const u of merged.values()) {
      if (price) u.usd = u.tokens * price;
      if (u.usd && p.mcap) u.pctOfMcap = (u.usd / p.mcap) * 100;
      out.push(u);
    }
  }
  return out.sort((a, b) => a.time - b.time);
}

export async function unlocks(): Promise<{ data: Unlocks; errors: string[] }> {
  const j = await getJson<{ data: LlamaProtocol[] }>("https://defillama-datasets.llama.fi/emissionsIndex", 90_000).catch((e: unknown) => {
    throw new Error(`Token unlocks (DefiLlama): ${msg(e)}`);
  });
  const now = Date.now() / 1000;
  const events = parseUnlocks(j.data ?? [], now - 7 * DAY, now + 90 * DAY).filter((u) => (u.usd ?? 0) >= 100_000 || u.usd === undefined);
  return { data: { events, source: "DefiLlama unlocks" }, errors: [] };
}

// ================= Dollar (USD / USDT) =================

async function stableSupply(id: number): Promise<Pt[]> {
  const rows = await getJson<{ date: string; totalCirculatingUSD?: { peggedUSD?: number } }[]>(`https://stablecoins.llama.fi/stablecoincharts/all?stablecoin=${id}`);
  return rows
    .slice(-400)
    .map((x) => ({ time: dayKey(Number(x.date)), value: x.totalCirculatingUSD?.peggedUSD ?? 0 }))
    .filter((p) => p.value > 0);
}

const yahooDaily = async (s: string) => (await getCandles(s, "1d", true)).slice(-400).map((c) => ({ time: dayKey(c.time), value: c.close }));

export async function dollar(): Promise<{ data: Dollar; errors: string[] }> {
  const jobs = {
    dxy: () => yahooDaily("DX-Y.NYB"),
    us10y: () => yahooDaily("^TNX"),
    usdt: () => stableSupply(1),
    usdc: () => stableSupply(2),
    dom: async () => (await getJson<{ data: { market_cap_percentage: Record<string, number> } }>("https://api.coingecko.com/api/v3/global")).data.market_cap_percentage.usdt,
    peg: async () => {
      const j = await getJson<{ error: string[]; result: Record<string, { c: [string, string] }> }>("https://api.kraken.com/0/public/Ticker?pair=USDTUSD");
      const first = Object.values(j.result ?? {})[0];
      if (!first) throw new Error(j.error?.[0] ?? "no ticker");
      return Number(first.c[0]);
    },
    idr: async () => {
      const [t, q] = await Promise.all([getJson<{ ticker: { last: string } }>("https://indodax.com/api/ticker/usdtidr"), getQuote("IDR=X")]);
      const usdtIdr = Number(t.ticker.last);
      return { usdtIdr, usdIdr: q.last, premium: (usdtIdr / q.last - 1) * 100 };
    },
  };
  const labels: Record<keyof typeof jobs, string> = {
    dxy: "US dollar index (Yahoo)",
    us10y: "US 10Y yield (Yahoo)",
    usdt: "USDT supply (DefiLlama)",
    usdc: "USDC supply (DefiLlama)",
    dom: "USDT dominance (CoinGecko)",
    peg: "USDT/USD price (Kraken)",
    idr: "USDT/IDR (Indodax)",
  };
  const keys = Object.keys(jobs) as (keyof typeof jobs)[];
  const res = await Promise.allSettled(keys.map((k) => jobs[k]()));
  const errors: string[] = [];
  const got = Object.fromEntries(
    res.map((r, i) => {
      if (r.status === "rejected") errors.push(`${labels[keys[i]]}: ${msg(r.reason)}`);
      return [keys[i], r.status === "fulfilled" ? r.value : undefined];
    }),
  ) as { [K in keyof typeof jobs]?: Awaited<ReturnType<(typeof jobs)[K]>> };
  return {
    data: { dxy: got.dxy ?? [], us10y: got.us10y ?? [], usdt: got.usdt ?? [], usdc: got.usdc ?? [], usdtDominance: got.dom, usdtPeg: got.peg, idr: got.idr },
    errors,
  };
}
