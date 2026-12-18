"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { tradePnl, type Trade } from "@/lib/journal";
import type { DayNote } from "@/lib/journalExtras";
import { dayKey } from "@/lib/journalStats";

const field = "w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-sm outline-none focus:border-emerald-600";
const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function Scale({ label, value, onChange }: { label: string; value?: number; onChange: (v?: number) => void }) {
  return (
    <div className="flex items-center gap-2 text-xs text-zinc-400">
      <span className="w-12">{label}</span>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onChange(value === n ? undefined : n)}
          aria-label={`${label} ${n}`}
          className={`h-6 w-6 rounded text-xs ${value !== undefined && n <= value ? "bg-emerald-600 text-white" : "bg-zinc-800 text-zinc-500 hover:bg-zinc-700"}`}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

/** Daily notebook: plan before the session, review after, next to that day's trades. */
export default function NotebookTab({ notes, onChange, trades }: { notes: Record<string, DayNote>; onChange: (n: Record<string, DayNote>) => void; trades: Trade[] }) {
  const [today] = useState(() => dayKey(Date.now()));
  const [day, setDay] = useState(today);

  const byDay = useMemo(() => {
    const m = new Map<string, Trade[]>();
    for (const t of trades) {
      const k = dayKey(Date.parse(t.closedAt ?? t.openedAt));
      m.set(k, [...(m.get(k) ?? []), t]);
    }
    return m;
  }, [trades]);
  const days = useMemo(() => [...new Set([today, ...Object.keys(notes), ...byDay.keys()])].sort().reverse().slice(0, 120), [today, notes, byDay]);

  const n: DayNote = notes[day] ?? { date: day };
  const set = (p: Partial<DayNote>) => onChange({ ...notes, [day]: { ...n, ...p, date: day } });
  const dayTrades = byDay.get(day) ?? [];
  const dayPnl = dayTrades.reduce((a, t) => a + (tradePnl(t) ?? 0), 0);
  const filled = (d: string) => {
    const x = notes[d];
    return !!x && !!(x.bias || x.levels || x.review || x.news || x.mood);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-4">
      <aside className="max-h-[70vh] overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-950 p-2 lg:col-span-1">
        <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} className={`${field} mb-2`} aria-label="Pick a day" />
        <ul className="space-y-0.5">
          {days.map((d) => {
            const ts = byDay.get(d) ?? [];
            const p = ts.reduce((a, t) => a + (tradePnl(t) ?? 0), 0);
            return (
              <li key={d}>
                <button onClick={() => setDay(d)} className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm ${d === day ? "bg-zinc-800" : "hover:bg-zinc-900"}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${filled(d) ? "bg-emerald-500" : "bg-zinc-700"}`} title={filled(d) ? "Has notes" : "No notes"} />
                  <span className="flex-1">
                    {d === today ? "Today" : new Date(`${d}T00:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}
                  </span>
                  {ts.length > 0 && <span className={`font-mono text-xs ${p >= 0 ? "text-emerald-400" : "text-red-400"}`}>{money(p)}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      <div key={day} className="space-y-4 lg:col-span-3">
        <div className="flex items-baseline gap-3">
          <h2 className="text-lg font-semibold">{new Date(`${day}T00:00:00`).toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}</h2>
          {dayTrades.length > 0 && (
            <span className={`font-mono ${dayPnl >= 0 ? "text-emerald-400" : "text-red-400"}`}>
              {money(dayPnl)} · {dayTrades.length} trade{dayTrades.length === 1 ? "" : "s"}
            </span>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <section className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950 p-3">
            <h3 className="text-sm font-semibold">Before the session</h3>
            <label className="block text-xs text-zinc-400">
              Bias and plan
              <textarea defaultValue={n.bias} onBlur={(e) => set({ bias: e.target.value || undefined })} rows={3} placeholder="EURUSD bearish below 1.0850, wait for London pullback…" className={`${field} mt-1`} />
            </label>
            <label className="block text-xs text-zinc-400">
              Key levels and pairs to watch
              <textarea defaultValue={n.levels} onBlur={(e) => set({ levels: e.target.value || undefined })} rows={2} className={`${field} mt-1`} />
            </label>
            <label className="block text-xs text-zinc-400">
              News today
              <input defaultValue={n.news} onBlur={(e) => set({ news: e.target.value || undefined })} placeholder="US CPI 19:30, FOMC minutes…" className={`${field} mt-1`} />
            </label>
            <div className="space-y-1 pt-1">
              <Scale label="Mood" value={n.mood} onChange={(v) => set({ mood: v })} />
              <Scale label="Sleep" value={n.sleep} onChange={(v) => set({ sleep: v })} />
              <Scale label="Focus" value={n.focus} onChange={(v) => set({ focus: v })} />
            </div>
          </section>

          <section className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950 p-3">
            <h3 className="text-sm font-semibold">After the session</h3>
            <label className="block text-xs text-zinc-400">
              Review
              <textarea defaultValue={n.review} onBlur={(e) => set({ review: e.target.value || undefined })} rows={3} placeholder="How did the day go versus the plan?" className={`${field} mt-1`} />
            </label>
            <label className="block text-xs text-zinc-400">
              What went well
              <textarea defaultValue={n.wentWell} onBlur={(e) => set({ wentWell: e.target.value || undefined })} rows={2} className={`${field} mt-1`} />
            </label>
            <label className="block text-xs text-zinc-400">
              What to improve tomorrow
              <textarea defaultValue={n.improve} onBlur={(e) => set({ improve: e.target.value || undefined })} rows={2} className={`${field} mt-1`} />
            </label>
            <div className="flex items-center gap-2 pt-1 text-xs text-zinc-400">
              Followed my plan today?
              {[true, false].map((v) => (
                <button
                  key={String(v)}
                  type="button"
                  onClick={() => set({ followedPlan: n.followedPlan === v ? undefined : v })}
                  className={`rounded-full border px-2.5 py-0.5 ${n.followedPlan === v ? (v ? "border-emerald-600 bg-emerald-950/60 text-emerald-300" : "border-red-600 bg-red-950/60 text-red-300") : "border-zinc-700"}`}
                >
                  {v ? "Yes" : "No"}
                </button>
              ))}
            </div>
          </section>
        </div>

        <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
          <h3 className="mb-2 text-sm font-semibold">Trades this day</h3>
          {dayTrades.length === 0 ? (
            <p className="text-sm text-zinc-500">No trades closed on this day.</p>
          ) : (
            <ul className="divide-y divide-zinc-900 text-sm">
              {dayTrades.map((t) => {
                const p = tradePnl(t);
                return (
                  <li key={t.id}>
                    <Link href={`/journal/${t.id}`} className="flex items-center gap-3 py-1.5 hover:bg-zinc-900/60">
                      <span className="w-24 font-medium">{t.symbol}</span>
                      <span className={`w-12 capitalize ${t.side === "long" ? "text-emerald-400" : "text-red-400"}`}>{t.side}</span>
                      <span className="flex-1 text-zinc-400">{t.strategy ?? "-"}</span>
                      <span className={`font-mono ${p === undefined ? "" : p >= 0 ? "text-emerald-400" : "text-red-400"}`}>{p === undefined ? "open" : money(p)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <p className="text-[11px] text-zinc-600">Notes save when you click outside the box.</p>
      </div>
    </div>
  );
}
