"use client";

// Run the Supply & Demand strategy over the top crypto pairs and timeframes, and show what works best.
import { useEffect, useMemo, useRef, useState } from "react";
import { cryptoUniverse, pool } from "@/lib/screener";
import { BT_TFS, backtestPair, equityCurve, groupStats, type BtGroup, type BtTf, type BtTrade } from "@/lib/sdBacktest";

type Prefs = { pairs: number; days: number; tfs: BtTf[] };
type Saved = { at: number; prefs: Prefs; trades: BtTrade[]; failed: string[] };
const PREFS_KEY = "tradedesk.sdbt.prefs.v1";
const RESULT_KEY = "tradedesk.sdbt.result.v1";
const DEFAULTS: Prefs = { pairs: 20, days: 90, tfs: ["15m", "30m", "1h", "4h"] };

const sign = (n: number, d = 1) => `${n >= 0 ? "+" : ""}${n.toFixed(d)}`;
const tone = (n: number) => (n > 0 ? "text-emerald-400" : n < 0 ? "text-red-400" : "");

function Table({ rows, label, sortBy = "totalR" }: { rows: BtGroup[]; label: string; sortBy?: "totalR" | "key" }) {
  const list = [...rows].sort((a, b) => (sortBy === "key" ? 0 : b.totalR - a.totalR));
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-xs text-zinc-500">
        <tr>
          <th className="py-1 pr-2 font-normal">{label}</th>
          <th className="py-1 pr-2 text-right font-normal">Trades</th>
          <th className="py-1 pr-2 text-right font-normal">Win rate</th>
          <th className="py-1 pr-2 text-right font-normal">Avg R</th>
          <th className="py-1 pr-2 text-right font-normal">Total R</th>
          <th className="py-1 pr-2 text-right font-normal" title="Profit factor: R won / R lost">PF</th>
          <th className="py-1 text-right font-normal" title="Deepest drop from a peak, in R">Max DD</th>
        </tr>
      </thead>
      <tbody className="font-mono">
        {list.map((r) => {
          const avg = r.trades ? r.totalR / r.trades : 0;
          return (
            <tr key={r.key} className="border-t border-zinc-900">
              <td className="py-1 pr-2 font-sans">{r.key}</td>
              <td className="py-1 pr-2 text-right">{r.trades}</td>
              <td className="py-1 pr-2 text-right">{r.trades ? `${Math.round((r.wins / r.trades) * 100)}%` : "-"}</td>
              <td className={`py-1 pr-2 text-right ${tone(avg)}`}>{sign(avg, 2)}</td>
              <td className={`py-1 pr-2 text-right ${tone(r.totalR)}`}>{sign(r.totalR)}</td>
              <td className="py-1 pr-2 text-right">{Number.isFinite(r.pf) ? r.pf.toFixed(2) : "∞"}</td>
              <td className="py-1 text-right text-red-400">{r.maxDD ? `-${r.maxDD.toFixed(1)}` : "0"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Equity({ points }: { points: number[] }) {
  if (points.length < 2) return null;
  const w = 600, h = 120;
  const min = Math.min(0, ...points), max = Math.max(0, ...points);
  const y = (v: number) => h - 4 - ((v - min) / (max - min || 1)) * (h - 8);
  const d = points.map((v, i) => `${i ? "L" : "M"}${((i / (points.length - 1)) * w).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const end = points[points.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-28 w-full" preserveAspectRatio="none" aria-label="Equity curve in R">
      <line x1="0" x2={w} y1={y(0)} y2={y(0)} stroke="#3f3f46" strokeDasharray="4 4" />
      <path d={d} fill="none" stroke={end >= 0 ? "#34d399" : "#f87171"} strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export default function SdBacktestPanel() {
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULTS);
  const [result, setResult] = useState<Saved | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0, pair: "" });
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- one-time restore from localStorage */
    try {
      setPrefsState({ ...DEFAULTS, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") });
      const r = JSON.parse(localStorage.getItem(RESULT_KEY) ?? "null");
      if (r?.trades) setResult(r);
    } catch {
      // keep defaults
    }
    /* eslint-enable react-hooks/set-state-in-effect */
    return () => abort.current?.abort();
  }, []);

  const setPrefs = (p: Partial<Prefs>) =>
    setPrefsState((old) => {
      const next = { ...old, ...p };
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      return next;
    });

  const run = async () => {
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setRunning(true);
    setError(null);
    const all: BtTrade[] = [];
    const failed: string[] = [];
    try {
      const uni = await cryptoUniverse(prefs.pairs);
      setProgress({ done: 0, total: uni.length, pair: "" });
      let done = 0;
      await pool(
        uni,
        3,
        (u) => {
          setProgress((p) => ({ ...p, pair: u.symbol }));
          return backtestPair(u.symbol, prefs.tfs, prefs.days, undefined, ctrl.signal);
        },
        (u, r, err) => {
          done++;
          if (err || !r) failed.push(u.symbol);
          else all.push(...r);
          setProgress({ done, total: uni.length, pair: u.symbol });
        },
        ctrl.signal,
      );
      if (ctrl.signal.aborted) return;
      const saved: Saved = { at: Date.now(), prefs, trades: all, failed };
      setResult(saved);
      try {
        localStorage.setItem(RESULT_KEY, JSON.stringify(saved));
      } catch {
        // too big to keep: shown until the page closes
      }
    } catch (e) {
      if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (!ctrl.signal.aborted) setRunning(false);
    }
  };
  const stop = () => {
    abort.current?.abort();
    setRunning(false);
  };

  const view = useMemo(() => {
    if (!result) return null;
    const t = result.trades;
    const total = groupStats(t, () => "All")[0];
    const pairs = groupStats(t, (x) => x.symbol.replace(/USDT$/, ""));
    return {
      total,
      byTf: groupStats(t, (x) => x.tf).sort((a, b) => BT_TFS.indexOf(a.key as BtTf) - BT_TFS.indexOf(b.key as BtTf)),
      byZone: groupStats(t, (x) => (x.zone === "Chart" ? "Zone on the entry chart" : `${x.zone} zone`)),
      byBias: groupStats(t, (x) => (x.withBias ? "With the bias" : "Against the bias (at a 4H/Daily zone)")),
      bySide: groupStats(t, (x) => (x.side === "long" ? "Buys" : "Sells")),
      best: [...pairs].sort((a, b) => b.totalR - a.totalR).slice(0, 5),
      worst: [...pairs].sort((a, b) => a.totalR - b.totalR).slice(0, 5),
      curve: equityCurve(t),
      open: t.filter((x) => x.status === "open" || x.status === "be-armed").length,
    };
  }, [result]);

  const best = view?.byTf.filter((g) => g.trades >= 10).sort((a, b) => b.totalR / b.trades - a.totalR / a.trades)[0];

  return (
    <div className="space-y-4" data-testid="sd-backtest">
      <section className="flex flex-wrap items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-sm">
        <label className="flex items-center gap-1.5 text-xs text-zinc-400">
          Pairs
          <select value={prefs.pairs} onChange={(e) => setPrefs({ pairs: +e.target.value })} className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-1 text-zinc-200" disabled={running}>
            {[10, 20, 30].map((n) => (
              <option key={n} value={n}>
                Top {n} crypto
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-xs text-zinc-400">
          Period
          <select value={prefs.days} onChange={(e) => setPrefs({ days: +e.target.value })} className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-1 text-zinc-200" disabled={running}>
            {[30, 90, 180].map((n) => (
              <option key={n} value={n}>
                Last {n} days
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-center gap-2 text-xs text-zinc-300">
          {BT_TFS.map((tf) => (
            <label key={tf} className="flex items-center gap-1">
              <input
                type="checkbox"
                disabled={running}
                checked={prefs.tfs.includes(tf)}
                onChange={(e) => setPrefs({ tfs: e.target.checked ? BT_TFS.filter((x) => x === tf || prefs.tfs.includes(x)) : prefs.tfs.filter((x) => x !== tf) })}
              />
              {tf.toUpperCase()}
            </label>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {running && (
            <span className="text-xs text-zinc-400">
              {progress.done}/{progress.total} pairs {progress.pair && `· ${progress.pair}`}
            </span>
          )}
          {running ? (
            <button onClick={stop} className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800">
              Stop
            </button>
          ) : (
            <button onClick={run} disabled={!prefs.tfs.length} className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-40">
              Run backtest
            </button>
          )}
        </div>
      </section>

      {error && <p className="text-sm text-red-400">{error}</p>}
      {!result && !running && (
        <div className="grid h-40 place-items-center rounded-lg border border-dashed border-zinc-800 px-6 text-center text-sm text-zinc-500">
          Runs your Supply & Demand rules over past Binance data, with the M/W/D/4H bias and 4H/Daily zones as they were at the time. 20 pairs over 90 days takes about a minute.
        </div>
      )}

      {result && view && (
        <>
          <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
              <h2 className="font-semibold">Result</h2>
              <span className="text-xs text-zinc-500">
                Top {result.prefs.pairs} crypto · last {result.prefs.days} days · {result.prefs.tfs.map((x) => x.toUpperCase()).join(", ")} · run {new Date(result.at).toLocaleString()}
              </span>
            </div>
            {view.total ? (
              <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-5">
                {[
                  ["Trades", String(view.total.trades), ""],
                  ["Win rate", `${Math.round((view.total.wins / view.total.trades) * 100)}%`, ""],
                  ["Total R", sign(view.total.totalR), tone(view.total.totalR)],
                  ["Avg R / trade", sign(view.total.totalR / view.total.trades, 2), tone(view.total.totalR)],
                  ["Max drawdown", `-${view.total.maxDD.toFixed(1)}R`, "text-red-400"],
                ].map(([k, v, c]) => (
                  <div key={k} className="rounded-md border border-zinc-900 p-2">
                    <div className="text-[11px] text-zinc-500">{k}</div>
                    <div className={`font-mono text-lg ${c}`}>{v}</div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-sm text-zinc-500">No finished trades in this period.</p>
            )}
            <Equity points={view.curve} />
            <p className="text-xs text-zinc-500">
              {best ? (
                <>
                  Best timeframe so far: <b className="text-zinc-200">{best.key.toUpperCase()}</b> ({sign(best.totalR / best.trades, 2)}R per trade over {best.trades} trades).{" "}
                </>
              ) : null}
              {view.open > 0 && `${view.open} trades still open are left out. `}
              {result.failed.length > 0 && `Could not load: ${result.failed.join(", ")}.`}
            </p>
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
              <h3 className="mb-1 text-sm font-semibold">By entry timeframe</h3>
              <Table rows={view.byTf} label="Timeframe" sortBy="key" />
            </section>
            <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
              <h3 className="mb-1 text-sm font-semibold">By zone</h3>
              <Table rows={view.byZone} label="Zone" />
            </section>
            <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
              <h3 className="mb-1 text-sm font-semibold">With or against the bias</h3>
              <Table rows={view.byBias} label="Bias" />
              <div className="mt-3" />
              <Table rows={view.bySide} label="Side" />
            </section>
            <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
              <h3 className="mb-1 text-sm font-semibold">Best and worst pairs</h3>
              <Table rows={view.best} label="Best" />
              <div className="mt-3" />
              <Table rows={view.worst} label="Worst" />
            </section>
          </div>
          <p className="text-xs text-zinc-500">
            Entries need a rejection candle at a fresh zone, stop under the zone, target the first opposite level at 1:2 or more, stop to break-even at 1R. Previous day/week/month levels are not used as targets here (they are only known for today). Past results are a guide, not a promise.
          </p>
        </>
      )}
    </div>
  );
}
