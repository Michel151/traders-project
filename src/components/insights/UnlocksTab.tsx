"use client";

import { useMemo, useState } from "react";
import type { Unlocks } from "@/lib/flows/types";
import { Card, Loading, Stat, TabHeader, Toggle, num, useFlow, usdShort } from "@/components/insights/ui";

const RANGES = ["7", "30", "90"] as const;
const SIZES = ["all", "1", "3"] as const;
const DAY = 86_400;

function whenText(sec: number, now: number) {
  const days = (sec * 1000 - now) / 86_400_000;
  if (days < -1) return `${Math.round(-days)}d ago`;
  if (days < 0) return "today";
  if (days < 1) return `in ${Math.max(1, Math.round(days * 24))}h`;
  return `in ${Math.round(days)}d`;
}

export default function UnlocksTab() {
  const s = useFlow<Unlocks>("unlocks");
  const [now] = useState(() => Date.now());
  const [range, setRange] = useState<(typeof RANGES)[number]>("30");
  const [size, setSize] = useState<(typeof SIZES)[number]>("1");
  const [cliffOnly, setCliffOnly] = useState(true);

  const all = useMemo(() => s.data?.events ?? [], [s.data]);
  const nowSec = now / 1000;
  const rows = useMemo(
    () =>
      all.filter(
        (u) =>
          u.time >= nowSec - 7 * DAY &&
          u.time <= nowSec + Number(range) * DAY &&
          (!cliffOnly || u.kind === "cliff") &&
          (size === "all" || (u.pctOfMcap ?? 0) >= Number(size)),
      ),
    [all, nowSec, range, size, cliffOnly],
  );
  const week = all.filter((u) => u.time >= nowSec && u.time <= nowSec + 7 * DAY);
  const weekUsd = week.reduce((a, u) => a + (u.usd ?? 0), 0);
  const biggest = all.filter((u) => u.time >= nowSec && u.time <= nowSec + 30 * DAY && u.kind === "cliff").sort((a, b) => (b.pctOfMcap ?? 0) - (a.pctOfMcap ?? 0))[0];

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 space-y-4 p-4" data-testid="unlocks-tab">
      <TabHeader title="Token unlocks" help="Upcoming releases of locked team, investor and ecosystem tokens. New supply that can hit the market." state={s} onRefresh={s.reload} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Stat label="Unlocking in the next 7 days" value={usdShort(weekUsd)} sub={`${week.length} events`} />
        <Stat label="Big cliffs next 7 days (1%+ of mcap)" value={week.filter((u) => u.kind === "cliff" && (u.pctOfMcap ?? 0) >= 1).length} />
        <Stat
          label="Biggest cliff next 30 days"
          value={biggest ? biggest.symbol : "-"}
          sub={biggest ? `${(biggest.pctOfMcap ?? 0).toFixed(1)}% of mcap, ${usdShort(biggest.usd)}, ${whenText(biggest.time, now)}` : undefined}
          tone={biggest && (biggest.pctOfMcap ?? 0) >= 2 ? "down" : undefined}
        />
      </div>

      <Card
        title="Unlock calendar"
        help="Cliff = a large amount released on one day. Linear = a steady daily drip. Unlocks above about 1-2% of market cap often weigh on price before and around the date, because early investors and teams may sell. Past 7 days are shown in grey."
        right={
          <div className="flex flex-wrap items-center gap-2">
            <Toggle value={range} options={RANGES} onChange={setRange} labels={{ "7": "7 days", "30": "30 days", "90": "90 days" }} />
            <Toggle value={size} options={SIZES} onChange={setSize} labels={{ all: "Any size", "1": "1%+ mcap", "3": "3%+ mcap" }} />
            <label className="flex items-center gap-1.5 text-xs text-zinc-400">
              <input type="checkbox" checked={cliffOnly} onChange={(e) => setCliffOnly(e.target.checked)} className="accent-sky-500" /> Cliffs only
            </label>
          </div>
        }
        testId="unlock-table"
      >
        {rows.length ? (
          <div className="max-h-[600px] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-zinc-950 text-left text-xs text-zinc-500">
                <tr>
                  <th className="py-1.5 pr-3 font-normal">Date</th>
                  <th className="py-1.5 pr-3 font-normal">Token</th>
                  <th className="py-1.5 pr-3 font-normal">Type</th>
                  <th className="py-1.5 pr-3 text-right font-normal">Tokens</th>
                  <th className="py-1.5 pr-3 text-right font-normal">Value</th>
                  <th className="w-36 py-1.5 pr-3 font-normal">% of market cap</th>
                  <th className="py-1.5 font-normal">For</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => {
                  const past = u.time < nowSec;
                  const p = u.pctOfMcap;
                  return (
                    <tr key={`${u.name}-${u.time}-${u.kind}`} className={`border-t border-zinc-900 ${past ? "text-zinc-500" : ""}`}>
                      <td className="py-1.5 pr-3 whitespace-nowrap">
                        <div>{new Date(u.time * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</div>
                        <div className="text-[11px] text-zinc-500">{whenText(u.time, now)}</div>
                      </td>
                      <td className="py-1.5 pr-3">
                        <div className="font-medium">{u.symbol}</div>
                        <div className="text-[11px] text-zinc-500">{u.name}</div>
                      </td>
                      <td className="py-1.5 pr-3 text-xs">{u.kind === "cliff" ? <span className="rounded bg-amber-950 px-1.5 py-0.5 text-amber-300">cliff</span> : <span className="text-zinc-400">linear</span>}</td>
                      <td className="py-1.5 pr-3 text-right font-mono">{num(u.tokens, 0)}</td>
                      <td className="py-1.5 pr-3 text-right font-mono">{usdShort(u.usd)}</td>
                      <td className="py-1.5 pr-3">
                        {p !== undefined ? (
                          <div className="flex items-center gap-2">
                            <div className="h-2 flex-1 rounded bg-zinc-800">
                              <div className={`h-2 rounded ${p >= 2 ? "bg-red-500" : p >= 1 ? "bg-amber-500" : "bg-zinc-500"}`} style={{ width: `${Math.min(100, p * 10)}%` }} />
                            </div>
                            <span className="w-12 text-right font-mono text-xs">{p.toFixed(2)}%</span>
                          </div>
                        ) : (
                          <span className="text-xs text-zinc-600">no price</span>
                        )}
                      </td>
                      <td className="max-w-[260px] truncate py-1.5 text-xs text-zinc-400" title={u.description}>
                        {u.description || "-"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : s.data ? (
          <div className="grid h-32 place-items-center text-sm text-zinc-500">No unlocks match these filters.</div>
        ) : (
          <Loading state={s} what="unlock" />
        )}
        <p className="mt-2 text-[11px] text-zinc-500">Source: DefiLlama unlock schedules. Dates come from each project&apos;s vesting plan and can change.</p>
      </Card>
    </main>
  );
}
