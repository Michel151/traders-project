// Instruments shown on the Markets page.
// Focus: crypto and forex. Crypto streams live from Binance. Forex (incl. gold/silver) comes from Yahoo Finance's free
// (unofficial) chart API through our own /api/yahoo routes, refreshed every few seconds.
// Yahoo is fine for personal use; swap in a licensed provider before selling the platform.

export type DataSource = "binance" | "yahoo";
export type MarketGroup = "Crypto" | "Forex";

export type Instrument = {
  id: string; // symbol at the data source (BTCUSDT, EURUSD=X, ^GSPC…)
  label: string;
  group: MarketGroup;
  source: DataSource;
};

const QUOTES = ["USDT", "USDC", "FDUSD", "BTC", "ETH", "BNB", "TRY", "EUR"];
export const crypto = (s: string): Instrument => {
  const q = QUOTES.find((x) => s.endsWith(x) && s.length > x.length) ?? "USDT";
  return { id: s, label: `${s.slice(0, s.length - q.length)}/${q}`, group: "Crypto", source: "binance" };
};
const yahoo = (id: string, label: string, group: MarketGroup): Instrument => ({ id, label, group, source: "yahoo" });

export const INSTRUMENTS: Instrument[] = [
  ...["BTCUSDT", "ETHUSDT", "BNBUSDT", "SOLUSDT", "XRPUSDT", "DOGEUSDT", "ADAUSDT", "AVAXUSDT", "LINKUSDT"].map(crypto),

  yahoo("EURUSD=X", "EUR/USD", "Forex"),
  yahoo("GBPUSD=X", "GBP/USD", "Forex"),
  yahoo("USDJPY=X", "USD/JPY", "Forex"),
  yahoo("AUDUSD=X", "AUD/USD", "Forex"),
  yahoo("USDCAD=X", "USD/CAD", "Forex"),
  yahoo("USDCHF=X", "USD/CHF", "Forex"),
  yahoo("NZDUSD=X", "NZD/USD", "Forex"),
  yahoo("EURJPY=X", "EUR/JPY", "Forex"),
  yahoo("GBPJPY=X", "GBP/JPY", "Forex"),
  yahoo("USDIDR=X", "USD/IDR", "Forex"),
  yahoo("EURGBP=X", "EUR/GBP", "Forex"),
  yahoo("EURAUD=X", "EUR/AUD", "Forex"),
  yahoo("EURCHF=X", "EUR/CHF", "Forex"),
  yahoo("EURCAD=X", "EUR/CAD", "Forex"),
  yahoo("GBPAUD=X", "GBP/AUD", "Forex"),
  yahoo("GBPCHF=X", "GBP/CHF", "Forex"),
  yahoo("AUDJPY=X", "AUD/JPY", "Forex"),
  yahoo("CADJPY=X", "CAD/JPY", "Forex"),
  yahoo("CHFJPY=X", "CHF/JPY", "Forex"),
  yahoo("NZDJPY=X", "NZD/JPY", "Forex"),
  yahoo("AUDNZD=X", "AUD/NZD", "Forex"),
  yahoo("AUDCAD=X", "AUD/CAD", "Forex"),
  yahoo("USDSGD=X", "USD/SGD", "Forex"),

  // Metals are quoted like forex pairs at most brokers (XAUUSD, XAGUSD).
  yahoo("GC=F", "XAU/USD (Gold)", "Forex"),
  yahoo("SI=F", "XAG/USD (Silver)", "Forex"),
  yahoo("DX-Y.NYB", "DXY (Dollar Index)", "Forex"),
];

export const GROUPS: MarketGroup[] = ["Crypto", "Forex"];

/** Find an instrument by id. Any Binance spot symbol (e.g. PEPEUSDT) is accepted as crypto. */
export function resolveInstrument(id: string | undefined | null): Instrument | undefined {
  if (!id) return undefined;
  const known = INSTRUMENTS.find((i) => i.id === id);
  if (known) return known;
  if (/^[A-Z0-9]{2,}(USDT|USDC|FDUSD|BTC|ETH|BNB|TRY|EUR)$/.test(id)) return crypto(id);
  // any Yahoo forex pair, e.g. GBPNZD=X
  if (/^[A-Z]{6}=X$/.test(id)) return yahoo(id, `${id.slice(0, 3)}/${id.slice(3, 6)}`, "Forex");
  return undefined;
}

// ---- Watchlists ----

export type Watchlist = { id: string; name: string; symbols: string[] };
const WL_KEY = "tradedesk.watchlists.v1";
export const DEFAULT_WATCHLISTS: Watchlist[] = [{ id: "fav", name: "Favourites", symbols: ["BTCUSDT", "ETHUSDT", "EURUSD=X", "GC=F"] }];

export function loadWatchlists(): Watchlist[] {
  try {
    const v = JSON.parse(localStorage.getItem(WL_KEY) ?? "null");
    return Array.isArray(v) && v.length ? v : DEFAULT_WATCHLISTS;
  } catch {
    return DEFAULT_WATCHLISTS;
  }
}
export function saveWatchlists(w: Watchlist[]) {
  localStorage.setItem(WL_KEY, JSON.stringify(w));
}

// ---- Opening a market from another page (Signals, Screener, News) ----
// The Markets page may stay mounted in the background between pages, so writing its saved state directly gets
// overwritten. Instead other pages leave a request that the Markets page applies when it is shown.
export const OPEN_KEY = "tradedesk.markets.open";
export type OpenRequest = { symbol: string; interval?: string; indicator?: "signals" | "sd"; drawing?: unknown };
export function requestOpenChart(r: OpenRequest) {
  try {
    localStorage.setItem(OPEN_KEY, JSON.stringify({ ...r, at: Date.now() }));
  } catch {
    // storage full or blocked: the chart opens with its saved symbol
  }
}
