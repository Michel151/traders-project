// Price alerts. Checked in the browser while TradeDesk is open (server-side alerts to Telegram / email
// need the backend, planned with accounts).
import { linePriceAt, loadDrawings } from "./drawings";

export type AlertCondition = "crossing" | "above" | "below";

export type PriceAlert = {
  id: string;
  symbol: string; // instrument id (BTCUSDT, EURUSD=X…)
  label: string; // display name
  condition: AlertCondition;
  price?: number; // fixed level
  drawingId?: string; // or follow a drawn line (trend line alerts)
  message?: string;
  repeat: boolean; // false = trigger once, true = every time (1 min cooldown)
  status: "active" | "triggered";
  createdAt: number;
  triggeredAt?: number;
  lastPrice?: number; // price when it triggered
};

const KEY = "tradedesk.alerts.v1";

export function loadAlerts(): PriceAlert[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}
export function saveAlerts(a: PriceAlert[]) {
  localStorage.setItem(KEY, JSON.stringify(a));
}

export const alertId = () => Math.random().toString(36).slice(2, 10);

/** Level the alert compares against right now (fixed price, or the drawn line's value at this time). */
export function alertLevel(a: PriceAlert, nowSec = Date.now() / 1000): number | null {
  if (a.price !== undefined) return a.price;
  if (!a.drawingId) return null;
  const d = (loadDrawings()[a.symbol] ?? []).find((x) => x.id === a.drawingId);
  return d ? linePriceAt(d, nowSec) : null;
}

/** Did price move from prev to cur through the level in the alert's direction? */
export function crossed(cond: AlertCondition, level: number, prev: number, cur: number) {
  const up = prev < level && cur >= level;
  const down = prev > level && cur <= level;
  return cond === "above" ? up : cond === "below" ? down : up || down;
}

export const conditionText: Record<AlertCondition, string> = {
  crossing: "Crossing",
  above: "Crossing up",
  below: "Crossing down",
};
