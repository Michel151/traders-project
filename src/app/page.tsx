"use client";

import { useEffect, useState } from "react";
import PriceChart from "@/components/PriceChart";
import Watchlist from "@/components/Watchlist";
import { INTERVALS, type Interval } from "@/lib/binance";
import { DEFAULT_INDICATORS, INDICATOR_DEFS, type IndicatorInstance } from "@/lib/indicators";
import { INSTRUMENTS, type Instrument } from "@/lib/markets";

const KEY = "tradedesk.markets.v2";

type Saved = { symbol: string; interval: Interval; indicators: IndicatorInstance[] };

function loadSaved(): Partial<Saved> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}

export default function MarketsPage() {
  const [instrument, setInstrument] = useState<Instrument>(INSTRUMENTS[0]);
  const [interval, setInterval] = useState<Interval>("1h");
  const [indicators, setIndicators] = useState<IndicatorInstance[]>(DEFAULT_INDICATORS);
  const [ready, setReady] = useState(false);

  // Restore the last layout after mount (localStorage is browser-only).
  useEffect(() => {
    const s = loadSaved();
    const inst = INSTRUMENTS.find((i) => i.id === s.symbol);
    /* eslint-disable react-hooks/set-state-in-effect -- one-time restore from localStorage */
    if (inst) setInstrument(inst);
    if (s.interval && INTERVALS.includes(s.interval)) setInterval(s.interval);
    if (Array.isArray(s.indicators)) setIndicators(s.indicators.filter((i) => INDICATOR_DEFS.some((d) => d.type === i.type)));
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  useEffect(() => {
    if (ready) localStorage.setItem(KEY, JSON.stringify({ symbol: instrument.id, interval, indicators } satisfies Saved));
  }, [ready, instrument, interval, indicators]);

  return (
    <main className="mx-auto grid w-full max-w-7xl flex-1 gap-4 p-4 lg:grid-cols-[1fr_340px]">
      <section className="h-[78vh] min-h-[480px] overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
        {ready && (
          <PriceChart
            instrument={instrument}
            interval={interval}
            onIntervalChange={setInterval}
            indicators={indicators}
            onIndicatorsChange={setIndicators}
          />
        )}
      </section>
      <aside className="overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
        <Watchlist selected={instrument} onSelect={setInstrument} />
        <p className="border-t border-zinc-900 px-3 py-2 text-[11px] text-zinc-600">
          Crypto is live (Binance). Forex refreshes every 10 to 15 seconds and may be delayed.
        </p>
      </aside>
    </main>
  );
}
