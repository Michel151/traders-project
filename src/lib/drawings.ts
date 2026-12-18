// Chart drawings. Points are stored as (time, price) so drawings survive reloads and timeframe changes.
import type { Candle } from "./binance";

export type ToolType =
  | "trendline"
  | "ray"
  | "extended"
  | "hline"
  | "hray"
  | "vline"
  | "rect"
  | "fib"
  | "long"
  | "short"
  | "measure"
  | "text";

export type Point = { time: number; price: number };

export type Drawing = {
  id: string;
  type: ToolType;
  points: Point[]; // 1 point (hline, hray, vline, text), 2 points (most), 3 for long/short (entry, stop, target)
  color: string;
  width: number;
  locked?: boolean;
  text?: string;
};

export type ToolDef = { type: ToolType; label: string; points: 1 | 2; group: "lines" | "shapes" | "fib" | "trade" | "notes"; hotkey?: string };

export const TOOLS: ToolDef[] = [
  { type: "trendline", label: "Trend line", points: 2, group: "lines", hotkey: "Alt+T" },
  { type: "ray", label: "Ray", points: 2, group: "lines" },
  { type: "extended", label: "Extended line", points: 2, group: "lines" },
  { type: "hline", label: "Horizontal line", points: 1, group: "lines", hotkey: "Alt+H" },
  { type: "hray", label: "Horizontal ray", points: 1, group: "lines" },
  { type: "vline", label: "Vertical line", points: 1, group: "lines", hotkey: "Alt+V" },
  { type: "rect", label: "Rectangle", points: 2, group: "shapes" },
  { type: "fib", label: "Fib retracement", points: 2, group: "fib", hotkey: "Alt+F" },
  { type: "long", label: "Long position", points: 2, group: "trade" },
  { type: "short", label: "Short position", points: 2, group: "trade" },
  { type: "measure", label: "Measure", points: 2, group: "shapes" },
  { type: "text", label: "Text", points: 1, group: "notes" },
];

export const toolDef = (t: ToolType) => TOOLS.find((d) => d.type === t)!;

export const DEFAULT_COLORS: Partial<Record<ToolType, string>> = {
  rect: "#a855f7",
  fib: "#94a3b8",
  measure: "#3b82f6",
  text: "#e4e4e7",
};
export const PALETTE = ["#3b82f6", "#22c55e", "#ef4444", "#f59e0b", "#a855f7", "#06b6d4", "#e4e4e7", "#f472b6"];

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
export const FIB_COLORS = ["#94a3b8", "#ef4444", "#f59e0b", "#22c55e", "#06b6d4", "#3b82f6", "#94a3b8"];

// ---- time <-> logical index (works for future / past times outside the loaded data) ----

export function timeToLogical(candles: Candle[], intervalSec: number, time: number): number {
  const n = candles.length;
  if (!n) return 0;
  if (time >= candles[n - 1].time) return n - 1 + (time - candles[n - 1].time) / intervalSec;
  if (time <= candles[0].time) return (time - candles[0].time) / intervalSec;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time <= time) lo = mid;
    else hi = mid;
  }
  const span = candles[hi].time - candles[lo].time;
  return lo + (span ? (time - candles[lo].time) / span : 0);
}

export function logicalToTime(candles: Candle[], intervalSec: number, logical: number): number {
  const n = candles.length;
  if (!n) return Math.round(Date.now() / 1000);
  const i = Math.round(logical);
  if (i >= n - 1) return candles[n - 1].time + (i - (n - 1)) * intervalSec;
  if (i <= 0) return candles[0].time + i * intervalSec;
  return candles[i].time;
}

/** Magnet: snap a price to the nearest O/H/L/C of the bar at that logical index. */
export function snapPrice(candles: Candle[], logical: number, price: number): number {
  const c = candles[Math.round(logical)];
  if (!c) return price;
  return [c.open, c.high, c.low, c.close].reduce((best, p) => (Math.abs(p - price) < Math.abs(best - price) ? p : best), c.close);
}

/** Price of a 2-point line at a given time (for trend line alerts). */
export function linePriceAt(d: Drawing, time: number): number | null {
  if (d.type === "hline" || d.type === "hray") return d.points[0].price;
  if (d.points.length < 2) return null;
  const [a, b] = d.points;
  if (a.time === b.time) return null;
  if (d.type === "trendline" && (time < Math.min(a.time, b.time) || time > Math.max(a.time, b.time))) return null;
  if (d.type === "ray" && (b.time - a.time) * (time - a.time) < 0) return null;
  return a.price + ((b.price - a.price) * (time - a.time)) / (b.time - a.time);
}

/** Long/short: [entry (start time), stop (end time), target (end time)]. Target defaults to 2R. */
export function positionPoints(entry: Point, stop: Point): Point[] {
  return [entry, stop, { time: stop.time, price: entry.price + 2 * (entry.price - stop.price) }];
}

// ---- storage (per symbol) ----

const KEY = "tradedesk.drawings.v1";

export function loadDrawings(): Record<string, Drawing[]> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}

export function saveDrawings(all: Record<string, Drawing[]>) {
  localStorage.setItem(KEY, JSON.stringify(all));
}

export const drawingId = () => Math.random().toString(36).slice(2, 10);

// Distance from point to segment (pixels), for hit testing.
export function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2)) : 0;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export const INTERVAL_SECONDS: Record<string, number> = {
  "1m": 60,
  "5m": 300,
  "15m": 900,
  "1h": 3600,
  "4h": 14400,
  "1d": 86400,
  "1w": 604800,
};
