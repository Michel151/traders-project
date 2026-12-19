"use client";

import { useMemo, useState } from "react";
import MiniChart, { type SeriesSpec } from "@/components/insights/MiniChart";
import { corrWords, correlate, rollingCorrelation } from "@/lib/flows/calc";
import type { CorrData } from "@/lib/flows/types";
import { Card, Loading, TabHeader, Toggle, useFlow } from "@/components/insights/ui";

const WINDOWS = ["30", "90", "180"] as const;
type Win = (typeof WINDOWS)[number];

/** Green for positive, red for negative, stronger colour for stronger correlation. */
function cellColor(r: number) {
  if (!Number.isFinite(r)) return "transparent";
  const a = Math.min(1, Math.abs(r));
  return r >= 0 ? `rgba(16,185,129,${0.08 + a * 0.6})` : `rgba(239,68,68,${0.08 + a * 0.6})`;
}

export default function CorrelationTab() {
  const s = useFlow<CorrData>("corr");
  const d = s.data;
  const [win, setWin] = useState<Win>("90");
  const [a, setA] = useState("BTC");
  const [b, setB] = useState("NDX");
  const w = Number(win);
  const assets = useMemo(() => d?.assets ?? [], [d]);

  const matrix = useMemo(() => {
    if (!d) return [];
    return assets.map((x) => assets.map((y) => (x.id === y.id ? 1 : correlate(d.closes[x.id], d.closes[y.id], w).r)));
  }, [d, assets, w]);

  const shifts = useMemo(() => {
    if (!d?.closes.BTC) return [];
    return assets
      .filter((x) => x.id !== "BTC")
      .map((x) => {
        const now = correlate(d.closes.BTC, d.closes[x.id], 30).r;
        const before = correlate(d.closes.BTC, d.closes[x.id], 180).r;
        return { ...x, now, before, sel: correlate(d.closes.BTC, d.closes[x.id], w).r };
      })
      .filter((x) => Number.isFinite(x.sel))
      .sort((p, q) => Math.abs(q.sel) - Math.abs(p.sel));
  }, [d, assets, w]);

  const rolling = useMemo<SeriesSpec[]>(() => {
    if (!d?.closes[a] || !d?.closes[b] || a === b) return [];
    return [
      {
        kind: "area",
        color: "#38bdf8",
        data: rollingCorrelation(d.closes[a], d.closes[b], 30),
        format: (n) => n.toFixed(2),
        lines: [{ value: 0, color: "#52525b", title: "0" }],
      },
    ];
  }, [d, a, b]);

  const name = (id: string) => assets.find((x) => x.id === id)?.name ?? id;

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 space-y-4 p-4" data-testid="corr-tab">
      <TabHeader title="Correlation" help="How crypto, forex and macro markets move together, from daily returns." state={s} onRefresh={s.reload} />

      <Card
        title="Correlation matrix"
        help="+1 = always move together, -1 = always move opposite, 0 = no link. Use it to avoid doubling the same bet (EURUSD long + GBPUSD long is almost one trade) and to see what is driving crypto right now."
        right={<Toggle value={win} options={WINDOWS} onChange={setWin} labels={{ "30": "30 days", "90": "90 days", "180": "180 days" }} />}
        testId="corr-matrix"
      >
        {assets.length ? (
          <div className="overflow-x-auto">
            <table className="border-separate border-spacing-0.5 text-xs">
              <thead>
                <tr>
                  <th />
                  {assets.map((x) => (
                    <th key={x.id} className="px-1 pb-1 font-normal text-zinc-400">
                      {x.id}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {assets.map((x, i) => (
                  <tr key={x.id}>
                    <th className="pr-2 text-right font-normal text-zinc-400" title={x.name}>
                      {x.id}
                    </th>
                    {assets.map((y, j) => {
                      const r = matrix[i]?.[j] ?? NaN;
                      return (
                        <td
                          key={y.id}
                          title={i === j ? x.name : `${x.name} vs ${y.name}: ${Number.isFinite(r) ? r.toFixed(2) : "-"}, ${corrWords(r)}`}
                          onClick={() => i !== j && (setA(x.id), setB(y.id))}
                          className={`h-9 w-12 rounded text-center font-mono ${i === j ? "text-zinc-600" : "cursor-pointer text-zinc-100 hover:outline hover:outline-1 hover:outline-zinc-400"}`}
                          style={{ background: i === j ? "#18181b" : cellColor(r) }}
                        >
                          {i === j ? "1" : Number.isFinite(r) ? r.toFixed(2) : "-"}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-[11px] text-zinc-500">Click a cell to chart that pair below. Crypto trades every day, other markets only on weekdays, so pairs are compared on days both traded.</p>
          </div>
        ) : (
          <Loading state={s} what="price" />
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="What Bitcoin is moving with" help="Sorted by strength for the chosen window. 'Last 30d vs 180d' shows if a link is getting stronger or weaker, which often marks a change in what drives the market.">
          {shifts.length ? (
            <table className="w-full text-sm" data-testid="btc-links">
              <thead className="text-left text-xs text-zinc-500">
                <tr>
                  <th className="py-1.5 pr-3 font-normal">vs Bitcoin</th>
                  <th className="py-1.5 pr-3 text-right font-normal">{win}d</th>
                  <th className="py-1.5 pr-3 text-right font-normal">30d vs 180d</th>
                  <th className="py-1.5 font-normal">Meaning</th>
                </tr>
              </thead>
              <tbody>
                {shifts.map((x) => {
                  const delta = x.now - x.before;
                  return (
                    <tr key={x.id} className="cursor-pointer border-t border-zinc-900 hover:bg-zinc-900/60" onClick={() => (setA("BTC"), setB(x.id))}>
                      <td className="py-1.5 pr-3">{x.name}</td>
                      <td className="py-1.5 pr-3 text-right font-mono" style={{ color: x.sel >= 0 ? "#34d399" : "#f87171" }}>
                        {x.sel.toFixed(2)}
                      </td>
                      <td className="py-1.5 pr-3 text-right font-mono text-xs text-zinc-400">
                        {Number.isFinite(x.now) ? x.now.toFixed(2) : "-"} / {Number.isFinite(x.before) ? x.before.toFixed(2) : "-"}
                        {Number.isFinite(delta) && Math.abs(delta) >= 0.25 && <span className={delta > 0 ? "text-emerald-400" : "text-red-400"}> {delta > 0 ? "▲" : "▼"}</span>}
                      </td>
                      <td className="py-1.5 text-xs text-zinc-400">{corrWords(x.sel)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <Loading state={s} what="price" />
          )}
        </Card>

        <Card
          title="Rolling 30-day correlation"
          help="How the link between two markets has changed over time."
          right={
            <div className="flex items-center gap-1 text-xs">
              <select value={a} onChange={(e) => setA(e.target.value)} className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-1" aria-label="First market">
                {assets.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
              <span className="text-zinc-500">vs</span>
              <select value={b} onChange={(e) => setB(e.target.value)} className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-1" aria-label="Second market">
                {assets.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </div>
          }
        >
          {rolling.length && rolling[0].data.length ? (
            <>
              <MiniChart series={rolling} height={220} />
              <p className="mt-1 text-[11px] text-zinc-500">
                {name(a)} vs {name(b)} now: {rolling[0].data.at(-1)!.value.toFixed(2)}, {corrWords(rolling[0].data.at(-1)!.value)}.
              </p>
            </>
          ) : (
            <div className="grid h-32 place-items-center text-sm text-zinc-500">{s.loading ? "Loading…" : a === b ? "Pick two different markets." : "Not enough data for this pair."}</div>
          )}
        </Card>
      </div>
    </main>
  );
}
