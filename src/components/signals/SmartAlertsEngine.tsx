"use client";

import { useEffect } from "react";
import { loadWatchlists } from "@/lib/markets";
import type { CalEvent } from "@/lib/news/events";
import { UPDATED_EVENT, deliver, eventMessage, loadSettings, signalMessage } from "@/lib/signals/alerts";
import { TF_SECONDS, type SigTf } from "@/lib/signals/engine";
import { runSignals } from "@/lib/signals/runner";
import { loadHistory, refreshOutcomes, saveHistory } from "@/lib/signals/scan";

const LEADER = "tradedesk.smartalerts.leader";
const FIRED = "tradedesk.smartalerts.fired.v1";
const SCANNED = "tradedesk.smartalerts.scanned.v1";
const TICK_MS = 30_000;

const readJson = <T,>(k: string, d: T): T => {
  try {
    return JSON.parse(localStorage.getItem(k) ?? "null") ?? d;
  } catch {
    return d;
  }
};

/**
 * Runs in every TradeDesk tab, but only one tab (the leader) does the work, so alerts are not sent twice.
 * Scans after each candle close of the chosen timeframes, reminds before news events, and follows open signals.
 * Alerts only run while TradeDesk is open somewhere; a server-side worker comes with accounts and hosting.
 */
export default function SmartAlertsEngine() {
  useEffect(() => {
    const me = Math.random().toString(36).slice(2);
    let busy = false;
    let calendar: { at: number; events: CalEvent[] } = { at: 0, events: [] };
    let outcomesAt = 0;

    const isLeader = () => {
      const now = Date.now();
      const cur = readJson<{ id: string; at: number } | null>(LEADER, null);
      if (!cur || cur.id === me || now - cur.at > 75_000) {
        localStorage.setItem(LEADER, JSON.stringify({ id: me, at: now }));
        return true;
      }
      return false;
    };

    const checkEvents = async () => {
      const s = loadSettings();
      if (!s.events.enabled) return;
      if (Date.now() - calendar.at > 10 * 60_000) {
        const r = await fetch("/api/news?part=calendar").then((x) => x.json() as Promise<{ events?: CalEvent[] }>);
        calendar = { at: Date.now(), events: r.events ?? [] };
      }
      const fired = new Set(readJson<string[]>(FIRED, []));
      const now = Date.now();
      const impacts = s.events.impact === "High" ? ["High"] : ["High", "Medium"];
      for (const e of calendar.events) {
        const mins = (e.time - now) / 60_000;
        if (mins <= 0 || mins > s.events.minutesBefore || !impacts.includes(e.impact)) continue;
        if (s.events.currencies.length && !s.events.currencies.includes(e.currency)) continue;
        const key = `ev|${e.id}`;
        if (fired.has(key)) continue;
        fired.add(key);
        localStorage.setItem(FIRED, JSON.stringify([...fired].slice(-300)));
        await deliver("event", eventMessage(e, Math.max(1, Math.round(mins))), s, "/news");
      }
    };

    const autoScan = async () => {
      const s = loadSettings();
      if (!s.autoScan || !s.tfs.length) return;
      const scanned = readJson<Record<string, number>>(SCANNED, {});
      const now = Date.now();
      for (const tf of s.tfs as SigTf[]) {
        const sec = TF_SECONDS[tf];
        // wait 90 s after the close so the exchange data has the finished bar
        const bar = Math.floor((now / 1000 - 90) / sec);
        if (scanned[tf] === bar) continue;
        scanned[tf] = bar;
        localStorage.setItem(SCANNED, JSON.stringify(scanned));
        const r = await runSignals({ tf, markets: s.markets, cryptoTop: s.cryptoTop });
        window.dispatchEvent(new Event(UPDATED_EVENT));
        if (!s.signals.enabled) continue;
        const watch = new Set(loadWatchlists().flatMap((w) => w.symbols));
        // only setups from the bar that just closed, so starting the app does not replay old ones
        const fresh = r.added
          .filter((x) => x.barTime >= (bar - 1) * sec && x.score >= s.signals.minScore && s.signals.strategies.includes(x.strategy) && (!s.signals.watchlistOnly || watch.has(x.symbol)))
          .sort((a, b) => b.score - a.score);
        for (const x of fresh.slice(0, 5)) await deliver("signal", signalMessage(x), s);
        if (fresh.length > 5) {
          const more = fresh.slice(5).map((x) => `${x.label} ${x.side}`).join(", ");
          await deliver("signal", { title: `${fresh.length - 5} more ${tf} signals`, body: more, html: `➕ <b>${fresh.length - 5} more ${tf} signals</b>\n${more}` }, s);
        }
      }
    };

    const followOutcomes = async () => {
      if (Date.now() - outcomesAt < 30 * 60_000) return;
      outcomesAt = Date.now();
      const h = loadHistory();
      if (!h.some((x) => !x.outcome || ["open", "tp1"].includes(x.outcome.status))) return;
      const next = await refreshOutcomes(h);
      // keep anything added meanwhile
      const byId = new Map(next.map((x) => [x.id, x]));
      saveHistory(loadHistory().map((x) => byId.get(x.id) ?? x));
      window.dispatchEvent(new Event(UPDATED_EVENT));
    };

    const tick = async () => {
      if (busy || !isLeader()) return;
      busy = true;
      try {
        await checkEvents().catch(() => {});
        await autoScan().catch(() => {});
        await followOutcomes().catch(() => {});
      } finally {
        busy = false;
      }
    };

    const first = window.setTimeout(tick, 5_000);
    const timer = window.setInterval(tick, TICK_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
      const cur = readJson<{ id: string } | null>(LEADER, null);
      if (cur?.id === me) localStorage.removeItem(LEADER);
    };
  }, []);
  return null;
}
