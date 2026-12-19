"use client";

import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { fetchCandles, type Candle, type Interval } from "@/lib/binance";
import type { Trade } from "@/lib/journal";

const UP = "#10b981";
const DOWN = "#ef4444";
const SEC: Record<Interval, number> = { "1m": 60, "5m": 300, "15m": 900, "30m": 1800, "1h": 3600, "4h": 14400, "1d": 86400, "1w": 604800, "1M": 2592000 };
const ORDER: Interval[] = ["1m", "5m", "15m", "30m", "1h", "4h", "1d", "1w", "1M"];

/** Map a journal symbol to a chart symbol: Binance pair for crypto, Yahoo ticker for forex/metals. */
export function chartSymbol(t: Trade): { source: "binance" | "yahoo"; symbol: string } {
  const raw = t.symbol.toUpperCase();
  if (t.market === "crypto") {
    // futures-only multiplier names (1000PEPEUSDT) chart as the spot pair
    return { source: "binance", symbol: raw.replace(/^1000+(?=[A-Z])/, "").replace(/[^A-Z0-9]/g, "") };
  }
  const s = raw.replace(/[^A-Z]/g, "").slice(0, 6); // strip broker suffixes: EURUSD.m, EURUSDpro
  if (s.startsWith("XAU")) return { source: "yahoo", symbol: "GC=F" };
  if (s.startsWith("XAG")) return { source: "yahoo", symbol: "SI=F" };
  return { source: "yahoo", symbol: `${s}=X` };
}

/** Interval that shows the whole trade with some context. */
function pickInterval(minutes: number): Interval {
  if (minutes < 90) return "1m";
  if (minutes < 8 * 60) return "5m";
  if (minutes < 36 * 60) return "15m";
  if (minutes < 6 * 1440) return "1h";
  if (minutes < 25 * 1440) return "4h";
  if (minutes < 200 * 1440) return "1d";
  return "1w";
}

async function load(t: Trade, interval: Interval): Promise<{ candles: Candle[]; interval: Interval }> {
  const { source, symbol } = chartSymbol(t);
  const open = Date.parse(t.openedAt);
  const close = Date.parse(t.closedAt ?? new Date().toISOString());
  if (source === "binance") {
    const pad = 80 * SEC[interval] * 1000;
    const end = Math.min(Date.now(), close + pad);
    const bars = Math.min(1000, Math.ceil((end - open + pad) / (SEC[interval] * 1000)) + 5);
    return { candles: await fetchCandles(symbol, interval, bars, end), interval };
  }
  // Yahoo: fixed lookback per interval; step up until the trade is inside the data
  for (let i = ORDER.indexOf(interval); i < ORDER.length; i++) {
    const iv = ORDER[i];
    const res = await fetch(`/api/yahoo/chart?symbol=${encodeURIComponent(symbol)}&interval=${iv}`);
    if (!res.ok) continue;
    const candles = (await res.json()) as Candle[];
    if (candles.length && candles[0].time * 1000 <= open) return { candles, interval: iv };
  }
  return { candles: [], interval };
}

/** Candles around a trade with entry / exit markers and entry, exit, stop and target lines. */
export default function TradeChart({ trade, height = 380 }: { trade: Trade; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const markersApi = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const dur = (Date.parse(trade.closedAt ?? new Date().toISOString()) - Date.parse(trade.openedAt)) / 60000;
  const [interval, setTf] = useState<Interval>(pickInterval(dur));
  const [state, setState] = useState<{ status: "loading" | "ok" | "error"; msg?: string; shown?: Interval }>({ status: "loading" });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const c = createChart(el, {
      height,
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "#09090b" }, textColor: "#a1a1aa", fontSize: 11, attributionLogo: false },
      grid: { vertLines: { color: "#18181b" }, horzLines: { color: "#18181b" } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: "#27272a" },
      timeScale: { borderColor: "#27272a", timeVisible: true },
    });
    chart.current = c;
    series.current = c.addSeries(CandlestickSeries, { upColor: UP, downColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, borderVisible: false });
    markersApi.current = createSeriesMarkers(series.current, []);
    return () => {
      c.remove();
      chart.current = series.current = null;
      markersApi.current = null;
    };
  }, [height]);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- show the spinner while the new interval loads
    setState({ status: "loading" });
    load(trade, interval)
      .then(({ candles, interval: shown }) => {
        const s = series.current;
        const c = chart.current;
        if (cancelled || !s || !c) return;
        if (!candles.length) {
          setState({ status: "error", msg: "No chart data for this symbol and date (free data only goes back so far)." });
          return;
        }
        s.setData(candles.map((k) => ({ time: k.time as UTCTimestamp, open: k.open, high: k.high, low: k.low, close: k.close })));
        const step = SEC[shown];
        const barAt = (iso: string) => {
          const t = Math.floor(Date.parse(iso) / 1000);
          let best = candles[0].time;
          for (const k of candles) if (k.time <= t) best = k.time;
          return best as UTCTimestamp;
        };
        const long = trade.side === "long";
        const markers = [
          {
            time: barAt(trade.openedAt),
            position: long ? ("belowBar" as const) : ("aboveBar" as const),
            shape: long ? ("arrowUp" as const) : ("arrowDown" as const),
            color: "#3b82f6",
            text: `${long ? "Buy" : "Sell"} ${trade.entryPrice}`,
          },
        ];
        if (trade.closedAt && trade.exitPrice !== undefined)
          markers.push({
            time: barAt(trade.closedAt),
            position: long ? ("aboveBar" as const) : ("belowBar" as const),
            shape: long ? ("arrowDown" as const) : ("arrowUp" as const),
            color: "#f59e0b",
            text: `Exit ${trade.exitPrice}`,
          });
        markersApi.current?.setMarkers(markers.sort((a, b) => a.time - b.time));
        s.priceLines().forEach((l) => s.removePriceLine(l));
        const line = (price: number | undefined, color: string, title: string, style = LineStyle.Solid) =>
          price !== undefined && s.createPriceLine({ price, color, title, lineWidth: 1, lineStyle: style, axisLabelVisible: true });
        line(trade.entryPrice, "#3b82f6", "Entry");
        line(trade.exitPrice, "#f59e0b", "Exit");
        line(trade.stopLoss, DOWN, "SL", LineStyle.Dashed);
        line(trade.takeProfit, UP, "TP", LineStyle.Dashed);
        // frame the trade with some bars either side
        const from = barAt(trade.openedAt) - 40 * step;
        const to = (trade.closedAt ? barAt(trade.closedAt) : candles[candles.length - 1].time) + 25 * step;
        c.timeScale().setVisibleRange({ from: Math.max(candles[0].time, from) as UTCTimestamp, to: Math.min(candles[candles.length - 1].time, to) as UTCTimestamp });
        setState({ status: "ok", shown });
      })
      .catch(() => !cancelled && setState({ status: "error", msg: "Could not load candles for this symbol." }));
    return () => {
      cancelled = true;
    };
  }, [trade, interval]);

  return (
    <div className="relative">
      <div className="absolute left-2 top-2 z-10 flex gap-0.5 rounded bg-zinc-900/90 p-0.5 text-xs">
        {ORDER.map((iv) => (
          <button
            key={iv}
            onClick={() => setTf(iv)}
            className={`rounded px-1.5 py-0.5 ${(state.shown ?? interval) === iv ? "bg-zinc-700 text-zinc-50" : "text-zinc-400 hover:bg-zinc-800"}`}
          >
            {iv}
          </button>
        ))}
      </div>
      <div ref={box} style={{ height }} />
      {state.status !== "ok" && (
        <div className="absolute inset-0 grid place-items-center bg-zinc-950/70 text-sm text-zinc-400">
          {state.status === "loading" ? "Loading chart…" : state.msg}
        </div>
      )}
    </div>
  );
}
