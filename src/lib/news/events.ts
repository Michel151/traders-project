// Economic calendar events and plain-language "why it matters" notes (rules, no AI).

export type Impact = "High" | "Medium" | "Low" | "Holiday";
export type CalEvent = {
  id: string;
  title: string;
  currency: string; // USD, EUR…
  time: number; // unix ms
  impact: Impact;
  forecast?: string;
  previous?: string;
  actual?: string;
};

export const PAIRS_BY_CCY: Record<string, string[]> = {
  USD: ["EURUSD", "GBPUSD", "USDJPY", "XAUUSD", "BTCUSDT"],
  EUR: ["EURUSD", "EURJPY", "EURGBP", "EURCHF"],
  GBP: ["GBPUSD", "EURGBP", "GBPJPY"],
  JPY: ["USDJPY", "EURJPY", "GBPJPY"],
  AUD: ["AUDUSD", "AUDJPY", "AUDNZD"],
  NZD: ["NZDUSD", "AUDNZD", "NZDJPY"],
  CAD: ["USDCAD", "CADJPY"],
  CHF: ["USDCHF", "EURCHF"],
  CNY: ["AUDUSD", "NZDUSD", "USDCNH"],
};

type Rule = { re: RegExp; what: string; higher: "up" | "down" | "speech" };
const RULES: Rule[] = [
  { re: /speaks|speech|testif|press conference|statement|minutes|monetary policy report|policy summary/i, what: "A central bank or government official speaking. A hawkish tone (worried about inflation, rates stay high) usually lifts the currency; a dovish tone (open to cuts) usually weakens it.", higher: "speech" },
  { re: /rate decision|cash rate|bank rate|funds rate|refinancing rate|policy rate|overnight rate|interest rate/i, what: "The central bank's interest rate. A higher rate, or a surprise hike, usually strengthens the currency; a cut usually weakens it. The statement and outlook often matter more than the number.", higher: "up" },
  { re: /unemployment rate|jobless|claimant count|unemployment claims/i, what: "How many people are out of work. Higher than forecast means a weaker job market, which usually weakens the currency.", higher: "down" },
  { re: /non-?farm|employment change|payrolls|adp|jolts|job openings/i, what: "How many jobs the economy added. More jobs than forecast usually strengthens the currency and pushes rate cuts further out.", higher: "up" },
  { re: /\bcpi\b|consumer price|inflation|\bpce\b|\bppi\b|producer price|hicp/i, what: "Inflation. Higher than forecast makes the central bank keep rates higher for longer, which usually strengthens the currency.", higher: "up" },
  { re: /\bgdp\b|gross domestic/i, what: "Economic growth. Stronger than forecast usually supports the currency.", higher: "up" },
  { re: /retail sales|consumer spending/i, what: "How much consumers are spending. Higher than forecast usually supports the currency.", higher: "up" },
  { re: /\bpmi\b|\bism\b|purchasing managers/i, what: "Business survey. Above 50 means expansion, below 50 contraction. Higher than forecast usually supports the currency.", higher: "up" },
  { re: /confidence|sentiment|zew|ifo/i, what: "Survey of consumer or business mood. Higher than forecast usually supports the currency.", higher: "up" },
  { re: /trade balance|current account/i, what: "Exports minus imports. A bigger surplus (or smaller deficit) than forecast usually supports the currency.", higher: "up" },
  { re: /housing|home sales|building permits|housing starts/i, what: "Housing market activity. Higher than forecast usually supports the currency a little.", higher: "up" },
  { re: /crude oil inventories|natural gas storage/i, what: "Weekly energy stocks. A bigger build than forecast is usually bearish for oil and for oil-linked currencies (CAD).", higher: "down" },
  { re: /industrial production|manufacturing production|factory orders|durable goods/i, what: "Factory output and orders. Higher than forecast usually supports the currency.", higher: "up" },
];

export function explain(e: CalEvent): { what: string; higher: Rule["higher"]; pairs: string[]; riskNote?: string } {
  const rule = RULES.find((r) => r.re.test(e.title));
  const pairs = PAIRS_BY_CCY[e.currency] ?? [];
  const riskNote =
    e.currency === "USD" && e.impact === "High"
      ? "Strong US data or a hawkish Fed usually lifts the dollar and weighs on gold and crypto; weak data or a dovish Fed does the opposite."
      : undefined;
  return {
    what: rule?.what ?? "Better than forecast is usually positive for the currency, worse than forecast negative.",
    higher: rule?.higher ?? "up",
    pairs,
    riskNote,
  };
}

/** "3.2%" -> 3.2, "-15.3K" -> -15300, "1.2B" -> 1.2e9. */
export function parseFigure(s?: string): number | undefined {
  if (!s) return undefined;
  const m = /^(-?[\d.,]+)\s*([%KMBT]?)/i.exec(s.trim());
  if (!m) return undefined;
  const n = Number(m[1].replace(/,/g, ""));
  const mult = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[m[2].toUpperCase() as "K"] ?? 1;
  return Number.isFinite(n) ? n * mult : undefined;
}

/** When an actual is out: is it good or bad for the currency compared with the forecast? */
export function surprise(e: CalEvent): "positive" | "negative" | "inline" | undefined {
  const a = parseFigure(e.actual);
  const f = parseFigure(e.forecast);
  const { higher } = explain(e);
  if (a === undefined || f === undefined || higher === "speech") return undefined;
  if (a === f) return "inline";
  return (a > f) === (higher === "up") ? "positive" : "negative";
}
