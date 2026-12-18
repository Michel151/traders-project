"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type MouseEventParams,
  type SeriesType,
  type UTCTimestamp,
} from "lightweight-charts";
import { INTERVALS, fetchCandles, formatPrice, openStream, parseKline, type Candle, type Interval } from "@/lib/binance";
import {
  EMA_COLORS,
  INDICATORS,
  bollinger,
  closes,
  ema,
  macd,
  rsi,
  type IndicatorKey,
} from "@/lib/indicators";
import type { Instrument } from "@/lib/markets";

const UP = "#10b981";
const DOWN = "#ef4444";
const POLL_MS = 15_000;

async function fetchYahooCandles(symbol: string, interval: Interval): Promise<Candle[]> {
  const res = await fetch(`/api/yahoo/chart?symbol=${encodeURIComponent(symbol)}&interval=${interval}`);
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json as Candle[];
}

const t = (c: Candle) => c.time as UTCTimestamp;
const toBar = (c: Candle) => ({ time: t(c), open: c.open, high: c.high, low: c.low, close: c.close });
const toVol = (c: Candle) => ({ time: t(c), value: c.volume, color: c.close >= c.open ? `${UP}55` : `${DOWN}55` });
const line = (candles: Candle[], values: number[]) =>
  candles.flatMap((c, i) => (Number.isFinite(values[i]) ? [{ time: t(c), value: values[i] }] : []));

/** Merge fresh candles into the stored array (replace same time, append newer). */
function merge(data: Candle[], fresh: Candle[]) {
  for (const c of fresh) {
    const last = data[data.length - 1];
    if (!last || c.time > last.time) data.push(c);
    else if (c.time === last.time) data[data.length - 1] = c;
  }
}

type Legend = { o: number; h: number; l: number; c: number; v: number; chg: number };

export type IndicatorState = Record<IndicatorKey, boolean>;

export default function PriceChart({
  instrument,
  interval,
  onIntervalChange,
  indicators,
  onIndicatorsChange,
}: {
  instrument: Instrument;
  interval: Interval;
  onIntervalChange: (i: Interval) => void;
  indicators: IndicatorState;
  onIndicatorsChange: (s: IndicatorState) => void;
}) {
  const { id: symbol, source } = instrument;
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const candleSeries = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volSeries = useRef<ISeriesApi<"Histogram"> | null>(null);
  const indSeries = useRef<Partial<Record<string, ISeriesApi<SeriesType>>>>({});
  const data = useRef<Candle[]>([]);
  const enabled = useRef(indicators);
  const [error, setError] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const loading = loadedKey !== `${symbol}|${interval}`;
  const [legend, setLegend] = useState<Legend | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const lastLegend = useCallback(() => {
    const d = data.current;
    const c = d[d.length - 1];
    if (!c) return null;
    const prev = d[d.length - 2]?.close ?? c.open;
    return { o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume, chg: ((c.close - prev) / prev) * 100 };
  }, []);

  /** Recompute every enabled indicator from the stored candles. */
  const renderIndicators = useCallback(() => {
    const d = data.current;
    const s = indSeries.current;
    const cl = closes(d);
    const on = enabled.current;
    (["ema20", "ema50", "ema200"] as const).forEach((k) => {
      if (on[k]) s[k]?.setData(line(d, ema(cl, Number(k.slice(3)))));
    });
    if (on.bb) {
      const b = bollinger(cl, 20, 2);
      s.bbUpper?.setData(line(d, b.upper));
      s.bbMid?.setData(line(d, b.mid));
      s.bbLower?.setData(line(d, b.lower));
    }
    if (on.rsi) s.rsi?.setData(line(d, rsi(cl, 14)));
    if (on.macd) {
      const m = macd(cl);
      s.macdLine?.setData(line(d, m.line));
      s.macdSignal?.setData(line(d, m.signal));
      s.macdHist?.setData(
        d.flatMap((c, i) =>
          Number.isFinite(m.hist[i]) ? [{ time: t(c), value: m.hist[i], color: m.hist[i] >= 0 ? `${UP}99` : `${DOWN}99` }] : [],
        ),
      );
    }
  }, []);

  // Create the chart once.
  useEffect(() => {
    if (!box.current) return;
    const c = createChart(box.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "#09090b" },
        textColor: "#a1a1aa",
        panes: { separatorColor: "#27272a", separatorHoverColor: "#3f3f46" },
      },
      grid: { vertLines: { color: "#18181b" }, horzLines: { color: "#18181b" } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: "#27272a" },
      timeScale: { borderColor: "#27272a", timeVisible: true, rightOffset: 8 },
    });
    candleSeries.current = c.addSeries(CandlestickSeries, {
      upColor: UP,
      downColor: DOWN,
      wickUpColor: UP,
      wickDownColor: DOWN,
      borderVisible: false,
    });
    volSeries.current = c.addSeries(HistogramSeries, {
      priceScaleId: "vol",
      priceFormat: { type: "volume" },
      lastValueVisible: false,
      priceLineVisible: false,
    });
    c.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });

    const onMove = (p: MouseEventParams) => {
      const bar = candleSeries.current && p.seriesData.get(candleSeries.current);
      if (!bar || !("open" in bar)) return setLegend(lastLegend());
      const i = data.current.findIndex((x) => x.time === bar.time);
      const prev = i > 0 ? data.current[i - 1].close : bar.open;
      setLegend({
        o: bar.open, h: bar.high, l: bar.low, c: bar.close,
        v: data.current[i]?.volume ?? 0,
        chg: ((bar.close - prev) / prev) * 100,
      });
    };
    c.subscribeCrosshairMove(onMove);
    chart.current = c;
    return () => {
      c.unsubscribeCrosshairMove(onMove);
      c.remove();
      chart.current = null;
      indSeries.current = {};
    };
  }, [lastLegend]);

  // Add / remove indicator series when the selection changes.
  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    enabled.current = indicators;
    for (const s of Object.values(indSeries.current)) if (s) c.removeSeries(s);
    indSeries.current = {};
    for (let p = c.panes().length - 1; p >= 1; p--) c.removePane(p);

    const s = indSeries.current;
    const opts = { lineWidth: 1 as const, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false };
    (["ema20", "ema50", "ema200"] as const).forEach((k) => {
      if (indicators[k]) s[k] = c.addSeries(LineSeries, { ...opts, color: EMA_COLORS[k], lineWidth: 2 });
    });
    if (indicators.bb) {
      s.bbUpper = c.addSeries(LineSeries, { ...opts, color: "#38bdf8" });
      s.bbMid = c.addSeries(LineSeries, { ...opts, color: "#38bdf888", lineStyle: LineStyle.Dashed });
      s.bbLower = c.addSeries(LineSeries, { ...opts, color: "#38bdf8" });
    }
    let pane = 1;
    if (indicators.rsi) {
      const r = c.addSeries(
        LineSeries,
        {
          ...opts,
          color: "#c084fc",
          lastValueVisible: true,
          autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
        },
        pane,
      );
      r.createPriceLine({ price: 70, color: "#52525b", lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false });
      r.createPriceLine({ price: 30, color: "#52525b", lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false });
      s.rsi = r;
      pane++;
    }
    if (indicators.macd) {
      s.macdHist = c.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, pane);
      s.macdLine = c.addSeries(LineSeries, { ...opts, color: "#3b82f6" }, pane);
      s.macdSignal = c.addSeries(LineSeries, { ...opts, color: "#f59e0b" }, pane);
      pane++;
    }
    // Price pane gets most of the height; each indicator pane about a fifth.
    c.panes().forEach((p, i) => p.setStretchFactor(i === 0 ? 1 : 0.28));
    renderIndicators();
  }, [indicators, renderIndicators]);

  // Load history, then keep the last candle live (WebSocket for crypto, polling for forex).
  useEffect(() => {
    let cancelled = false;
    data.current = [];
    candleSeries.current?.setData([]);
    volSeries.current?.setData([]);
    renderIndicators();

    const applyAll = () => {
      candleSeries.current?.setData(data.current.map(toBar));
      volSeries.current?.setData(data.current.map(toVol));
      renderIndicators();
      setLegend(lastLegend());
    };
    const applyLive = (fresh: Candle[]) => {
      if (!data.current.length) return;
      merge(data.current, fresh);
      for (const c of fresh) {
        if (c.time < data.current[data.current.length - 1].time) continue;
        candleSeries.current?.update(toBar(c));
        volSeries.current?.update(toVol(c));
      }
      renderIndicators();
      setLegend(lastLegend());
    };

    const load = source === "binance" ? fetchCandles : fetchYahooCandles;
    load(symbol, interval)
      .then((d) => {
        if (cancelled) return;
        setError(null);
        data.current = d;
        applyAll();
        chart.current?.timeScale().fitContent();
        chart.current?.timeScale().scrollToRealTime();
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => !cancelled && setLoadedKey(`${symbol}|${interval}`));

    if (source === "binance") {
      const close = openStream([`${symbol.toLowerCase()}@kline_${interval}`], ({ data: d }) => applyLive([parseKline(d)]));
      return () => {
        cancelled = true;
        close();
      };
    }
    const timer = window.setInterval(async () => {
      try {
        const d = await fetchYahooCandles(symbol, interval);
        if (!cancelled) applyLive(d.slice(-3));
      } catch {
        // keep the chart as is; next poll retries
      }
    }, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [symbol, source, interval, renderIndicators, lastLegend]);

  const activeCount = Object.values(indicators).filter(Boolean).length;
  const up = (legend?.chg ?? 0) >= 0;

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-1 border-b border-zinc-800 px-3 py-2">
        <span className="mr-3 font-semibold">{instrument.label}</span>
        {INTERVALS.map((i) => (
          <button
            key={i}
            onClick={() => onIntervalChange(i)}
            className={`rounded px-2 py-0.5 text-xs ${i === interval ? "bg-zinc-700 text-zinc-50" : "text-zinc-400 hover:bg-zinc-800"}`}
          >
            {i}
          </button>
        ))}
        <div className="relative ml-2">
          <button
            onClick={() => setMenuOpen((o) => !o)}
            className="rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300 hover:bg-zinc-800"
          >
            Indicators{activeCount ? ` (${activeCount})` : ""}
          </button>
          {menuOpen && (
            <div className="absolute left-0 top-7 z-20 w-48 rounded-md border border-zinc-700 bg-zinc-900 p-1 shadow-xl">
              {INDICATORS.map((ind) => (
                <label key={ind.key} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-zinc-800">
                  <input
                    type="checkbox"
                    checked={indicators[ind.key]}
                    onChange={(e) => onIndicatorsChange({ ...indicators, [ind.key]: e.target.checked })}
                    className="accent-emerald-500"
                  />
                  {ind.label}
                </label>
              ))}
            </div>
          )}
        </div>
        {source === "yahoo" && <span className="ml-auto text-[11px] text-zinc-500">Refreshes every 15s</span>}
        {source === "binance" && <span className="ml-auto flex items-center gap-1 text-[11px] text-emerald-500"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />Live</span>}
      </div>

      <div className="relative min-h-0 flex-1" onClick={() => menuOpen && setMenuOpen(false)}>
        <div ref={box} className="absolute inset-0" />
        <div className="pointer-events-none absolute left-3 top-2 z-10 font-mono text-xs tabular-nums">
          {legend && (
            <div className="flex flex-wrap gap-x-3 text-zinc-400">
              <span>O <span className={up ? "text-emerald-400" : "text-red-400"}>{formatPrice(legend.o)}</span></span>
              <span>H <span className={up ? "text-emerald-400" : "text-red-400"}>{formatPrice(legend.h)}</span></span>
              <span>L <span className={up ? "text-emerald-400" : "text-red-400"}>{formatPrice(legend.l)}</span></span>
              <span>C <span className={up ? "text-emerald-400" : "text-red-400"}>{formatPrice(legend.c)}</span></span>
              <span className={up ? "text-emerald-400" : "text-red-400"}>{up ? "+" : ""}{legend.chg.toFixed(2)}%</span>
              {source === "binance" && <span>Vol {legend.v.toLocaleString("en-US", { maximumFractionDigits: 2 })}</span>}
            </div>
          )}
          <div className="mt-1 flex flex-wrap gap-x-3">
            {(["ema20", "ema50", "ema200"] as const).filter((k) => indicators[k]).map((k) => (
              <span key={k} style={{ color: EMA_COLORS[k] }}>EMA {k.slice(3)}</span>
            ))}
            {indicators.bb && <span className="text-sky-400">BB 20,2</span>}
          </div>
        </div>
        {loading && <div className="absolute inset-0 z-10 grid place-items-center text-sm text-zinc-500">Loading {instrument.label}…</div>}
        {error && !loading && (
          <div className="absolute inset-0 z-10 grid place-items-center text-sm text-red-400">Could not load data: {error}</div>
        )}
      </div>
    </div>
  );
}
