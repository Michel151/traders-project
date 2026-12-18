// Instruments shown on the Markets page.
// Crypto streams live from Binance. Forex, metals, indices and stocks come from Yahoo Finance's free
// (unofficial) chart API through our own /api/yahoo routes, refreshed every few seconds.
// Yahoo is fine for personal use; swap in a licensed provider before selling the platform.

export type DataSource = "binance" | "yahoo";
export type MarketGroup = "Crypto" | "Forex" | "Metals & Energy" | "Indices" | "Stocks";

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

  yahoo("GC=F", "Gold (XAU)", "Metals & Energy"),
  yahoo("SI=F", "Silver (XAG)", "Metals & Energy"),
  yahoo("CL=F", "Crude oil WTI", "Metals & Energy"),
  yahoo("BZ=F", "Brent oil", "Metals & Energy"),

  yahoo("^GSPC", "S&P 500", "Indices"),
  yahoo("^NDX", "Nasdaq 100", "Indices"),
  yahoo("^DJI", "Dow Jones", "Indices"),
  yahoo("^GDAXI", "DAX 40", "Indices"),
  yahoo("^N225", "Nikkei 225", "Indices"),
  yahoo("^JKSE", "IDX Composite", "Indices"),
  yahoo("DX-Y.NYB", "US Dollar Index", "Indices"),

  yahoo("AAPL", "Apple", "Stocks"),
  yahoo("MSFT", "Microsoft", "Stocks"),
  yahoo("NVDA", "Nvidia", "Stocks"),
  yahoo("TSLA", "Tesla", "Stocks"),
  yahoo("AMZN", "Amazon", "Stocks"),
  yahoo("META", "Meta", "Stocks"),
  yahoo("GOOGL", "Alphabet", "Stocks"),
  yahoo("BBCA.JK", "Bank Central Asia", "Stocks"),
  yahoo("BBRI.JK", "Bank Rakyat Indonesia", "Stocks"),
];

export const GROUPS: MarketGroup[] = ["Crypto", "Forex", "Metals & Energy", "Indices", "Stocks"];
