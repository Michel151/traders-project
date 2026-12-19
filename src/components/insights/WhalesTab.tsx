"use client";

import { useMemo, useState } from "react";
import { whaleFlowSummary } from "@/lib/flows/calc";
import type { Whales } from "@/lib/flows/types";
import { Card, Loading, Stat, TabHeader, Toggle, ago, num, shortAddr, useFlow, usdShort } from "@/components/insights/ui";

const price = (n: number) => (n >= 1000 ? num(n, 0) : n >= 1 ? num(n, 2) : num(n, 5));

export default function WhalesTab() {
  const s = useFlow<Whales>("whales");
  const [now] = useState(() => Date.now());
  const [chain, setChain] = useState<"All" | "BTC" | "ETH">("All");
  const [coin, setCoin] = useState<string>("All");
  const d = s.data;

  const flow = useMemo(() => whaleFlowSummary(d?.txs ?? []), [d]);
  const totals = useMemo(() => {
    let long = 0, short = 0;
    for (const b of d?.bias ?? []) {
      long += b.longUsd;
      short += b.shortUsd;
    }
    return { long, short, longPct: long + short ? (long / (long + short)) * 100 : NaN };
  }, [d]);
  const txs = (d?.txs ?? []).filter((t) => chain === "All" || t.chain === chain);
  const positions = (d?.positions ?? []).filter((p) => coin === "All" || p.coin === coin).slice(0, 40);
  const coins = (d?.bias ?? []).slice(0, 12);

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 space-y-4 p-4" data-testid="whales-tab">
      <TabHeader
        title="Whales"
        help="What the biggest wallets are doing: positions of the best Hyperliquid traders and large BTC / ETH transfers on-chain."
        state={s}
        onRefresh={s.reload}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Top traders tracked" value={d ? d.traders : "-"} sub="Hyperliquid, $1M+ accounts, best month" />
        <Stat
          label="Their book: long vs short"
          value={Number.isFinite(totals.longPct) ? `${totals.longPct.toFixed(0)}% long` : "-"}
          sub={`${usdShort(totals.long)} long / ${usdShort(totals.short)} short`}
          tone={totals.longPct > 55 ? "up" : totals.longPct < 45 ? "down" : undefined}
        />
        <Stat label="ETH to exchanges" value={usdShort(flow.inflow)} sub="Known exchange wallets, recent whale moves" tone={flow.inflow > flow.outflow ? "down" : undefined} />
        <Stat label="ETH from exchanges" value={usdShort(flow.outflow)} sub={flow.net >= 0 ? "More leaving than arriving" : "More arriving than leaving"} tone={flow.outflow > flow.inflow ? "up" : undefined} />
      </div>

      <Card
        title="Whale positioning by coin"
        help="Open perpetual positions of the most profitable large Hyperliquid accounts (their trades are public on-chain). When these traders pile into one side, it is worth knowing; it is not a signal to copy blindly."
        testId="whale-bias"
      >
        {coins.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-zinc-500">
                <tr>
                  <th className="py-1.5 pr-3 font-normal">Coin</th>
                  <th className="py-1.5 pr-3 font-normal">Long</th>
                  <th className="py-1.5 pr-3 font-normal">Short</th>
                  <th className="w-1/3 py-1.5 pr-3 font-normal">Split</th>
                  <th className="py-1.5 font-normal">Lean</th>
                </tr>
              </thead>
              <tbody>
                {coins.map((b) => {
                  const lp = (b.longUsd / (b.longUsd + b.shortUsd)) * 100;
                  const lean = lp >= 65 ? "Whales long" : lp <= 35 ? "Whales short" : "Mixed";
                  return (
                    <tr key={b.coin} className="cursor-pointer border-t border-zinc-900 hover:bg-zinc-900/60" onClick={() => setCoin(coin === b.coin ? "All" : b.coin)}>
                      <td className="py-1.5 pr-3 font-medium">{b.coin}</td>
                      <td className="py-1.5 pr-3 font-mono text-emerald-400">
                        {usdShort(b.longUsd)} <span className="text-xs text-zinc-500">({b.longs})</span>
                      </td>
                      <td className="py-1.5 pr-3 font-mono text-red-400">
                        {usdShort(b.shortUsd)} <span className="text-xs text-zinc-500">({b.shorts})</span>
                      </td>
                      <td className="py-1.5 pr-3">
                        <div className="flex h-2 overflow-hidden rounded bg-red-500/70">
                          <div className="bg-emerald-500" style={{ width: `${lp}%` }} />
                        </div>
                      </td>
                      <td className={`py-1.5 text-xs ${lean === "Whales long" ? "text-emerald-400" : lean === "Whales short" ? "text-red-400" : "text-zinc-400"}`}>{lean}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="mt-2 text-[11px] text-zinc-500">Click a coin to see the positions behind it.</p>
          </div>
        ) : (
          <Loading state={s} what="whale position" />
        )}
      </Card>

      <Card
        title="Biggest open whale positions"
        help="Each row is one trader's open position. Liquidation prices show where forced selling (longs) or buying (shorts) would start."
        right={<Toggle value={coin} options={["All", ...coins.map((c) => c.coin)]} onChange={setCoin} />}
        testId="whale-positions"
      >
        {positions.length ? (
          <div className="max-h-[480px] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-zinc-950 text-left text-xs text-zinc-500">
                <tr>
                  <th className="py-1.5 pr-3 font-normal">Trader</th>
                  <th className="py-1.5 pr-3 font-normal">30d PnL</th>
                  <th className="py-1.5 pr-3 font-normal">Coin</th>
                  <th className="py-1.5 pr-3 font-normal">Side</th>
                  <th className="py-1.5 pr-3 text-right font-normal">Size</th>
                  <th className="py-1.5 pr-3 text-right font-normal">Entry</th>
                  <th className="py-1.5 pr-3 text-right font-normal">Lev</th>
                  <th className="py-1.5 pr-3 text-right font-normal">Liq.</th>
                  <th className="py-1.5 text-right font-normal">Open PnL</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {positions.map((p) => (
                  <tr key={`${p.address}-${p.coin}`} className="border-t border-zinc-900">
                    <td className="py-1.5 pr-3 font-sans">
                      <a href={`https://app.hyperliquid.xyz/explorer/address/${p.address}`} target="_blank" rel="noreferrer" className="text-sky-400 hover:underline">
                        {p.name || shortAddr(p.address)}
                      </a>
                    </td>
                    <td className="py-1.5 pr-3 text-emerald-400">{usdShort(p.monthPnl)}</td>
                    <td className="py-1.5 pr-3 font-sans">{p.coin}</td>
                    <td className={`py-1.5 pr-3 font-sans ${p.side === "long" ? "text-emerald-400" : "text-red-400"}`}>{p.side}</td>
                    <td className="py-1.5 pr-3 text-right">{usdShort(p.notional)}</td>
                    <td className="py-1.5 pr-3 text-right">{price(p.entry)}</td>
                    <td className="py-1.5 pr-3 text-right">{p.leverage}x</td>
                    <td className="py-1.5 pr-3 text-right text-zinc-400">{p.liquidation ? price(p.liquidation) : "-"}</td>
                    <td className={`py-1.5 text-right ${p.pnl >= 0 ? "text-emerald-400" : "text-red-400"}`}>{usdShort(p.pnl)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Loading state={s} what="whale position" />
        )}
      </Card>

      <Card
        title="Large on-chain transfers"
        help="Bitcoin transactions over 100 BTC and Ethereum transfers over 1,000 ETH. Coins sent to an exchange are often about to be sold; coins leaving an exchange usually go to long-term storage. BTC amounts include change sent back to the sender."
        right={<Toggle value={chain} options={["All", "BTC", "ETH"] as const} onChange={setChain} />}
        testId="whale-txs"
      >
        {txs.length ? (
          <div className="max-h-[480px] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-zinc-950 text-left text-xs text-zinc-500">
                <tr>
                  <th className="py-1.5 pr-3 font-normal">When</th>
                  <th className="py-1.5 pr-3 text-right font-normal">Amount</th>
                  <th className="py-1.5 pr-3 text-right font-normal">Value</th>
                  <th className="py-1.5 pr-3 font-normal">From → To</th>
                  <th className="py-1.5 font-normal">Flow</th>
                </tr>
              </thead>
              <tbody>
                {txs.map((t) => (
                  <tr key={t.hash} className="border-t border-zinc-900">
                    <td className="py-1.5 pr-3 text-xs text-zinc-400">
                      <a href={t.url} target="_blank" rel="noreferrer" className="hover:text-sky-400 hover:underline">
                        {ago(t.time, now)}
                      </a>
                    </td>
                    <td className="py-1.5 pr-3 text-right font-mono">
                      {num(t.amount, 0)} {t.chain}
                    </td>
                    <td className="py-1.5 pr-3 text-right font-mono">{usdShort(t.usd)}</td>
                    <td className="py-1.5 pr-3 text-xs text-zinc-400">
                      {t.chain === "BTC" ? (
                        <span className="text-zinc-600">many inputs and outputs</span>
                      ) : (
                        <>
                          <span className={t.fromLabel ? "text-zinc-100" : ""}>{t.fromLabel ?? shortAddr(t.from)}</span> → <span className={t.toLabel ? "text-zinc-100" : ""}>{t.toLabel ?? shortAddr(t.to)}</span>
                        </>
                      )}
                    </td>
                    <td className="py-1.5 text-xs">
                      {t.flow === "inflow" && <span className="rounded bg-red-950 px-1.5 py-0.5 text-red-300">to exchange</span>}
                      {t.flow === "outflow" && <span className="rounded bg-emerald-950 px-1.5 py-0.5 text-emerald-300">from exchange</span>}
                      {t.flow === "internal" && <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-zinc-300">exchange to exchange</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Loading state={s} what="whale transfer" />
        )}
      </Card>
    </main>
  );
}
