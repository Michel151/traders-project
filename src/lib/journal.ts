// Trading journal model. Stored in the browser (localStorage) for now; the same shape will move to a
// database once accounts exist, and broker imports (MT4/MT5, Binance, Bybit) will fill the trade fields
// automatically while the trader adds the analysis fields.

export type Market = "forex" | "crypto"; // forex includes metals such as XAUUSD
export type Side = "long" | "short";
export type TradeSource = "manual" | "mt4" | "mt5" | "binance" | "bybit";

export type Trade = {
  id: string;
  source: TradeSource;
  externalId?: string; // ticket / order id from the broker, used to de-duplicate imports
  account?: string; // connection / account label for synced trades
  market: Market;
  symbol: string;
  side: Side;
  entryPrice: number;
  exitPrice?: number; // empty while the trade is open
  quantity: number; // lots, units or coins
  stopLoss?: number;
  takeProfit?: number;
  fees?: number;
  pnl?: number; // realised P/L in account currency; if empty it is computed from prices x quantity
  openedAt: string; // ISO
  closedAt?: string;
  // Trader's own analysis
  strategy?: string;
  timeframe?: string;
  analysis?: string;
  emotion?: string;
  mistakes?: string;
  rating?: number; // 1-5 execution quality
  tags: string[];
  screenshotUrl?: string;
  mistakeTags?: string[]; // picked from MISTAKES (or custom)
  lessons?: string;
  screenshots?: string[]; // image ids in IndexedDB (see screenshots.ts)
  followedPlan?: boolean;
  checklist?: string[]; // playbook rules that were met when taking the trade
  riskAmount?: number; // planned risk in account currency (from the risk calculator)
  /** logged from an S&D plan: tracked automatically until it closes */
  plan?: TradePlan;
};

export type TradePlan = {
  tf: string; // entry timeframe: 15m, 30m, 1h, 4h
  be?: number; // stop moves to entry once price reaches this
  rr?: number;
  zone?: string;
  loggedAt: number; // ms
  status: "waiting" | "open" | "closed" | "missed";
  auto: boolean; // fill in the result from the chart
  beMoved?: boolean;
};

export const EMOTIONS = ["Calm", "Confident", "Patient", "FOMO", "Fearful", "Greedy", "Revenge", "Bored", "Tired"];
export const MISTAKES = [
  "No setup / no plan",
  "Chased entry",
  "Entered too early",
  "Moved stop loss",
  "No stop loss",
  "Closed too early",
  "Held a loser too long",
  "Position too big",
  "Revenge trade",
  "Overtrading",
  "Traded the news",
  "Ignored higher timeframe",
];

/** Duration of a closed trade in minutes. */
export function holdMinutes(t: Trade): number | undefined {
  if (!t.closedAt) return undefined;
  return (Date.parse(t.closedAt) - Date.parse(t.openedAt)) / 60000;
}

const KEY = "tradedesk.journal.v1";

export function loadTrades(): Trade[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as Trade[];
  } catch {
    return [];
  }
}

export function saveTrades(trades: Trade[]) {
  localStorage.setItem(KEY, JSON.stringify(trades));
}

export function tradePnl(t: Trade): number | undefined {
  if (t.pnl !== undefined) return t.pnl;
  if (t.exitPrice === undefined) return undefined;
  const dir = t.side === "long" ? 1 : -1;
  return (t.exitPrice - t.entryPrice) * t.quantity * dir - (t.fees ?? 0);
}

/** R multiple: result divided by the planned risk (distance to stop loss). */
export function tradeR(t: Trade): number | undefined {
  // planned risk in money (from the position size calculator) gives an exact R
  if (t.riskAmount && t.riskAmount > 0) {
    const p = tradePnl(t);
    if (p !== undefined) return p / t.riskAmount;
  }
  if (t.exitPrice === undefined || t.stopLoss === undefined) return undefined;
  const risk = Math.abs(t.entryPrice - t.stopLoss);
  if (!risk) return undefined;
  const dir = t.side === "long" ? 1 : -1;
  return ((t.exitPrice - t.entryPrice) * dir) / risk;
}

export function stats(trades: Trade[]) {
  const closed = trades.filter((t) => tradePnl(t) !== undefined);
  const pnls = closed.map((t) => tradePnl(t)!);
  const wins = pnls.filter((p) => p > 0);
  const losses = pnls.filter((p) => p < 0);
  const grossWin = wins.reduce((a, b) => a + b, 0);
  const grossLoss = Math.abs(losses.reduce((a, b) => a + b, 0));
  const rs = closed.map(tradeR).filter((r): r is number => r !== undefined);
  return {
    total: trades.length,
    // logged plans still waiting for their limit (or never filled) are not open trades
    open: trades.filter((t) => tradePnl(t) === undefined && t.plan?.status !== "waiting" && t.plan?.status !== "missed").length,
    closed: closed.length,
    netPnl: grossWin - grossLoss,
    winRate: closed.length ? (wins.length / closed.length) * 100 : 0,
    profitFactor: grossLoss ? grossWin / grossLoss : wins.length ? Infinity : 0,
    avgWin: wins.length ? grossWin / wins.length : 0,
    avgLoss: losses.length ? grossLoss / losses.length : 0,
    avgR: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : undefined,
  };
}

export function newId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);
}

export function fmtHold(min?: number) {
  if (min === undefined) return "-";
  if (min < 60) return `${Math.round(min)} min`;
  if (min < 1440) return `${(min / 60).toFixed(1)} h`;
  return `${(min / 1440).toFixed(1)} days`;
}

/** Pip size: 0.01 for JPY pairs, 0.1 for gold, 0.01 for silver, 0.0001 for other forex pairs. */
export function pipSize(symbol: string): number {
  const s = symbol.toUpperCase().replace(/[^A-Z]/g, "");
  if (s.startsWith("XAU")) return 0.1;
  if (s.startsWith("XAG")) return 0.01;
  if (s.slice(3, 6) === "JPY") return 0.01;
  return 0.0001;
}

/** Result in pips for forex / metals trades (undefined for crypto or open trades). */
export function tradePips(t: Trade): number | undefined {
  if (t.market !== "forex" || t.exitPrice === undefined) return undefined;
  const dir = t.side === "long" ? 1 : -1;
  return Math.round((((t.exitPrice - t.entryPrice) * dir) / pipSize(t.symbol)) * 10) / 10;
}
