// Open a signal on the Markets chart with a long/short position drawing (entry, stop, target).
import type { Drawing } from "@/lib/drawings";
import { requestOpenChart } from "@/lib/markets";
import { TF_SECONDS } from "./engine";
import type { TradeSignal } from "./scan";

export function openSignalOnChart(s: TradeSignal) {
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
  // the matching indicator too, so earlier setups and their results are visible
  requestOpenChart({ symbol: s.symbol, interval: s.tf, indicator: s.strategy === "sd" ? "sd" : "signals", drawing: d });
}
