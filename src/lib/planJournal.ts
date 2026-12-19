// Log an S&D plan to the journal in one click, then follow it on the chart and fill in the result:
// waiting for the limit to fill -> open -> closed at target, stop or break-even (or missed if price ran to the target first).
import { roundPrice, type Candle, type Interval } from "./binance";
import { loadTrades, newId, saveTrades, type Market, type Trade } from "./journal";
import { capital, loadAccounts } from "./journalExtras";
import { calcRisk } from "./risk";
import { putImage } from "./screenshots";
import { followSd } from "./sd";
import { candlesFor } from "./signals/scan";

export const JOURNAL_EVENT = "tradedesk:journal";
const SEC: Record<string, number> = { "15m": 900, "30m": 1800, "1h": 3600, "4h": 14400 };

export type PlanToLog = {
  market: Market;
  chartId: string; // BTCUSDT, EURUSD=X, GC=F
  side: "long" | "short";
  entry: number;
  stop: number;
  target: number;
  be?: number;
  rr?: number;
  tf: string;
  zone?: string;
  targetLabel?: string;
  notes?: string[];
  pending?: boolean; // limit order not filled yet (default true)
};

/** Journal symbol for a chart id: BTCUSDT, EURUSD, XAUUSD. */
export function journalSymbol(chartId: string): string {
  if (chartId === "GC=F") return "XAUUSD";
  if (chartId === "SI=F") return "XAGUSD";
  return chartId.replace(/=X$/, "");
}

/** Size from the journal account: risk % of the book's capital. Returns 0 when no balance is set. */
function sizeFor(market: Market, symbol: string, entry: number, stop: number, target: number): { quantity: number; riskAmount?: number } {
  const acc = loadAccounts()[market];
  const balance = capital(loadAccounts(), market);
  if (!(balance > 0)) return { quantity: 0 };
  const r = calcRisk({ market, symbol, balance, riskMode: "percent", risk: acc.riskPct ?? 1, entry, stop, target });
  if (r.error) return { quantity: 0 };
  return { quantity: market === "forex" ? (r.lots ?? 0) : Number(r.units.toPrecision(4)), riskAmount: r.actualRisk || r.riskAmount };
}

/** The same plan already in the journal and not finished? */
export function findLogged(p: Pick<PlanToLog, "chartId" | "side" | "entry">): Trade | undefined {
  const sym = journalSymbol(p.chartId);
  return loadTrades().find((t) => t.plan && t.symbol === sym && t.side === p.side && Math.abs(t.entryPrice - p.entry) <= Math.abs(p.entry) * 1e-6 && (t.plan.status === "waiting" || t.plan.status === "open"));
}

export async function logPlan(raw: PlanToLog, screenshot?: Blob): Promise<{ trade: Trade; existed: boolean }> {
  const p: PlanToLog = { ...raw, entry: roundPrice(raw.entry), stop: roundPrice(raw.stop), target: roundPrice(raw.target), be: raw.be === undefined ? undefined : roundPrice(raw.be) };
  const had = findLogged(p);
  if (had) return { trade: had, existed: true };
  const symbol = journalSymbol(p.chartId);
  const size = sizeFor(p.market, symbol, p.entry, p.stop, p.target);
  let shot: string | undefined;
  if (screenshot) shot = await putImage(screenshot).catch(() => undefined);
  const pending = p.pending ?? true;
  const lines = [
    `S&D plan from ${p.tf.toUpperCase()}: ${pending ? (p.side === "long" ? "buy limit" : "sell limit") : p.side === "long" ? "buy" : "sell"} ${p.entry}, stop ${p.stop}, target ${p.target}${p.rr ? ` (1:${p.rr.toFixed(1)})` : ""}.`,
    p.zone ? `Zone: ${p.zone}.` : "",
    p.targetLabel ? `Target: ${p.targetLabel}.` : "",
    p.be ? `Stop to break-even at ${p.be}.` : "",
    ...(p.notes ?? []).map((n) => `• ${n}`),
    size.quantity ? "" : "Size: set the balance and risk % under Journal > Account and plans are sized for you; for now enter the quantity yourself.",
  ].filter(Boolean);
  const now = Date.now();
  const trade: Trade = {
    id: newId(),
    source: "manual",
    market: p.market,
    symbol,
    side: p.side,
    entryPrice: p.entry,
    quantity: size.quantity,
    stopLoss: p.stop,
    takeProfit: p.target,
    riskAmount: size.riskAmount,
    openedAt: new Date(now).toISOString(),
    strategy: "Supply & Demand",
    timeframe: p.tf.toUpperCase(),
    analysis: lines.join("\n"),
    tags: ["S&D plan"],
    screenshots: shot ? [shot] : undefined,
    followedPlan: true,
    plan: { tf: p.tf, be: p.be, rr: p.rr, zone: p.zone, loggedAt: now, status: pending ? "waiting" : "open", auto: true },
  };
  saveTrades([trade, ...loadTrades()]);
  window.dispatchEvent(new Event(JOURNAL_EVENT));
  return { trade, existed: false };
}

/** Chart ticker of a journal trade: Binance pair, or Yahoo for forex and metals. */
function chartSymbol(t: Trade): { symbol: string } {
  const raw = t.symbol.toUpperCase();
  if (t.market === "crypto") return { symbol: raw.replace(/^1000+(?=[A-Z])/, "").replace(/[^A-Z0-9]/g, "") };
  const s = raw.replace(/[^A-Z]/g, "").slice(0, 6);
  if (s.startsWith("XAU")) return { symbol: "GC=F" };
  if (s.startsWith("XAG")) return { symbol: "SI=F" };
  return { symbol: `${s}=X` };
}

async function candlesSince(t: Trade, tf: string, fromSec: number): Promise<Candle[]> {
  const { symbol } = chartSymbol(t);
  const out: Candle[] = [];
  let start = fromSec * 1000;
  for (let n = 0; n < 20; n++) {
    const part = await candlesFor(t.market, symbol, tf as Interval, start);
    const fresh = part.filter((c) => c.time >= fromSec && (!out.length || c.time > out[out.length - 1].time));
    out.push(...fresh);
    if (t.market !== "crypto" || part.length < 1000) break;
    start = (part[part.length - 1].time + 1) * 1000;
  }
  return out;
}

/** Follow one logged plan on its timeframe. Returns the updated trade, or null if nothing changed. */
export async function trackPlan(t: Trade): Promise<Trade | null> {
  const p = t.plan;
  if (!p || !p.auto || (p.status !== "waiting" && p.status !== "open")) return null;
  if (t.exitPrice !== undefined) return null; // closed by hand: leave it
  const sec = SEC[p.tf] ?? 3600;
  const loggedSec = Math.floor(p.loggedAt / 1000);
  // from the bar the plan was logged in
  const bars = await candlesSince(t, p.tf, Math.floor(loggedSec / sec) * sec);
  if (!bars.length || t.stopLoss === undefined || t.takeProfit === undefined) return null;
  const long = t.side === "long";
  const o = followSd(
    { side: t.side, entry: t.entryPrice, stop: t.stopLoss, target: t.takeProfit, be: p.be ?? t.entryPrice + (long ? 1 : -1) * Math.abs(t.entryPrice - t.stopLoss), barTime: bars[0].time - sec, pending: p.status === "waiting" },
    bars,
    1_000_000,
  );
  const next: Trade = { ...t, plan: { ...p } };
  let changed = false;
  const filledBar = p.status === "waiting" ? bars.find((b) => (long ? b.low <= t.entryPrice : b.high >= t.entryPrice)) : undefined;
  if (o.status === "missed") {
    next.plan!.status = "missed";
    next.tags = [...new Set([...(t.tags ?? []), "Not filled"])];
    changed = true;
  } else if (p.status === "waiting" && (o.filled || filledBar)) {
    next.plan!.status = "open";
    if (filledBar) next.openedAt = new Date(filledBar.time * 1000).toISOString();
    changed = true;
  }
  if (o.status === "be-armed" && !p.beMoved) {
    next.plan!.beMoved = true;
    changed = true;
  }
  if (o.status === "target" || o.status === "stopped" || o.status === "breakeven") {
    next.plan!.status = "closed";
    next.exitPrice = o.status === "target" ? t.takeProfit : o.status === "breakeven" ? t.entryPrice : t.stopLoss;
    next.closedAt = new Date((o.resolvedTime ?? Math.floor(Date.now() / 1000)) * 1000).toISOString();
    if (o.status === "breakeven") next.tags = [...new Set([...(t.tags ?? []), "Break-even"])];
    changed = true;
  }
  return changed ? next : null;
}

/** Check every tracked plan once. Returns how many trades changed. */
export async function trackPlans(): Promise<number> {
  const live = loadTrades().filter((t) => t.plan?.auto && (t.plan.status === "waiting" || t.plan.status === "open"));
  if (!live.length) return 0;
  const updates = new Map<string, Trade>();
  for (const t of live) {
    try {
      const u = await trackPlan(t);
      if (u) updates.set(u.id, u);
    } catch {
      // try again next round
    }
  }
  if (!updates.size) return 0;
  // re-read so edits made meanwhile are kept; only the tracked fields change
  saveTrades(loadTrades().map((t) => {
    const u = updates.get(t.id);
    return u ? { ...t, plan: u.plan, exitPrice: u.exitPrice, closedAt: u.closedAt, openedAt: u.openedAt, tags: u.tags } : t;
  }));
  window.dispatchEvent(new Event(JOURNAL_EVENT));
  return updates.size;
}
