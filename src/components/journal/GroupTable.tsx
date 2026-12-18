"use client";

import type { GroupRow } from "@/lib/journalStats";

const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Breakdown table with a P/L bar per row. */
export default function GroupTable({ rows, onPick }: { rows: GroupRow[]; onPick?: (key: string) => void }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.net)));
  if (!rows.length) return <div className="py-6 text-center text-sm text-zinc-500">No closed trades.</div>;
  return (
    <table className="w-full text-sm">
      <thead className="text-xs text-zinc-500">
        <tr className="text-left">
          <th className="py-1 font-normal">Group</th>
          <th className="w-2/5 py-1 font-normal">Net P/L</th>
          <th className="py-1 text-right font-normal">Trades</th>
          <th className="py-1 text-right font-normal">Win %</th>
          <th className="py-1 text-right font-normal">Avg</th>
          <th className="py-1 text-right font-normal">Avg R</th>
          <th className="py-1 text-right font-normal">PF</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key} onClick={() => onPick?.(r.key)} className={`border-t border-zinc-900 ${onPick ? "cursor-pointer hover:bg-zinc-900/60" : ""}`}>
            <td className="py-1.5 pr-2">{r.key}</td>
            <td className="py-1.5 pr-3">
              <div className="flex items-center gap-2">
                <div className="relative h-3 flex-1 rounded-sm bg-zinc-900">
                  <div
                    className={`absolute top-0 h-3 rounded-sm ${r.net >= 0 ? "left-1/2 bg-emerald-500/70" : "right-1/2 bg-red-500/70"}`}
                    style={{ width: `${(Math.abs(r.net) / max) * 50}%` }}
                  />
                </div>
                <span className={`w-24 text-right font-mono text-xs tabular-nums ${r.net >= 0 ? "text-emerald-400" : "text-red-400"}`}>{money(r.net)}</span>
              </div>
            </td>
            <td className="py-1.5 text-right font-mono tabular-nums">{r.trades}</td>
            <td className="py-1.5 text-right font-mono tabular-nums">{r.winRate.toFixed(0)}%</td>
            <td className={`py-1.5 text-right font-mono tabular-nums ${r.avg >= 0 ? "text-emerald-400" : "text-red-400"}`}>{money(r.avg)}</td>
            <td className="py-1.5 text-right font-mono tabular-nums">{r.avgR === undefined ? "-" : `${r.avgR.toFixed(2)}R`}</td>
            <td className="py-1.5 text-right font-mono tabular-nums">{isFinite(r.profitFactor) ? r.profitFactor.toFixed(2) : "∞"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
