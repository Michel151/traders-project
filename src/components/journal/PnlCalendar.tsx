"use client";

import { useState } from "react";
import { dayKey } from "@/lib/journalStats";

const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 })}`;

/** Month view of daily P/L. Click a day to see its trades. */
export default function PnlCalendar({
  daily,
  counts,
  onPickDay,
}: {
  daily: Map<string, number>;
  counts: Map<string, number>;
  onPickDay?: (day: string) => void;
}) {
  const latest = [...daily.keys()].sort().pop();
  const [month, setMonth] = useState(() => {
    const d = latest ? new Date(`${latest}T00:00:00`) : new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const startPad = (first.getDay() + 6) % 7; // weeks start on Monday
  const daysIn = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cells: (Date | null)[] = [
    ...Array<null>(startPad).fill(null),
    ...Array.from({ length: daysIn }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1)),
  ];
  while (cells.length % 7) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
  const sumOf = (ds: (Date | null)[], m: Map<string, number>) => ds.reduce((a, d) => a + (d ? (m.get(dayKey(d.getTime())) ?? 0) : 0), 0);
  const monthTotal = sumOf(cells, daily);
  const max = Math.max(1, ...[...daily.values()].map(Math.abs));

  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <button
          onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
          className="rounded px-2 py-0.5 text-zinc-400 hover:bg-zinc-800"
          aria-label="Previous month"
        >
          ‹
        </button>
        <div className="min-w-36 text-center text-sm font-medium">{month.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</div>
        <button
          onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
          className="rounded px-2 py-0.5 text-zinc-400 hover:bg-zinc-800"
          aria-label="Next month"
        >
          ›
        </button>
        <span className={`ml-auto font-mono text-sm ${monthTotal > 0 ? "text-emerald-400" : monthTotal < 0 ? "text-red-400" : "text-zinc-500"}`}>
          Month: {money(monthTotal)}
        </span>
      </div>
      <div className="grid grid-cols-8 gap-1 text-xs">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Week"].map((d) => (
          <div key={d} className="pb-1 text-center text-zinc-500">
            {d}
          </div>
        ))}
        {weeks.map((w, wi) => {
          const wk = sumOf(w, daily);
          const wn = sumOf(w, counts);
          return [
            ...w.map((d, i) => {
              if (!d) return <div key={`${wi}-${i}`} />;
              const k = dayKey(d.getTime());
              const v = daily.get(k);
              const n = counts.get(k) ?? 0;
              const alpha = v === undefined ? 0 : 0.15 + 0.55 * Math.min(1, Math.abs(v) / max);
              return (
                <button
                  key={k}
                  onClick={() => v !== undefined && onPickDay?.(k)}
                  title={v === undefined ? undefined : `${k}: ${money(v)} from ${n} trade${n === 1 ? "" : "s"}`}
                  className={`h-16 rounded border p-1 text-left ${v === undefined ? "cursor-default border-zinc-900 bg-zinc-950" : "border-zinc-800 hover:border-zinc-500"}`}
                  style={v === undefined ? undefined : { background: v >= 0 ? `rgba(16,185,129,${alpha})` : `rgba(239,68,68,${alpha})` }}
                >
                  <div className="text-zinc-400">{d.getDate()}</div>
                  {v !== undefined && (
                    <>
                      <div className="font-mono text-[11px] font-medium text-zinc-50">{money(v)}</div>
                      <div className="text-[10px] text-zinc-300">
                        {n} trade{n === 1 ? "" : "s"}
                      </div>
                    </>
                  )}
                </button>
              );
            }),
            <div key={`w${wi}`} className="flex h-16 flex-col justify-center rounded border border-zinc-900 bg-zinc-900/50 p-1 text-center">
              <div className={`font-mono text-[11px] ${wk > 0 ? "text-emerald-400" : wk < 0 ? "text-red-400" : "text-zinc-600"}`}>{wn ? money(wk) : "-"}</div>
              {wn > 0 && <div className="text-[10px] text-zinc-500">{wn} trades</div>}
            </div>,
          ];
        })}
      </div>
    </div>
  );
}
