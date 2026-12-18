"use client";

import { useCallback, useEffect, useState } from "react";
import AlertDialog, { type AlertDraft } from "@/components/AlertDialog";
import AlertsPanel from "@/components/AlertsPanel";
import PriceChart from "@/components/PriceChart";
import Watchlist from "@/components/Watchlist";
import { BellIcon, XIcon } from "@/components/icons";
import { INTERVALS, formatPrice, type Interval } from "@/lib/binance";
import { conditionText, loadAlerts, saveAlerts, type PriceAlert } from "@/lib/alerts";
import { loadDrawings, saveDrawings, type Drawing } from "@/lib/drawings";
import { DEFAULT_INDICATORS, INDICATOR_DEFS, type IndicatorInstance } from "@/lib/indicators";
import { INSTRUMENTS, type Instrument } from "@/lib/markets";
import { playAlertSound, useAlertEngine } from "@/lib/useAlertEngine";

const KEY = "tradedesk.markets.v2";

type Saved = { symbol: string; interval: Interval; indicators: IndicatorInstance[] };
type Toast = { id: string; title: string; body: string };

function loadSaved(): Partial<Saved> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}

export default function MarketsPage() {
  const [instrument, setInstrument] = useState<Instrument>(INSTRUMENTS[0]);
  const [interval, setInterval] = useState<Interval>("1h");
  const [indicators, setIndicators] = useState<IndicatorInstance[]>(DEFAULT_INDICATORS);
  const [drawings, setDrawings] = useState<Record<string, Drawing[]>>({});
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [alertDraft, setAlertDraft] = useState<AlertDraft | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [tab, setTab] = useState<"watchlist" | "alerts">("watchlist");
  const [ready, setReady] = useState(false);

  // Restore the last layout after mount (localStorage is browser-only).
  useEffect(() => {
    const s = loadSaved();
    const inst = INSTRUMENTS.find((i) => i.id === s.symbol);
    /* eslint-disable react-hooks/set-state-in-effect -- one-time restore from localStorage */
    if (inst) setInstrument(inst);
    if (s.interval && INTERVALS.includes(s.interval)) setInterval(s.interval);
    if (Array.isArray(s.indicators)) setIndicators(s.indicators.filter((i) => INDICATOR_DEFS.some((d) => d.type === i.type)));
    setDrawings(loadDrawings());
    setAlerts(loadAlerts());
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem(KEY, JSON.stringify({ symbol: instrument.id, interval, indicators } satisfies Saved));
  }, [ready, instrument, interval, indicators]);
  useEffect(() => {
    if (ready) saveDrawings(drawings);
  }, [ready, drawings]);
  useEffect(() => {
    if (ready) saveAlerts(alerts);
  }, [ready, alerts]);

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

  const symbolDrawings = drawings[instrument.id] ?? [];
  const setSymbolDrawings = useCallback(
    (d: Drawing[]) => setDrawings((all) => ({ ...all, [instrument.id]: d })),
    [instrument.id],
  );
  const activeAlerts = alerts.filter((a) => a.status === "active").length;

  return (
    <main className="mx-auto grid w-full max-w-[1600px] flex-1 gap-4 p-4 lg:grid-cols-[1fr_340px]">
      <section className="h-[80vh] min-h-[520px] overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
        {ready && (
          <PriceChart
            instrument={instrument}
            interval={interval}
            onIntervalChange={setInterval}
            indicators={indicators}
            onIndicatorsChange={setIndicators}
            drawings={symbolDrawings}
            onDrawingsChange={setSymbolDrawings}
            alerts={alerts.filter((a) => a.symbol === instrument.id)}
            onNewAlert={setAlertDraft}
            onAlertsChange={setAlerts}
          />
        )}
      </section>
      <aside className="overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
        <div className="flex border-b border-zinc-800 text-sm">
          {(["watchlist", "alerts"] as const).map((t) => (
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
        {tab === "watchlist" ? (
          <>
            <Watchlist selected={instrument} onSelect={setInstrument} />
            <p className="border-t border-zinc-900 px-3 py-2 text-[11px] text-zinc-600">
              Crypto is live (Binance). Forex refreshes every 10 to 15 seconds and may be delayed.
            </p>
          </>
        ) : (
          <AlertsPanel
            alerts={alerts}
            onChange={setAlerts}
            onOpen={(s) => {
              const inst = INSTRUMENTS.find((i) => i.id === s);
              if (inst) setInstrument(inst);
            }}
          />
        )}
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
