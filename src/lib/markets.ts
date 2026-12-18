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

const crypto = (s: string): Instrument => ({
  id: s,
  label: `${s.replace(/USDT$/, "")}/USDT`,
  group: "Crypto",
  source: "binance",
});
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

  // Metals are quoted like forex pairs at most brokers (XAUUSD, XAGUSD).
  yahoo("GC=F", "XAU/USD (Gold)", "Forex"),
  yahoo("SI=F", "XAG/USD (Silver)", "Forex"),
  yahoo("DX-Y.NYB", "DXY (Dollar Index)", "Forex"),
];

export const GROUPS: MarketGroup[] = ["Crypto", "Forex"];
