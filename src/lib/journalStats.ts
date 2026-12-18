// Journal analytics: equity curve, drawdown, streaks, daily P/L and breakdowns by group.
import { holdMinutes, tradePnl, tradeR, type Trade } from "./journal";

export type Closed = Trade & { _pnl: number; _r?: number; _closeMs: number };

export function closedTrades(trades: Trade[]): Closed[] {
  return trades
    .flatMap((t) => {
      const p = tradePnl(t);
      if (p === undefined) return [];
      return [{ ...t, _pnl: p, _r: tradeR(t), _closeMs: Date.parse(t.closedAt ?? t.openedAt) }];
    })
    .sort((a, b) => a._closeMs - b._closeMs);
}

export function summary(trades: Trade[]) {
  const closed = closedTrades(trades);
  const pnls = closed.map((t) => t._pnl);
  const wins = pnls.filter((p) => p > 0);
  const losses = pnls.filter((p) => p < 0);
  const grossWin = wins.reduce((a, b) => a + b, 0);
  const grossLoss = Math.abs(losses.reduce((a, b) => a + b, 0));
  const rs = closed.map((t) => t._r).filter((r): r is number => r !== undefined);
  const holds = closed.map(holdMinutes).filter((m): m is number => m !== undefined && m >= 0);

  // equity + drawdown
  let eq = 0;
  let peak = 0;
  let maxDd = 0;
  for (const p of pnls) {
    eq += p;
    peak = Math.max(peak, eq);
    maxDd = Math.max(maxDd, peak - eq);
  }
  // streaks
  let curW = 0;
  let curL = 0;
  let maxW = 0;
  let maxL = 0;
  for (const p of pnls) {
    if (p > 0) {
      curW++;
      curL = 0;
    } else if (p < 0) {
      curL++;
      curW = 0;
    }
    maxW = Math.max(maxW, curW);
    maxL = Math.max(maxL, curL);
  }
  const winRate = closed.length ? wins.length / closed.length : 0;
  const avgWin = wins.length ? grossWin / wins.length : 0;
  const avgLoss = losses.length ? grossLoss / losses.length : 0;
  const days = dailyPnl(trades);
  const dayVals = [...days.values()];
  return {
    total: trades.length,
    open: trades.length - closed.length,
    closed: closed.length,
    wins: wins.length,
    losses: losses.length,
    netPnl: grossWin - grossLoss,
    grossWin,
    grossLoss,
    winRate: winRate * 100,
    profitFactor: grossLoss ? grossWin / grossLoss : wins.length ? Infinity : 0,
    avgWin,
    avgLoss,
    payoff: avgLoss ? avgWin / avgLoss : undefined,
    expectancy: closed.length ? (grossWin - grossLoss) / closed.length : 0,
    avgR: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : undefined,
    totalR: rs.length ? rs.reduce((a, b) => a + b, 0) : undefined,
    maxDrawdown: maxDd,
    maxWinStreak: maxW,
    maxLossStreak: maxL,
    currentStreak: curW ? `${curW}W` : curL ? `${curL}L` : "-",
    largestWin: wins.length ? Math.max(...wins) : 0,
    largestLoss: losses.length ? Math.min(...losses) : 0,
    avgHoldMin: holds.length ? holds.reduce((a, b) => a + b, 0) / holds.length : undefined,
    bestDay: dayVals.length ? Math.max(...dayVals) : 0,
    worstDay: dayVals.length ? Math.min(...dayVals) : 0,
    greenDays: dayVals.filter((v) => v > 0).length,
    tradingDays: dayVals.length,
  };
}

/** Cumulative P/L after each closed trade (for the equity curve). */
export function equityCurve(trades: Trade[]) {
  let eq = 0;
  let peak = 0;
  return closedTrades(trades).map((t) => {
    eq += t._pnl;
    peak = Math.max(peak, eq);
    return { time: Math.floor(t._closeMs / 1000), equity: eq, drawdown: eq - peak, trade: t };
  });
}

/** Local-date key YYYY-MM-DD. */
export function dayKey(ms: number) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Net P/L per local calendar day (by close time). */
export function dailyPnl(trades: Trade[]) {
  const m = new Map<string, number>();
  for (const t of closedTrades(trades)) m.set(dayKey(t._closeMs), (m.get(dayKey(t._closeMs)) ?? 0) + t._pnl);
  return m;
}

export function dailyCount(trades: Trade[]) {
  const m = new Map<string, number>();
  for (const t of closedTrades(trades)) m.set(dayKey(t._closeMs), (m.get(dayKey(t._closeMs)) ?? 0) + 1);
  return m;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Trading session by the UTC hour the trade was opened. */
export function session(t: Trade): string {
  const h = new Date(t.openedAt).getUTCHours();
  if (h < 7) return "Asia";
  if (h < 12) return "London";
  if (h < 16) return "London/NY overlap";
  if (h < 21) return "New York";
  return "After hours";
}

export type GroupBy = "symbol" | "setup" | "side" | "session" | "weekday" | "hour" | "emotion" | "mistake" | "tag" | "source" | "duration" | "market";

export const GROUP_LABELS: Record<GroupBy, string> = {
  setup: "Setup / strategy",
  symbol: "Symbol",
  side: "Long vs short",
  session: "Session (open time, UTC)",
  weekday: "Day of week",
  hour: "Hour opened (your time)",
  emotion: "Emotion",
  mistake: "Mistake",
  tag: "Tag",
  source: "Account / source",
  market: "Forex vs crypto",
  duration: "Holding time",
};

function keysFor(t: Trade, by: GroupBy): string[] {
  switch (by) {
    case "symbol":
      return [t.symbol];
    case "setup":
      return [t.strategy || "No setup"];
    case "side":
      return [t.side === "long" ? "Long" : "Short"];
    case "session":
      return [session(t)];
    case "weekday":
      return [WEEKDAYS[new Date(t.openedAt).getDay()]];
    case "hour":
      return [`${String(new Date(t.openedAt).getHours()).padStart(2, "0")}:00`];
    case "emotion":
      return [t.emotion || "Not set"];
    case "mistake":
      return t.mistakeTags?.length ? t.mistakeTags : ["No mistake"];
    case "tag":
      return t.tags.length ? t.tags : ["No tag"];
    case "market":
      return [t.market === "forex" ? "Forex" : "Crypto"];
    case "source":
      return [t.account || t.source];
    case "duration": {
      const m = holdMinutes(t) ?? 0;
      return [m < 15 ? "< 15 min" : m < 60 ? "15-60 min" : m < 240 ? "1-4 hours" : m < 1440 ? "4-24 hours" : m < 10080 ? "1-7 days" : "> 1 week"];
    }
  }
}

const ORDER: Partial<Record<GroupBy, string[]>> = {
  weekday: WEEKDAYS,
  session: ["Asia", "London", "London/NY overlap", "New York", "After hours"],
  duration: ["< 15 min", "15-60 min", "1-4 hours", "4-24 hours", "1-7 days", "> 1 week"],
};

export type GroupRow = { key: string; trades: number; wins: number; net: number; winRate: number; avg: number; avgR?: number; profitFactor: number };

export function groupStats(trades: Trade[], by: GroupBy): GroupRow[] {
  const m = new Map<string, Closed[]>();
  for (const t of closedTrades(trades)) for (const k of keysFor(t, by)) m.set(k, [...(m.get(k) ?? []), t]);
  const rows = [...m.entries()].map(([key, list]) => {
    const wins = list.filter((t) => t._pnl > 0);
    const gw = wins.reduce((a, t) => a + t._pnl, 0);
    const gl = Math.abs(list.filter((t) => t._pnl < 0).reduce((a, t) => a + t._pnl, 0));
    const rs = list.map((t) => t._r).filter((r): r is number => r !== undefined);
    const net = list.reduce((a, t) => a + t._pnl, 0);
    return {
      key,
      trades: list.length,
      wins: wins.length,
      net,
      winRate: (wins.length / list.length) * 100,
      avg: net / list.length,
      avgR: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : undefined,
      profitFactor: gl ? gw / gl : gw ? Infinity : 0,
    };
  });
  const order = ORDER[by];
  if (order) return rows.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  if (by === "hour") return rows.sort((a, b) => a.key.localeCompare(b.key));
  return rows.sort((a, b) => b.net - a.net);
}

// ---- Filters ----

export type JournalFilter = {
  range: "all" | "7d" | "30d" | "90d" | "ytd" | "custom";
  from?: string; // YYYY-MM-DD (custom)
  to?: string;
  symbol: string;
  side: "" | "long" | "short";
  setup: string;
  tag: string;
  source: string;
  result: "" | "win" | "loss" | "open";
  search: string;
};

export const EMPTY_FILTER: JournalFilter = { range: "all", symbol: "", side: "", setup: "", tag: "", source: "", result: "", search: "" };

export function applyFilter(trades: Trade[], f: JournalFilter, now = Date.now()): Trade[] {
  let start = -Infinity;
  let end = Infinity;
  if (f.range === "7d") start = now - 7 * 864e5;
  else if (f.range === "30d") start = now - 30 * 864e5;
  else if (f.range === "90d") start = now - 90 * 864e5;
  else if (f.range === "ytd") start = new Date(new Date(now).getFullYear(), 0, 1).getTime();
  else if (f.range === "custom") {
    if (f.from) start = new Date(`${f.from}T00:00:00`).getTime();
    if (f.to) end = new Date(`${f.to}T23:59:59.999`).getTime();
  }
  const q = f.search.trim().toLowerCase();
  return trades.filter((t) => {
    const ms = Date.parse(t.closedAt ?? t.openedAt);
    if (ms < start || ms > end) return false;
    if (f.symbol && t.symbol !== f.symbol) return false;
    if (f.side && t.side !== f.side) return false;
    if (f.setup && (t.strategy || "") !== f.setup) return false;
    if (f.tag && !t.tags.includes(f.tag)) return false;
    if (f.source && (t.account || t.source) !== f.source) return false;
    if (f.result) {
      const p = tradePnl(t);
      if (f.result === "open" ? p !== undefined : p === undefined || (f.result === "win" ? p <= 0 : p >= 0)) return false;
    }
    if (q && ![t.symbol, t.strategy, t.analysis, t.lessons, t.mistakes, ...t.tags].some((x) => x?.toLowerCase().includes(q))) return false;
    return true;
  });
}

export function filterOptions(trades: Trade[]) {
  const uniq = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort();
  return {
    symbols: uniq(trades.map((t) => t.symbol)),
    setups: uniq(trades.map((t) => t.strategy)),
    tags: uniq(trades.flatMap((t) => t.tags)),
    sources: uniq(trades.map((t) => t.account || t.source)),
  };
}
