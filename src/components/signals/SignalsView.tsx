"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatPrice } from "@/lib/binance";
import { UPDATED_EVENT } from "@/lib/signals/alerts";
import { openSignalOnChart } from "@/lib/signals/chart";
import { STRATEGIES, STRATEGY_LABEL, TF_SECONDS, grade, type BtStat, type SigTf, type Strategy } from "@/lib/signals/engine";
import { loadLastRuns, runSignals, type LastRuns } from "@/lib/signals/runner";
import type { SigMarket, TradeSignal } from "@/lib/signals/scan";
import { logPlan } from "@/lib/planJournal";
import SdBacktestPanel from "@/components/signals/SdBacktestPanel";
import SignalHistory from "@/components/signals/SignalHistory";
import SmartAlertsPanel from "@/components/signals/SmartAlertsPanel";
import StatsTable from "@/components/signals/StatsTable";

type Prefs = { tf: SigTf; markets: SigMarket[]; cryptoTop: number; minGrade: "C" | "B" | "A"; side: "all" | "long" | "short"; strategy: "all" | Strategy; market: "all" | SigMarket; sdDefault?: boolean };
const PREFS_KEY = "tradedesk.signals.prefs.v1";
const DEFAULT_PREFS: Prefs = { tf: "4h", markets: ["crypto", "forex"], cryptoTop: 30, minGrade: "C", side: "all", strategy: "sd", market: "all", sdDefault: true };
const TFS: SigTf[] = ["15m", "30m", "1h", "4h", "1d"];
type Tab = "active" | "history" | "backtest" | "alerts";

const GRADE_STYLE: Record<string, string> = { A: "bg-emerald-500 text-zinc-950", B: "bg-sky-500 text-zinc-950", C: "bg-zinc-700 text-zinc-100" };

function loadPrefs(): Prefs {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}");
    // your Supply & demand strategy became the default filter: apply it once to older saved prefs
    return { ...DEFAULT_PREFS, ...saved, ...(saved.sdDefault ? {} : { strategy: "sd", sdDefault: true }) };
  } catch {
    return DEFAULT_PREFS;
  }
}

function ago(sec: number, now: number) {
  const m = Math.max(0, Math.round(now / 60_000 - sec / 60));
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}

/** Where the price sits between stop (0%) and the second target (100%), with entry and tp1 marked. */
function Progress({ s }: { s: TradeSignal }) {
  const span = s.tp2 - s.stop;
  const at = (p: number) => Math.max(0, Math.min(100, ((p - s.stop) / span) * 100));
  const price = s.price ?? s.entry;
  return (
    <div className="relative h-1.5 w-full rounded bg-gradient-to-r from-red-900 via-zinc-800 to-emerald-900" title={`Price ${formatPrice(price)}`}>
      <div className="absolute top-[-2px] h-2.5 w-px bg-zinc-400" style={{ left: `${at(s.entry)}%` }} />
      <div className="absolute top-[-2px] h-2.5 w-px bg-emerald-400" style={{ left: `${at(s.tp1)}%` }} />
      <div className="absolute top-[-3px] h-3 w-1.5 -translate-x-1/2 rounded-sm bg-zinc-50" style={{ left: `${at(price)}%` }} />
    </div>
  );
}

function SignalCard({ s, now, onChart }: { s: TradeSignal; now: number; onChart: (s: TradeSignal) => void }) {
  const [open, setOpen] = useState(false);
  const [logged, setLogged] = useState<string | null>(null);
  const g = grade(s.score);
  const riskPct = (Math.abs(s.entry - s.stop) / s.entry) * 100;
  const move = ((s.price ?? s.entry) / s.entry - 1) * 100 * (s.side === "long" ? 1 : -1);
  const barsAgo = Math.max(0, Math.round((now / 1000 - s.barTime) / TF_SECONDS[s.tf]) - 1);
  const sd = s.strategy === "sd";
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3" data-testid="signal-card">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`grid h-7 w-7 place-items-center rounded text-sm font-bold ${GRADE_STYLE[g]}`} title={`Score ${s.score}/100`}>
          {g}
        </span>
        <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${s.side === "long" ? "bg-emerald-950 text-emerald-300" : "bg-red-950 text-red-300"}`}>{s.side.toUpperCase()}</span>
        <span className="font-semibold">{s.label}</span>
        <span className="text-xs text-zinc-500">
          {s.tf} · {STRATEGY_LABEL[s.strategy]} · {barsAgo === 0 ? "last closed bar" : `${barsAgo} bar${barsAgo > 1 ? "s" : ""} ago`} ({ago(s.barTime + TF_SECONDS[s.tf], now)})
        </span>
        {s.pending && (
          <span className="rounded bg-sky-950 px-1.5 py-0.5 text-[11px] text-sky-300">{s.outcome?.filled ? "Limit filled" : `Plan: ${s.side === "long" ? "buy" : "sell"} limit, waiting for price`}</span>
        )}
        {s.outcome?.tp1Hit && <span className="rounded bg-emerald-900/60 px-1.5 py-0.5 text-[11px] text-emerald-300">{sd ? "BE level reached, stop at entry" : "TP1 hit, stop at entry"}</span>}
        <div className="ml-auto flex items-center gap-2">
          <span className="font-mono text-xs text-zinc-400">score {s.score}</span>
          {sd && (
            <button
              onClick={async () => {
                const { existed } = await logPlan({
                  market: s.market,
                  chartId: s.symbol,
                  side: s.side,
                  entry: s.entry,
                  stop: s.stop,
                  target: s.tp2,
                  be: s.tp1,
                  rr: Math.abs(s.tp2 - s.entry) / Math.abs(s.entry - s.stop),
                  tf: s.tf,
                  notes: s.reasons,
                  pending: !!s.pending && !s.outcome?.filled,
                });
                setLogged(existed ? "Already logged" : "Logged ✓");
              }}
              title="Log to the journal. The result is filled in automatically when the trade closes."
              className="rounded border border-zinc-700 px-2 py-1 text-xs hover:bg-zinc-900"
            >
              {logged ?? "Log to journal"}
            </button>
          )}
          <button onClick={() => onChart(s)} className="rounded border border-zinc-700 px-2 py-1 text-xs hover:bg-zinc-900">
            Chart
          </button>
        </div>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-xs sm:grid-cols-5">
        <div>
          <span className="text-zinc-500">{s.pending ? "Limit " : "Entry "}</span>
          {formatPrice(s.entry)}
        </div>
        <div>
          <span className="text-zinc-500">Stop </span>
          <span className="text-red-400">{formatPrice(s.stop)}</span> <span className="text-zinc-600">({riskPct.toFixed(2)}%)</span>
        </div>
        <div>
          <span className="text-zinc-500">{sd ? "Move stop to BE " : "TP1 "}</span>
          <span className="text-emerald-400">{formatPrice(s.tp1)}</span>
        </div>
        <div>
          <span className="text-zinc-500">{sd ? `Target 1:${Math.abs((s.tp2 - s.entry) / (s.entry - s.stop)).toFixed(1)} ` : "TP2 "}</span>
          <span className="text-emerald-400">{formatPrice(s.tp2)}</span>
        </div>
        <div>
          <span className="text-zinc-500">Now </span>
          {formatPrice(s.price ?? s.entry)} <span className={move >= 0 ? "text-emerald-400" : "text-red-400"}>({move >= 0 ? "+" : ""}{move.toFixed(2)}%)</span>
        </div>
      </div>
      <div className="mt-2">
        <Progress s={s} />
      </div>
      <button onClick={() => setOpen(!open)} className="mt-2 text-xs text-zinc-400 hover:text-zinc-200">
        {open ? "Hide" : "Why"} ({s.reasons.length} reasons{s.warnings.length ? `, ${s.warnings.length} warning${s.warnings.length > 1 ? "s" : ""}` : ""})
      </button>
      {!open && s.warnings.length > 0 && <span className="ml-2 text-xs text-amber-400">⚠ {s.warnings[0]}</span>}
      {open && (
        <ul className="mt-1 space-y-0.5 text-xs">
          {s.reasons.map((r) => (
            <li key={r} className="text-zinc-300">
              <span className="text-emerald-400">✓</span> {r}
            </li>
          ))}
          {s.warnings.map((w) => (
            <li key={w} className="text-amber-300">
              ⚠ {w}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const btRows = (b: BtStat[]) => b.map((x) => ({ key: STRATEGY_LABEL[x.strategy], trades: x.trades, wins: x.wins, totalR: x.totalR }));

export default function SignalsView() {
  const router = useRouter();
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [runs, setRuns] = useState<LastRuns>({});
  const [tab, setTab] = useState<Tab>("active");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read saved prefs and results after mount (localStorage)
    setPrefs(loadPrefs());
    setRuns(loadLastRuns());
    const onUpdate = () => {
      setRuns(loadLastRuns());
      setNow(Date.now());
    };
    window.addEventListener(UPDATED_EVENT, onUpdate);
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => {
      window.removeEventListener(UPDATED_EVENT, onUpdate);
      window.clearInterval(t);
      abort.current?.abort();
    };
  }, []);

  const update = (p: Partial<Prefs>) =>
    setPrefs((cur) => {
      const next = { ...cur, ...p };
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      return next;
    });

  const run = useCallback(async () => {
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setError(null);
    setProgress({ done: 0, total: 0 });
    try {
      await runSignals({ tf: prefs.tf, markets: prefs.markets, cryptoTop: prefs.cryptoTop, signal: ac.signal, onProgress: (done, total) => setProgress({ done, total }) });
      setRuns(loadLastRuns());
      setNow(Date.now());
      window.dispatchEvent(new Event(UPDATED_EVENT));
    } catch (e) {
      if (!ac.signal.aborted) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (abort.current === ac) setProgress(null);
    }
  }, [prefs.tf, prefs.markets, prefs.cryptoTop]);

  const last = runs[prefs.tf];
  const minScore = prefs.minGrade === "A" ? 75 : prefs.minGrade === "B" ? 60 : 0;
  const list = useMemo(
    () =>
      (last?.signals ?? []).filter(
        (s) =>
          s.score >= minScore &&
          (prefs.side === "all" || s.side === prefs.side) &&
          (prefs.strategy === "all" || s.strategy === prefs.strategy) &&
          (prefs.market === "all" || s.market === prefs.market),
      ),
    [last, minScore, prefs.side, prefs.strategy, prefs.market],
  );
  const counts = useMemo(() => {
    const all = last?.signals ?? [];
    return { A: all.filter((s) => s.score >= 75).length, long: all.filter((s) => s.side === "long").length, short: all.filter((s) => s.side === "short").length };
  }, [last]);

  const onChart = (s: TradeSignal) => {
    openSignalOnChart(s);
    router.push("/");
  };

  const sel = "rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs";
  return (
    <main className="mx-auto w-full max-w-7xl flex-1 space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Signals</h1>
        <span className="text-xs text-zinc-500">Trade setups from price action, scored with higher-timeframe trend, smart money, the dollar and upcoming news.</span>
      </div>

      <nav className="flex gap-1" aria-label="Signals sections">
        {(
          [
            ["active", "Active setups"],
            ["history", "History & results"],
            ["backtest", "S&D backtest"],
            ["alerts", "Smart alerts"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} aria-current={tab === id ? "page" : undefined} className={`rounded-md px-3 py-1.5 text-sm ${tab === id ? "bg-zinc-800 text-zinc-50" : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"}`}>
            {label}
          </button>
        ))}
      </nav>

      {tab === "active" && (
        <>
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-sm">
            <div className="flex rounded-md border border-zinc-800 p-0.5">
              {TFS.map((t) => (
                <button key={t} onClick={() => update({ tf: t })} className={`rounded px-2.5 py-1 text-xs ${prefs.tf === t ? "bg-zinc-800 text-zinc-50" : "text-zinc-400 hover:text-zinc-100"}`}>
                  {t}
                </button>
              ))}
            </div>
            {(["crypto", "forex"] as const).map((m) => (
              <label key={m} className="flex items-center gap-1.5 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  className="accent-sky-500"
                  checked={prefs.markets.includes(m)}
                  onChange={(e) => update({ markets: e.target.checked ? [...prefs.markets, m] : prefs.markets.filter((x) => x !== m) })}
                />
                {m === "crypto" ? "Crypto" : "Forex & gold"}
              </label>
            ))}
            <select value={prefs.cryptoTop} onChange={(e) => update({ cryptoTop: Number(e.target.value) })} className={sel} aria-label="Crypto coins to scan">
              {[20, 30, 50, 80].map((n) => (
                <option key={n} value={n}>
                  Top {n} coins
                </option>
              ))}
            </select>
            <button onClick={run} disabled={!!progress || !prefs.markets.length} className="rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50">
              {progress ? `Scanning ${progress.done}/${progress.total || "…"}` : "Scan now"}
            </button>
            {last && <span className="text-xs text-zinc-500">Last scan {ago(last.at / 1000, now)} · {last.scanned} markets</span>}
            <span className="ml-auto" />
            <select value={prefs.minGrade} onChange={(e) => update({ minGrade: e.target.value as Prefs["minGrade"] })} className={sel} aria-label="Minimum grade">
              <option value="C">All grades</option>
              <option value="B">B and A</option>
              <option value="A">A only</option>
            </select>
            <select value={prefs.side} onChange={(e) => update({ side: e.target.value as Prefs["side"] })} className={sel} aria-label="Side">
              <option value="all">Long & short</option>
              <option value="long">Long only</option>
              <option value="short">Short only</option>
            </select>
            <select value={prefs.strategy} onChange={(e) => update({ strategy: e.target.value as Prefs["strategy"] })} className={sel} aria-label="Strategy">
              <option value="all">All strategies</option>
              {STRATEGIES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            <select value={prefs.market} onChange={(e) => update({ market: e.target.value as Prefs["market"] })} className={sel} aria-label="Market">
              <option value="all">All markets</option>
              <option value="crypto">Crypto</option>
              <option value="forex">Forex & gold</option>
            </select>
          </div>

          {error && <div className="rounded border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-300">{error}</div>}
          {last && last.errors.length > 0 && (
            <details className="rounded-md border border-amber-900/60 bg-amber-950/30 px-3 py-2 text-xs text-amber-300">
              <summary className="cursor-pointer">{last.errors.length} notes from the last scan</summary>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {last.errors.slice(0, 20).map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </details>
          )}

          <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
            <div className="space-y-2" data-testid="signal-list">
              {last ? (
                <div className="flex flex-wrap gap-3 text-xs text-zinc-400">
                  <span>{last.signals.length} active setups</span>
                  <span className="text-emerald-400">{counts.A} grade A</span>
                  <span>
                    {counts.long} long · {counts.short} short
                  </span>
                  {list.length !== last.signals.length && <span>{list.length} match the filters</span>}
                </div>
              ) : null}
              {!last && !progress && (
                <div className="grid h-40 place-items-center rounded-lg border border-dashed border-zinc-800 text-sm text-zinc-500">Press Scan now to look for setups on the {prefs.tf} chart.</div>
              )}
              {last && list.length === 0 && <div className="grid h-32 place-items-center rounded-lg border border-dashed border-zinc-800 text-sm text-zinc-500">No setups match. Try another timeframe or fewer filters.</div>}
              {list.map((s) => (
                <SignalCard key={s.id} s={s} now={now} onChart={onChart} />
              ))}
            </div>
            <aside className="space-y-4">
              <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-3" data-testid="backtest">
                <h2 className="font-semibold">Backtest on {prefs.tf}</h2>
                <p className="mb-2 text-xs text-zinc-500">
                  Every past setup in the last ~300 bars of each scanned market, technical rules only. Half off at TP1 with the stop moved to entry, the rest at TP2. A guide to which strategy suits the market now, not a promise.
                </p>
                {last ? (
                  <div className="space-y-3">
                    {(["crypto", "forex"] as const)
                      .filter((m) => last.backtest[m].some((b) => b.trades))
                      .map((m) => (
                        <div key={m}>
                          <div className="mb-1 text-xs font-medium text-zinc-300">{m === "crypto" ? "Crypto" : "Forex & gold"}</div>
                          <StatsTable rows={btRows(last.backtest[m])} label="Strategy" />
                        </div>
                      ))}
                  </div>
                ) : (
                  <p className="text-xs text-zinc-500">Runs with each scan.</p>
                )}
              </section>
              <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-xs text-zinc-400">
                <h2 className="mb-1 text-sm font-semibold text-zinc-100">How to read a signal</h2>
                <ul className="list-disc space-y-1 pl-4">
                  <li>
                    <b className="text-zinc-200">Grade</b> A is 75+, B is 60+. The score starts from the strategy and goes up or down with the higher-timeframe trend, smart money (Binance top traders or CFTC COT), the dollar and high-impact news in the next 24 hours.
                  </li>
                  <li>
                    <b className="text-zinc-200">Stop</b> is placed from structure and ATR. <b className="text-zinc-200">TP1</b> is 1.5R, <b className="text-zinc-200">TP2</b> is 2.5R to 3R.
                  </li>
                  <li>Setups stay listed for 5 bars while they have not hit their stop or TP2. Size the trade with the position size calculator in the Journal.</li>
                  <li>Signals are rules, not advice. Check the chart before you trade.</li>
                </ul>
              </section>
            </aside>
          </div>
        </>
      )}

      {tab === "history" && <SignalHistory onChart={onChart} />}
      {tab === "backtest" && <SdBacktestPanel />}
      {tab === "alerts" && <SmartAlertsPanel />}
    </main>
  );
}
