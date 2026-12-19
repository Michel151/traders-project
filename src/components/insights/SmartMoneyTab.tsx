"use client";

import { useMemo, useState } from "react";
import MiniChart, { type SeriesSpec } from "@/components/insights/MiniChart";
import { cotStats, topTraderRead } from "@/lib/flows/calc";
import type { CotGroup, SmartMoney } from "@/lib/flows/types";
import { Card, Loading, TabHeader, Toggle, num, signed, useFlow } from "@/components/insights/ui";

const GROUPS: CotGroup[] = ["Forex", "Metals", "Crypto", "Index"];
const LEAN = { bullish: "text-emerald-400", bearish: "text-red-400", neutral: "text-zinc-400" } as const;
const fmtDay = (sec: number) => new Date(sec * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export default function SmartMoneyTab() {
  const s = useFlow<SmartMoney>("smart");
  const d = s.data;
  const [sym, setSym] = useState("BTCUSDT");
  const [group, setGroup] = useState<CotGroup>("Forex");
  const [cotCode, setCotCode] = useState<string | null>(null);

  const tt = useMemo(() => d?.topTraders ?? [], [d]);
  const sel = useMemo(() => tt.find((t) => t.symbol === sym) ?? tt[0], [tt, sym]);
  const ttSeries = useMemo<SeriesSpec[]>(
    () =>
      sel
        ? [
            { kind: "line", color: "#38bdf8", data: sel.history.map((h) => ({ time: h.time, value: h.top })), format: (n) => n.toFixed(2), lines: [{ value: 1, color: "#52525b", title: "balanced" }] },
            { kind: "line", color: "#f59e0b", data: sel.history.map((h) => ({ time: h.time, value: h.crowd })), format: (n) => n.toFixed(2) },
          ]
        : [],
    [sel],
  );

  const cot = useMemo(() => (d?.cot ?? []).filter((m) => m.group === group), [d, group]);
  const selCot = useMemo(() => cot.find((m) => m.code === cotCode) ?? cot[0], [cot, cotCode]);
  const cotSeries = useMemo<SeriesSpec[]>(
    () =>
      selCot
        ? [
            { kind: "histogram", color: "#10b981", signed: true, data: selCot.history.map((h) => ({ time: h.time, value: h.specNet })), format: (n) => num(n) },
            ...(selCot.history.some((h) => h.instNet !== undefined)
              ? [{ kind: "line" as const, color: "#a78bfa", scale: "left" as const, data: selCot.history.filter((h) => h.instNet !== undefined).map((h) => ({ time: h.time, value: h.instNet! })), format: (n: number) => num(n) }]
              : []),
          ]
        : [],
    [selCot],
  );
  const latest = d?.cot[0]?.date;

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 space-y-4 p-4" data-testid="smart-tab">
      <TabHeader title="Smart money" help="How the big, experienced traders are positioned compared with everyone else, in crypto and in forex." state={s} onRefresh={s.reload} />

      <Card
        title="Top traders vs the crowd (Binance futures)"
        help="Top traders = the 20% of Binance futures accounts with the most margin. Ratio above 1 means more long than short. The useful signal is when big accounts and the crowd disagree: the crowd is usually wrong at turning points."
        testId="top-traders"
      >
        {tt.length ? (
          <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-zinc-500">
                  <tr>
                    <th className="py-1.5 pr-3 font-normal">Market</th>
                    <th className="py-1.5 pr-3 text-right font-normal">Top traders long</th>
                    <th className="py-1.5 pr-3 text-right font-normal">Crowd long</th>
                    <th className="py-1.5 font-normal">Read</th>
                  </tr>
                </thead>
                <tbody>
                  {tt.map((t) => {
                    const r = topTraderRead(t);
                    return (
                      <tr key={t.symbol} onClick={() => setSym(t.symbol)} className={`cursor-pointer border-t border-zinc-900 align-top hover:bg-zinc-900/60 ${t.symbol === sel?.symbol ? "bg-zinc-900/60" : ""}`}>
                        <td className="py-1.5 pr-3 font-medium">{t.symbol.replace("USDT", "")}</td>
                        <td className="whitespace-nowrap py-1.5 pr-3 text-right font-mono">
                          {t.topLongPct.toFixed(0)}% <span className="text-xs text-zinc-500">({t.topPosition.toFixed(2)})</span>
                        </td>
                        <td className="whitespace-nowrap py-1.5 pr-3 text-right font-mono">
                          {t.crowdLongPct.toFixed(0)}% <span className="text-xs text-zinc-500">({t.crowd.toFixed(2)})</span>
                        </td>
                        <td className={`py-1.5 text-xs ${LEAN[r.lean]}`}>{r.text}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div>
              <div className="mb-1 flex items-center gap-3 text-xs text-zinc-400">
                <span className="font-medium text-zinc-200">{sel?.symbol.replace("USDT", "")} last 30 days</span>
                <span className="flex items-center gap-1">
                  <i className="inline-block h-0.5 w-3 bg-sky-400" /> top traders
                </span>
                <span className="flex items-center gap-1">
                  <i className="inline-block h-0.5 w-3 bg-amber-500" /> crowd
                </span>
              </div>
              <MiniChart series={ttSeries} height={200} />
            </div>
          </div>
        ) : (
          <Loading state={s} what="top trader" />
        )}
      </Card>

      <Card
        title="Commitments of Traders (CFTC, weekly)"
        help="What hedge funds and other speculators hold in US futures. Forex and crypto use leveraged funds, gold and silver use managed money. 'Pair bias' turns the contract position into the pair you trade (a long yen future is a short USDJPY). The 1-year index shows how stretched it is: near 100 or 0 the trade is crowded and can reverse."
        right={<Toggle value={group} options={GROUPS} onChange={(g) => (setGroup(g), setCotCode(null))} />}
        testId="cot"
      >
        {cot.length ? (
          <div className="space-y-3">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-zinc-500">
                  <tr>
                    <th className="py-1.5 pr-3 font-normal">Market</th>
                    <th className="py-1.5 pr-3 text-right font-normal">Speculators net</th>
                    <th className="py-1.5 pr-3 text-right font-normal">1 week</th>
                    <th className="py-1.5 pr-3 text-right font-normal">4 weeks</th>
                    <th className="w-40 py-1.5 pr-3 font-normal">1-year index</th>
                    <th className="py-1.5 pr-3 font-normal">Pair bias</th>
                    <th className="py-1.5 text-right font-normal">Asset managers net</th>
                  </tr>
                </thead>
                <tbody>
                  {cot.map((m) => {
                    const st = cotStats(m);
                    return (
                      <tr key={m.code} onClick={() => setCotCode(m.code)} className={`cursor-pointer border-t border-zinc-900 hover:bg-zinc-900/60 ${m.code === selCot?.code ? "bg-zinc-900/60" : ""}`}>
                        <td className="py-1.5 pr-3">
                          <div className="font-medium">{m.name}</div>
                          <div className="text-[11px] text-zinc-500">{m.speculator}</div>
                        </td>
                        <td className={`py-1.5 pr-3 text-right font-mono ${st.net >= 0 ? "text-emerald-400" : "text-red-400"}`}>{signed(st.net)}</td>
                        <td className="py-1.5 pr-3 text-right font-mono text-zinc-300">{signed(st.change1w)}</td>
                        <td className="py-1.5 pr-3 text-right font-mono text-zinc-300">{signed(st.change4w)}</td>
                        <td className="py-1.5 pr-3">
                          <div className="flex items-center gap-2">
                            <div className="relative h-2 flex-1 rounded bg-zinc-800">
                              <div className="absolute top-[-2px] h-3 w-1 rounded bg-zinc-100" style={{ left: `calc(${st.index}% - 2px)` }} />
                            </div>
                            <span className="w-7 text-right font-mono text-xs">{st.index.toFixed(0)}</span>
                          </div>
                          {st.extreme && <div className="text-[11px] text-amber-400">{st.extreme}</div>}
                        </td>
                        <td className={`py-1.5 pr-3 text-xs ${st.pairBias === "long" ? "text-emerald-400" : st.pairBias === "short" ? "text-red-400" : "text-zinc-400"}`}>
                          {m.pair} {st.pairBias}
                        </td>
                        <td className="py-1.5 text-right font-mono text-zinc-400">{st.instNet === undefined ? "-" : signed(st.instNet)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {selCot && (
              <div>
                <div className="mb-1 flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                  <span className="font-medium text-zinc-200">{selCot.name}: net contracts, last year</span>
                  <span className="flex items-center gap-1">
                    <i className="inline-block h-2 w-3 bg-emerald-500" /> {selCot.speculator.toLowerCase()} (right)
                  </span>
                  {selCot.history.some((h) => h.instNet !== undefined) && (
                    <span className="flex items-center gap-1">
                      <i className="inline-block h-0.5 w-3 bg-violet-400" /> asset managers (left)
                    </span>
                  )}
                </div>
                <MiniChart series={cotSeries} height={200} />
              </div>
            )}
            {latest && <p className="text-[11px] text-zinc-500">Positions as of {fmtDay(latest)} (Tuesday). The CFTC publishes them on Friday, so this is a slow, swing-trading view. CME bitcoin and ether funds are often short as one leg of a basis trade, so read crypto COT with care.</p>}
          </div>
        ) : (
          <Loading state={s} what="COT" />
        )}
      </Card>
    </main>
  );
}
