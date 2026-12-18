"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import TradeForm from "@/components/TradeForm";
import { CSV_TEMPLATE, importTradesCsv } from "@/lib/importCsv";
import { loadTrades, saveTrades, stats, tradePnl, tradeR, type Trade } from "@/lib/journal";

const money = (n: number) =>
  `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function Stat({ label, value, tone }: { label: string; value: string; tone?: "up" | "down" }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`mt-1 font-mono text-lg tabular-nums ${tone === "up" ? "text-emerald-400" : tone === "down" ? "text-red-400" : ""}`}>
        {value}
      </div>
    </div>
  );
}

export default function JournalPage() {
  const [trades, setTrades] = useState<Trade[]>([]);
  const [editing, setEditing] = useState<Trade | "new" | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState<{ text: string; errors: string[] } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only available after mount
    setTrades(loadTrades());
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (loaded) saveTrades(trades);
  }, [trades, loaded]);

  const s = useMemo(() => stats(trades), [trades]);
  const sorted = useMemo(() => [...trades].sort((a, b) => b.openedAt.localeCompare(a.openedAt)), [trades]);

  function save(t: Trade) {
    setTrades((prev) => (prev.some((p) => p.id === t.id) ? prev.map((p) => (p.id === t.id ? t : p)) : [...prev, t]));
    setEditing(null);
  }
  function remove(id: string) {
    setTrades((prev) => prev.filter((p) => p.id !== id));
  }
  async function importFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const result = importTradesCsv(await file.text(), trades);
    setTrades((prev) => [...prev, ...result.trades]);
    setNotice({
      text: `Imported ${result.trades.length} trade${result.trades.length === 1 ? "" : "s"}${
        result.skipped ? `, skipped ${result.skipped} already in the journal` : ""
      }.`,
      errors: result.errors,
    });
  }
  function download(name: string, content: string, type: string) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = name;
    a.click();
  }
  function exportJson() {
    download(`journal-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(trades, null, 2), "application/json");
  }

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 space-y-4 p-4">
      <div className="flex items-center gap-2">
        <h1 className="text-xl font-semibold">Trading journal</h1>
        <span className="rounded bg-zinc-900 px-2 py-0.5 text-xs text-zinc-500">Saved in this browser</span>
        <div className="ml-auto flex gap-2">
          <button onClick={exportJson} className="rounded px-3 py-1.5 text-sm text-zinc-400 hover:bg-zinc-900">
            Export
          </button>
          <button
            onClick={() => download("tradedesk-template.csv", CSV_TEMPLATE, "text/csv")}
            className="rounded px-3 py-1.5 text-sm text-zinc-400 hover:bg-zinc-900"
          >
            CSV template
          </button>
          <input ref={fileInput} type="file" accept=".csv,text/csv" onChange={importFile} className="hidden" />
          <button
            onClick={() => fileInput.current?.click()}
            title="Import trades from the MT4/MT5 exporter or a CSV file"
            className="rounded border border-zinc-700 px-3 py-1.5 text-sm hover:bg-zinc-900"
          >
            Import CSV
          </button>
          <button onClick={() => setEditing("new")} className="rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium hover:bg-emerald-500">
            + New trade
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        <Stat label="Net P/L" value={money(s.netPnl)} tone={s.netPnl > 0 ? "up" : s.netPnl < 0 ? "down" : undefined} />
        <Stat label="Win rate" value={`${s.winRate.toFixed(1)}%`} />
        <Stat label="Profit factor" value={isFinite(s.profitFactor) ? s.profitFactor.toFixed(2) : "∞"} />
        <Stat label="Avg win / loss" value={`${money(s.avgWin)} / ${money(s.avgLoss)}`} />
        <Stat label="Avg R" value={s.avgR === undefined ? "-" : `${s.avgR.toFixed(2)}R`} />
        <Stat label="Trades (open)" value={`${s.total} (${s.open})`} />
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-900 bg-emerald-950/40 p-3 text-sm">
          <div className="flex">
            <span>{notice.text}</span>
            <button onClick={() => setNotice(null)} className="ml-auto text-zinc-500 hover:text-zinc-200">Dismiss</button>
          </div>
          {notice.errors.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs text-amber-400">
              {notice.errors.slice(0, 10).map((e) => <li key={e}>{e}</li>)}
              {notice.errors.length > 10 && <li>…and {notice.errors.length - 10} more</li>}
            </ul>
          )}
        </div>
      )}

      {editing && (
        <TradeForm initial={editing === "new" ? undefined : editing} onSave={save} onCancel={() => setEditing(null)} />
      )}

      <div className="overflow-x-auto rounded-lg border border-zinc-800 bg-zinc-950">
        <table className="w-full text-sm">
          <thead className="text-xs text-zinc-500">
            <tr className="text-left">
              {["Opened", "Symbol", "Side", "Qty", "Entry", "Exit", "P/L", "R", "Strategy", "Emotion", ""].map((h) => (
                <th key={h} className="px-3 py-2 font-normal">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 && (
              <tr>
                <td colSpan={11} className="px-3 py-10 text-center text-zinc-500">
                  No trades yet. Add your first trade to start tracking your performance.
                </td>
              </tr>
            )}
            {sorted.map((t) => {
              const pnl = tradePnl(t);
              const r = tradeR(t);
              return (
                <tr key={t.id} className="border-t border-zinc-900 hover:bg-zinc-900/50">
                  <td className="px-3 py-2 text-zinc-400">{new Date(t.openedAt).toLocaleString()}</td>
                  <td className="px-3 py-2 font-medium">{t.symbol}<span className="ml-1 text-xs text-zinc-500">{t.market}</span></td>
                  <td className={`px-3 py-2 capitalize ${t.side === "long" ? "text-emerald-400" : "text-red-400"}`}>{t.side}</td>
                  <td className="px-3 py-2 font-mono tabular-nums">{t.quantity}</td>
                  <td className="px-3 py-2 font-mono tabular-nums">{t.entryPrice}</td>
                  <td className="px-3 py-2 font-mono tabular-nums">{t.exitPrice ?? <span className="text-amber-400">open</span>}</td>
                  <td className={`px-3 py-2 font-mono tabular-nums ${pnl === undefined ? "" : pnl >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                    {pnl === undefined ? "-" : money(pnl)}
                  </td>
                  <td className="px-3 py-2 font-mono tabular-nums">{r === undefined ? "-" : `${r.toFixed(2)}R`}</td>
                  <td className="px-3 py-2 text-zinc-300">{t.strategy ?? "-"}</td>
                  <td className="px-3 py-2 text-zinc-300">{t.emotion ?? "-"}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <button onClick={() => setEditing(t)} className="mr-2 text-zinc-400 hover:text-zinc-100">Edit</button>
                    <button onClick={() => remove(t.id)} className="text-zinc-500 hover:text-red-400">Delete</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </main>
  );
}
