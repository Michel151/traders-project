"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  LineType,
  PriceScaleMode,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type MouseEventParams,
  type SeriesType,
  type UTCTimestamp,
} from "lightweight-charts";
import { logPlan } from "@/lib/planJournal";
import { INTERVALS, fetchCandles, formatPrice, priceDigits, roundPrice, openStream, parseKline, type Candle, type Interval } from "@/lib/binance";
import { candleStep, defOf, instanceTitle, paramsOf, newInstance, type IndicatorInstance, type IndicatorType } from "@/lib/indicators";
import { CloudFill, SdLayer, SignalMarkers, VolumeProfile, type SignalLevels, type SignalMark } from "@/lib/chartPrimitives";
import { biasOutputs, loadBiasCandles, sdOverlay, sdParamsFrom } from "@/lib/sdChart";
import { masterPlan, type MasterPlan } from "@/lib/sdMaster";
import type { BiasInput } from "@/lib/sd";
import { detectAll, simulate, type Strategy } from "@/lib/signals/engine";
import type { Instrument } from "@/lib/markets";
import { TIMEZONES, formatDateTime, localZoneName, tickFormatter } from "@/lib/chartTime";
import { CHART_TYPES, heikinAshi, type ChartType } from "@/lib/chartTypes";
import { alertId, type PriceAlert } from "@/lib/alerts";
import { drawingId } from "@/lib/drawings";
import { TOOLS, toolDef, type Drawing, type ToolType } from "@/lib/drawings";
import type { AlertDraft } from "./AlertDialog";
import DrawingLayer, { type ChangeMode } from "./DrawingLayer";
import DrawingSettings from "./DrawingSettings";
import DrawingToolbar from "./DrawingToolbar";
import IndicatorDialog from "./IndicatorDialog";
import IndicatorSettings from "./IndicatorSettings";
import ContextMenu, { type MenuItem } from "./ContextMenu";
import { BellIcon, CameraIcon, ChevronIcon, FullscreenIcon, EyeIcon, EyeOffIcon, FxIcon, GearIcon, XIcon } from "./icons";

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

function merge(data: Candle[], fresh: Candle[]) {
  for (const c of fresh) {
    const last = data[data.length - 1];
    if (!last || c.time > last.time) data.push(c);
    else if (c.time === last.time) data[data.length - 1] = c;
  }
}

function fmtVal(v: number | undefined) {
  if (v === undefined || !Number.isFinite(v)) return "∅";
  const a = Math.abs(v);
  const d = a >= 1000 ? 2 : a >= 10 ? 2 : a >= 1 ? 4 : a >= 0.01 ? 5 : 6;
  return v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}

const PREFS_KEY = "tradedesk.chart.prefs.v1";
type ScaleMode = "normal" | "log" | "percent";
type Prefs = { chartType: ChartType; tz: string; scale: ScaleMode };
const DEFAULT_PREFS: Prefs = { chartType: "candles", tz: "local", scale: "normal" };
function loadPrefs(): Prefs {
  try {
    return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") };
  } catch {
    return DEFAULT_PREFS;
  }
}

type Rendered = {
  series: Record<string, ISeriesApi<SeriesType>>;
  outputs: Record<string, number[]>;
  pane: number;
  fill?: CloudFill;
  profile?: VolumeProfile;
  signals?: SignalMarkers;
  sd?: SdLayer;
  /** inputs of the last S&D computation: it only reruns when a candle closes or settings change */
  sdKey?: string;
  sdOut?: Record<string, number[]>;
  type?: IndicatorType;
};

const SIG_CODE: Record<Strategy, string> = { pullback: "PB", breakout: "BO", reversal: "RV", cross: "X", sd: "SD" };

/** Run the Signals rules over the chart's closed candles: arrows, results and the latest running setup. */
function signalOverlay(d: Candle[], p: Record<string, number>) {
  const marks: SignalMark[] = [];
  let levels: SignalLevels | null = null;
  let trades = 0, wins = 0, totalR = 0;
  if (d.length < 60) return { marks, levels, trades, wins, totalR };
  const last = d.length - 1; // still forming
  const closed = d.slice(0, last);
  for (const st of detectAll(d, true, last)) {
    {
      const i = st.index;
      if (!p[st.strategy]) continue;
      const o = simulate(st, closed.slice(i + 1));
      const done = o.status !== "open" && o.status !== "tp1";
      if (done) {
        trades++;
        if (o.r > 0) wins++;
        totalR += o.r;
      }
      marks.push({ time: st.barTime, side: st.side, label: SIG_CODE[st.strategy], high: d[i].high, low: d[i].low, r: done && p.results ? o.r : undefined });
      if (!done && p.levels) levels = { time: st.barTime, side: st.side, entry: st.entry, stop: st.stop, tp1: st.tp1, tp2: st.tp2, label: `${st.side === "long" ? "Long" : "Short"} ${SIG_CODE[st.strategy]}` };
    }
  }
  return { marks, levels, trades, wins, totalR };
}

export default function PriceChart({
  instrument,
  interval,
  onIntervalChange,
  indicators,
  onIndicatorsChange,
  drawings,
  onDrawingsChange,
  alerts,
  onNewAlert,
  onAlertsChange,
  active = true,
  onActivate,
  syncTime = null,
  onCrosshairTime,
  compact = false,
}: {
  instrument: Instrument;
  interval: Interval;
  onIntervalChange: (i: Interval) => void;
  indicators: IndicatorInstance[];
  onIndicatorsChange: (s: IndicatorInstance[]) => void;
  drawings: Drawing[];
  onDrawingsChange: (d: Drawing[]) => void;
  alerts: PriceAlert[]; // alerts for this symbol
  onNewAlert: (d: AlertDraft) => void;
  onAlertsChange: (fn: (all: PriceAlert[]) => PriceAlert[]) => void;
  active?: boolean; // keyboard shortcuts only act on the active chart in a multi-chart layout
  onActivate?: () => void;
  syncTime?: number | null; // crosshair time pushed from another chart
  onCrosshairTime?: (t: number | null) => void;
  compact?: boolean; // smaller header for multi-chart layouts
}) {
  const onCrosshairRef = useRef(onCrosshairTime);
  useEffect(() => {
    onCrosshairRef.current = onCrosshairTime;
  });
  const { id: symbol, source } = instrument;
  const wrap = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const candleSeries = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volSeries = useRef<ISeriesApi<"Histogram"> | null>(null);
  const altSeries = useRef<ISeriesApi<"Bar"> | ISeriesApi<"Line"> | ISeriesApi<"Area"> | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const [prefs, setPrefs] = useState<Prefs>(() => (typeof window === "undefined" ? DEFAULT_PREFS : loadPrefs()));
  const [menu, setMenu] = useState<{ x: number; y: number; w: number; h: number; items: MenuItem[] } | null>(null);
  const [awayFromNow, setAwayFromNow] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const chartTypeRef = useRef(prefs.chartType);
  const loadingMore = useRef(false);
  const loadMoreRef = useRef<(() => Promise<void>) | null>(null);
  const noMoreHistory = useRef(false);
  const [historyNote, setHistoryNote] = useState<string | null>(null);
  const rendered = useRef<Map<string, Rendered>>(new Map());
  const data = useRef<Candle[]>([]);
  const current = useRef(indicators);
  // Monthly / weekly / daily / 4H candles for the Supply & Demand indicator's bias and key levels.
  const htf = useRef<{ key: string; candles: BiasInput }>({ key: "", candles: {} });
  // The one S&D plan for this market (same on every timeframe); undefined while loading.
  const master = useRef<{ key: string; plan?: MasterPlan | null }>({ key: "" });

  const [error, setError] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const loading = loadedKey !== `${symbol}|${interval}`;
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  // Snapshot of candles + indicator values for the legend (refs can't be read during render).
  const [snap, setSnap] = useState<{ candles: Candle[]; outputs: Record<string, Record<string, number[]>>; panes: Record<string, number> }>({
    candles: [],
    outputs: {},
    panes: {},
  });
  const [paneTops, setPaneTops] = useState<number[]>([]);
  const [collapsed, setCollapsed] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<IndicatorInstance | null>(null);
  const [activeRow, setActiveRow] = useState<string | null>(null); // legend row showing its buttons
  const [api, setApi] = useState<{ chart: IChartApi; series: ISeriesApi<"Candlestick"> } | null>(null);
  const [tool, setTool] = useState<ToolType | null>(null);
  const [magnet, setMagnet] = useState(false);
  const [stayInDrawing, setStayInDrawing] = useState(false);
  const [lockAll, setLockAll] = useState(false);
  const [drawingsHidden, setDrawingsHidden] = useState(false);
  const [settingsFor, setSettingsFor] = useState<Drawing | null>(null);
  // Undo / redo history of this symbol's drawings.
  const [history, setHistory] = useState<{ past: Drawing[][]; future: Drawing[][] }>({ past: [], future: [] });
  const dragging = useRef(false);
  const [historySymbol, setHistorySymbol] = useState(symbol);
  if (historySymbol !== symbol) {
    setHistorySymbol(symbol);
    setHistory({ past: [], future: [] });
  }
  const [selectedDrawing, setSelectedDrawing] = useState<string | null>(null);
  // "+" button on the price scale (TradingView style): follows the mouse in the main pane.
  const [plus, setPlus] = useState<{ y: number; x: number; price: number } | null>(null);
  const [plusMenu, setPlusMenu] = useState<{ y: number; x: number; price: number } | null>(null);

  /** Pixel offset of each pane's top edge inside the chart box, for placing pane legends. */
  const measurePanes = useCallback(() => {
    const c = chart.current;
    const root = wrap.current;
    if (!c || !root) return;
    const top0 = root.getBoundingClientRect().top;
    const tops = c.panes().map((p) => (p.getHTMLElement()?.getBoundingClientRect().top ?? top0) - top0);
    setPaneTops((prev) => (prev.length === tops.length && prev.every((v, i) => Math.abs(v - tops[i]) < 1) ? prev : tops));
  }, []);

  /** Recompute every indicator from the stored candles and push to its series. */
  const renderIndicators = useCallback(() => {
    const d = data.current;
    for (const inst of current.current) {
      const r = rendered.current.get(inst.id);
      if (!r) continue;
      const def = defOf(inst.type);
      const params = paramsOf(inst);
      r.outputs = d.length ? def.compute(d, params) : {};
      // Outputs may run past the last candle (Ichimoku cloud): those are future bars.
      const step = d.length > 1 ? candleStep(d) : 0;
      const timeAt = (i: number) =>
        (i < d.length ? d[i].time : d[d.length - 1].time + (i - d.length + 1) * step) as UTCTimestamp;
      for (const o of def.outputs) {
        const vals = r.outputs[o.key] ?? [];
        const color = inst.colors[o.key] ?? o.color;
        const last = step ? vals.length : Math.min(vals.length, d.length);
        const points = [];
        let started = false;
        for (let i = 0; i < last; i++) {
          const v = vals[i];
          if (!Number.isFinite(v)) {
            if (o.gaps && started) points.push({ time: timeAt(i) });
            continue;
          }
          started = true;
          if (o.kind === "histogram") points.push({ time: timeAt(i), value: v, color: v >= 0 ? `${UP}99` : `${DOWN}99` });
          else points.push({ time: timeAt(i), value: v });
        }
        if (o.kind === "histogram" && color !== o.color) points.forEach((p) => ((p as { color?: string }).color = `${color}99`));
        r.series[o.key]?.setData(points);
      }
      if (r.fill && def.fill) {
        const a = r.outputs[def.fill.a] ?? [];
        const b = r.outputs[def.fill.b] ?? [];
        const pts = [];
        for (let i = 0; i < a.length && (step || i < d.length); i++) {
          if (Number.isFinite(a[i]) && Number.isFinite(b[i])) pts.push({ time: timeAt(i), a: a[i], b: b[i] });
        }
        r.fill.setData(pts);
      }
      if (r.sd) {
        const closedN = d.length - 1;
        const key = `${closedN}|${d[closedN - 1]?.time}|${d[closedN - 1]?.close}|${JSON.stringify(params)}|${htf.current.key}|${master.current.key}`;
        if (key !== r.sdKey) {
          r.sdKey = key;
          r.series.__sd?.setData(d.map((c) => ({ time: t(c), value: c.close })));
          const o = sdOverlay(d, params, htf.current.candles, master.current.plan);
          r.sd.setData(o.drawing);
          r.signals?.setData(o.marks, o.levels);
          r.sdOut = {
            __trades: [o.trades],
            __wins: [o.wins],
            __r: [o.totalR],
            ...biasOutputs(o.bias),
          };
        }
        r.outputs = r.sdOut ?? {};
        continue;
      }
      if (r.signals) {
        r.series.__sig?.setData(d.map((c) => ({ time: t(c), value: c.close })));
        const o = signalOverlay(d, params);
        r.signals.setData(o.marks, o.levels);
        // legend: setups, win rate and total R of the finished ones
        r.outputs = { __trades: [o.trades], __wins: [o.wins], __r: [o.totalR] };
      }
      if (r.profile) {
        r.series.__vp?.setData(d.map((c) => ({ time: t(c), value: c.close })));
        r.profile.setData(d, {
          rows: params.rows,
          va: params.va,
          width: params.width,
          upColor: UP,
          downColor: DOWN,
          pocColor: "#f59e0b",
        });
      }
    }
    const outputs: Record<string, Record<string, number[]>> = {};
    const panes: Record<string, number> = {};
    for (const [id, r] of rendered.current) {
      outputs[id] = r.outputs;
      panes[id] = r.pane;
    }
    setSnap({ candles: [...d], outputs, panes });
  }, []);

  /** Push all candles to the main series, honouring the chart type. */
  const paintMain = useCallback(() => {
    const d = data.current;
    const type = chartTypeRef.current;
    // enough decimals for tiny prices (0.002845), otherwise the scale shows 0.00
    const last = d.at(-1)?.close;
    if (last !== undefined) {
      const precision = priceDigits(last);
      const priceFormat = { type: "price" as const, precision, minMove: 10 ** -precision };
      candleSeries.current?.applyOptions({ priceFormat });
      altSeries.current?.applyOptions({ priceFormat });
    }
    candleSeries.current?.setData((type === "heikin" ? heikinAshi(d) : d).map(toBar));
    volSeries.current?.setData(d.map(toVol));
    const alt = altSeries.current;
    if (alt) {
      if (type === "bars") (alt as ISeriesApi<"Bar">).setData(d.map(toBar));
      else (alt as ISeriesApi<"Line">).setData(d.map((c) => ({ time: t(c), value: c.close })));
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
        attributionLogo: false,
      },
      grid: { vertLines: { color: "#18181b" }, horzLines: { color: "#18181b" } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: "#27272a" },
      timeScale: { borderColor: "#27272a", timeVisible: true, rightOffset: 8 },
    });

    // Load older candles when the user scrolls near the left edge (Binance only; Yahoo serves a fixed range).
    const onRange = (r: { from: number; to: number } | null) => {
      if (!r || r.from > 15 || loadingMore.current || noMoreHistory.current) return;
      loadMoreRef.current?.();
    };
    c.timeScale().subscribeVisibleLogicalRangeChange(onRange);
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
      if (p.time === undefined) setHoverIdx(null);
      else setHoverIdx(data.current.findIndex((x) => x.time === p.time));
      measurePanes();
      // only real mouse moves are broadcast (programmatic crosshair moves would echo back)
      if (p.sourceEvent) onCrosshairRef.current?.(typeof p.time === "number" ? p.time : null);
    };
    c.subscribeCrosshairMove(onMove);
    chart.current = c;
    setApi({ chart: c, series: candleSeries.current });
    const store = rendered.current;
    const ro = new ResizeObserver(() => requestAnimationFrame(measurePanes));
    ro.observe(box.current);
    return () => {
      ro.disconnect();
      c.unsubscribeCrosshairMove(onMove);
      c.timeScale().unsubscribeVisibleLogicalRangeChange(onRange);
      c.remove();
      chart.current = null;
      setApi(null);
      store.clear();
    };
  }, [measurePanes]);

  // Rebuild indicator series whenever the list or their settings change.
  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    current.current = indicators;
    for (const r of rendered.current.values()) {
      if (r.fill) r.series[r.type ? (defOf(r.type).fill?.a ?? "") : ""]?.detachPrimitive(r.fill);
      if (r.profile) r.series.__vp?.detachPrimitive(r.profile);
      if (r.signals) (r.series.__sig ?? r.series.__sd)?.detachPrimitive(r.signals);
      if (r.sd) r.series.__sd?.detachPrimitive(r.sd);
      for (const s of Object.values(r.series)) c.removeSeries(s);
    }
    rendered.current.clear();
    for (let p = c.panes().length - 1; p >= 1; p--) c.removePane(p);

    let nextPane = 1;
    for (const inst of indicators) {
      const def = defOf(inst.type);
      const pane = def.pane === "price" ? 0 : nextPane++;
      const series: Record<string, ISeriesApi<SeriesType>> = {};
      def.outputs.forEach((o, idx) => {
        const color = inst.colors[o.key] ?? o.color;
        const common = {
          visible: inst.visible,
          priceLineVisible: false,
          lastValueVisible: pane > 0 && idx === def.outputs.length - 1,
          ...(def.range ? { autoscaleInfoProvider: () => ({ priceRange: { minValue: def.range![0], maxValue: def.range![1] } }) } : {}),
          ...(o.noScale ? { autoscaleInfoProvider: () => null } : {}),
        };
        const s =
          o.kind === "histogram"
            ? c.addSeries(HistogramSeries, common, pane)
            : c.addSeries(
                LineSeries,
                {
                  ...common,
                  color,
                  lineWidth: def.pane === "price" && !o.thin ? 2 : 1,
                  lineStyle: o.dashed ? LineStyle.Dashed : LineStyle.Solid,
                  lineType: o.step ? LineType.WithSteps : LineType.Simple,
                  crosshairMarkerVisible: false,
                },
                pane,
              );
        if (idx === 0 && def.range) s.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.08 } });
        if (idx === 0 && def.levels) {
          for (const lvl of def.levels) {
            s.createPriceLine({ price: lvl, color: "#52525b", lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false });
          }
        }
        series[o.key] = s;
      });
      const r: Rendered = { series, outputs: {}, pane, type: inst.type };
      if (def.fill && series[def.fill.a]) {
        r.fill = new CloudFill(def.fill.up, def.fill.down);
        r.fill.setVisible(inst.visible);
        series[def.fill.a].attachPrimitive(r.fill);
      }
      if (def.signals) {
        // An invisible helper series on the price scale carries the signal drawing.
        const helper = c.addSeries(
          LineSeries,
          { color: "rgba(0,0,0,0)", lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, visible: inst.visible, autoscaleInfoProvider: () => null },
          0,
        );
        series.__sig = helper;
        r.signals = new SignalMarkers();
        helper.attachPrimitive(r.signals);
      }
      if (def.sd) {
        // An invisible helper series carries the S&D drawing (zones, structure, Fib) and its entry arrows.
        const helper = c.addSeries(
          LineSeries,
          {
            color: "rgba(0,0,0,0)",
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
            visible: inst.visible,
            autoscaleInfoProvider: () => null,
          },
          0,
        );
        series.__sd = helper;
        r.sd = new SdLayer();
        r.signals = new SignalMarkers();
        helper.attachPrimitive(r.sd);
        helper.attachPrimitive(r.signals);
      }
      if (def.profile) {
        // An invisible helper series on the price scale carries the volume-profile drawing.
        const helper = c.addSeries(
          LineSeries,
          { color: "rgba(0,0,0,0)", lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, visible: inst.visible },
          0,
        );
        series.__vp = helper;
        r.profile = new VolumeProfile({ rows: 24, va: 70, width: 30, upColor: UP, downColor: DOWN, pocColor: "#f59e0b" });
        helper.attachPrimitive(r.profile);
      }
      rendered.current.set(inst.id, r);
    }
    c.panes().forEach((p, i) => p.setStretchFactor(i === 0 ? 1 : 0.28));
    renderIndicators();
    requestAnimationFrame(measurePanes);
  }, [indicators, renderIndicators, measurePanes]);

  // Load history, then keep the last candle live (WebSocket for crypto, polling for forex).
  useEffect(() => {
    let cancelled = false;
    data.current = [];
    noMoreHistory.current = source !== "binance";
    loadingMore.current = false;
    paintMain();
    renderIndicators();

    loadMoreRef.current = async () => {
      const first = data.current[0];
      if (!first || noMoreHistory.current || source !== "binance") return;
      loadingMore.current = true;
      setHistoryNote("Loading older candles…");
      try {
        const older = await fetchCandles(symbol, interval, 1000, first.time * 1000 - 1);
        if (cancelled) return;
        const fresh = older.filter((c) => c.time < first.time);
        if (!fresh.length) noMoreHistory.current = true;
        else {
          data.current = [...fresh, ...data.current];
          paintMain();
          renderIndicators();
        }
        setHistoryNote(null);
      } catch {
        setHistoryNote(null);
      } finally {
        loadingMore.current = false;
      }
    };

    const applyLive = (fresh: Candle[]) => {
      if (!data.current.length) return;
      merge(data.current, fresh);
      if (chartTypeRef.current === "heikin") paintMain();
      else
        for (const c of fresh) {
          if (c.time < data.current[data.current.length - 1].time) continue;
          candleSeries.current?.update(toBar(c));
          volSeries.current?.update(toVol(c));
          const alt = altSeries.current;
          if (alt && chartTypeRef.current === "bars") (alt as ISeriesApi<"Bar">).update(toBar(c));
          else if (alt) (alt as ISeriesApi<"Line">).update({ time: t(c), value: c.close });
        }
      renderIndicators();
    };

    const load = source === "binance" ? fetchCandles : fetchYahooCandles;
    load(symbol, interval)
      .then((d) => {
        if (cancelled) return;
        setError(null);
        data.current = d;
        paintMain();
        renderIndicators();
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
  }, [symbol, source, interval, renderIndicators, paintMain]);

  // Higher-timeframe candles for the Supply & Demand indicator (bias + key levels), refreshed every 15 minutes.
  const needsHtf = indicators.some((i) => defOf(i.type).sd);
  useEffect(() => {
    if (!needsHtf) return;
    let cancelled = false;
    const load = async () => {
      const candles = await loadBiasCandles(source, symbol, interval);
      if (cancelled) return;
      const last = Object.values(candles).map((c) => c?.[c.length - 1]?.close ?? 0);
      htf.current = {
        key: `${symbol}|${interval}|${Date.now()}|${last.join(",")}`,
        candles,
      };
      renderIndicators();
    };
    htf.current = { key: "", candles: {} };
    load();
    const timer = window.setInterval(load, 15 * 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [needsHtf, symbol, source, interval, renderIndicators]);

  // The market's one S&D plan across 4H / 1H / 30M / 15M, refreshed every 5 minutes.
  const sdInst = indicators.find((i) => defOf(i.type).sd);
  const sdParamsKey = sdInst ? JSON.stringify(sdParamsFrom(paramsOf(sdInst))) : "";
  useEffect(() => {
    if (!sdParamsKey) return;
    let cancelled = false;
    const load = async () => {
      try {
        const plan = await masterPlan(source === "binance" ? "crypto" : "forex", symbol, JSON.parse(sdParamsKey));
        if (cancelled) return;
        master.current = { key: `${symbol}|${plan.at}`, plan };
      } catch {
        if (cancelled) return;
        master.current = { key: `${symbol}|failed`, plan: undefined };
      }
      renderIndicators();
    };
    master.current = { key: "" };
    load();
    const timer = window.setInterval(load, 5 * 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [sdParamsKey, symbol, source, renderIndicators]);

  // Chart type: style the candle series or swap in a bar / line / area series.
  useEffect(() => {
    const c = chart.current;
    const cs = candleSeries.current;
    if (!c || !cs) return;
    chartTypeRef.current = prefs.chartType;
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    if (altSeries.current) {
      c.removeSeries(altSeries.current);
      altSeries.current = null;
    }
    const type = prefs.chartType;
    const candleLike = type === "candles" || type === "hollow" || type === "heikin";
    cs.applyOptions({
      visible: candleLike,
      upColor: type === "hollow" ? "rgba(0,0,0,0)" : UP,
      borderVisible: type === "hollow",
      borderUpColor: UP,
      borderDownColor: DOWN,
    });
    if (type === "bars") altSeries.current = c.addSeries(BarSeries, { upColor: UP, downColor: DOWN, thinBars: false });
    if (type === "line") altSeries.current = c.addSeries(LineSeries, { color: "#3b82f6", lineWidth: 2 });
    if (type === "area")
      altSeries.current = c.addSeries(AreaSeries, { lineColor: "#3b82f6", topColor: "#3b82f655", bottomColor: "#3b82f605", lineWidth: 2 });
    paintMain();
  }, [prefs, paintMain]);

  // Time zone for the axis and crosshair.
  useEffect(() => {
    chart.current?.applyOptions({
      localization: { timeFormatter: (time: number) => formatDateTime(prefs.tz, time) },
      timeScale: { tickMarkFormatter: tickFormatter(prefs.tz) },
    });
  }, [prefs.tz, api]);

  // Crosshair pushed from another chart: show it at the nearest candle at or before that time.
  useEffect(() => {
    const c = chart.current;
    const cs = candleSeries.current;
    if (!c || !cs) return;
    if (syncTime === null) {
      c.clearCrosshairPosition();
      return;
    }
    const d = data.current;
    let lo = 0;
    let hi = d.length - 1;
    if (hi < 0 || syncTime < d[0].time) return;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (d[mid].time <= syncTime) lo = mid;
      else hi = mid - 1;
    }
    c.setCrosshairPosition(d[lo].close, d[lo].time as UTCTimestamp, cs);
  }, [syncTime]);

  /** The chart as an image, drawings and title included. */
  async function snapshotCanvas(): Promise<HTMLCanvasElement | null> {
    const c = chart.current;
    if (!c) return null;
    const canvas = c.takeScreenshot();
    const ctx = canvas.getContext("2d");
    const svgEl = wrap.current?.querySelector("svg.absolute") as SVGSVGElement | null;
    if (ctx && svgEl) {
      const xml = new XMLSerializer().serializeToString(svgEl);
      const img = new Image();
      await new Promise<void>((res) => {
        img.onload = () => res();
        img.onerror = () => res();
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
      });
      ctx.drawImage(img, 0, 0);
    }
    if (ctx) {
      ctx.font = "600 14px sans-serif";
      ctx.fillStyle = "#e4e4e7";
      ctx.fillText(`${instrument.label} · ${interval} · ${formatDateTime(prefs.tz, Math.floor(Date.now() / 1000))}`, 12, 22);
    }
    return canvas;
  }

  async function snapshot() {
    const canvas = await snapshotCanvas();
    if (!canvas) return;
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `${instrument.label.replace("/", "")}-${interval}-${new Date().toISOString().slice(0, 16).replace(":", "")}.png`;
    a.click();
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else root.current?.requestFullscreen();
  }

  // Draw active fixed-price alerts as dashed lines on the chart.
  useEffect(() => {
    const series = api?.series;
    if (!series) return;
    const lines: IPriceLine[] = alerts
      .filter((a) => a.status === "active" && a.price !== undefined)
      .map((a) =>
        series.createPriceLine({
          price: a.price!,
          color: "#f59e0b",
          lineVisible: false, // the draggable line itself is drawn by DrawingLayer
          axisLabelVisible: true,
        }),
      );
    return () => lines.forEach((l) => series.removePriceLine(l));
  }, [api, alerts]);

  const lastClose = snap.candles[snap.candles.length - 1]?.close;
  const newPriceAlert = useCallback(
    () => onNewAlert({ symbol, label: instrument.label, price: lastClose }),
    [onNewAlert, symbol, instrument.label, lastClose],
  );

  // Price scale mode (normal / logarithmic / percent), like the toggles at TradingView's bottom right.
  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    const mode = prefs.scale === "log" ? PriceScaleMode.Logarithmic : prefs.scale === "percent" ? PriceScaleMode.Percentage : PriceScaleMode.Normal;
    c.priceScale("right").applyOptions({ mode });
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  }, [prefs, api]);

  // Show the "scroll to the latest bar" button once the user has scrolled back in time.
  useEffect(() => {
    const c = api?.chart;
    if (!c) return;
    const ts = c.timeScale();
    const onRange = () => {
      const pos = ts.scrollPosition();
      setAwayFromNow(pos < -3);
    };
    ts.subscribeVisibleLogicalRangeChange(onRange);
    return () => ts.unsubscribeVisibleLogicalRangeChange(onRange);
  }, [api]);

  /** Reset chart view: default zoom, latest bar in view, every price scale back on auto. */
  const resetView = useCallback(() => {
    const c = chart.current;
    if (!c) return;
    c.timeScale().resetTimeScale();
    c.timeScale().applyOptions({ rightOffset: 8 });
    c.timeScale().scrollToRealTime();
    c.priceScale("right").applyOptions({ autoScale: true });
    for (const r of rendered.current.values()) for (const s of Object.values(r.series)) s.priceScale().applyOptions({ autoScale: true });
  }, []);

  // Hotkeys: Alt+T/H/V/F drawing tools, Alt+A alert, Alt+R reset view.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (!active || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT") return;
      if (e.key === "/" && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setDialogOpen(true);
        return;
      }
      if (!e.altKey) return;
      const k = (e.shiftKey ? "Shift+" : "") + e.key.toUpperCase();
      if (k === "A") {
        e.preventDefault();
        newPriceAlert();
        return;
      }
      if (k === "R") {
        e.preventDefault();
        resetView();
        return;
      }
      const t = TOOLS.find((x) => x.hotkey === `Alt+${k}`);
      if (t) {
        e.preventDefault();
        setTool(t.type);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [newPriceAlert, active, resetView]);

  /** Drawing changes go through here so they can be undone. A drag is one undo step. */
  const changeDrawings = useCallback(
    (next: Drawing[], mode: ChangeMode = "commit") => {
      if (mode === "transient" && !dragging.current) {
        dragging.current = true;
        setHistory((h) => ({ past: [...h.past.slice(-99), drawings], future: [] }));
      } else if (mode === "commit") {
        setHistory((h) => ({ past: [...h.past.slice(-99), drawings], future: [] }));
      }
      if (mode === "end") dragging.current = false;
      onDrawingsChange(next);
    },
    [drawings, onDrawingsChange],
  );
  const undo = useCallback(() => {
    const prev = history.past[history.past.length - 1];
    if (!prev) return;
    setHistory({ past: history.past.slice(0, -1), future: [drawings, ...history.future] });
    onDrawingsChange(prev);
    setSelectedDrawing(null);
  }, [history, drawings, onDrawingsChange]);
  const redo = useCallback(() => {
    const next = history.future[0];
    if (!next) return;
    setHistory({ past: [...history.past, drawings], future: history.future.slice(1) });
    onDrawingsChange(next);
  }, [history, drawings, onDrawingsChange]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (!active || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || !(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (k === "y" || (k === "z" && e.shiftKey)) {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo, active]);

  /**
   * Free 2D dragging like TradingView: the chart library pans time; we add vertical panning of the
   * price pane (this switches the price scale to manual until "Reset chart view" / "auto").
   */
  function onWrapPointerDown(e: React.PointerEvent) {
    if (!tool) setSelectedDrawing(null);
    if (tool || !api || e.button !== 0 || (e.target as HTMLElement).tagName !== "CANVAS" || prefs.scale !== "normal") return;
    const r = e.currentTarget.getBoundingClientRect();
    const { width, height } = api.chart.paneSize(0);
    if (e.clientX - r.left > width || e.clientY - r.top > height) return;
    const scale = api.chart.priceScale("right");
    const startY = e.clientY;
    let start: { from: number; to: number } | null = null;
    const move = (ev: PointerEvent) => {
      const dy = ev.clientY - startY;
      if (!start) {
        if (Math.abs(dy) < 4) return;
        const vr = scale.getVisibleRange();
        if (!vr) return;
        start = { from: vr.from, to: vr.to };
        scale.applyOptions({ autoScale: false });
      }
      const perPx = (start.to - start.from) / height;
      scale.setVisibleRange({ from: start.from + dy * perPx, to: start.to + dy * perPx });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function onWrapContextMenu(e: React.MouseEvent) {
    // Drawings open their own menu; while drawing, right-click cancels the tool.
    if (e.defaultPrevented || tool || !api) return;
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const { width, height } = api.chart.paneSize(0);
    const p = y >= 0 && y <= height && x <= width ? api.series.coordinateToPrice(y) : null;
    const t = x <= width ? api.chart.timeScale().coordinateToTime(x) : null;
    setPlusMenu(null);
    setMenu({ x, y, w: r.width, h: r.height, items: menuItems({ price: p === null ? null : roundPrice(p), time: typeof t === "number" ? t : null }) });
  }

  function copyText(text: string) {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(text);
    window.setTimeout(() => setCopied((c) => (c === text ? null : c)), 1500);
  }

  function menuItems(m: { price: number | null; time: number | null }): MenuItem[] {
    const lastT = snap.candles[snap.candles.length - 1]?.time ?? Math.round(Date.now() / 1000);
    const priceTxt = m.price !== null ? formatPrice(m.price) : "";
    const items: MenuItem[] = [{ label: "Reset chart view", hint: "Alt + R", icon: "⟲", onClick: resetView }];
    if (m.price !== null) {
      const price = m.price;
      items.push(
        { label: <>Copy price <span className="font-mono">{priceTxt}</span></>, icon: "⧉", onClick: () => copyText(String(price)) },
        "sep",
        {
          label: <>Add alert on {instrument.label} at <span className="font-mono">{priceTxt}</span></>,
          icon: <BellIcon className="text-amber-400" />,
          hint: "Alt + A",
          onClick: () => quickAlert(price),
        },
        { label: "Alert with options…", icon: <BellIcon />, onClick: () => onNewAlert({ symbol, label: instrument.label, price }) },
        {
          label: <>Draw horizontal line at <span className="font-mono">{priceTxt}</span></>,
          icon: "—",
          hint: "Alt + H",
          onClick: () => changeDrawings([...drawings, { id: drawingId(), type: "hline", points: [{ time: lastT, price }], color: "#3b82f6", width: 2 }]),
        },
      );
      if (m.time !== null) {
        const time = m.time;
        items.push({
          label: "Draw vertical line here",
          icon: "│",
          hint: "Alt + V",
          onClick: () => changeDrawings([...drawings, { id: drawingId(), type: "vline", points: [{ time, price }], color: "#3b82f6", width: 2 }]),
        });
      }
    }
    items.push(
      "sep",
      { label: "Add indicator…", icon: <FxIcon />, hint: "/", onClick: () => setDialogOpen(true) },
      { label: "Logarithmic scale", checked: prefs.scale === "log", onClick: () => setPrefs({ ...prefs, scale: prefs.scale === "log" ? "normal" : "log" }) },
      { label: "Percent scale", checked: prefs.scale === "percent", onClick: () => setPrefs({ ...prefs, scale: prefs.scale === "percent" ? "normal" : "percent" }) },
      "sep",
      { label: drawingsHidden ? "Show all drawings" : "Hide all drawings", icon: drawingsHidden ? <EyeIcon /> : <EyeOffIcon />, onClick: () => setDrawingsHidden(!drawingsHidden) },
      {
        label: `Remove ${drawings.length} drawing${drawings.length === 1 ? "" : "s"}`,
        icon: "🗑",
        danger: true,
        disabled: !drawings.length,
        onClick: () => {
          changeDrawings(drawings.filter((d) => d.locked));
          setSelectedDrawing(null);
        },
      },
      {
        label: `Remove ${indicators.length} indicator${indicators.length === 1 ? "" : "s"}`,
        icon: <XIcon />,
        danger: true,
        disabled: !indicators.length,
        onClick: () => onIndicatorsChange([]),
      },
      "sep",
      { label: "Take snapshot", icon: <CameraIcon />, onClick: () => snapshot() },
      { label: "Fullscreen", icon: <FullscreenIcon />, onClick: toggleFullscreen },
    );
    return items;
  }

  function onWrapMove(e: React.MouseEvent) {
    if (!api || plusMenu) return;
    const r = e.currentTarget.getBoundingClientRect();
    const y = e.clientY - r.top;
    const { width, height } = api.chart.paneSize(0);
    const price = api.series.coordinateToPrice(y);
    if (y < 0 || y > height || price === null || e.clientX - r.left > width + 70) return setPlus(null);
    setPlus({ y, x: width, price: roundPrice(price) });
  }

  function quickAlert(price: number) {
    if (typeof Notification !== "undefined" && Notification.permission === "default") Notification.requestPermission();
    const a: PriceAlert = {
      id: alertId(),
      symbol,
      label: instrument.label,
      condition: "crossing",
      price,
      repeat: false,
      status: "active",
      createdAt: Date.now(),
    };
    onAlertsChange((all) => [...all, a]);
  }

  // ---- log the S&D plan to the journal (with a chart snapshot); the result is filled in when it closes ----
  const [logMsg, setLogMsg] = useState<string | null>(null);
  async function logMasterPlan() {
    const m = master.current.plan;
    const say = (t: string) => {
      setLogMsg(t);
      setTimeout(() => setLogMsg((x) => (x === t ? null : x)), 4000);
    };
    if (!m || m.kind === "none" || !m.side || m.entry === undefined || m.stop === undefined || m.target === undefined || !m.tf) return say(m === undefined ? "Plan still loading" : "No plan to log right now");
    const canvas = await snapshotCanvas();
    const blob = canvas ? await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/png")) : null;
    const { existed } = await logPlan(
      {
        market: instrument.source === "binance" ? "crypto" : "forex",
        chartId: instrument.id,
        side: m.side,
        entry: m.entry,
        stop: m.stop,
        target: m.target,
        be: m.be,
        rr: m.rr,
        tf: m.tf,
        zone: m.zoneText,
        targetLabel: m.targetLabel,
        notes: m.notes,
        pending: m.kind === "plan",
      },
      blob ?? undefined,
    );
    say(existed ? "Already in the journal" : "Logged to journal ✓");
  }

  // ---- indicator list actions ----
  const update = (inst: IndicatorInstance) => onIndicatorsChange(indicators.map((i) => (i.id === inst.id ? inst : i)));
  const remove = (id: string) => onIndicatorsChange(indicators.filter((i) => i.id !== id));
  const add = (type: IndicatorType) => onIndicatorsChange([...indicators, newInstance(type)]);

  // ---- legend values (read at hovered bar, else the last bar) ----
  const d = snap.candles;
  const idx = hoverIdx !== null && hoverIdx >= 0 ? hoverIdx : d.length - 1;
  const bar = d[idx];
  const prevClose = idx > 0 ? d[idx - 1].close : bar?.open;
  const chg = bar && prevClose ? ((bar.close - prevClose) / prevClose) * 100 : 0;
  const up = chg >= 0;

  const priceInds = indicators.filter((i) => defOf(i.type).pane === "price");
  const paneInds = indicators.filter((i) => defOf(i.type).pane === "own");

  const row = (inst: IndicatorInstance) => {
    const def = defOf(inst.type);
    const outputs = snap.outputs[inst.id] ?? {};
    return (
      <div
        key={inst.id}
        onMouseEnter={() => setActiveRow(inst.id)}
        onMouseLeave={() => setActiveRow((r) => (r === inst.id ? null : r))}
        onClick={() => setActiveRow(inst.id)}
        className={`group pointer-events-auto flex h-6 w-fit items-center gap-2 rounded border px-1 ${
          activeRow === inst.id ? "border-zinc-700 bg-zinc-900/90" : "border-transparent"
        }`}
      >
        <span className={inst.visible ? "text-zinc-300" : "text-zinc-600"}>{instanceTitle(inst)}</span>
        {inst.visible && (
          <span className="flex gap-2">
            {def.outputs.map((o) => (
              <span key={o.key} style={{ color: inst.colors[o.key] ?? o.color }}>
                {fmtVal(outputs[o.key]?.[idx])}
              </span>
            ))}
            {def.sd && (
              <span className="text-zinc-400" title="Higher-timeframe market structure (bias) and the finished entries on this chart: win rate and total R">
                {(["1M", "1w", "1d", "4h"] as const)
                  .filter((tf) => outputs[`__b${tf}`])
                  .map((tf) => {
                    const v = outputs[`__b${tf}`][0];
                    return (
                      <span key={tf} className={`mr-1 ${v > 0 ? "text-emerald-400" : v < 0 ? "text-red-400" : "text-zinc-500"}`}>
                        {tf === "1M" ? "M" : tf === "1w" ? "W" : tf === "1d" ? "D" : "4H"}
                        {v > 0 ? "▲" : v < 0 ? "▼" : "–"}
                      </span>
                    );
                  })}
                {outputs.__bias && (
                  <span className={`mr-2 font-medium ${outputs.__bias[0] > 0 ? "text-emerald-400" : outputs.__bias[0] < 0 ? "text-red-400" : "text-zinc-400"}`}>
                    {outputs.__bias[0] > 0 ? "Bias: buy only" : outputs.__bias[0] < 0 ? "Bias: sell only" : "Bias: mixed, wait"}
                  </span>
                )}
                {outputs.__trades && (
                  <>
                    {outputs.__trades[0]} done · {outputs.__trades[0] ? `${Math.round((outputs.__wins[0] / outputs.__trades[0]) * 100)}% win · ` : ""}
                    <span className={outputs.__r[0] >= 0 ? "text-emerald-400" : "text-red-400"}>
                      {outputs.__r[0] >= 0 ? "+" : ""}
                      {outputs.__r[0].toFixed(1)}R
                    </span>
                  </>
                )}
              </span>
            )}
            {def.sd && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  void logMasterPlan();
                }}
                title="Log this S&D plan to the journal with a chart snapshot. The result is filled in automatically when it closes."
                className="rounded border border-zinc-700 px-1.5 text-[11px] text-zinc-300 hover:bg-zinc-800 hover:text-zinc-50"
              >
                {logMsg ?? "Log plan"}
              </button>
            )}
            {def.signals && outputs.__trades && (
              <span className="text-zinc-400" title="Finished setups on this chart: win rate and total result in R (half at TP1, rest at TP2)">
                {outputs.__trades[0]} done · {outputs.__trades[0] ? `${Math.round((outputs.__wins[0] / outputs.__trades[0]) * 100)}% win · ` : ""}
                <span className={outputs.__r[0] >= 0 ? "text-emerald-400" : "text-red-400"}>
                  {outputs.__r[0] >= 0 ? "+" : ""}
                  {outputs.__r[0].toFixed(1)}R
                </span>
              </span>
            )}
          </span>
        )}
        <span className={`items-center gap-0.5 text-zinc-400 ${activeRow === inst.id ? "flex" : "hidden"}`}>
          <button title={inst.visible ? "Hide" : "Show"} onClick={() => update({ ...inst, visible: !inst.visible })} className="rounded p-0.5 hover:bg-zinc-700 hover:text-zinc-100">
            {inst.visible ? <EyeIcon /> : <EyeOffIcon />}
          </button>
          <button title="Settings" onClick={() => setEditing(inst)} className="rounded p-0.5 hover:bg-zinc-700 hover:text-zinc-100">
            <GearIcon />
          </button>
          <button title="Remove" onClick={() => remove(inst.id)} className="rounded p-0.5 hover:bg-zinc-700 hover:text-red-400">
            <XIcon />
          </button>
        </span>
      </div>
    );
  };

  return (
    <div ref={root} className="flex h-full flex-col bg-zinc-950" onPointerDownCapture={() => onActivate?.()} onMouseLeave={() => onCrosshairRef.current?.(null)}>
      <div className={`flex items-center gap-1 border-b border-zinc-800 px-3 ${compact ? "flex-nowrap overflow-hidden py-1" : "flex-wrap py-2"}`}>
        <span className={`mr-2 shrink-0 font-semibold ${compact ? "text-sm" : ""}`}>{instrument.label}</span>
        {compact ? (
          <select
            title="Timeframe"
            value={interval}
            onChange={(e) => onIntervalChange(e.target.value as Interval)}
            className="rounded bg-zinc-800 px-1 py-0.5 text-xs outline-none"
          >
            {INTERVALS.map((i) => (
              <option key={i} value={i}>{i}</option>
            ))}
          </select>
        ) : (
          INTERVALS.map((i) => (
            <button
              key={i}
              onClick={() => onIntervalChange(i)}
              className={`rounded px-2 py-0.5 text-xs ${i === interval ? "bg-zinc-700 text-zinc-50" : "text-zinc-400 hover:bg-zinc-800"}`}
            >
              {i}
            </button>
          ))
        )}
        <span className="mx-1 h-4 w-px bg-zinc-800" />
        <select
          title="Chart type"
          value={prefs.chartType}
          onChange={(e) => setPrefs({ ...prefs, chartType: e.target.value as ChartType })}
          className="rounded bg-transparent px-1 py-0.5 text-xs text-zinc-300 outline-none hover:bg-zinc-800"
        >
          {CHART_TYPES.map((c) => (
            <option key={c.id} value={c.id} className="bg-zinc-900">{c.label}</option>
          ))}
        </select>
        <button
          onClick={() => setDialogOpen(true)}
          className="flex items-center gap-1.5 rounded px-2 py-0.5 text-xs text-zinc-300 hover:bg-zinc-800"
        >
          <FxIcon /> Indicators
        </button>
        <button
          onClick={newPriceAlert}
          title="Create alert (Alt+A)"
          className="flex items-center gap-1.5 rounded px-2 py-0.5 text-xs text-zinc-300 hover:bg-zinc-800"
        >
          <BellIcon /> Alert
        </button>
        {tool && (
          <span className="rounded bg-emerald-600/20 px-2 py-0.5 text-[11px] text-emerald-300">
            {toolDef(tool).label}:{" "}
            {toolDef(tool).points === 1 ? "click on the chart" : toolDef(tool).points === "free" ? "drag to draw" : `click ${toolDef(tool).points} points`} · Shift
            snaps angle · Esc to cancel
          </span>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {historyNote && !compact && <span className="text-[11px] text-zinc-500">{historyNote}</span>}
          {source === "yahoo" && (
            <span title="Forex data refreshes every 15 seconds" className="whitespace-nowrap text-[11px] text-zinc-500">
              {compact ? "15s" : "Refreshes every 15s"}
            </span>
          )}
          {source === "binance" && (
            <span className="flex items-center gap-1 text-[11px] text-emerald-500">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Live
            </span>
          )}
          <select
            title="Time zone"
            value={prefs.tz}
            onChange={(e) => setPrefs({ ...prefs, tz: e.target.value })}
            className="ml-2 rounded bg-transparent px-1 py-0.5 text-[11px] text-zinc-400 outline-none hover:bg-zinc-800"
          >
            {TIMEZONES.map((z) => (
              <option key={z.id} value={z.id} className="bg-zinc-900">{z.id === "local" ? `Local (${localZoneName()})` : z.label}</option>
            ))}
          </select>
          <button title="Snapshot (download PNG)" onClick={snapshot} className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100">
            <CameraIcon />
          </button>
          <button title="Fullscreen" onClick={toggleFullscreen} className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100">
            <FullscreenIcon />
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
      <DrawingToolbar
        tool={tool}
        onTool={setTool}
        magnet={magnet}
        onMagnet={setMagnet}
        stayInDrawing={stayInDrawing}
        onStayInDrawing={setStayInDrawing}
        lockAll={lockAll}
        onLockAll={setLockAll}
        onUndo={undo}
        onRedo={redo}
        canUndo={history.past.length > 0}
        canRedo={history.future.length > 0}
        hidden={drawingsHidden}
        onHidden={setDrawingsHidden}
        count={drawings.length}
        onClear={() => {
          if (window.confirm(`Remove all ${drawings.length} drawings on ${instrument.label}?`)) {
            changeDrawings(drawings.filter((d) => d.locked));
            setSelectedDrawing(null);
          }
        }}
      />
      <div
        ref={wrap}
        className="relative min-h-0 flex-1"
        onPointerDown={onWrapPointerDown}
        onMouseMove={onWrapMove}
        onMouseLeave={() => setPlus(null)}
        onContextMenu={onWrapContextMenu}
      >
        <div ref={box} className="absolute inset-0" />
        <DrawingLayer
          chart={api?.chart ?? null}
          series={api?.series ?? null}
          candles={snap.candles}
          interval={interval}
          drawings={drawings}
          onChange={changeDrawings}
          tool={tool}
          onToolDone={() => setTool(null)}
          stayInDrawing={stayInDrawing}
          magnet={magnet}
          hidden={drawingsHidden}
          lockAll={lockAll}
          onOpenSettings={setSettingsFor}
          selectedId={selectedDrawing}
          onSelect={setSelectedDrawing}
          onCreateAlert={(d) =>
            onNewAlert({ symbol, label: instrument.label, drawingId: d.id, drawingLabel: toolDef(d.type).label.toLowerCase() })
          }
          alertLines={alerts.filter((a) => a.status === "active" && a.price !== undefined)}
          onAlertMove={(id, price) => onAlertsChange((all) => all.map((a) => (a.id === id ? { ...a, price } : a)))}
          tz={prefs.tz}
          active={active}
          onAlertRemove={(id) => onAlertsChange((all) => all.filter((a) => a.id !== id))}
        />

        {/* Right-click menu */}
        {menu && api && (
          <ContextMenu
            x={menu.x}
            y={menu.y}
            bounds={{ w: menu.w, h: menu.h }}
            items={menu.items}
            onClose={() => setMenu(null)}
          />
        )}
        {copied && (
          <div className="pointer-events-none absolute left-1/2 top-3 z-50 -translate-x-1/2 rounded bg-zinc-800 px-3 py-1 text-xs text-zinc-200 shadow">
            Copied {copied}
          </div>
        )}

        {/* Bottom right: scroll to latest bar, and scale toggles (like TradingView) */}
        {awayFromNow && !compact && (
          <button
            title="Scroll to the most recent bar"
            onClick={() => api?.chart.timeScale().scrollToRealTime()}
            className="absolute bottom-10 z-20 grid h-7 w-7 place-items-center rounded border border-zinc-700 bg-zinc-900/90 text-zinc-300 hover:border-emerald-500 hover:text-white"
            style={{ right: 80 }}
          >
            »
          </button>
        )}
        {awayFromNow && compact && (
          <button
            title="Scroll to the most recent bar"
            onClick={() => api?.chart.timeScale().scrollToRealTime()}
            className="absolute bottom-9 right-20 z-20 grid h-6 w-6 place-items-center rounded border border-zinc-700 bg-zinc-900/90 text-xs text-zinc-300 hover:text-white"
          >
            »
          </button>
        )}
        <div className="absolute bottom-0.5 right-1 z-20 flex gap-0.5 text-[10px]">
          {(
            [
              ["percent", "%", "Percent scale"],
              ["log", "log", "Logarithmic scale"],
            ] as const
          ).map(([mode, label, title]) => (
            <button
              key={mode}
              title={title}
              onClick={() => setPrefs({ ...prefs, scale: prefs.scale === mode ? "normal" : mode })}
              className={`rounded px-1 ${prefs.scale === mode ? "bg-emerald-600/30 text-emerald-300" : "text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"}`}
            >
              {label}
            </button>
          ))}
          <button title="Reset chart view (Alt + R)" onClick={resetView} className="rounded px-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200">
            auto
          </button>
        </div>

        {/* "+" on the price scale */}
        {plus && !plusMenu && !tool && (
          <button
            title={`Add alert or line at ${formatPrice(plus.price)}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setPlusMenu(plus);
            }}
            className="absolute z-30 grid h-5 w-5 place-items-center rounded-sm border border-zinc-600 bg-zinc-800 text-sm leading-none text-zinc-200 hover:border-emerald-500 hover:bg-emerald-600 hover:text-white"
            style={{ left: plus.x - 24, top: plus.y - 10 }}
          >
            +
          </button>
        )}
        {plusMenu && (
          <>
            <div className="fixed inset-0 z-30" onPointerDown={() => setPlusMenu(null)} />
            <div
              className="absolute z-40 w-80 overflow-hidden whitespace-nowrap rounded-md border border-zinc-700 bg-zinc-900 py-1 text-sm shadow-2xl"
              style={{ left: Math.max(0, plusMenu.x - 330), top: plusMenu.y - 8 }}
            >
              <button
                onClick={() => {
                  quickAlert(plusMenu.price);
                  setPlusMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-zinc-800"
              >
                <BellIcon className="text-amber-400" />
                <span>Add alert on {instrument.label} at <span className="font-mono">{formatPrice(plusMenu.price)}</span></span>
              </button>
              <button
                onClick={() => {
                  onNewAlert({ symbol, label: instrument.label, price: plusMenu.price });
                  setPlusMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-zinc-800"
              >
                <BellIcon className="text-zinc-400" />
                <span>Alert with options…</span>
              </button>
              <button
                onClick={() => {
                  const t = snap.candles[snap.candles.length - 1]?.time ?? Math.round(Date.now() / 1000);
                  changeDrawings([...drawings, { id: drawingId(), type: "hline", points: [{ time: t, price: plusMenu.price }], color: "#3b82f6", width: 2 }]);
                  setPlusMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-zinc-800"
              >
                <span className="w-3.5 text-center text-zinc-400">—</span>
                <span>Draw horizontal line at <span className="font-mono">{formatPrice(plusMenu.price)}</span></span>
              </button>
            </div>
          </>
        )}

        {/* Main pane legend: symbol OHLC + overlay indicators (collapsible) */}
        <div className="pointer-events-none absolute left-2 top-1.5 z-10 space-y-0.5 font-mono text-xs tabular-nums">
          {bar && (
            <div className="flex flex-wrap gap-x-3 px-1 text-zinc-400">
              <span className="font-sans font-medium text-zinc-200">{instrument.label} · {interval}</span>
              {(["open", "high", "low", "close"] as const).map((k) => (
                <span key={k}>
                  {k[0].toUpperCase()} <span className={up ? "text-emerald-400" : "text-red-400"}>{formatPrice(bar[k])}</span>
                </span>
              ))}
              <span className={up ? "text-emerald-400" : "text-red-400"}>{up ? "+" : ""}{chg.toFixed(2)}%</span>
              {source === "binance" && <span>Vol {bar.volume.toLocaleString("en-US", { maximumFractionDigits: 2 })}</span>}
            </div>
          )}
          {!collapsed && priceInds.map(row)}
          {priceInds.length > 0 && (
            <button
              onClick={() => setCollapsed((v) => !v)}
              title={collapsed ? "Show indicator legend" : "Hide indicator legend"}
              className="pointer-events-auto ml-1 flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900/80 px-1.5 py-0.5 text-[11px] text-zinc-400 hover:text-zinc-100"
            >
              <ChevronIcon up={!collapsed} />
              {collapsed && <span>{priceInds.length}</span>}
            </button>
          )}
        </div>

        {/* One legend per indicator pane, placed at the top of its pane */}
        {paneInds.map((inst) => {
          const pane = snap.panes[inst.id];
          const top = pane !== undefined ? paneTops[pane] : undefined;
          if (top === undefined) return null;
          return (
            <div key={inst.id} className="pointer-events-none absolute left-2 z-10 font-mono text-xs tabular-nums" style={{ top: top + 4 }}>
              {row(inst)}
            </div>
          );
        })}

        {loading && <div className="absolute inset-0 z-10 grid place-items-center text-sm text-zinc-500">Loading {instrument.label}…</div>}
        {error && !loading && (
          <div className="absolute inset-0 z-10 grid place-items-center text-sm text-red-400">Could not load data: {error}</div>
        )}
      </div>
      </div>

      {settingsFor && (
        <DrawingSettings
          drawing={settingsFor}
          onClose={() => setSettingsFor(null)}
          onSave={(d) => {
            changeDrawings(drawings.map((x) => (x.id === d.id ? d : x)));
            setSettingsFor(null);
          }}
        />
      )}
      {dialogOpen && <IndicatorDialog onAdd={add} onClose={() => setDialogOpen(false)} current={indicators} onApply={onIndicatorsChange} />}
      {editing && (
        <IndicatorSettings
          instance={editing}
          onClose={() => setEditing(null)}
          onSave={(inst) => {
            update(inst);
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}
