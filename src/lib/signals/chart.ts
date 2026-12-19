// Open a signal on the Markets chart with a long/short position drawing (entry, stop, target).
import { loadDrawings, saveDrawings, type Drawing } from "@/lib/drawings";
import { newInstance, type IndicatorInstance } from "@/lib/indicators";
import { TF_SECONDS } from "./engine";
import type { TradeSignal } from "./scan";

const MARKETS_KEY = "tradedesk.markets.v3";

export function openSignalOnChart(s: TradeSignal) {
  const all = loadDrawings();
  const id = `sig-${s.id.replace(/[^A-Za-z0-9]/g, "").slice(-24)}`;
  const end = s.barTime + 12 * TF_SECONDS[s.tf];
  const d: Drawing = {
    id,
    type: s.side,
    points: [
      { time: s.barTime, price: s.entry },
      { time: end, price: s.stop },
      { time: end, price: s.tp2 },
    ],
    color: s.side === "long" ? "#22c55e" : "#ef4444",
    width: 1,
    lineStyle: "solid",
  };
  all[s.symbol] = [...(all[s.symbol] ?? []).filter((x) => x.id !== id), d];
  saveDrawings(all);
  try {
    const st = JSON.parse(localStorage.getItem(MARKETS_KEY) ?? "null");
    if (st?.charts?.length) {
      const i = Math.min(st.active ?? 0, st.charts.length - 1);
      const inds = st.charts[i].indicators as IndicatorInstance[] | undefined;
      // show the matching indicator too, so earlier setups and their results are visible
      const want = s.strategy === "sd" ? "sd" : "signals";
      const withSignals = Array.isArray(inds) && !inds.some((x) => x.type === want) ? [...inds, newInstance(want)] : inds;
      st.charts[i] = { ...st.charts[i], symbol: s.symbol, interval: s.tf, ...(withSignals ? { indicators: withSignals } : {}) };
      localStorage.setItem(MARKETS_KEY, JSON.stringify(st));
    } else localStorage.setItem(MARKETS_KEY, JSON.stringify({ layout: "1", active: 0, charts: [{ symbol: s.symbol, interval: s.tf }] }));
  } catch {
    // the chart opens with its saved symbol
  }
}
