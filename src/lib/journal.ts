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
};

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
    open: trades.length - closed.length,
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
