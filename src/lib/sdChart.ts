// Turns the Supply & Demand analysis into what the chart draws (zones, structure, Fibonacci, key levels,
// trendline, entries) and loads the higher-timeframe candles it needs for the bias and key levels.
import type { Candle, Interval } from "./binance";
import type { SignalLevels, SignalMark, SdDrawing } from "./chartPrimitives";
import { formatPrice } from "./binance";
import { autoTrendline, biasModel, fibPrice, followSd, keyLevels, projectZones, sdPlan, sdSetups, structure, type Bias, type BiasInput, type SdParams } from "./sd";
import { biasCandlesFor } from "./signals/scan";
import { TF_NAME, type MasterPlan } from "./sdMaster";

/** Monthly, weekly, daily and 4H candles (only those at or above the chart's timeframe). */
export const loadBiasCandles = (source: "binance" | "yahoo", symbol: string, chartTf: Interval): Promise<BiasInput> => biasCandlesFor(source === "binance" ? "crypto" : "forex", symbol, chartTf);

export const sdParamsFrom = (p: Record<string, number>): SdParams => ({
  swingLen: Math.max(2, Math.round(p.swing ?? 5)),
  minRR: p.minRR ?? 2,
  beAtR: p.beR ?? 1,
  freshOnly: (p.fresh ?? 1) === 1,
  needDiscount: (p.discount ?? 1) === 1,
  useBias: (p.bias ?? 1) !== 2,
  limitEntry: (p.entry ?? 0) === 1,
});

export type SdOverlay = {
  drawing: SdDrawing;
  marks: SignalMark[];
  levels: SignalLevels | null;
  trades: number;
  wins: number;
  totalR: number;
  bias: Bias | null;
};

const arrow = (t: string) => (t === "up" ? 1 : t === "down" ? -1 : 0);
export const biasOutputs = (b: Bias | null): Record<string, number[]> => {
  const o: Record<string, number[]> = {};
  if (!b) return o;
  for (const part of b.parts) o[`__b${part.tf}`] = [arrow(part.trend)];
  o.__bias = [b.dir === "bullish" ? 1 : b.dir === "bearish" ? -1 : 0];
  return o;
};

/** Everything the S&D indicator draws, from the chart candles (last one still forming) and higher-timeframe candles. */
/** `master`: the one plan for this market across 4H/1H/30M/15M (undefined while it loads: this chart's own plan is shown). */
export function sdOverlay(d: Candle[], p: Record<string, number>, htf: BiasInput, master?: MasterPlan | null): SdOverlay {
  const empty: SdOverlay = {
    drawing: {
      zones: [],
      labels: [],
      breaks: [],
      fib: null,
      keys: [],
      trend: null,
    },
    marks: [],
    levels: null,
    trades: 0,
    wins: 0,
    totalR: 0,
    bias: null,
  };
  if (d.length < 40) return empty;
  const sp = sdParamsFrom(p);
  const last = d.length - 1;
  const closed = d.slice(0, last);
  const st = structure(closed, sp.swingLen);
  // 4H / Daily supply and demand projected on this chart (big zones like the base of a range)
  const chartSec = closed.length > 1 ? closed[closed.length - 1].time - closed[closed.length - 2].time : 3600;
  const htfZones = projectZones(closed, htf, chartSec);
  const useHtf = (p.bias ?? 1) === 1 && Object.keys(htf).length > 0;
  const bm = useHtf ? biasModel(htf) : null;
  const levels = keyLevels(closed, {
    "1M": htf["1M"],
    "1w": htf["1w"],
    "1d": htf["1d"],
  });
  const out: SdOverlay = {
    ...empty,
    drawing: { ...empty.drawing },
    bias: bm ? bm.now : null,
  };
  const end = closed[closed.length - 1];

  // Clean view: only what matters for the next trade (nearest zone each side, last break, 50% + OTE,
  // previous day / week high and low). Detailed view: everything.
  const clean = (p.view ?? 0) === 0;
  const price = end.close;
  // zones still valid: detailed = newest few per side, clean = the nearest one under / over price
  const maxZones = Math.round(p.zones ?? 3);
  const live = [...st.zones, ...htfZones].filter((z) => z.brokenIndex === undefined).reverse();
  for (const kind of ["demand", "supply"] as const) {
    const side = live.filter((x) => x.kind === kind);
    // clean: the nearest zone of this chart and the nearest 4H / Daily zone on each side
    const nearest = (list: typeof side) =>
      list
        .filter((z) => (kind === "demand" ? z.bottom < price : z.top > price))
        .sort((a, b) => (kind === "demand" ? b.top - a.top : a.bottom - b.bottom))
        .slice(0, 1);
    const pick = clean ? [...nearest(side.filter((z) => !z.tf)), ...nearest(side.filter((z) => z.tf))] : [...side.filter((z) => !z.tf).slice(0, maxZones), ...side.filter((z) => z.tf).slice(0, maxZones)];
    for (const z of pick) {
      out.drawing.zones.push({
        kind,
        top: z.top,
        bottom: z.bottom,
        from: z.time,
        tested: z.firstTouchIndex !== undefined,
        label: `${z.tf ? `${z.tf} ` : ""}${kind === "demand" ? "Demand" : "Supply"}${!clean && z.origin === "CHoCH" ? " (CHoCH)" : ""}`,
      });
    }
  }
  // Swing (big picture) structure: the same rules on much longer swings
  if (p.major ?? 1) {
    const big = structure(closed, Math.max(sp.swingLen + 1, Math.round(p.majorLen ?? 20)));
    for (const s of big.swings.slice(clean ? -8 : -16))
      if (s.label) out.drawing.labels.push({ time: s.time, price: s.price, text: s.label, above: s.kind === "high", major: true });
    for (const e of big.events.slice(clean ? -2 : -6))
      out.drawing.breaks.push({ from: e.fromTime, to: e.time, price: e.level, text: e.kind, up: e.dir === "up", major: true });
  }
  // internal structure: detailed view only
  if (!clean && (p.structure ?? 1)) {
    for (const s of st.swings.slice(-30))
      if (s.label)
        out.drawing.labels.push({
          time: s.time,
          price: s.price,
          text: s.label,
          above: s.kind === "high",
        });
    for (const e of st.events.slice(-10))
      out.drawing.breaks.push({
        from: e.fromTime,
        to: e.time,
        price: e.level,
        text: e.kind,
        up: e.dir === "up",
      });
  }
  const leg = st.leg[closed.length - 1];
  if ((p.fib ?? 1) && leg) {
    out.drawing.fib = {
      from: leg.fromTime,
      up: leg.dir === "up",
      minimal: clean,
      lines: (clean ? [0.5, 0.618, 0.786] : [0, 0.5, 0.618, 0.705, 0.786, 1]).map((r) => ({
        r,
        price: fibPrice(leg, r),
      })),
    };
  }
  if (p.keys ?? 1) {
    if (clean) {
      // clean: only the nearest previous day / week high above price and low below it, as short marks
      const hl = levels.filter((l) => (l.label.startsWith("PD") || l.label.startsWith("PW")) && l.kind !== "close");
      const above = hl.filter((l) => l.price > price).sort((a, b) => a.price - b.price)[0];
      const below = hl.filter((l) => l.price <= price).sort((a, b) => b.price - a.price)[0];
      out.drawing.keys = [above, below].filter((l) => l !== undefined).map((l) => ({ text: l.label, price: l.price, kind: l.kind, short: true }));
    } else out.drawing.keys = levels.map((l) => ({ text: l.label, price: l.price, kind: l.kind }));
  }
  if (!clean && (p.trendline ?? 1)) {
    const tl = autoTrendline(closed, st);
    if (tl) out.drawing.trend = { ...tl, end: end.time };
  }

  if (p.signals ?? 1) {
    const setups = sdSetups(closed, sp, {
      htfZones,
      bias: bm ?? undefined,
      levels,
      st,
      to: closed.length,
    });
    for (const s of setups) {
      const o = followSd(s, closed.slice(s.index + 1));
      const done = o.status !== "open" && o.status !== "be-armed";
      if (done) {
        out.trades++;
        if (o.r > 0) out.wins++;
        out.totalR += o.r;
      }
      out.marks.push({
        time: s.barTime,
        side: s.side,
        label: "SD",
        high: closed[s.index].high,
        low: closed[s.index].low,
        r: done && (p.results ?? 1) ? o.r : undefined,
      });
      if (!done) {
        const armed = o.status === "be-armed";
        out.levels = planLevels(s.side, s.entry, armed ? s.entry : s.stop, s.be, s.target, s.rr, s.targetLabel, s.barTime, armed ? "running, stop at BE" : "running", sp.beAtR, false);
      }
    }
  }
  // the same plan on every timeframe: the clearest one across 4H / 1H / 30M / 15M
  if ((p.plan ?? 1) && master) {
    out.levels = masterLevels(master, end.time, sp.beAtR);
  } else if (!(p.plan ?? 1)) {
    // plan card off: keep only the lines of a trade running on this chart
    if (out.levels) out.levels = { ...out.levels, panel: undefined };
  }
  // no trade running: the plan for the next one (limit order at the nearest valid zone)
  else if (!out.levels) {
    const dir = !sp.useBias ? "any" : bm && bm.now.parts.length ? bm.now.dir : st.trend[closed.length - 1] === "up" ? "bullish" : st.trend[closed.length - 1] === "down" ? "bearish" : "neutral";
    const why: Record<string, number> = {};
    const plan = sdPlan(closed, sp, dir, st, levels, why, htfZones);
    if (plan) out.levels = planLevels(plan.side, plan.entry, plan.stop, plan.be, plan.target, plan.rr, plan.targetLabel, end.time, "plan · limit order", sp.beAtR, true);
    else {
      // always show the card: say why there is no trade
      const side = dir === "bullish" ? "demand" : "supply";
      const rows: { k: string; v: string }[] = [];
      if (dir === "neutral") {
        const arrows = (bm?.now.parts ?? []).map((x) => `${x.tf === "1M" ? "M" : x.tf === "1w" ? "W" : x.tf === "1d" ? "D" : "4H"}${x.trend === "up" ? "▲" : x.trend === "down" ? "▼" : "–"}`).join(" ");
        rows.push({ k: "Bias", v: arrows ? `mixed ${arrows}` : "no clear trend" }, { k: "Plan", v: "wait for the timeframes to agree" });
      } else {
        rows.push({ k: "Bias", v: dir === "bullish" ? "bullish, buys only" : "bearish, sells only" });
        if (why.rr) rows.push({ k: "Zone", v: `fresh ${side === "demand" ? "supply" : "demand"} zone right ahead` }, { k: "Plan", v: "no room to the target, wait" });
        else if (why.discount) rows.push({ k: "Zone", v: `${side} not in ${dir === "bullish" ? "discount" : "premium"}` }, { k: "Plan", v: "wait for a deeper pullback zone" });
        else if (why.far && !why.discount) rows.push({ k: "Zone", v: `nearest ${side} zone is far from price` }, { k: "Plan", v: "wait for price to come closer" });
        else if (why.wide) rows.push({ k: "Zone", v: `${side} zone too tall for a tight stop` }, { k: "Plan", v: "wait, or check a higher timeframe" });
        else if (why.inside) rows.push({ k: "Zone", v: "price is inside the zone" }, { k: "Plan", v: "wait for a rejection candle" });
        else rows.push({ k: "Zone", v: `no fresh ${side} zone` }, { k: "Plan", v: "wait for a new break of structure" });
      }
      const price = end.close;
      out.levels = {
        time: end.time,
        side: dir === "bearish" ? "short" : "long",
        entry: price,
        stop: price,
        tp1: price,
        tp2: price,
        label: "",
        panelOnly: true,
        panel: { title: "NO TRADE · waiting", color: "#a1a1aa", rows },
      };
    }
  }
  return out;
}

const pct = (a: number, b: number) => `${b >= a ? "+" : ""}${(((b - a) / a) * 100).toFixed(2)}%`;

/** Entry / SL / TP / BE lines with prices, and the trading plan card. */
function planLevels(side: "long" | "short", entry: number, stop: number, be: number, target: number, rr: number, targetLabel: string, time: number, state: string, beR: number, pending: boolean): SignalLevels {
  const buy = side === "long";
  const f = formatPrice;
  return {
    time,
    side,
    entry,
    stop,
    tp1: be,
    tp2: target,
    label: buy ? "Buy" : "Sell",
    pending,
    // short captions on the lines; the prices are in the plan card
    entryName: pending ? (buy ? "Buy limit" : "Sell limit") : "Entry",
    names: { stop: "SL", tp1: "BE", tp2: `TP 1:${rr.toFixed(1)}` },
    panel: {
      title: `${buy ? "BUY" : "SELL"} · ${state}`,
      color: buy ? "#34d399" : "#f87171",
      rows: [
        { k: pending ? (buy ? "Buy limit" : "Sell limit") : "Entry", v: f(entry) },
        { k: "Stop loss", v: f(stop), note: stop === entry ? "moved to BE" : pct(entry, stop), color: "#f87171" },
        { k: "Take profit", v: f(target), note: `${pct(entry, target)} · 1:${rr.toFixed(1)}`, color: "#34d399" },
        { k: "Stop to BE", v: f(be), note: `at ${beR}R` },
        { k: "Target", v: targetLabel },
      ],
    },
  };
}

/** Lines and card for the market's one plan (or why there is none). */
function masterLevels(m: MasterPlan, time: number, beR: number): SignalLevels {
  if (m.kind === "none" || m.side === undefined || m.entry === undefined || m.stop === undefined || m.target === undefined || m.be === undefined) {
    return {
      time,
      side: "long",
      entry: 0,
      stop: 0,
      tp1: 0,
      tp2: 0,
      label: "",
      panelOnly: true,
      panel: { title: "NO TRADE · waiting", color: "#a1a1aa", rows: [{ k: "Why", v: m.why ?? "no valid setup" }] },
    };
  }
  const tf = m.tf ? TF_NAME[m.tf] : "";
  const state = m.kind === "running" ? (m.armed ? `running on ${tf}, stop at BE` : `running on ${tf}`) : `plan from ${tf} · limit`;
  const L = planLevels(m.side, m.entry, m.stop, m.be, m.target, m.rr ?? 0, m.targetLabel ?? "", time, state, beR, m.kind === "plan");
  L.panel?.rows.push({ k: "Zone", v: m.zoneText ?? "" });
  if (m.kind === "plan" && m.withBias === false) L.panel?.rows.push({ k: "Note", v: "against the bias", color: "#fbbf24" });
  return L;
}
