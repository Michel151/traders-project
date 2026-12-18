"use client";

import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  HistogramSeries,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { INTERVALS, fetchCandles, openStream, parseKline, type Candle, type Interval } from "@/lib/binance";
import type { Instrument } from "@/lib/markets";

const POLL_MS = 15_000;

async function fetchYahooCandles(symbol: string, interval: Interval): Promise<Candle[]> {
  const res = await fetch(`/api/yahoo/chart?symbol=${encodeURIComponent(symbol)}&interval=${interval}`);
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as Candle[];
}

const UP = "#10b981";
const DOWN = "#ef4444";

function toBar(c: Candle) {
  return { time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close };
}
function toVol(c: Candle) {
  return { time: c.time as UTCTimestamp, value: c.volume, color: c.close >= c.open ? `${UP}66` : `${DOWN}66` };
}

export default function PriceChart({ instrument }: { instrument: Instrument }) {
  const { id: symbol, source } = instrument;
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const candles = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volume = useRef<ISeriesApi<"Histogram"> | null>(null);
  const [interval, setTf] = useState<Interval>("1h");
  const [error, setError] = useState<string | null>(null);

  // Create the chart once.
  useEffect(() => {
    if (!box.current) return;
    const c = createChart(box.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "#09090b" }, textColor: "#a1a1aa" },
      grid: { vertLines: { color: "#18181b" }, horzLines: { color: "#18181b" } },
      rightPriceScale: { borderColor: "#27272a" },
      timeScale: { borderColor: "#27272a", timeVisible: true },
    });
    candles.current = c.addSeries(CandlestickSeries, {
      upColor: UP,
      downColor: DOWN,
      wickUpColor: UP,
      wickDownColor: DOWN,
      borderVisible: false,
    });
    volume.current = c.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" } });
    c.priceScale("vol").applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
    chart.current = c;
    return () => c.remove();
  }, []);

  // Load history, then keep the last candle live (WebSocket for crypto, polling for Yahoo).
  useEffect(() => {
    let cancelled = false;
    const load = source === "binance" ? fetchCandles : fetchYahooCandles;
    load(symbol, interval)
      .then((data) => {
        if (cancelled) return;
        setError(null);
        candles.current?.setData(data.map(toBar));
        volume.current?.setData(data.map(toVol));
        chart.current?.timeScale().fitContent();
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)));

    if (source === "binance") {
      const close = openStream([`${symbol.toLowerCase()}@kline_${interval}`], ({ data }) => {
        const c = parseKline(data);
        candles.current?.update(toBar(c));
        volume.current?.update(toVol(c));
      });
      return () => {
        cancelled = true;
        close();
      };
    }

    const timer = window.setInterval(async () => {
      try {
        const data = await fetchYahooCandles(symbol, interval);
        if (cancelled) return;
        const lastTime = candles.current?.data().at(-1)?.time as number | undefined;
        for (const c of data.slice(-3)) {
          if (lastTime !== undefined && c.time < lastTime) continue;
          candles.current?.update(toBar(c));
          volume.current?.update(toVol(c));
        }
      } catch {
        // keep the chart as is; next poll will retry
      }
    }, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [symbol, source, interval]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-1 border-b border-zinc-800 px-3 py-2">
        <span className="mr-3 font-semibold">{instrument.label}</span>
        {INTERVALS.map((i) => (
          <button
            key={i}
            onClick={() => setTf(i)}
            className={`rounded px-2 py-0.5 text-xs ${
              i === interval ? "bg-zinc-700 text-zinc-50" : "text-zinc-400 hover:bg-zinc-800"
            }`}
          >
            {i}
          </button>
        ))}
        {error && <span className="ml-auto text-xs text-red-400">{error}</span>}
      </div>
      <div ref={box} className="min-h-0 flex-1" />
    </div>
  );
}
