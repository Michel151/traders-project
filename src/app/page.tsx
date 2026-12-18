"use client";

import { useState } from "react";
import PriceChart from "@/components/PriceChart";
import Watchlist from "@/components/Watchlist";
import { CRYPTO_WATCHLIST } from "@/lib/markets";

export default function MarketsPage() {
  const [symbol, setSymbol] = useState(CRYPTO_WATCHLIST[0]);
  return (
    <main className="mx-auto grid w-full max-w-7xl flex-1 gap-4 p-4 lg:grid-cols-[1fr_320px]">
      <section className="h-[70vh] overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
        <PriceChart symbol={symbol} />
      </section>
      <aside className="overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
        <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2 text-sm">
          <span className="font-semibold">Crypto</span>
          <span className="text-xs text-zinc-500">Forex and stocks coming next</span>
        </div>
        <Watchlist symbols={CRYPTO_WATCHLIST} selected={symbol} onSelect={setSymbol} />
      </aside>
    </main>
  );
}
