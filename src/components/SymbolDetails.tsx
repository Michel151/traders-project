"use client";

import { formatPrice } from "@/lib/binance";
import type { Instrument } from "@/lib/markets";
import { usePrices } from "@/lib/usePrices";

const compact = (n?: number) =>
  n === undefined || !Number.isFinite(n) ? "–" : n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 2 });

/** Big price + 24h stats for the selected symbol (TradingView's details panel). */
export default function SymbolDetails({ instrument }: { instrument: Instrument }) {
  const p = usePrices([instrument.id])[instrument.id];
  const up = (p?.changePct ?? 0) >= 0;
  const range = p?.high !== undefined && p?.low !== undefined && p.high > p.low ? ((p.last - p.low) / (p.high - p.low)) * 100 : null;
  return (
    <div className="border-t border-zinc-800 p-3">
      <div className="flex items-baseline justify-between">
        <span className="font-semibold">{instrument.label}</span>
        <span className="text-[11px] text-zinc-500">{instrument.source === "binance" ? "Binance · 24h" : "Forex · today"}</span>
      </div>
      <div className="mt-1 flex items-baseline gap-2">
        <span className="font-mono text-2xl tabular-nums">{p ? formatPrice(p.last) : "…"}</span>
        {p && (
          <span className={`font-mono text-sm tabular-nums ${up ? "text-emerald-400" : "text-red-400"}`}>
            {up ? "+" : ""}
            {formatPrice(p.change)} ({up ? "+" : ""}
            {p.changePct.toFixed(2)}%)
          </span>
        )}
      </div>
      {range !== null && (
        <div className="mt-3">
          <div className="relative h-1 rounded bg-zinc-800">
            <div className="absolute -top-1 h-3 w-0.5 bg-zinc-200" style={{ left: `${Math.min(100, Math.max(0, range))}%` }} />
          </div>
          <div className="mt-1 flex justify-between font-mono text-[11px] text-zinc-400">
            <span>L {formatPrice(p!.low!)}</span>
            <span>H {formatPrice(p!.high!)}</span>
          </div>
        </div>
      )}
      {instrument.source === "binance" && p && (
        <div className="mt-2 grid grid-cols-2 gap-1 text-[11px] text-zinc-400">
          <span>Volume</span>
          <span className="text-right font-mono text-zinc-300">{compact(p.volume)}</span>
          <span>Volume (USDT)</span>
          <span className="text-right font-mono text-zinc-300">{compact(p.quoteVolume)}</span>
        </div>
      )}
    </div>
  );
}
