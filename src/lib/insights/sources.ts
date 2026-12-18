// Server-side only: free public sources for the crypto insights page. No API keys.
// Every fetch goes through netFetch, so the secure-DNS fallback also helps here on blocked networks.
import { netFetch } from "@/lib/sync/exchanges";
import type { Derivatives, EtfDay, EtfFlows, FearGreed, MarketOverview, OnChain, Pt } from "./types";

const DAY = 86_400;
const UA = { "user-agent": "Mozilla/5.0 (TradeDesk insights)", accept: "application/json,text/html;q=0.9" };

async function getJson<T>(url: string): Promise<T> {
  const res = await netFetch(url, { headers: UA }, 15_000);
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return (await res.json()) as T;
}

async function getText(url: string): Promise<string> {
  const res = await netFetch(url, { headers: UA }, 15_000);
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return res.text();
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const dayStart = (sec: number) => Math.floor(sec / DAY) * DAY;
const isoDay = (iso: string) => dayStart(Date.parse(iso.slice(0, 10) + "T00:00:00Z") / 1000);

/** Run loaders side by side; keep what worked and collect readable errors for the rest. */
async function settle<T extends Record<string, unknown>>(jobs: { [K in keyof T]: () => Promise<T[K]> }, labels: Record<keyof T, string>) {
  const keys = Object.keys(jobs) as (keyof T)[];
  const out = await Promise.allSettled(keys.map((k) => jobs[k]()));
  const data = {} as Partial<T>;
  const errors: string[] = [];
  out.forEach((r, i) => {
    if (r.status === "fulfilled") data[keys[i]] = r.value;
    else errors.push(`${labels[keys[i]]}: ${msg(r.reason)}`);
  });
  return { data, errors };
}

// ---------- Fear & Greed (alternative.me) ----------

export async function fearGreed(): Promise<FearGreed> {
  const j = await getJson<{ data: { value: string; value_classification: string; timestamp: string }[] }>("https://api.alternative.me/fng/?limit=730");
  const history = j.data.map((d) => ({ time: dayStart(Number(d.timestamp)), value: Number(d.value) })).sort((a, b) => a.time - b.time);
  return { history, value: Number(j.data[0]?.value ?? NaN), label: j.data[0]?.value_classification ?? "" };
}

// ---------- ETF flows ----------

/** BTC spot ETF flows from TFTC's open JSON (figures by SoSoValue). Amounts in USD. */
async function btcEtfTftc(): Promise<EtfFlows> {
  const j = await getJson<{ days: { date: string; netFlowUsd: number; totalNetAssetsUsd?: number | null; perEtfUsd?: Record<string, number> | null }[] }>(
    "https://www.tftc.io/bitcoin-etf-flows/data.json",
  );
  const days: EtfDay[] = j.days.map((d) => ({ time: isoDay(d.date), net: d.netFlowUsd, perFund: d.perEtfUsd ?? {}, aum: d.totalNetAssetsUsd ?? undefined }));
  return { asset: "BTC", days, source: "tftc.io/bitcoin-etf-flows", credit: "Data provided by SoSoValue, via The Commoner Bitcoin ETF Tracker by TFTC (CC BY 4.0)" };
}

const MONTHS: Record<string, number> = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
const cellText = (html: string) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .trim();

/** "(95.1)" -> -95.1, "1,373.8" -> 1373.8, "-" or "" -> undefined. Farside figures are US$ millions. */
export function parseFarsideNumber(s: string): number | undefined {
  const t = s.replace(/,/g, "").trim();
  if (!t || t === "-") return undefined;
  const neg = /^\(.*\)$/.test(t);
  const n = Number(t.replace(/[()]/g, ""));
  return Number.isFinite(n) ? (neg ? -n : n) : undefined;
}

/** Parse a Farside "all data" flow table (BTC or ETH) into daily USD flows. Exported for tests. */
export function parseFarside(html: string): EtfDay[] {
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => cellText(c[1])));
  // ticker header: the row that ends with "Total" and is mostly 3-5 capital letters
  const header = rows.find((r) => r[r.length - 1] === "Total" && r.filter((c) => /^[A-Z]{3,5}$/.test(c)).length >= 3);
  const days: EtfDay[] = [];
  for (const r of rows) {
    const m = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})$/.exec(r[0] ?? "");
    if (!m || MONTHS[m[2]] === undefined) continue;
    const time = Date.UTC(Number(m[3]), MONTHS[m[2]], Number(m[1])) / 1000;
    const total = parseFarsideNumber(r[r.length - 1]);
    if (total === undefined) continue;
    const perFund: Record<string, number> = {};
    if (header) {
      // align from the right: the last column is Total in both rows
      for (let k = 1; k < r.length - 1; k++) {
        const name = header[header.length - (r.length - k)];
        const v = parseFarsideNumber(r[k]);
        if (name && /^[A-Z]{3,5}$/.test(name) && v !== undefined) perFund[name] = v * 1e6;
      }
    }
    days.push({ time, net: total * 1e6, perFund });
  }
  return days.sort((a, b) => a.time - b.time);
}

async function etfFarside(asset: "BTC" | "ETH"): Promise<EtfFlows> {
  const url = asset === "BTC" ? "https://farside.co.uk/bitcoin-etf-flow-all-data/" : "https://farside.co.uk/ethereum-etf-flow-all-data/";
  const days = parseFarside(await getText(url));
  if (days.length === 0) throw new Error("farside.co.uk table could not be read");
  return { asset, days, source: url.replace("https://", ""), credit: "Data: Farside Investors" };
}

export async function etfFlows() {
  return settle<{ btc: EtfFlows; eth: EtfFlows }>(
    {
      btc: async () => {
        try {
          return await btcEtfTftc();
        } catch {
          return etfFarside("BTC");
        }
      },
      eth: () => etfFarside("ETH"),
    },
    { btc: "Bitcoin ETF flows", eth: "Ether ETF flows" },
  );
}

// ---------- Derivatives (Binance USDⓈ-M public data) ----------

const FAPI = "https://fapi.binance.com";

export async function derivatives(symbol: string): Promise<Derivatives> {
  const q = `symbol=${encodeURIComponent(symbol)}`;
  const [premium, funding, oi, ls, taker, klines] = await Promise.all([
    getJson<{ lastFundingRate: string; nextFundingTime: number }>(`${FAPI}/fapi/v1/premiumIndex?${q}`),
    getJson<{ fundingTime: number; fundingRate: string }[]>(`${FAPI}/fapi/v1/fundingRate?${q}&limit=270`),
    getJson<{ sumOpenInterestValue: string; timestamp: number }[]>(`${FAPI}/futures/data/openInterestHist?${q}&period=1d&limit=30`),
    getJson<{ longShortRatio: string; timestamp: number }[]>(`${FAPI}/futures/data/globalLongShortAccountRatio?${q}&period=1d&limit=30`),
    getJson<{ buySellRatio: string; timestamp: number }[]>(`${FAPI}/futures/data/takerlongshortRatio?${q}&period=1d&limit=30`),
    getJson<[number, string, string, string, string][]>(`${FAPI}/fapi/v1/klines?${q}&interval=1d&limit=90`),
  ]);
  const pts = <T,>(rows: T[], t: (r: T) => number, v: (r: T) => number): Pt[] => rows.map((r) => ({ time: t(r), value: v(r) })).sort((a, b) => a.time - b.time);
  return {
    symbol,
    fundingNow: Number(premium.lastFundingRate),
    nextFundingTime: premium.nextFundingTime,
    funding: pts(funding, (r) => Math.floor(r.fundingTime / 1000), (r) => Number(r.fundingRate)),
    openInterest: pts(oi, (r) => dayStart(r.timestamp / 1000), (r) => Number(r.sumOpenInterestValue)),
    longShort: pts(ls, (r) => dayStart(r.timestamp / 1000), (r) => Number(r.longShortRatio)),
    taker: pts(taker, (r) => dayStart(r.timestamp / 1000), (r) => Number(r.buySellRatio)),
    price: pts(klines, (r) => Math.floor(r[0] / 1000), (r) => Number(r[4])),
  };
}

export async function derivativesBoth() {
  return settle<{ btc: Derivatives; eth: Derivatives }>({ btc: () => derivatives("BTCUSDT"), eth: () => derivatives("ETHUSDT") }, { btc: "BTC futures data", eth: "ETH futures data" });
}

// ---------- On-chain ----------

/** Coin Metrics community API: free, no key, non-commercial licence (CC BY-NC 4.0). */
async function coinMetrics(asset: string, metric: string, days = 730): Promise<Pt[]> {
  const start = new Date(Date.now() - days * DAY * 1000).toISOString().slice(0, 10);
  const j = await getJson<{ data: Record<string, string>[] }>(
    `https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=${asset}&metrics=${metric}&frequency=1d&start_time=${start}&page_size=10000`,
  );
  return j.data.filter((d) => d[metric] !== undefined && d[metric] !== null).map((d) => ({ time: isoDay(d.time), value: Number(d[metric]) }));
}

const MEMPOOL = "https://mempool.space/api";

export async function onChain() {
  const r = await settle<{
    mvrv: Pt[];
    activeAddresses: Pt[];
    ethActiveAddresses: Pt[];
    hashrate: Pt[];
    fees: OnChain["fees"];
    mempool: OnChain["mempool"];
    difficulty: OnChain["difficulty"];
  }>(
    {
      mvrv: () => coinMetrics("btc", "CapMVRVCur"),
      activeAddresses: () => coinMetrics("btc", "AdrActCnt", 365),
      ethActiveAddresses: () => coinMetrics("eth", "AdrActCnt", 365),
      hashrate: async () => {
        const j = await getJson<{ hashrates: { timestamp: number; avgHashrate: number }[] }>(`${MEMPOOL}/v1/mining/hashrate/1y`);
        return j.hashrates.map((h) => ({ time: dayStart(h.timestamp), value: h.avgHashrate / 1e18 }));
      },
      fees: async () => {
        const f = await getJson<{ fastestFee: number; halfHourFee: number; hourFee: number; economyFee: number }>(`${MEMPOOL}/v1/fees/recommended`);
        return { fastest: f.fastestFee, halfHour: f.halfHourFee, hour: f.hourFee, economy: f.economyFee };
      },
      mempool: async () => {
        const m = await getJson<{ count: number; vsize: number }>(`${MEMPOOL}/mempool`);
        return { count: m.count, vsizeMB: m.vsize / 1e6 };
      },
      difficulty: async () => {
        const d = await getJson<{ progressPercent: number; difficultyChange: number; remainingBlocks: number; estimatedRetargetDate: number }>(`${MEMPOOL}/v1/difficulty-adjustment`);
        return { progress: d.progressPercent, change: d.difficultyChange, remainingBlocks: d.remainingBlocks, retargetTime: d.estimatedRetargetDate };
      },
    },
    {
      mvrv: "MVRV (Coin Metrics)",
      activeAddresses: "BTC active addresses (Coin Metrics)",
      ethActiveAddresses: "ETH active addresses (Coin Metrics)",
      hashrate: "Hashrate (mempool.space)",
      fees: "Fees (mempool.space)",
      mempool: "Mempool (mempool.space)",
      difficulty: "Difficulty (mempool.space)",
    },
  );
  const d = r.data;
  const data: OnChain = {
    mvrv: d.mvrv ?? [],
    activeAddresses: d.activeAddresses ?? [],
    ethActiveAddresses: d.ethActiveAddresses ?? [],
    hashrate: d.hashrate ?? [],
    fees: d.fees,
    mempool: d.mempool,
    difficulty: d.difficulty,
  };
  return { data, errors: r.errors };
}

// ---------- Market overview ----------

export async function market() {
  const r = await settle<{ global: { data: { total_market_cap: { usd: number }; market_cap_change_percentage_24h_usd: number; market_cap_percentage: Record<string, number> } }; stable: Pt[] }>(
    {
      global: () => getJson("https://api.coingecko.com/api/v3/global"),
      stable: async () => {
        const rows = await getJson<{ date: string; totalCirculatingUSD?: { peggedUSD?: number } }[]>("https://stablecoins.llama.fi/stablecoincharts/all");
        return rows.slice(-730).map((x) => ({ time: dayStart(Number(x.date)), value: x.totalCirculatingUSD?.peggedUSD ?? 0 })).filter((p) => p.value > 0);
      },
    },
    { global: "Market cap (CoinGecko)", stable: "Stablecoin supply (DefiLlama)" },
  );
  const g = r.data.global?.data;
  const data: MarketOverview = {
    totalMcap: g?.total_market_cap.usd,
    mcapChange24h: g?.market_cap_change_percentage_24h_usd,
    btcDominance: g?.market_cap_percentage.btc,
    ethDominance: g?.market_cap_percentage.eth,
    stablecoins: r.data.stable ?? [],
  };
  return { data, errors: r.errors };
}
