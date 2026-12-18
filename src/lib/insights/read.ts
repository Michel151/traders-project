// Rules-based "market read": turns the raw insight data into short, plain-language signals.
// These are rules of thumb, not predictions. Pure functions, so they can be unit tested.
import type { Derivatives, EtfFlows, FearGreed, MarketOverview, OnChain, Pt } from "./types";

export type Tone = "bullish" | "bearish" | "neutral" | "caution";
export type Signal = { id: string; area: string; title: string; tone: Tone; text: string };

const last = (s: Pt[]) => s[s.length - 1];
/** Value about n days before the last point (series may be daily or 8-hourly). */
export function valueDaysAgo(s: Pt[], days: number): number | undefined {
  const end = last(s);
  if (!end) return undefined;
  const target = end.time - days * 86_400;
  let best: Pt | undefined;
  for (const p of s) if (p.time <= target) best = p;
  return best?.value;
}
export const pctChange = (now: number | undefined, then: number | undefined) => (now !== undefined && then ? ((now - then) / Math.abs(then)) * 100 : undefined);

export const usdShort = (n: number) => {
  const a = Math.abs(n);
  const s = a >= 1e12 ? `${(a / 1e12).toFixed(2)}T` : a >= 1e9 ? `${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(1)}K` : a.toFixed(0);
  return `${n < 0 ? "-" : ""}$${s}`;
};

export function fngZone(v: number): { label: string; color: string } {
  if (v <= 24) return { label: "Extreme fear", color: "#ef4444" };
  if (v <= 44) return { label: "Fear", color: "#f97316" };
  if (v <= 55) return { label: "Neutral", color: "#eab308" };
  if (v <= 74) return { label: "Greed", color: "#84cc16" };
  return { label: "Extreme greed", color: "#10b981" };
}

export function fngSignal(f: FearGreed): Signal | undefined {
  if (!Number.isFinite(f.value)) return undefined;
  const week = valueDaysAgo(f.history, 7);
  const trend = week !== undefined ? ` It was ${week} a week ago.` : "";
  if (f.value <= 24)
    return { id: "fng", area: "Sentiment", title: `Extreme fear (${f.value})`, tone: "bullish", text: `The crowd is scared.${trend} Extreme fear has often been a better time to buy slowly than to sell, but it can stay low for weeks in a downtrend.` };
  if (f.value >= 75)
    return { id: "fng", area: "Sentiment", title: `Extreme greed (${f.value})`, tone: "caution", text: `The crowd is euphoric.${trend} Extreme greed often comes near short-term tops, so tighten risk and avoid chasing.` };
  return { id: "fng", area: "Sentiment", title: `${fngZone(f.value).label} (${f.value})`, tone: "neutral", text: `Sentiment is not at an extreme.${trend}` };
}

/** Consecutive days with flows of the same sign, counted back from the latest day. */
export function etfStreak(days: { net: number }[]): number {
  let n = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    const d = days[i].net;
    if (d === 0) {
      if (n === 0) continue;
      break;
    }
    if (n === 0) n = d > 0 ? 1 : -1;
    else if ((d > 0) === n > 0) n += n > 0 ? 1 : -1;
    else break;
  }
  return n;
}

export function etfSignal(e: EtfFlows): Signal | undefined {
  const days = e.days.filter((d) => d.net !== 0 || Object.keys(d.perFund).length > 0);
  if (days.length < 5) return undefined;
  const five = days.slice(-5).reduce((a, d) => a + d.net, 0);
  const streak = etfStreak(days);
  const name = e.asset === "BTC" ? "Bitcoin" : "Ether";
  const streakText = Math.abs(streak) >= 2 ? ` ${Math.abs(streak)} ${streak > 0 ? "inflow" : "outflow"} days in a row.` : "";
  const tone: Signal["tone"] = five > 0 ? "bullish" : five < 0 ? "bearish" : "neutral";
  return {
    id: `etf-${e.asset}`,
    area: "ETF flows",
    title: `${name} ETFs: ${usdShort(five)} over 5 days`,
    tone,
    text: `${five >= 0 ? "Money is coming into" : "Money is leaving"} the US spot ${name} ETFs.${streakText} Steady inflows mean real spot buying; steady outflows remove a big buyer.`,
  };
}

export function fundingSignal(d: Derivatives): Signal | undefined {
  const recent = d.funding.slice(-9); // ~3 days of 8h periods
  if (recent.length === 0) return undefined;
  const avg = recent.reduce((a, p) => a + p.value, 0) / recent.length;
  const yearly = avg * 3 * 365 * 100;
  const coin = d.symbol.replace(/USDT$/, "");
  if (avg >= 0.0003)
    return { id: `fund-${coin}`, area: "Futures", title: `${coin} funding is hot (${yearly.toFixed(0)}%/yr)`, tone: "caution", text: `Longs are paying a lot to stay long. Crowded longs make sharp drops (long squeezes) more likely.` };
  if (avg < 0)
    return { id: `fund-${coin}`, area: "Futures", title: `${coin} funding is negative (${yearly.toFixed(0)}%/yr)`, tone: "bullish", text: `Shorts are paying longs. When the crowd leans short, rallies can turn into short squeezes.` };
  return { id: `fund-${coin}`, area: "Futures", title: `${coin} funding is normal (${yearly.toFixed(0)}%/yr)`, tone: "neutral", text: `Leverage is balanced; no crowding on either side.` };
}

/** Open interest vs price over 7 days: who is driving the move. */
export function oiSignal(d: Derivatives): Signal | undefined {
  const oi = pctChange(last(d.openInterest)?.value, valueDaysAgo(d.openInterest, 7));
  const px = pctChange(last(d.price)?.value, valueDaysAgo(d.price, 7));
  if (oi === undefined || px === undefined) return undefined;
  const coin = d.symbol.replace(/USDT$/, "");
  const f = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(1)}%`;
  const head = `${coin} 7d: price ${f(px)}, open interest ${f(oi)}`;
  const flat = Math.abs(oi) < 3;
  if (flat) return { id: `oi-${coin}`, area: "Futures", title: head, tone: "neutral", text: `Open interest is flat, so leverage is not driving the move.` };
  if (oi > 0 && px >= 0) return { id: `oi-${coin}`, area: "Futures", title: head, tone: "bullish", text: `New positions are opening as price rises: fresh longs back the trend. Watch for overheating if funding also climbs.` };
  if (oi > 0 && px < 0) return { id: `oi-${coin}`, area: "Futures", title: head, tone: "bearish", text: `New positions are opening as price falls: shorts are pressing. If price bounces, they may be forced to cover.` };
  if (oi < 0 && px >= 0) return { id: `oi-${coin}`, area: "Futures", title: head, tone: "caution", text: `Price is up while positions close: likely short covering. These rallies can fade without new buyers.` };
  return { id: `oi-${coin}`, area: "Futures", title: head, tone: "neutral", text: `Price is down while positions close: longs are being flushed out. That often clears the way once selling dries up.` };
}

export function longShortSignal(d: Derivatives): Signal | undefined {
  const r = last(d.longShort)?.value;
  if (r === undefined) return undefined;
  const coin = d.symbol.replace(/USDT$/, "");
  const longPct = (r / (1 + r)) * 100;
  if (r >= 2.5)
    return { id: `ls-${coin}`, area: "Futures", title: `${coin}: ${longPct.toFixed(0)}% of accounts long`, tone: "caution", text: `Most retail accounts are long. The crowd is often on the wrong side at turning points.` };
  if (r <= 0.8)
    return { id: `ls-${coin}`, area: "Futures", title: `${coin}: ${longPct.toFixed(0)}% of accounts long`, tone: "bullish", text: `Most retail accounts are short, which can fuel a squeeze higher.` };
  return undefined;
}

export function mvrvSignal(o: OnChain): Signal | undefined {
  const v = last(o.mvrv)?.value;
  if (v === undefined) return undefined;
  const t = `BTC MVRV ${v.toFixed(2)}`;
  if (v >= 3.5) return { id: "mvrv", area: "On-chain", title: t, tone: "caution", text: `Holders sit on very large average profits. Past cycle tops happened above 3.5.` };
  if (v >= 2.4) return { id: "mvrv", area: "On-chain", title: t, tone: "caution", text: `Holders are well in profit. Late-cycle zone: profit taking gets more likely.` };
  if (v < 1) return { id: "mvrv", area: "On-chain", title: t, tone: "bullish", text: `Price is below what holders paid on average. Historically this was a deep-value zone (cycle bottoms).` };
  return { id: "mvrv", area: "On-chain", title: t, tone: "neutral", text: `Holders are in moderate profit; mid-cycle zone.` };
}

export function stableSignal(m: MarketOverview): Signal | undefined {
  const ch = pctChange(last(m.stablecoins)?.value, valueDaysAgo(m.stablecoins, 30));
  if (ch === undefined) return undefined;
  const t = `Stablecoin supply ${ch >= 0 ? "+" : ""}${ch.toFixed(1)}% in 30 days`;
  if (ch > 1) return { id: "stable", area: "Liquidity", title: t, tone: "bullish", text: `New dollars are entering crypto as stablecoins: more buying power on the sidelines.` };
  if (ch < -1) return { id: "stable", area: "Liquidity", title: t, tone: "bearish", text: `Stablecoins are being redeemed: money is leaving crypto.` };
  return { id: "stable", area: "Liquidity", title: t, tone: "neutral", text: `Liquidity is flat.` };
}

export type ReadInput = { fng?: FearGreed | null; etf?: { btc?: EtfFlows; eth?: EtfFlows }; derivs?: { btc?: Derivatives; eth?: Derivatives }; onchain?: OnChain; market?: MarketOverview };

export function marketRead(i: ReadInput): { signals: Signal[]; lean: Tone; score: number } {
  const s = [
    i.fng ? fngSignal(i.fng) : undefined,
    i.etf?.btc ? etfSignal(i.etf.btc) : undefined,
    i.etf?.eth ? etfSignal(i.etf.eth) : undefined,
    i.derivs?.btc ? fundingSignal(i.derivs.btc) : undefined,
    i.derivs?.btc ? oiSignal(i.derivs.btc) : undefined,
    i.derivs?.btc ? longShortSignal(i.derivs.btc) : undefined,
    i.derivs?.eth ? fundingSignal(i.derivs.eth) : undefined,
    i.derivs?.eth ? oiSignal(i.derivs.eth) : undefined,
    i.onchain ? mvrvSignal(i.onchain) : undefined,
    i.market ? stableSignal(i.market) : undefined,
  ].filter((x): x is Signal => !!x);
  const score = s.reduce((a, x) => a + (x.tone === "bullish" ? 1 : x.tone === "bearish" || x.tone === "caution" ? -1 : 0), 0);
  const lean: Tone = score >= 2 ? "bullish" : score <= -2 ? "bearish" : "neutral";
  return { signals: s, lean, score };
}
