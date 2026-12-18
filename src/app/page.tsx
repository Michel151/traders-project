"use client";

import { useState } from "react";
import PriceChart from "@/components/PriceChart";
import Watchlist from "@/components/Watchlist";
import { INSTRUMENTS } from "@/lib/markets";

export default function MarketsPage() {
  const [instrument, setInstrument] = useState(INSTRUMENTS[0]);
  return (
    <main className="mx-auto grid w-full max-w-7xl flex-1 gap-4 p-4 lg:grid-cols-[1fr_340px]">
      <section className="h-[70vh] overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
        <PriceChart instrument={instrument} />
      </section>
      <aside className="overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
        <Watchlist selected={instrument} onSelect={setInstrument} />
        <p className="border-t border-zinc-900 px-3 py-2 text-[11px] text-zinc-600">
          Crypto is live (Binance). Other markets refresh every 10 to 15 seconds and may be delayed.
        </p>
      </aside>
    </main>
  );
}
