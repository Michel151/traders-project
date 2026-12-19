"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import AlertDialog, { type AlertDraft } from "@/components/AlertDialog";
import AlertsPanel from "@/components/AlertsPanel";
import PriceChart from "@/components/PriceChart";
import ScreenerPanel from "@/components/ScreenerPanel";
import SymbolDetails from "@/components/SymbolDetails";
import Watchlist from "@/components/Watchlist";
import { BellIcon, XIcon } from "@/components/icons";
import { INTERVALS, formatPrice, type Interval } from "@/lib/binance";
import { conditionText, loadAlerts, saveAlerts, type PriceAlert } from "@/lib/alerts";
import { loadDrawings, saveDrawings, type Drawing } from "@/lib/drawings";
import { DEFAULT_INDICATORS, INDICATOR_DEFS, newInstance, type IndicatorInstance } from "@/lib/indicators";
import { DEFAULT_WATCHLISTS, INSTRUMENTS, OPEN_KEY, loadWatchlists, resolveInstrument, saveWatchlists, type Instrument, type Watchlist as WL } from "@/lib/markets";
import { playAlertSound, useAlertEngine } from "@/lib/useAlertEngine";

const KEY = "tradedesk.markets.v3";
const OLD_KEY = "tradedesk.markets.v2";

type Layout = "1" | "2h" | "2v" | "4";
type ChartState = { symbol: string; interval: Interval; indicators: IndicatorInstance[] };
type Saved = { layout: Layout; active: number; charts: ChartState[]; syncCrosshair: boolean; syncInterval: boolean };
type Toast = { id: string; title: string; body: string };

const COUNT: Record<Layout, number> = { "1": 1, "2h": 2, "2v": 2, "4": 4 };
const GRID: Record<Layout, string> = { "1": "grid-cols-1", "2h": "grid-cols-2", "2v": "grid-rows-2", "4": "grid-cols-2 grid-rows-2" };
const DEFAULT_SYMBOLS = ["BTCUSDT", "ETHUSDT", "EURUSD=X", "GC=F"];

const cleanIndicators = (x: unknown): IndicatorInstance[] =>
  Array.isArray(x) ? x.filter((i) => INDICATOR_DEFS.some((d) => d.type === i?.type)) : DEFAULT_INDICATORS;

function defaultState(): Saved {
  return {
    layout: "1",
    active: 0,
    charts: DEFAULT_SYMBOLS.map((symbol) => ({ symbol, interval: "1h", indicators: DEFAULT_INDICATORS })),
    syncCrosshair: true,
    syncInterval: false,
  };
}

function loadSaved(): Saved {
  const base = defaultState();
  try {
    const v3 = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (v3?.charts) {
      return {
        ...base,
        ...v3,
        charts: base.charts.map((c, i) => {
          const s = v3.charts[i];
          if (!s) return c;
          return {
            symbol: resolveInstrument(s.symbol)?.id ?? c.symbol,
            interval: INTERVALS.includes(s.interval) ? s.interval : c.interval,
            indicators: cleanIndicators(s.indicators),
          };
        }),
      };
    }
    const v2 = JSON.parse(localStorage.getItem(OLD_KEY) ?? "null");
    if (v2) {
      base.charts[0] = {
        symbol: resolveInstrument(v2.symbol)?.id ?? "BTCUSDT",
        interval: INTERVALS.includes(v2.interval) ? v2.interval : "1h",
        indicators: cleanIndicators(v2.indicators),
      };
    }
  } catch {
    // fall back to defaults
  }
  return base;
}

// A pair opened from Signals, Screener or News: put it on the active chart (with its indicator and trade drawing).
function takeOpenRequest(st: Saved, dr: Record<string, Drawing[]>): { state: Saved; drawings: Record<string, Drawing[]> } | null {
  let r: { symbol?: string; interval?: string; indicator?: "signals" | "sd"; drawing?: Drawing; at?: number } | null = null;
  try {
    r = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "null");
    localStorage.removeItem(OPEN_KEY);
  } catch {
    return null;
  }
  const symbol = r?.symbol ? resolveInstrument(r.symbol)?.id : undefined;
  if (!r || !symbol) return null;
  const charts = st.charts.map((c, i) => {
    if (i !== st.active) return c;
    const interval = r.interval && INTERVALS.includes(r.interval as Interval) ? (r.interval as Interval) : c.interval;
    const indicators = r.indicator && !c.indicators.some((x) => x.type === r.indicator) ? [...c.indicators, newInstance(r.indicator)] : c.indicators;
    return { ...c, symbol, interval, indicators };
  });
  let drawings = dr;
  const d = r.drawing;
  if (d?.id) drawings = { ...dr, [symbol]: [...(dr[symbol] ?? []).filter((x) => x.id !== d.id), d] };
  return { state: { ...st, charts }, drawings };
}

const LayoutIcon = ({ l }: { l: Layout }) => (
  <svg width="16" height="12" viewBox="0 0 16 12" fill="none" stroke="currentColor" strokeWidth="1.3">
    <rect x="0.5" y="0.5" width="15" height="11" rx="1" />
    {l === "2h" && <path d="M8 0.5v11" />}
    {l === "2v" && <path d="M0.5 6h15" />}
    {l === "4" && <path d="M8 0.5v11M0.5 6h15" />}
  </svg>
);

export default function MarketsPage() {
  const [state, setState] = useState<Saved>(defaultState);
  const [drawings, setDrawings] = useState<Record<string, Drawing[]>>({});
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [lists, setLists] = useState<WL[]>(DEFAULT_WATCHLISTS);
  const [alertDraft, setAlertDraft] = useState<AlertDraft | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [tab, setTab] = useState<"watchlist" | "screener" | "alerts">("watchlist");
  const [ready, setReady] = useState(false);
  const [cross, setCross] = useState<{ from: number; time: number | null }>({ from: -1, time: null });

  const restored = useRef(false);
  // Restore after mount (localStorage is browser-only).
  useEffect(() => {
    // Only once: when the page is hidden and shown again its state is kept, and re-reading storage here would undo changes.
    if (restored.current) return;
    restored.current = true;
    setState(loadSaved());
    setDrawings(loadDrawings());
    setAlerts(loadAlerts());
    setLists(loadWatchlists());
    setReady(true);
  }, []);

  const latest = useRef({ state, drawings });
  useEffect(() => {
    latest.current = { state, drawings };
  }, [state, drawings]);
  // The page can stay mounted while hidden, so also pick up requests when it is shown again.
  useEffect(() => {
    if (!ready) return;
    const check = () => {
      if (!localStorage.getItem(OPEN_KEY)) return;
      const next = takeOpenRequest(latest.current.state, latest.current.drawings);
      if (!next) return;
      setState(next.state);
      setDrawings(next.drawings);
    };
    check();
    const iv = setInterval(check, 500);
    window.addEventListener("focus", check);
    window.addEventListener("storage", check);
    return () => {
      clearInterval(iv);
      window.removeEventListener("focus", check);
      window.removeEventListener("storage", check);
    };
  }, [ready]);

  useEffect(() => {
    if (ready) localStorage.setItem(KEY, JSON.stringify(state));
  }, [ready, state]);
  useEffect(() => {
    if (ready) saveDrawings(drawings);
  }, [ready, drawings]);
  useEffect(() => {
    if (ready) saveAlerts(alerts);
  }, [ready, alerts]);
  useEffect(() => {
    if (ready) saveWatchlists(lists);
  }, [ready, lists]);

  const onFire = useCallback((a: PriceAlert, price: number) => {
    const title = `${a.label} ${conditionText[a.condition].toLowerCase()} ${a.price !== undefined ? formatPrice(a.price) : "your line"}`;
    const body = `Price ${formatPrice(price)}${a.message ? ` · ${a.message}` : ""}`;
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, title, body }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 15_000);
    playAlertSound();
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      new Notification(`🔔 ${title}`, { body });
    }
  }, []);
  useAlertEngine(alerts, setAlerts, onFire);

  const count = COUNT[state.layout];
  const active = Math.min(state.active, count - 1);
  const activeInstrument = resolveInstrument(state.charts[active].symbol) ?? INSTRUMENTS[0];

  const updateChart = (i: number, patch: Partial<ChartState>) =>
    setState((s) => ({
      ...s,
      charts: s.charts.map((c, j) => {
        if (j === i) return { ...c, ...patch };
        if (patch.interval && s.syncInterval) return { ...c, interval: patch.interval };
        return c;
      }),
    }));
  const selectSymbol = (inst: Instrument) => updateChart(active, { symbol: inst.id });

  const setSymbolDrawings = useCallback((symbol: string, d: Drawing[]) => setDrawings((all) => ({ ...all, [symbol]: d })), []);
  const activeAlerts = alerts.filter((a) => a.status === "active").length;

  return (
    <main className="mx-auto grid w-full max-w-[1800px] flex-1 gap-4 p-4 lg:grid-cols-[1fr_340px]">
      <section className="flex h-[82vh] min-h-[560px] flex-col overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
        <div className="flex items-center gap-1 border-b border-zinc-800 px-2 py-1 text-xs text-zinc-400">
          <span className="mr-1">Layout</span>
          {(["1", "2h", "2v", "4"] as Layout[]).map((l) => (
            <button
              key={l}
              title={{ "1": "One chart", "2h": "Two charts side by side", "2v": "Two charts stacked", "4": "Four charts" }[l]}
              onClick={() => setState((s) => ({ ...s, layout: l }))}
              className={`rounded p-1.5 ${state.layout === l ? "bg-zinc-700 text-zinc-50" : "hover:bg-zinc-800"}`}
            >
              <LayoutIcon l={l} />
            </button>
          ))}
          {count > 1 && (
            <>
              <span className="mx-2 h-4 w-px bg-zinc-800" />
              <label className="flex cursor-pointer items-center gap-1">
                <input type="checkbox" checked={state.syncCrosshair} onChange={(e) => setState((s) => ({ ...s, syncCrosshair: e.target.checked }))} className="accent-emerald-500" />
                Sync crosshair
              </label>
              <label className="ml-3 flex cursor-pointer items-center gap-1">
                <input type="checkbox" checked={state.syncInterval} onChange={(e) => setState((s) => ({ ...s, syncInterval: e.target.checked }))} className="accent-emerald-500" />
                Sync timeframe
              </label>
              <span className="ml-auto text-zinc-500">Click a chart to make it active; the watchlist changes the active chart.</span>
            </>
          )}
        </div>
        <div className={`grid min-h-0 flex-1 gap-px bg-zinc-800 ${GRID[state.layout]}`}>
          {ready &&
            state.charts.slice(0, count).map((c, i) => {
              const inst = resolveInstrument(c.symbol) ?? INSTRUMENTS[0];
              return (
                <div key={i} className={`relative min-h-0 min-w-0 bg-zinc-950 ${count > 1 && i === active ? "outline outline-1 -outline-offset-1 outline-emerald-600" : ""}`}>
                  <PriceChart
                    instrument={inst}
                    interval={c.interval}
                    onIntervalChange={(iv) => updateChart(i, { interval: iv })}
                    indicators={c.indicators}
                    onIndicatorsChange={(ind) => updateChart(i, { indicators: ind })}
                    drawings={drawings[inst.id] ?? []}
                    onDrawingsChange={(d) => setSymbolDrawings(inst.id, d)}
                    alerts={alerts.filter((a) => a.symbol === inst.id)}
                    onNewAlert={setAlertDraft}
                    onAlertsChange={setAlerts}
                    active={i === active}
                    onActivate={() => i !== state.active && setState((s) => ({ ...s, active: i }))}
                    compact={count > 1}
                    syncTime={state.syncCrosshair && count > 1 && cross.from !== i ? cross.time : null}
                    onCrosshairTime={count > 1 ? (t) => setCross({ from: i, time: t }) : undefined}
                  />
                </div>
              );
            })}
        </div>
      </section>
      {/* same height as the chart: the pair list scrolls inside it, not the page */}
      <aside className="flex h-[82vh] min-h-[560px] flex-col overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
        <div className="flex border-b border-zinc-800 text-sm">
          {(["watchlist", "screener", "alerts"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`-mb-px flex flex-1 items-center justify-center gap-1.5 border-b-2 py-2 capitalize ${
                tab === t ? "border-emerald-500 text-zinc-50" : "border-transparent text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {t === "alerts" && <BellIcon />}
              {t}
              {t === "alerts" && activeAlerts > 0 && <span className="rounded bg-zinc-800 px-1.5 text-[11px]">{activeAlerts}</span>}
            </button>
          ))}
        </div>
        <div className={`min-h-0 flex-1 overscroll-contain ${tab === "alerts" ? "overflow-y-auto" : "flex flex-col"}`}>
          {tab === "watchlist" ? (
            <Watchlist selected={activeInstrument} onSelect={selectSymbol} lists={lists} onListsChange={setLists} />
          ) : tab === "screener" ? (
            <ScreenerPanel
              selected={activeInstrument.id}
              onSelect={(id) => {
                const inst = resolveInstrument(id);
                if (inst) selectSymbol(inst);
              }}
            />
          ) : (
            <AlertsPanel
              alerts={alerts}
              onChange={setAlerts}
              onOpen={(s) => {
                const inst = resolveInstrument(s);
                if (inst) selectSymbol(inst);
              }}
            />
          )}
        </div>
        <SymbolDetails instrument={activeInstrument} />
        <p className="border-t border-zinc-900 px-3 py-2 text-[11px] text-zinc-600">
          Crypto is live (Binance). Forex refreshes every 10 to 15 seconds and may be delayed.
        </p>
      </aside>

      {alertDraft && (
        <AlertDialog
          draft={alertDraft}
          onClose={() => setAlertDraft(null)}
          onCreate={(a) => {
            setAlerts((all) => [...all, a]);
            setAlertDraft(null);
            setTab("alerts");
          }}
        />
      )}

      <div className="fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2">
        {toasts.map((t) => (
          <div key={t.id} className="flex gap-2 rounded-lg border border-amber-600/50 bg-zinc-900 p-3 shadow-2xl">
            <BellIcon className="mt-0.5 shrink-0 text-amber-400" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{t.title}</div>
              <div className="text-xs text-zinc-400">{t.body}</div>
            </div>
            <button onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))} className="text-zinc-500 hover:text-zinc-200">
              <XIcon />
            </button>
          </div>
        ))}
      </div>
    </main>
  );
}
