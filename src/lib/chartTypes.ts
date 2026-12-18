import type { Candle } from "./binance";

export type ChartType = "candles" | "hollow" | "heikin" | "bars" | "line" | "area";

export const CHART_TYPES: { id: ChartType; label: string }[] = [
  { id: "candles", label: "Candles" },
  { id: "hollow", label: "Hollow candles" },
  { id: "heikin", label: "Heikin Ashi" },
  { id: "bars", label: "Bars" },
  { id: "line", label: "Line" },
  { id: "area", label: "Area" },
];

/** Heikin Ashi candles from regular candles. */
export function heikinAshi(c: Candle[]): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < c.length; i++) {
    const close = (c[i].open + c[i].high + c[i].low + c[i].close) / 4;
    const open = i === 0 ? (c[i].open + c[i].close) / 2 : (out[i - 1].open + out[i - 1].close) / 2;
    out.push({ ...c[i], open, close, high: Math.max(c[i].high, open, close), low: Math.min(c[i].low, open, close) });
  }
  return out;
}
