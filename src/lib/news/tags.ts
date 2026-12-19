// Tag news headlines with the assets and topics they are about (keyword rules, no AI).

export type NewsItem = {
  id: string;
  title: string;
  link: string;
  source: string;
  kind: "crypto" | "forex" | "macro";
  time: number; // unix ms
  summary?: string;
  assets: string[]; // BTC, ETH, USD, EUR, XAU…
  topics: string[]; // Central banks, Inflation…
};

const W = (words: string[]) => new RegExp(`\\b(${words.join("|")})\\b`, "i");

export const ASSET_RULES: { tag: string; market: "crypto" | "forex"; re: RegExp; ticker?: RegExp }[] = [
  { tag: "BTC", market: "crypto", re: /\b(bitcoin|satoshi|microstrategy|saylor)\b/i, ticker: /\bBTC\b/ },
  { tag: "ETH", market: "crypto", re: /\b(ethereum|ether|vitalik)\b/i, ticker: /\bETH\b/ },
  { tag: "SOL", market: "crypto", re: /\bsolana\b/i, ticker: /\bSOL\b/ },
  { tag: "XRP", market: "crypto", re: /\b(xrp|ripple)\b/i },
  { tag: "BNB", market: "crypto", re: /\b(bnb|bnb chain)\b/i },
  { tag: "DOGE", market: "crypto", re: /\b(dogecoin|doge)\b/i },
  { tag: "ADA", market: "crypto", re: /\bcardano\b/i, ticker: /\bADA\b/ },
  { tag: "TON", market: "crypto", re: /\b(toncoin|telegram open network)\b/i, ticker: /\bTON\b/ },
  { tag: "LINK", market: "crypto", re: W(["chainlink"]) },
  { tag: "Stablecoins", market: "crypto", re: /\b(stablecoins?|usdt|usdc|tether)\b/i },
  { tag: "USD", market: "forex", re: W(["fed", "fomc", "powell", "u\\.s\\. dollar", "us dollar", "dollar", "greenback", "treasur(y|ies)", "nonfarm", "non-farm", "payrolls", "dxy", "white house", "u\\.s\\. inflation", "us cpi"]) },
  { tag: "EUR", market: "forex", re: W(["ecb", "lagarde", "euro", "eurozone", "euro area", "germany", "german", "bund", "eur/usd", "eurusd"]) },
  { tag: "GBP", market: "forex", ticker: /\bUK\b/, re: W(["boe", "bank of england", "bailey", "sterling", "pound", "britain", "british", "gbp/usd", "gbpusd", "cable"]) },
  { tag: "JPY", market: "forex", re: W(["boj", "bank of japan", "ueda", "yen", "japan", "japanese", "usd/jpy", "usdjpy"]) },
  { tag: "AUD", market: "forex", re: W(["rba", "reserve bank of australia", "aussie", "australia", "australian", "aud/usd", "audusd"]) },
  { tag: "CAD", market: "forex", re: W(["boc", "bank of canada", "loonie", "canada", "canadian", "usd/cad", "usdcad"]) },
  { tag: "CHF", market: "forex", re: W(["snb", "swiss national bank", "swiss franc", "franc", "switzerland", "usd/chf", "usdchf"]) },
  { tag: "NZD", market: "forex", re: W(["rbnz", "kiwi", "new zealand", "nzd/usd", "nzdusd"]) },
  { tag: "CNY", market: "forex", re: W(["pboc", "yuan", "renminbi", "china", "chinese"]) },
  { tag: "XAU", market: "forex", re: W(["gold", "xau", "xau/usd", "bullion"]) },
  { tag: "Oil", market: "forex", re: W(["oil", "crude", "wti", "brent", "opec\\+?"]) },
];

export const TOPIC_RULES: { tag: string; re: RegExp }[] = [
  { tag: "Central banks", re: W(["fed", "fomc", "ecb", "boe", "boj", "rba", "boc", "snb", "rbnz", "pboc", "central bank", "rate (cut|hike|decision)s?", "interest rates?", "monetary policy"]) },
  { tag: "Inflation", re: W(["inflation", "cpi", "ppi", "pce", "price pressures"]) },
  { tag: "Jobs", re: W(["jobs", "payrolls", "nonfarm", "non-farm", "unemployment", "jobless", "labor market", "labour market"]) },
  { tag: "Growth", re: W(["gdp", "recession", "pmi", "retail sales", "economic growth"]) },
  { tag: "Regulation", re: W(["sec", "cftc", "regulat\\w*", "lawsuit", "court", "senate", "congress", "mica", "licen[cs]e"]) },
  { tag: "ETFs", re: W(["etfs?", "blackrock", "ibit", "fidelity", "grayscale", "inflows?", "outflows?"]) },
  { tag: "Hacks", re: W(["hack(ed|er|s)?", "exploit(ed)?", "drained", "stolen", "breach"]) },
  { tag: "Geopolitics", re: W(["war", "sanctions?", "tariffs?", "trade war", "election", "missile", "conflict"]) },
];

export function tagItem(title: string, summary = ""): { assets: string[]; topics: string[] } {
  const text = `${title} ${summary}`;
  return {
    assets: ASSET_RULES.filter((r) => r.re.test(text) || r.ticker?.test(text)).map((r) => r.tag),
    topics: TOPIC_RULES.filter((r) => r.re.test(text)).map((r) => r.tag),
  };
}
