"use client";

import { useEffect, useMemo, useState } from "react";
import { formatPrice } from "@/lib/binance";
import { UPDATED_EVENT } from "@/lib/signals/alerts";
import { STRATEGY_LABEL, grade } from "@/lib/signals/engine";
import { liveStats, loadHistory, refreshOutcomes, saveHistory, type TradeSignal } from "@/lib/signals/scan";
import StatsTable from "@/components/signals/StatsTable";

const STATUS: Record<string, { label: string; cls: string }> = {
  open: { label: "running", cls: "bg-zinc-800 text-zinc-300" },
  tp1: { label: "TP1 hit, running", cls: "bg-emerald-950 text-emerald-300" },
  tp2: { label: "TP2 hit", cls: "bg-emerald-700 text-white" },
  breakeven: { label: "TP1 then entry", cls: "bg-emerald-950 text-emerald-300" },
  stopped: { label: "stopped", cls: "bg-red-950 text-red-300" },
  expired: { label: "expired", cls: "bg-zinc-800 text-zinc-400" },
  missed: { label: "limit not filled", cls: "bg-zinc-800 text-zinc-500" },
};

export default function SignalHistory({ onChart }: { onChart: (s: TradeSignal) => void }) {
  const [history, setHistory] = useState<TradeSignal[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [minGrade, setMinGrade] = useState<"C" | "B" | "A">("C");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the stored history after mount (localStorage)
    setHistory(loadHistory());
    const on = () => setHistory(loadHistory());
    window.addEventListener(UPDATED_EVENT, on);
    return () => window.removeEventListener(UPDATED_EVENT, on);
  }, []);

  const shown = useMemo(() => history.filter((s) => s.score >= (minGrade === "A" ? 75 : minGrade === "B" ? 60 : 0)), [history, minGrade]);
  const byStrategy = useMemo(() => liveStats(shown, (s) => STRATEGY_LABEL[s.strategy]), [shown]);
  const byGrade = useMemo(() => liveStats(history, (s) => `Grade ${grade(s.score)}`).sort((a, b) => a.key.localeCompare(b.key)), [history]);
  const byMarket = useMemo(() => liveStats(shown, (s) => `${s.market === "crypto" ? "Crypto" : "Forex & gold"} ${s.tf}`), [shown]);
  const open = history.filter((s) => !s.outcome || ["open", "tp1"].includes(s.outcome.status)).length;

  const update = async () => {
    setBusy(true);
    setErr(null);
    try {
      const next = await refreshOutcomes(loadHistory());
      saveHistory(next);
      setHistory(next);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const clear = () => {
    saveHistory([]);
    setHistory([]);
  };

  return (
    <div className="space-y-4" data-testid="signal-history">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-sm">
        <span className="text-zinc-300">
          {history.length} signals saved · {open} still running
        </span>
        <button onClick={update} disabled={busy || !open} className="rounded border border-zinc-700 px-3 py-1.5 text-sm hover:bg-zinc-900 disabled:opacity-50">
          {busy ? "Checking…" : "Update results"}
        </button>
        <select value={minGrade} onChange={(e) => setMinGrade(e.target.value as "C" | "B" | "A")} className="rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs" aria-label="Minimum grade">
          <option value="C">All grades</option>
          <option value="B">B and A</option>
          <option value="A">A only</option>
        </select>
        <span className="text-xs text-zinc-500">Results update by themselves every 30 minutes while TradeDesk is open.</span>
        {history.length > 0 && (
          <button onClick={clear} className="ml-auto text-xs text-zinc-500 hover:text-red-400">
            Clear history
          </button>
        )}
      </div>
      {err && <div className="rounded border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-300">{err}</div>}

      <div className="grid gap-4 md:grid-cols-3">
        <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
          <h2 className="mb-1 font-semibold">By strategy</h2>
          {byStrategy.length ? <StatsTable rows={byStrategy} label="Strategy" testId="live-by-strategy" /> : <p className="text-xs text-zinc-500">No finished signals yet.</p>}
        </section>
        <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
          <h2 className="mb-1 font-semibold">By grade</h2>
          {byGrade.length ? <StatsTable rows={byGrade} label="Grade" /> : <p className="text-xs text-zinc-500">Shows if higher scores really win more.</p>}
        </section>
        <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
          <h2 className="mb-1 font-semibold">By market and timeframe</h2>
          {byMarket.length ? <StatsTable rows={byMarket} label="Market" /> : <p className="text-xs text-zinc-500">No finished signals yet.</p>}
        </section>
      </div>

      <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
        <h2 className="mb-2 font-semibold">All signals</h2>
        {shown.length ? (
          <div className="max-h-[560px] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-zinc-950 text-left text-xs text-zinc-500">
                <tr>
                  <th className="py-1.5 pr-3 font-normal">Bar</th>
                  <th className="py-1.5 pr-3 font-normal">Market</th>
                  <th className="py-1.5 pr-3 font-normal">Setup</th>
                  <th className="py-1.5 pr-3 font-normal">Grade</th>
                  <th className="py-1.5 pr-3 text-right font-normal">Entry</th>
                  <th className="py-1.5 pr-3 text-right font-normal">Stop</th>
                  <th className="py-1.5 pr-3 font-normal">Result</th>
                  <th className="py-1.5 text-right font-normal">R</th>
                </tr>
              </thead>
              <tbody>
                {shown.slice(0, 300).map((s) => {
                  const st = STATUS[s.outcome?.status ?? "open"];
                  return (
                    <tr key={s.id} className="cursor-pointer border-t border-zinc-900 hover:bg-zinc-900/60" onClick={() => onChart(s)} title="Open on chart">
                      <td className="py-1.5 pr-3 text-xs whitespace-nowrap text-zinc-400">{new Date(s.barTime * 1000).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
                      <td className="py-1.5 pr-3">
                        {s.label} <span className="text-xs text-zinc-500">{s.tf}</span>
                      </td>
                      <td className="py-1.5 pr-3 text-xs">
                        <span className={s.side === "long" ? "text-emerald-400" : "text-red-400"}>{s.side}</span> · {STRATEGY_LABEL[s.strategy]}
                      </td>
                      <td className="py-1.5 pr-3 font-mono text-xs">
                        {grade(s.score)} <span className="text-zinc-500">{s.score}</span>
                      </td>
                      <td className="py-1.5 pr-3 text-right font-mono text-xs">{formatPrice(s.entry)}</td>
                      <td className="py-1.5 pr-3 text-right font-mono text-xs">{formatPrice(s.stop)}</td>
                      <td className="py-1.5 pr-3">
                        <span className={`rounded px-1.5 py-0.5 text-[11px] ${st.cls}`}>{st.label}</span>
                      </td>
                      <td className={`py-1.5 text-right font-mono text-xs ${(s.outcome?.r ?? 0) > 0 ? "text-emerald-400" : (s.outcome?.r ?? 0) < 0 ? "text-red-400" : "text-zinc-400"}`}>
                        {s.outcome && !["open", "tp1"].includes(s.outcome.status) ? `${s.outcome.r >= 0 ? "+" : ""}${s.outcome.r.toFixed(2)}` : "-"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-zinc-500">Signals from every scan are saved here and followed until they hit the stop, the second target, or expire after 48 bars.</p>
        )}
      </section>
    </div>
  );
}
