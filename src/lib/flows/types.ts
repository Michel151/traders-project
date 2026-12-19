// Shared shapes for the "money flow" tabs of Insights: whales, smart money, correlation, unlocks, dollar.
import type { Pt } from "@/lib/insights/types";

export type FlowPart = "whales" | "smart" | "corr" | "unlocks" | "dollar";

// ---------- Whales ----------

/** One large on-chain transfer. amount is in coins, usd at the price when loaded. */
export type WhaleTx = {
  chain: "BTC" | "ETH";
  hash: string;
  time: number; // unix seconds
  amount: number;
  usd: number;
  from?: string;
  to?: string;
  /** exchange name when the sender / receiver is a known exchange wallet */
  fromLabel?: string;
  toLabel?: string;
  /** inflow = to an exchange (often to sell), outflow = from an exchange (often to hold) */
  flow?: "inflow" | "outflow" | "internal";
  url: string;
};

export type WhalePosition = {
  address: string;
  name?: string;
  accountValue: number;
  monthPnl: number;
  allTimePnl: number;
  coin: string;
  side: "long" | "short";
  size: number; // coins
  notional: number; // USD
  entry: number;
  leverage: number;
  liquidation?: number;
  pnl: number;
};

/** Per coin, how the tracked top Hyperliquid traders are positioned. */
export type WhaleBias = { coin: string; longUsd: number; shortUsd: number; longs: number; shorts: number };

export type Whales = {
  txs: WhaleTx[];
  prices: { BTC?: number; ETH?: number };
  traders: number; // how many top traders were checked
  positions: WhalePosition[];
  bias: WhaleBias[];
};

// ---------- Smart money ----------

/** Binance futures: top 20% traders by margin vs. all accounts. */
export type TopTraders = {
  symbol: string;
  topPosition: number; // long/short ratio by position size of top traders
  topAccount: number; // long/short ratio by number of top trader accounts
  crowd: number; // long/short ratio of all accounts
  topLongPct: number; // % of top trader position size that is long
  crowdLongPct: number;
  history: { time: number; top: number; crowd: number }[]; // daily ratios
};

export type CotGroup = "Forex" | "Crypto" | "Metals" | "Index";

/** Weekly CFTC Commitments of Traders for one market. Net = long - short contracts. */
export type CotMarket = {
  code: string;
  name: string;
  group: CotGroup;
  /** which side of the pair the contract is: EUR futures long = EURUSD long; JPY futures long = USDJPY short */
  pair?: string;
  invert?: boolean;
  speculator: string; // which trader group we read ("Leveraged funds" or "Managed money")
  date: number;
  openInterest: number;
  history: { time: number; specNet: number; instNet?: number }[]; // oldest first
};

export type SmartMoney = { topTraders: TopTraders[]; cot: CotMarket[] };

// ---------- Correlation ----------

export type CorrAsset = { id: string; name: string; group: "Crypto" | "Forex" | "Macro" };
/** Daily closes keyed by UTC day (unix seconds at midnight). */
export type CorrData = { assets: CorrAsset[]; closes: Record<string, Pt[]> };

// ---------- Token unlocks ----------

export type Unlock = {
  name: string;
  symbol: string;
  time: number; // unix seconds
  tokens: number;
  usd?: number;
  /** % of the token's circulating market cap (how big the new supply is) */
  pctOfMcap?: number;
  kind: "cliff" | "linear";
  description?: string;
  mcap?: number;
  price?: number;
};

export type Unlocks = { events: Unlock[]; source: string };

// ---------- Dollar (USD / USDT) ----------

export type Dollar = {
  dxy: Pt[]; // US dollar index, daily close
  us10y: Pt[]; // 10-year Treasury yield, %
  usdt: Pt[]; // USDT supply in USD
  usdc: Pt[]; // USDC supply in USD
  usdtDominance?: number; // % of total crypto market cap
  usdtPeg?: number; // USDT price in USD
  /** Indonesia: USDT price in rupiah vs the bank rate, as a premium in % */
  idr?: { usdtIdr: number; usdIdr: number; premium: number };
};
