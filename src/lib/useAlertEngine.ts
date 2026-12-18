"use client";

import { useEffect, useRef } from "react";
import { openStream } from "./binance";
import { INSTRUMENTS } from "./markets";
import { alertLevel, crossed, type PriceAlert } from "./alerts";

const COOLDOWN_MS = 60_000;
const POLL_MS = 10_000;

/** Watches prices for every symbol that has an active alert and fires alerts when price crosses their level. */
export function useAlertEngine(
  alerts: PriceAlert[],
  setAlerts: (fn: (a: PriceAlert[]) => PriceAlert[]) => void,
  onFire: (a: PriceAlert, price: number) => void,
) {
  const alertsRef = useRef(alerts);
  const fireRef = useRef(onFire);
  const last = useRef<Record<string, number>>({});
  useEffect(() => {
    alertsRef.current = alerts;
    fireRef.current = onFire;
  });

  const symbols = [...new Set(alerts.filter((a) => a.status === "active").map((a) => a.symbol))].sort();
  const key = symbols.join(",");

  useEffect(() => {
    if (!key) return;
    const syms = key.split(",");

    const onPrice = (symbol: string, cur: number) => {
      const prev = last.current[symbol];
      last.current[symbol] = cur;
      if (prev === undefined || !Number.isFinite(cur)) return;
      const now = Date.now();
      const fired: PriceAlert[] = [];
      for (const a of alertsRef.current) {
        if (a.symbol !== symbol || a.status !== "active") continue;
        if (a.repeat && a.triggeredAt && now - a.triggeredAt < COOLDOWN_MS) continue;
        const level = alertLevel(a);
        if (level !== null && crossed(a.condition, level, prev, cur)) fired.push(a);
      }
      if (!fired.length) return;
      const ids = new Set(fired.map((a) => a.id));
      setAlerts((all) =>
        all.map((a) => (ids.has(a.id) ? { ...a, status: a.repeat ? "active" : "triggered", triggeredAt: now, lastPrice: cur } : a)),
      );
      fired.forEach((a) => fireRef.current(a, cur));
    };

    const crypto = syms.filter((s) => INSTRUMENTS.find((i) => i.id === s)?.source === "binance");
    const yahoo = syms.filter((s) => INSTRUMENTS.find((i) => i.id === s)?.source === "yahoo");
    const cleanups: (() => void)[] = [];

    if (crypto.length) {
      cleanups.push(
        openStream(crypto.map((s) => `${s.toLowerCase()}@aggTrade`), ({ data }) => {
          onPrice(String(data.s), Number(data.p));
        }),
      );
    }
    if (yahoo.length) {
      let stop = false;
      const poll = async () => {
        try {
          const res = await fetch(`/api/yahoo/quotes?symbols=${encodeURIComponent(yahoo.join(","))}`);
          const quotes = (await res.json()) as { symbol: string; last: number }[];
          if (!stop) quotes.forEach((q) => onPrice(q.symbol, q.last));
        } catch {
          // retry next tick
        }
      };
      poll();
      const t = window.setInterval(poll, POLL_MS);
      cleanups.push(() => {
        stop = true;
        window.clearInterval(t);
      });
    }
    return () => cleanups.forEach((c) => c());
  }, [key, setAlerts]);
}

/** Short two-tone beep (no audio file needed). */
export function playAlertSound() {
  try {
    const ctx = new AudioContext();
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + i * 0.18 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.18 + 0.16);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.18);
      o.stop(ctx.currentTime + i * 0.18 + 0.17);
    });
    setTimeout(() => ctx.close(), 800);
  } catch {
    // audio not available
  }
}
