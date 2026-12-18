"use client";

import { useEffect, useState } from "react";
import { openStream } from "./binance";
import { resolveInstrument } from "./markets";

export type LivePrice = { last: number; changePct: number; change: number; high?: number; low?: number; volume?: number; quoteVolume?: number };

const POLL_MS = 10_000;

/** Live prices for a set of instruments: Binance 24h mini-tickers for crypto, polled Yahoo quotes for forex. */
export function usePrices(ids: string[]): Record<string, LivePrice> {
  const [prices, setPrices] = useState<Record<string, LivePrice>>({});
  const crypto = ids.filter((id) => resolveInstrument(id)?.source === "binance").sort().join(",");
  const yahoo = ids.filter((id) => resolveInstrument(id)?.source === "yahoo").sort().join(",");

  useEffect(() => {
    if (!crypto) return;
    return openStream(
      crypto.split(",").map((s) => `${s.toLowerCase()}@miniTicker`),
      ({ data }) => {
        const last = Number(data.c);
        const open = Number(data.o);
        setPrices((p) => ({
          ...p,
          [String(data.s)]: {
            last,
            change: last - open,
            changePct: open ? ((last - open) / open) * 100 : 0,
            high: Number(data.h),
            low: Number(data.l),
            volume: Number(data.v),
            quoteVolume: Number(data.q),
          },
        }));
      },
    );
  }, [crypto]);

  useEffect(() => {
    if (!yahoo) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await fetch(`/api/yahoo/quotes?symbols=${encodeURIComponent(yahoo)}`);
        const quotes = (await res.json()) as { symbol: string; last: number; prevClose: number; changePct: number; high?: number; low?: number }[];
        if (cancelled) return;
        setPrices((p) => {
          const next = { ...p };
          for (const q of quotes)
            next[q.symbol] = { last: q.last, change: q.last - q.prevClose, changePct: q.changePct, high: q.high, low: q.low };
          return next;
        });
      } catch {
        // retry next tick
      }
    };
    poll();
    const t = window.setInterval(poll, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [yahoo]);

  return prices;
}

let allBinance: Promise<string[]> | null = null;
/** Every Binance spot symbol quoted in USDT / USDC / FDUSD (fetched once). */
export function allBinanceSymbols(): Promise<string[]> {
  if (!allBinance) {
    allBinance = fetch("https://data-api.binance.vision/api/v3/ticker/price")
      .then((r) => r.json())
      .then((rows: { symbol: string }[]) => rows.map((r) => r.symbol).filter((s) => /(USDT|USDC|FDUSD)$/.test(s)))
      .catch(() => {
        allBinance = null;
        return [];
      });
  }
  return allBinance;
}
