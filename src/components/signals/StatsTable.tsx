"use client";

/** Win rate and R results per group (strategy, grade, market). */
export default function StatsTable({ rows, label, testId }: { rows: { key: string; trades: number; wins: number; totalR: number }[]; label: string; testId?: string }) {
  return (
    <table className="w-full text-sm" data-testid={testId}>
      <thead className="text-left text-xs text-zinc-500">
        <tr>
          <th className="py-1 pr-2 font-normal">{label}</th>
          <th className="py-1 pr-2 text-right font-normal">Trades</th>
          <th className="py-1 pr-2 text-right font-normal">Win rate</th>
          <th className="py-1 pr-2 text-right font-normal">Avg R</th>
          <th className="py-1 text-right font-normal">Total R</th>
        </tr>
      </thead>
      <tbody className="font-mono">
        {rows.map((r) => {
          const avg = r.trades ? r.totalR / r.trades : NaN;
          return (
            <tr key={r.key} className="border-t border-zinc-900">
              <td className="py-1 pr-2 font-sans">{r.key}</td>
              <td className="py-1 pr-2 text-right">{r.trades}</td>
              <td className="py-1 pr-2 text-right">{r.trades ? `${((r.wins / r.trades) * 100).toFixed(0)}%` : "-"}</td>
              <td className={`py-1 pr-2 text-right ${avg > 0 ? "text-emerald-400" : avg < 0 ? "text-red-400" : ""}`}>{Number.isFinite(avg) ? `${avg >= 0 ? "+" : ""}${avg.toFixed(2)}` : "-"}</td>
              <td className={`py-1 text-right ${r.totalR > 0 ? "text-emerald-400" : r.totalR < 0 ? "text-red-400" : ""}`}>{r.trades ? `${r.totalR >= 0 ? "+" : ""}${r.totalR.toFixed(1)}` : "-"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

