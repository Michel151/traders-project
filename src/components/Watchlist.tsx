"use client";

import { useEffect, useState } from "react";
import { formatPrice, openStream, parseMiniTicker, type Ticker } from "@/lib/binance";

export default function Watchlist({
  symbols,
  selected,
  onSelect,
}: {
  symbols: string[];
  selected: string;
  onSelect: (s: string) => void;
}) {
  const [tickers, setTickers] = useState<Record<string, Ticker>>({});

  useEffect(() => {
    const streams = symbols.map((s) => `${s.toLowerCase()}@miniTicker`);
    return openStream(streams, ({ data }) => {
      const t = parseMiniTicker(data);
      setTickers((prev) => ({ ...prev, [t.symbol]: t }));
    });
  }, [symbols]);

  return (
    <table className="w-full text-sm">
      <thead className="text-xs text-zinc-500">
        <tr>
          <th className="px-3 py-2 text-left font-normal">Symbol</th>
          <th className="px-3 py-2 text-right font-normal">Last</th>
          <th className="px-3 py-2 text-right font-normal">24h</th>
        </tr>
      </thead>
      <tbody>
        {symbols.map((s) => {
          const t = tickers[s];
          const up = (t?.changePct ?? 0) >= 0;
          return (
            <tr
              key={s}
              onClick={() => onSelect(s)}
              className={`cursor-pointer border-t border-zinc-900 hover:bg-zinc-900 ${
                s === selected ? "bg-zinc-900" : ""
              }`}
            >
              <td className="px-3 py-2 font-medium">{s.replace("USDT", "")}<span className="text-zinc-500">/USDT</span></td>
              <td className="px-3 py-2 text-right font-mono tabular-nums">{t ? formatPrice(t.last) : "…"}</td>
              <td className={`px-3 py-2 text-right font-mono tabular-nums ${up ? "text-emerald-400" : "text-red-400"}`}>
                {t ? `${up ? "+" : ""}${t.changePct.toFixed(2)}%` : ""}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
