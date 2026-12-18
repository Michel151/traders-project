"use client";

import { useEffect, useMemo, useState } from "react";
import { formatPrice, openStream, parseMiniTicker } from "@/lib/binance";
import { GROUPS, INSTRUMENTS, type Instrument, type MarketGroup } from "@/lib/markets";

type Price = { last: number; changePct: number };
const POLL_MS = 10_000;

export default function Watchlist({ selected, onSelect }: { selected: Instrument; onSelect: (i: Instrument) => void }) {
  const [group, setGroup] = useState<MarketGroup>(selected.group);
  const [prices, setPrices] = useState<Record<string, Price>>({});
  const [query, setQuery] = useState("");
  const q = query.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  const groupList = useMemo(() => INSTRUMENTS.filter((i) => i.group === group), [group]);
  const list = useMemo(
    () => (q ? INSTRUMENTS.filter((i) =>
            [i.id.replace(/=X$/, ""), i.label].some((t) => t.toUpperCase().replace(/[^A-Z0-9]/g, "").includes(q)),
          ) : groupList),
    [q, groupList],
  );

  // Crypto: always streaming (cheap, one socket).
  useEffect(() => {
    const streams = INSTRUMENTS.filter((i) => i.source === "binance").map((i) => `${i.id.toLowerCase()}@miniTicker`);
    return openStream(streams, ({ data }) => {
      const t = parseMiniTicker(data);
      setPrices((p) => ({ ...p, [t.symbol]: { last: t.last, changePct: t.changePct } }));
    });
  }, []);

  // Yahoo: poll only the group being viewed.
  useEffect(() => {
    const ids = groupList.filter((i) => i.source === "yahoo").map((i) => i.id);
    if (!ids.length) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch(`/api/yahoo/quotes?symbols=${encodeURIComponent(ids.join(","))}`);
        const quotes = (await res.json()) as { symbol: string; last: number; changePct: number }[];
        if (cancelled) return;
        setPrices((p) => {
          const next = { ...p };
          for (const q of quotes) next[q.symbol] = { last: q.last, changePct: q.changePct };
          return next;
        });
      } catch {
        // retry on next tick
      }
    };
    poll();
    const t = window.setInterval(poll, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [groupList]);

  return (
    <div>
      <div className="border-b border-zinc-800 p-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search pair or coin…"
          className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-sm outline-none focus:border-emerald-600"
        />
      </div>
      <div className="flex flex-wrap gap-1 border-b border-zinc-800 p-2">
        {GROUPS.map((g) => (
          <button
            key={g}
            onClick={() => {
              setGroup(g);
              setQuery("");
            }}
            className={`rounded px-2 py-1 text-xs ${g === group ? "bg-zinc-700 text-zinc-50" : "text-zinc-400 hover:bg-zinc-800"}`}
          >
            {g}
          </button>
        ))}
      </div>
      <table className="w-full text-sm">
        <thead className="text-xs text-zinc-500">
          <tr>
            <th className="px-3 py-2 text-left font-normal">Symbol</th>
            <th className="px-3 py-2 text-right font-normal">Last</th>
            <th className="px-3 py-2 text-right font-normal">{group === "Crypto" ? "24h" : "Day"}</th>
          </tr>
        </thead>
        <tbody>
          {list.length === 0 && (
            <tr>
              <td colSpan={3} className="px-3 py-6 text-center text-xs text-zinc-500">No match for “{query}”</td>
            </tr>
          )}
          {list.map((i) => {
            const p = prices[i.id];
            const up = (p?.changePct ?? 0) >= 0;
            return (
              <tr
                key={i.id}
                onClick={() => onSelect(i)}
                className={`cursor-pointer border-t border-zinc-900 hover:bg-zinc-900 ${i.id === selected.id ? "bg-zinc-900" : ""}`}
              >
                <td className="px-3 py-2 font-medium">{i.label}</td>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{p ? formatPrice(p.last) : "…"}</td>
                <td className={`px-3 py-2 text-right font-mono tabular-nums ${up ? "text-emerald-400" : "text-red-400"}`}>
                  {p ? `${up ? "+" : ""}${p.changePct.toFixed(2)}%` : ""}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
