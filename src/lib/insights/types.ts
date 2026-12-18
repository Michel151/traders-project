// Shared shapes for the crypto insights page (server route <-> client view).

/** One point of a daily series. time = unix seconds (UTC midnight for daily data). */
export type Pt = { time: number; value: number };

export type FearGreed = { history: Pt[]; label: string; value: number };

export type EtfDay = { time: number; net: number; perFund: Record<string, number>; aum?: number };
export type EtfFlows = { asset: "BTC" | "ETH"; days: EtfDay[]; source: string; credit: string };

export type Derivatives = {
  symbol: string;
  price: Pt[]; // daily close
  fundingNow: number; // last funding rate, per 8h (0.0001 = 0.01%)
  nextFundingTime: number;
  funding: Pt[]; // per 8h funding history
  openInterest: Pt[]; // USD, daily
  longShort: Pt[]; // global account long/short ratio, daily
  taker: Pt[]; // taker buy/sell volume ratio, daily
};

export type OnChain = {
  mvrv: Pt[];
  activeAddresses: Pt[];
  ethActiveAddresses: Pt[];
  hashrate: Pt[]; // EH/s
  fees?: { fastest: number; halfHour: number; hour: number; economy: number };
  mempool?: { count: number; vsizeMB: number };
  difficulty?: { progress: number; change: number; remainingBlocks: number; retargetTime: number };
};

export type MarketOverview = {
  totalMcap?: number;
  mcapChange24h?: number;
  btcDominance?: number;
  ethDominance?: number;
  stablecoins: Pt[]; // total USD stablecoin supply
};

/** Each part comes back with what it could load plus readable errors for what it could not. */
export type Part<T> = { data: T; errors: string[]; updated: number };

export type InsightsPart = "fng" | "etf" | "derivs" | "onchain" | "market";
