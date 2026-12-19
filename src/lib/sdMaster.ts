// One Supply & Demand plan per market, the same on every chart timeframe and in Signals:
// look for zones on 4H, 1H, 30M and 15M (plus projected Daily / 4H zones) and keep the clearest plan.
import { formatPrice, type Candle, type Interval } from "./binance";
import { biasModel, followSd, keyLevels, projectZones, sdPlan, sdSetups, structure, SD_DEFAULTS, type Bias, type SdParams } from "./sd";
import { biasCandlesFor, candlesFor, type SigMarket } from "./signals/scan";

export const ENTRY_TFS: Interval[] = ["4h", "1h", "30m", "15m"];
const SEC: Partial<Record<Interval, number>> = { "15m": 900, "30m": 1800, "1h": 3600, "4h": 14400 };
const TF_BONUS: Partial<Record<Interval, number>> = { "4h": 8, "1h": 5, "30m": 2, "15m": 0 };
export const TF_NAME: Partial<Record<Interval, string>> = { "4h": "4H", "1h": "1H", "30m": "30M", "15m": "15M" };

export type MasterPlan = {
  at: number; // when it was worked out (ms)
  kind: "running" | "plan" | "none";
  tf?: Interval; // the timeframe whose zone gives the plan
  side?: "long" | "short";
  entry?: number;
  stop?: number;
  target?: number;
  be?: number;
  rr?: number;
  targetLabel?: string;
  zoneText?: string;
  armed?: boolean; // running trade whose stop is already at break-even
  barTime?: number; // entry bar of a running trade
  score?: number;
  withBias?: boolean;
  notes: string[];
  bias: Bias | null;
  /** when there is nothing to do: why */
  why?: string;
};

const cache = new Map<string, { at: number; p: Promise<MasterPlan> }>();
const TTL = 4 * 60_000;

/** Cached for a few minutes so the chart and Signals share one result. */
export function masterPlan(market: SigMarket, symbol: string, p: SdParams = SD_DEFAULTS): Promise<MasterPlan> {
  const key = `${market}|${symbol}|${JSON.stringify(p)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.p;
  const pr = computeMaster(market, symbol, p).catch((e) => {
    cache.delete(key);
    throw e;
  });
  cache.set(key, { at: Date.now(), p: pr });
  return pr;
}

async function computeMaster(market: SigMarket, symbol: string, p: SdParams): Promise<MasterPlan> {
  const [htf, ...lists] = await Promise.all([biasCandlesFor(market, symbol, "15m"), ...ENTRY_TFS.map((tf) => candlesFor(market, symbol, tf).catch(() => [] as Candle[]))]);
  const bm = Object.keys(htf).length ? biasModel(htf) : undefined;
  const bias = bm ? bm.now : null;
  const running: MasterPlan[] = [];
  const plans: MasterPlan[] = [];
  const reasons: Record<string, number> = {};
  ENTRY_TFS.forEach((tf, k) => {
    const c = lists[k];
    if (c.length < 60) return;
    const closed = c.slice(0, -1);
    const st = structure(closed, p.swingLen);
    const levels = keyLevels(closed, { "1M": htf["1M"], "1w": htf["1w"], "1d": htf["1d"] });
    const htfZones = projectZones(closed, htf, SEC[tf] ?? 3600);
    const last = closed.length - 1;
    const dir = !p.useBias ? "any" : bias && bias.parts.length ? bias.dir : st.trend[last] === "up" ? "bullish" : st.trend[last] === "down" ? "bearish" : "neutral";
    // a trade already running on this timeframe
    for (const s of sdSetups(closed, p, { from: last - 60, to: closed.length, bias: bm, levels, st, htfZones })) {
      const o = followSd(s, closed.slice(s.index + 1));
      if (o.status !== "open" && o.status !== "be-armed") continue;
      running.push({
        at: Date.now(),
        kind: "running",
        tf,
        side: s.side,
        entry: s.entry,
        stop: o.status === "be-armed" ? s.entry : s.stop,
        target: s.target,
        be: s.be,
        rr: s.rr,
        targetLabel: s.targetLabel,
        zoneText: zoneText(s.zone, tf),
        armed: o.status === "be-armed",
        barTime: s.barTime,
        score: s.score + (TF_BONUS[tf] ?? 0),
        notes: s.confluence,
        bias,
      });
    }
    const plan = sdPlan(closed, p, dir, st, levels, reasons, htfZones);
    if (plan)
      plans.push({
        at: Date.now(),
        kind: "plan",
        tf,
        side: plan.side,
        entry: plan.entry,
        stop: plan.stop,
        target: plan.target,
        be: plan.be,
        rr: plan.rr,
        targetLabel: plan.targetLabel,
        zoneText: zoneText(plan.zone, tf),
        score: plan.score + (TF_BONUS[tf] ?? 0),
        withBias: plan.withBias,
        notes: plan.notes,
        bias,
      });
  });
  const best = (list: MasterPlan[]) => list.sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
  const pick = best(running) ?? best(plans);
  if (pick) return pick;
  const dirText = bias?.dir === "neutral" ? "timeframes disagree" : bias ? `${bias.dir} bias` : "no bias";
  const why =
    bias?.dir === "neutral"
      ? "Bias mixed: wait for the timeframes to agree"
      : reasons.far
        ? `${dirText}: the nearest valid zone is far from price, wait`
        : reasons.discount
          ? `${dirText}: no zone in the ${bias?.dir === "bearish" ? "premium" : "discount"} half, wait`
          : reasons.rr
            ? `${dirText}: an opposite zone is right ahead, no room to the target`
            : reasons.wide
              ? `${dirText}: the zones are too tall, the stop would be too wide`
              : `${dirText}: no fresh zone on 4H, 1H, 30M or 15M`;
  return { at: Date.now(), kind: "none", notes: [], bias, why };
}

function zoneText(z: { tf?: string; kind: string; bottom: number; top: number }, tf: Interval) {
  return `${z.tf ?? TF_NAME[tf]} ${z.kind} ${formatPrice(z.bottom)}–${formatPrice(z.top)}`;
}
