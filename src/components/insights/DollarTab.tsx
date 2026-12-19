"use client";

import { useMemo } from "react";
import MiniChart, { type SeriesSpec } from "@/components/insights/MiniChart";
import { dollarRead } from "@/lib/flows/calc";
import type { Dollar } from "@/lib/flows/types";
import type { Pt } from "@/lib/insights/types";
import { Card, Loading, Stat, TabHeader, num, pct, useFlow, usdShort } from "@/components/insights/ui";

const smaSeries = (s: Pt[], n: number): Pt[] => {
  const out: Pt[] = [];
  let sum = 0;
  s.forEach((p, i) => {
    sum += p.value;
    if (i >= n) sum -= s[i - n].value;
    if (i >= n - 1) out.push({ time: p.time, value: sum / n });
  });
  return out;
};

// What a stronger dollar usually means for each market (weaker dollar = the opposite).
const IMPACT: { market: string; strongUsd: "up" | "down"; note: string }[] = [
  { market: "EURUSD", strongUsd: "down", note: "USD is the quote currency" },
  { market: "GBPUSD", strongUsd: "down", note: "USD is the quote currency" },
  { market: "AUDUSD", strongUsd: "down", note: "also hurt by risk-off" },
  { market: "USDJPY", strongUsd: "up", note: "USD is the base currency" },
  { market: "USDCAD", strongUsd: "up", note: "USD is the base currency" },
  { market: "USDCHF", strongUsd: "up", note: "USD is the base currency" },
  { market: "XAUUSD (gold)", strongUsd: "down", note: "priced in dollars" },
  { market: "BTC / crypto", strongUsd: "down", note: "usually, not always" },
];

export default function DollarTab() {
  const s = useFlow<Dollar>("dollar");
  const d = s.data;
  const r = useMemo(() => (d ? dollarRead(d) : undefined), [d]);

  const dxySeries = useMemo<SeriesSpec[]>(() => {
    if (!d?.dxy.length) return [];
    const f = (n: number) => n.toFixed(2);
    return [
      { kind: "line", color: "#e4e4e7", data: d.dxy.slice(-260), format: f },
      { kind: "line", color: "#38bdf8", data: smaSeries(d.dxy, 50).slice(-260), format: f },
      { kind: "line", color: "#f59e0b", data: smaSeries(d.dxy, 200).slice(-260), format: f },
    ];
  }, [d]);
  const yieldSeries = useMemo<SeriesSpec[]>(() => (d?.us10y.length ? [{ kind: "area", color: "#a78bfa", data: d.us10y.slice(-260), format: (n) => `${n.toFixed(2)}%` }] : []), [d]);
  const usdtSeries = useMemo<SeriesSpec[]>(() => {
    if (!d?.usdt.length) return [];
    return [
      { kind: "area", color: "#14b8a6", data: d.usdt.slice(-365), format: usdShort },
      ...(d.usdc.length ? [{ kind: "line" as const, color: "#3b82f6", scale: "left" as const, data: d.usdc.slice(-365), format: usdShort }] : []),
    ];
  }, [d]);

  const usdTone = r?.usd === "strengthening" ? "text-emerald-300 bg-emerald-900/50" : r?.usd === "weakening" ? "text-red-300 bg-red-900/50" : "text-zinc-300 bg-zinc-800";
  const liqTone = r?.liquidity === "inflow" ? "text-emerald-300 bg-emerald-900/50" : r?.liquidity === "outflow" ? "text-red-300 bg-red-900/50" : "text-zinc-300 bg-zinc-800";

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 space-y-4 p-4" data-testid="dollar-tab">
      <TabHeader title="USD / USDT" help="Where the US dollar is heading, and whether stablecoin dollars are flowing into or out of crypto." state={s} onRefresh={s.reload} />

      <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-4" data-testid="dollar-read">
        {r ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-zinc-400">US dollar:</span>
              <span className={`rounded px-2 py-0.5 font-medium ${usdTone}`}>{r.usd}</span>
              <span className="ml-3 text-zinc-400">Crypto dollars (USDT):</span>
              <span className={`rounded px-2 py-0.5 font-medium ${liqTone}`}>{r.liquidity === "inflow" ? "flowing in" : r.liquidity === "outflow" ? "flowing out" : "flat"}</span>
              <span className="text-xs text-zinc-500">Rules of thumb, not financial advice.</span>
            </div>
            <ul className="grid gap-1.5 md:grid-cols-2">
              {r.signals.map((x) => (
                <li key={x.label} className="flex gap-2 text-sm">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${x.lean === "usd-up" ? "bg-emerald-500" : x.lean === "usd-down" ? "bg-red-500" : "bg-zinc-500"}`} />
                  <span>
                    <span className="font-medium">{x.label}:</span> <span className="text-zinc-400">{x.text}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-zinc-500">
              {r.usd === "strengthening"
                ? "A rising dollar usually pushes EURUSD, GBPUSD, AUDUSD and gold down and USDJPY, USDCAD up, and is a headwind for crypto."
                : r.usd === "weakening"
                  ? "A falling dollar usually lifts EURUSD, GBPUSD, AUDUSD and gold, pushes USDJPY, USDCAD down, and is a tailwind for crypto."
                  : "No clear dollar trend: pairs are more likely driven by their own news."}
              {r.liquidity === "inflow" && " Growing USDT supply means new money that can buy crypto."}
              {r.liquidity === "outflow" && " Shrinking USDT supply means money leaving crypto."}
            </p>
          </div>
        ) : (
          <Loading state={s} what="dollar" />
        )}
      </section>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Dollar index (DXY)" value={r?.dxy ? r.dxy.toFixed(2) : "-"} sub={`4 weeks ${pct(r?.dxy20, 2)}`} tone={r && r.dxy20 > 0 ? "up" : r && r.dxy20 < 0 ? "down" : undefined} />
        <Stat label="US 10Y yield" value={r?.yield !== undefined ? `${r.yield.toFixed(2)}%` : "-"} sub={r && Number.isFinite(r.yield20bp) ? `4 weeks ${r.yield20bp >= 0 ? "+" : ""}${r.yield20bp.toFixed(0)} bp` : undefined} />
        <Stat label="USDT supply" value={usdShort(r?.usdt)} sub={`7d ${pct(r?.usdt7, 2)} · 30d ${pct(r?.usdt30)}`} tone={r && r.usdt30 > 0 ? "up" : r && r.usdt30 < 0 ? "down" : undefined} />
        <Stat label="USDC supply" value={usdShort(d?.usdc.at(-1)?.value)} sub={`30d ${pct(r?.usdc30)}`} tone={r && r.usdc30 > 0 ? "up" : r && r.usdc30 < 0 ? "down" : undefined} />
        <Stat label="USDT dominance" value={d?.usdtDominance !== undefined ? `${d.usdtDominance.toFixed(2)}%` : "-"} sub="Share of all crypto. Rising = money hiding in stables" />
        <Stat
          label="USDT peg (Kraken)"
          value={d?.usdtPeg ? `$${d.usdtPeg.toFixed(4)}` : "-"}
          sub={d?.usdtPeg ? (Math.abs(d.usdtPeg - 1) < 0.003 ? "Holding the peg" : d.usdtPeg > 1 ? "Premium: strong demand for USDT" : "Discount: people exiting USDT") : undefined}
          tone={d?.usdtPeg && d.usdtPeg < 0.997 ? "down" : undefined}
        />
        <Stat
          label="USDT in rupiah (Indodax)"
          value={d?.idr ? `Rp ${num(d.idr.usdtIdr)}` : "-"}
          sub={d?.idr ? `Bank rate Rp ${num(d.idr.usdIdr)} · ${pct(d.idr.premium, 2)} ${d.idr.premium >= 0 ? "premium" : "discount"}` : undefined}
          tone={d?.idr ? (d.idr.premium > 1 ? "up" : d.idr.premium < -1 ? "down" : undefined) : undefined}
        />
        <Stat label="Stablecoin share USDT vs USDC" value={r?.usdt && d?.usdc.length ? `${((r.usdt / (r.usdt + d.usdc.at(-1)!.value)) * 100).toFixed(0)}% USDT` : "-"} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="US dollar index (DXY)" help="White = DXY, blue = 50-day average, orange = 200-day average. Above both and rising = strong dollar trend.">
          {dxySeries.length ? <MiniChart series={dxySeries} height={220} /> : <Loading state={s} what="DXY" />}
        </Card>
        <Card title="US 10-year Treasury yield" help="Higher US yields attract money into the dollar and tighten liquidity for risk assets like crypto.">
          {yieldSeries.length ? <MiniChart series={yieldSeries} height={220} /> : <Loading state={s} what="yield" />}
        </Card>
        <Card title="USDT and USDC supply" help="Green area = USDT (right scale), blue line = USDC (left scale). New stablecoins minted = fresh dollars that can buy crypto.">
          {usdtSeries.length ? <MiniChart series={usdtSeries} height={220} /> : <Loading state={s} what="stablecoin" />}
        </Card>
        <Card title="What the dollar move means" help="Typical reaction when the dollar strengthens. A weakening dollar usually does the opposite.">
          <table className="w-full text-sm" data-testid="usd-impact">
            <thead className="text-left text-xs text-zinc-500">
              <tr>
                <th className="py-1.5 pr-3 font-normal">Market</th>
                <th className="py-1.5 pr-3 font-normal">Strong USD</th>
                <th className="py-1.5 pr-3 font-normal">Now</th>
                <th className="py-1.5 font-normal">Why</th>
              </tr>
            </thead>
            <tbody>
              {IMPACT.map((x) => {
                const now = r?.usd === "strengthening" ? x.strongUsd : r?.usd === "weakening" ? (x.strongUsd === "up" ? "down" : "up") : undefined;
                return (
                  <tr key={x.market} className="border-t border-zinc-900">
                    <td className="py-1.5 pr-3">{x.market}</td>
                    <td className={`py-1.5 pr-3 ${x.strongUsd === "up" ? "text-emerald-400" : "text-red-400"}`}>{x.strongUsd === "up" ? "▲ up" : "▼ down"}</td>
                    <td className={`py-1.5 pr-3 ${now === "up" ? "text-emerald-400" : now === "down" ? "text-red-400" : "text-zinc-500"}`}>{now ? (now === "up" ? "▲ tailwind" : "▼ headwind") : "no clear push"}</td>
                    <td className="py-1.5 text-xs text-zinc-500">{x.note}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      </div>
    </main>
  );
}
