"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import MiniChart, { type SeriesSpec } from "@/components/insights/MiniChart";
import { etfStreak, fngZone, marketRead, pctChange, usdShort, valueDaysAgo, type Tone } from "@/lib/insights/read";
import type { Derivatives, EtfFlows, FearGreed, InsightsPart, MarketOverview, OnChain, Pt } from "@/lib/insights/types";

type PartState<T> = { loading: boolean; data?: T; errors: string[]; updated?: number };
type Data = {
  fng: FearGreed | null;
  etf: { btc?: EtfFlows; eth?: EtfFlows };
  derivs: { btc?: Derivatives; eth?: Derivatives };
  onchain: OnChain;
  market: MarketOverview;
};
const PARTS: InsightsPart[] = ["market", "fng", "etf", "derivs", "onchain"];

const TONE: Record<Tone, { dot: string; text: string; label: string }> = {
  bullish: { dot: "bg-emerald-500", text: "text-emerald-400", label: "Bullish" },
  bearish: { dot: "bg-red-500", text: "text-red-400", label: "Bearish" },
  caution: { dot: "bg-amber-500", text: "text-amber-400", label: "Caution" },
  neutral: { dot: "bg-zinc-500", text: "text-zinc-400", label: "Neutral" },
};

const pct = (n: number | undefined, d = 1) => (n === undefined || !Number.isFinite(n) ? "-" : `${n >= 0 ? "+" : ""}${n.toFixed(d)}%`);
const last = (s: Pt[] | undefined) => s?.[s.length - 1];
const fmtDate = (sec: number) => new Date(sec * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });

function Card({ title, help, right, children }: { title: string; help?: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-4">
      <div className="mb-3 flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">{title}</h2>
          {help && <p className="mt-0.5 max-w-3xl text-xs text-zinc-500">{help}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "up" | "down" }) {
  return (
    <div className="rounded-md bg-zinc-900 px-3 py-2">
      <div className="text-[11px] text-zinc-500">{label}</div>
      <div className={`font-mono text-lg ${tone === "up" ? "text-emerald-400" : tone === "down" ? "text-red-400" : "text-zinc-100"}`}>{value}</div>
      {sub && <div className="text-[11px] text-zinc-500">{sub}</div>}
    </div>
  );
}

function Toggle<T extends string>({ value, options, onChange }: { value: T; options: T[]; onChange: (v: T) => void }) {
  return (
    <div className="flex rounded-md border border-zinc-800 p-0.5">
      {options.map((o) => (
        <button key={o} onClick={() => onChange(o)} className={`rounded px-2.5 py-1 text-xs ${value === o ? "bg-zinc-800 text-zinc-50" : "text-zinc-400 hover:text-zinc-100"}`}>
          {o}
        </button>
      ))}
    </div>
  );
}

function Loading({ state, what }: { state: PartState<unknown>; what: string }) {
  if (state.loading) return <div className="grid h-32 place-items-center text-sm text-zinc-500">Loading {what}…</div>;
  return <div className="grid h-32 place-items-center px-4 text-center text-sm text-zinc-500">{state.errors[0] ?? `No ${what} data.`}</div>;
}

/** Half-circle gauge for the Fear & Greed index. */
function Gauge({ value }: { value: number }) {
  const zones = [
    [0, 25, "#ef4444"],
    [25, 45, "#f97316"],
    [45, 56, "#eab308"],
    [56, 75, "#84cc16"],
    [75, 100, "#10b981"],
  ] as const;
  const pt = (v: number, r: number) => {
    const a = Math.PI * (1 - v / 100);
    return [100 + r * Math.cos(a), 100 - r * Math.sin(a)];
  };
  const arc = (from: number, to: number) => {
    const [x1, y1] = pt(from, 80);
    const [x2, y2] = pt(to, 80);
    return `M ${x1} ${y1} A 80 80 0 0 1 ${x2} ${y2}`;
  };
  const [nx, ny] = pt(value, 64);
  const z = fngZone(value);
  return (
    <svg viewBox="0 0 200 120" className="w-full max-w-[260px]" role="img" aria-label={`Fear and greed ${value}, ${z.label}`}>
      {zones.map(([a, b, c]) => (
        <path key={a} d={arc(a + 0.6, b - 0.6)} stroke={c} strokeWidth="14" fill="none" opacity={value >= a && value <= b ? 1 : 0.35} />
      ))}
      <line x1="100" y1="100" x2={nx} y2={ny} stroke="#e4e4e7" strokeWidth="3" strokeLinecap="round" />
      <circle cx="100" cy="100" r="5" fill="#e4e4e7" />
      <text x="100" y="86" textAnchor="middle" className="fill-zinc-50 font-mono" fontSize="22">
        {value}
      </text>
      <text x="100" y="117" textAnchor="middle" fontSize="11" fill={z.color}>
        {z.label}
      </text>
    </svg>
  );
}

export default function InsightsView() {
  const [state, setState] = useState<{ [K in keyof Data]: PartState<Data[K]> }>(() => ({
    fng: { loading: true, errors: [] },
    etf: { loading: true, errors: [] },
    derivs: { loading: true, errors: [] },
    onchain: { loading: true, errors: [] },
    market: { loading: true, errors: [] },
  }));
  const [etfAsset, setEtfAsset] = useState<"BTC" | "ETH">("BTC");
  const [coin, setCoin] = useState<"BTC" | "ETH">("BTC");

  const loadAll = useCallback((fresh = false) => {
    for (const part of PARTS) {
      setState((s) => ({ ...s, [part]: { ...s[part], loading: true } }));
      fetch(`/api/insights?part=${part}${fresh ? "&fresh=1" : ""}`)
        .then((r) => r.json())
        .then((j: { data: unknown; errors: string[]; updated: number }) => setState((s) => ({ ...s, [part]: { loading: false, data: j.data ?? undefined, errors: j.errors ?? [], updated: j.updated } })))
        .catch((e) => setState((s) => ({ ...s, [part]: { loading: false, errors: [`Could not load: ${e instanceof Error ? e.message : e}`] } })));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- start loading the data once on mount
    loadAll();
  }, [loadAll]);

  const { fng, etf, derivs, onchain, market } = state;
  const read = useMemo(
    () => marketRead({ fng: fng.data, etf: etf.data, derivs: derivs.data, onchain: onchain.data, market: market.data }),
    [fng.data, etf.data, derivs.data, onchain.data, market.data],
  );
  const anyLoading = PARTS.some((p) => state[p].loading);
  const updated = Math.max(0, ...PARTS.map((p) => state[p].updated ?? 0));

  // ---- Fear & Greed
  const fngSeries = useMemo<SeriesSpec[]>(
    () =>
      fng.data
        ? [
            {
              kind: "line",
              color: "#eab308",
              data: fng.data.history.slice(-365),
              lines: [
                { value: 25, color: "#ef4444", title: "fear" },
                { value: 75, color: "#10b981", title: "greed" },
              ],
            },
          ]
        : [],
    [fng.data],
  );

  // ---- ETF
  const flows = etfAsset === "BTC" ? etf.data?.btc : etf.data?.eth;
  const etfDays = useMemo(() => (flows?.days ?? []).filter((d) => d.net !== 0 || Object.keys(d.perFund).length > 0), [flows]);
  const etfSeries = useMemo<SeriesSpec[]>(() => {
    if (!flows) return [];
    let cum = 0;
    const cumulative = flows.days.map((d) => ({ time: d.time, value: (cum += d.net) }));
    const from = (flows.days[flows.days.length - 1]?.time ?? 0) - 180 * 86_400;
    return [
      { kind: "histogram", color: "#10b981", signed: true, data: flows.days.filter((d) => d.time >= from).map((d) => ({ time: d.time, value: d.net })), format: usdShort },
      { kind: "line", color: "#a1a1aa", scale: "left", data: cumulative.filter((d) => d.time >= from), format: usdShort },
    ];
  }, [flows]);
  const sumLast = (n: number) => etfDays.slice(-n).reduce((a, d) => a + d.net, 0);
  const lastEtf = etfDays[etfDays.length - 1];
  const streak = etfStreak(etfDays);
  const aum = [...(flows?.days ?? [])].reverse().find((d) => d.aum)?.aum;
  const funds = lastEtf ? Object.entries(lastEtf.perFund).filter(([, v]) => v !== 0).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])) : [];
  const fundMax = Math.max(1, ...funds.map(([, v]) => Math.abs(v)));

  // ---- Derivatives
  const d = coin === "BTC" ? derivs.data?.btc : derivs.data?.eth;
  const oiSeries = useMemo<SeriesSpec[]>(
    () =>
      d
        ? [
            { kind: "area", color: "#6366f1", data: d.openInterest, format: usdShort },
            { kind: "line", color: "#a1a1aa", scale: "left", data: d.price.filter((p) => p.time >= (d.openInterest[0]?.time ?? 0)), format: (n) => n.toLocaleString("en-US", { maximumFractionDigits: n >= 100 ? 0 : 2 }) },
          ]
        : [],
    [d],
  );
  const fundingSeries = useMemo<SeriesSpec[]>(() => (d ? [{ kind: "histogram", color: "#10b981", signed: true, data: d.funding.map((p) => ({ time: p.time, value: p.value * 100 })), format: (n) => `${n.toFixed(4)}%` }] : []), [d]);
  const lsSeries = useMemo<SeriesSpec[]>(
    () =>
      d
        ? [
            { kind: "line", color: "#f59e0b", data: d.longShort, lines: [{ value: 1, color: "#52525b", title: "even" }] },
            { kind: "line", color: "#38bdf8", data: d.taker },
          ]
        : [],
    [d],
  );
  const oiNow = last(d?.openInterest)?.value;
  const oi7 = d ? pctChange(oiNow, valueDaysAgo(d.openInterest, 7)) : undefined;
  const ls = last(d?.longShort)?.value;
  const taker = last(d?.taker)?.value;

  // ---- On-chain
  const oc = onchain.data;
  const mvrvSeries = useMemo<SeriesSpec[]>(
    () =>
      oc?.mvrv.length
        ? [
            {
              kind: "line",
              color: "#f97316",
              data: oc.mvrv,
              format: (n) => n.toFixed(2),
              lines: [
                { value: 1, color: "#10b981", title: "value" },
                { value: 3.5, color: "#ef4444", title: "overheated" },
              ],
            },
          ]
        : [],
    [oc],
  );
  const addrSeries = useMemo<SeriesSpec[]>(
    () =>
      oc?.activeAddresses.length || oc?.ethActiveAddresses.length
        ? [
            { kind: "line", color: "#f97316", data: oc?.activeAddresses ?? [], format: (n) => `${(n / 1000).toFixed(0)}K` },
            { kind: "line", color: "#818cf8", scale: "left", data: oc?.ethActiveAddresses ?? [], format: (n) => `${(n / 1000).toFixed(0)}K` },
          ]
        : [],
    [oc],
  );
  const hashSeries = useMemo<SeriesSpec[]>(() => (oc?.hashrate.length ? [{ kind: "area", color: "#eab308", data: oc.hashrate, format: (n) => `${n.toFixed(0)} EH/s` }] : []), [oc]);

  // ---- Market
  const m = market.data;
  const stableNow = last(m?.stablecoins)?.value;
  const stable30 = m ? pctChange(stableNow, valueDaysAgo(m.stablecoins, 30)) : undefined;
  const stableSeries = useMemo<SeriesSpec[]>(() => (m?.stablecoins.length ? [{ kind: "area", color: "#14b8a6", data: m.stablecoins.slice(-365), format: usdShort }] : []), [m]);

  const errors = PARTS.flatMap((p) => state[p].errors);

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Crypto insights</h1>
        <span className="text-xs text-zinc-500">Sentiment, ETF flows, futures positioning and on-chain data in one place.</span>
        <div className="ml-auto flex items-center gap-3 text-xs text-zinc-500">
          {updated > 0 && <span>Updated {new Date(updated).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>}
          <button onClick={() => loadAll(true)} disabled={anyLoading} className="rounded border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 hover:bg-zinc-900 disabled:opacity-50">
            {anyLoading ? "Loading…" : "Refresh"}
          </button>
        </div>
      </div>

      {/* Market read */}
      <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-4" data-testid="market-read">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h2 className="font-semibold">Market read</h2>
          {read.signals.length > 0 && (
            <span className={`rounded px-2 py-0.5 text-xs font-medium ${read.lean === "bullish" ? "bg-emerald-900/60 text-emerald-300" : read.lean === "bearish" ? "bg-red-900/60 text-red-300" : "bg-zinc-800 text-zinc-300"}`}>
              Overall lean: {TONE[read.lean].label.toLowerCase()} ({read.score >= 0 ? "+" : ""}
              {read.score})
            </span>
          )}
          <span className="text-xs text-zinc-500">Rules of thumb from the data below, not financial advice.</span>
        </div>
        {read.signals.length === 0 ? (
          <p className="text-sm text-zinc-500">{anyLoading ? "Reading the market…" : "Not enough data loaded to build a read."}</p>
        ) : (
          <ul className="grid gap-2 md:grid-cols-2">
            {read.signals.map((s) => (
              <li key={s.id} className="flex gap-3 rounded-md bg-zinc-900 px-3 py-2">
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${TONE[s.tone].dot}`} />
                <div className="min-w-0">
                  <div className="text-sm">
                    <span className="mr-2 text-[11px] uppercase tracking-wide text-zinc-500">{s.area}</span>
                    <span className="font-medium">{s.title}</span>
                    <span className={`ml-2 text-xs ${TONE[s.tone].text}`}>{TONE[s.tone].label}</span>
                  </div>
                  <p className="text-xs text-zinc-400">{s.text}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Overview tiles */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Stat label="Crypto market cap" value={m?.totalMcap ? usdShort(m.totalMcap) : "-"} sub={`24h ${pct(m?.mcapChange24h, 2)}`} tone={m?.mcapChange24h === undefined ? undefined : m.mcapChange24h >= 0 ? "up" : "down"} />
        <Stat label="BTC dominance" value={m?.btcDominance ? `${m.btcDominance.toFixed(1)}%` : "-"} sub="share of total market cap" />
        <Stat label="ETH dominance" value={m?.ethDominance ? `${m.ethDominance.toFixed(1)}%` : "-"} sub="share of total market cap" />
        <Stat label="Stablecoin supply" value={stableNow ? usdShort(stableNow) : "-"} sub={`30d ${pct(stable30)}`} tone={stable30 === undefined ? undefined : stable30 >= 0 ? "up" : "down"} />
        <Stat label="Fear & Greed" value={fng.data ? fng.data.value : "-"} sub={fng.data ? fngZone(fng.data.value).label : ""} />
        <Stat label="BTC funding (8h)" value={derivs.data?.btc ? `${(derivs.data.btc.fundingNow * 100).toFixed(4)}%` : "-"} sub={derivs.data?.btc ? `${(derivs.data.btc.fundingNow * 3 * 365 * 100).toFixed(1)}% a year` : ""} />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        {/* Fear & Greed */}
        <div className="lg:col-span-2">
          <Card title="Fear & Greed index" help="0 = extreme fear, 100 = extreme greed. Built from volatility, momentum, social media, dominance and search trends. Extremes often mark turning points.">
            {fng.data ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-4">
                  <Gauge value={fng.data.value} />
                  <dl className="grid flex-1 grid-cols-2 gap-x-3 gap-y-1 text-sm">
                    {[
                      ["Yesterday", 1],
                      ["Last week", 7],
                      ["Last month", 30],
                      ["Last year", 365],
                    ].map(([l, n]) => {
                      const v = valueDaysAgo(fng.data!.history, n as number);
                      return (
                        <div key={l} className="contents">
                          <dt className="text-zinc-500">{l}</dt>
                          <dd className="text-right font-mono" style={{ color: v === undefined ? undefined : fngZone(v).color }}>
                            {v ?? "-"}
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                </div>
                <MiniChart series={fngSeries} height={150} />
                <p className="text-[11px] text-zinc-600">Source: alternative.me</p>
              </div>
            ) : (
              <Loading state={fng} what="sentiment" />
            )}
          </Card>
        </div>

        {/* ETF flows */}
        <div className="lg:col-span-3">
          <Card
            title="Spot ETF flows (US)"
            help="Daily net money into (green) or out of (red) the US spot ETFs. The grey line is the running total. Big, steady inflows mean real buying of the coin."
            right={<Toggle value={etfAsset} options={["BTC", "ETH"]} onChange={setEtfAsset} />}
          >
            {flows && lastEtf ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                  <Stat label={`Latest (${fmtDate(lastEtf.time)})`} value={usdShort(lastEtf.net)} tone={lastEtf.net >= 0 ? "up" : "down"} sub={Math.abs(streak) >= 2 ? `${Math.abs(streak)} ${streak > 0 ? "inflow" : "outflow"} days in a row` : undefined} />
                  <Stat label="Last 5 days" value={usdShort(sumLast(5))} tone={sumLast(5) >= 0 ? "up" : "down"} />
                  <Stat label="Last 20 days" value={usdShort(sumLast(20))} tone={sumLast(20) >= 0 ? "up" : "down"} />
                  <Stat label={aum ? "Total net assets" : "Since launch"} value={usdShort(aum ?? flows.days.reduce((a, x) => a + x.net, 0))} />
                </div>
                <MiniChart series={etfSeries} height={190} />
                {funds.length > 0 && (
                  <div>
                    <div className="mb-1 text-xs text-zinc-500">By fund, {fmtDate(lastEtf.time)}</div>
                    <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
                      {funds.slice(0, 8).map(([name, v]) => (
                        <div key={name} className="flex items-center gap-2 text-xs">
                          <span className="w-12 font-mono text-zinc-300">{name}</span>
                          <div className="h-2 flex-1 rounded bg-zinc-900">
                            <div className={`h-2 rounded ${v >= 0 ? "bg-emerald-600" : "bg-red-600"}`} style={{ width: `${(Math.abs(v) / fundMax) * 100}%` }} />
                          </div>
                          <span className={`w-16 text-right font-mono ${v >= 0 ? "text-emerald-400" : "text-red-400"}`}>{usdShort(v)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <p className="text-[11px] text-zinc-600">{flows.credit}</p>
              </div>
            ) : (
              <Loading state={{ ...etf, errors: etf.errors.filter((e) => e.startsWith(etfAsset === "BTC" ? "Bitcoin" : "Ether")) }} what={`${etfAsset} ETF`} />
            )}
          </Card>
        </div>
      </div>

      {/* Derivatives */}
      <Card
        title="Futures positioning (Binance)"
        help="How traders are positioned with leverage. Funding: what longs pay shorts every 8 hours (high = crowded longs). Open interest: total open futures positions. Long/short: share of accounts long vs short (retail crowd)."
        right={<Toggle value={coin} options={["BTC", "ETH"]} onChange={setCoin} />}
      >
        {d ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              <Stat label="Funding now (8h)" value={`${(d.fundingNow * 100).toFixed(4)}%`} sub={`${(d.fundingNow * 3 * 365 * 100).toFixed(1)}% a year · next ${new Date(d.nextFundingTime).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`} tone={d.fundingNow >= 0 ? "up" : "down"} />
              <Stat label="Open interest" value={oiNow ? usdShort(oiNow) : "-"} sub={`7d ${pct(oi7)}`} tone={oi7 === undefined ? undefined : oi7 >= 0 ? "up" : "down"} />
              <Stat label="Long / short accounts" value={ls ? ls.toFixed(2) : "-"} sub={ls ? `${((ls / (1 + ls)) * 100).toFixed(0)}% long · ${(100 - (ls / (1 + ls)) * 100).toFixed(0)}% short` : ""} />
              <Stat label="Taker buy / sell" value={taker ? taker.toFixed(2) : "-"} sub={taker ? (taker >= 1 ? "market buyers more aggressive" : "market sellers more aggressive") : ""} tone={taker === undefined ? undefined : taker >= 1 ? "up" : "down"} />
            </div>
            <div className="grid gap-3 lg:grid-cols-3">
              <div>
                <div className="mb-1 text-xs text-zinc-500">
                  Open interest <span className="text-indigo-400">■</span> vs price <span className="text-zinc-400">■</span> (30 days)
                </div>
                <MiniChart series={oiSeries} />
              </div>
              <div>
                <div className="mb-1 text-xs text-zinc-500">Funding rate per 8h (90 days)</div>
                <MiniChart series={fundingSeries} />
              </div>
              <div>
                <div className="mb-1 text-xs text-zinc-500">
                  Long/short accounts <span className="text-amber-400">■</span> and taker buy/sell <span className="text-sky-400">■</span>
                </div>
                <MiniChart series={lsSeries} />
              </div>
            </div>
          </div>
        ) : (
          <Loading state={{ ...derivs, errors: derivs.errors.filter((e) => e.startsWith(coin)) }} what={`${coin} futures`} />
        )}
      </Card>

      {/* On-chain */}
      <Card title="On-chain" help="What happens on the blockchains themselves. MVRV compares price to what holders paid on average (below 1 = deep value, above 3.5 = overheated). Active addresses show network use. Hashrate shows miners' commitment to Bitcoin.">
        {oc ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              <Stat label="BTC MVRV" value={last(oc.mvrv)?.value.toFixed(2) ?? "-"} sub={last(oc.mvrv) ? (last(oc.mvrv)!.value >= 3.5 ? "overheated zone" : last(oc.mvrv)!.value < 1 ? "deep value zone" : last(oc.mvrv)!.value >= 2.4 ? "late-cycle zone" : "mid-cycle zone") : ""} />
              <Stat label="BTC fees (sat/vB)" value={oc.fees ? `${oc.fees.fastest} / ${oc.fees.hour}` : "-"} sub="fast / within an hour" />
              <Stat label="Mempool" value={oc.mempool ? `${oc.mempool.count.toLocaleString()} tx` : "-"} sub={oc.mempool ? `${oc.mempool.vsizeMB.toFixed(1)} vMB waiting` : ""} />
              <Stat
                label="Next difficulty change"
                value={oc.difficulty ? pct(oc.difficulty.change, 2) : "-"}
                sub={oc.difficulty ? `${oc.difficulty.progress.toFixed(0)}% through · ${oc.difficulty.remainingBlocks} blocks left` : ""}
                tone={oc.difficulty ? (oc.difficulty.change >= 0 ? "up" : "down") : undefined}
              />
            </div>
            <div className="grid gap-3 lg:grid-cols-3">
              <div>
                <div className="mb-1 text-xs text-zinc-500">BTC MVRV (2 years)</div>
                {mvrvSeries.length ? <MiniChart series={mvrvSeries} /> : <p className="py-10 text-center text-xs text-zinc-600">Not available right now</p>}
              </div>
              <div>
                <div className="mb-1 text-xs text-zinc-500">
                  Active addresses: BTC <span className="text-orange-400">■</span> ETH <span className="text-indigo-400">■</span>
                </div>
                {addrSeries.length ? <MiniChart series={addrSeries} /> : <p className="py-10 text-center text-xs text-zinc-600">Not available right now</p>}
              </div>
              <div>
                <div className="mb-1 text-xs text-zinc-500">Bitcoin hashrate (1 year)</div>
                {hashSeries.length ? <MiniChart series={hashSeries} /> : <p className="py-10 text-center text-xs text-zinc-600">Not available right now</p>}
              </div>
            </div>
            <p className="text-[11px] text-zinc-600">Sources: Coin Metrics Community (non-commercial licence), mempool.space</p>
          </div>
        ) : (
          <Loading state={onchain} what="on-chain" />
        )}
      </Card>

      <Card title="Stablecoin supply" help="Total USD stablecoins in circulation. Rising supply means fresh dollars waiting to buy crypto; falling supply means money leaving.">
        {stableSeries.length ? (
          <div className="space-y-1">
            <MiniChart series={stableSeries} height={160} />
            <p className="text-[11px] text-zinc-600">Source: DefiLlama · Market cap and dominance: CoinGecko</p>
          </div>
        ) : (
          <Loading state={market} what="stablecoin" />
        )}
      </Card>

      {!anyLoading && errors.length > 0 && (
        <details className="rounded-lg border border-amber-900/50 bg-amber-950/20 p-3 text-xs text-amber-200/80">
          <summary className="cursor-pointer">Some sources could not be loaded ({errors.length})</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </details>
      )}
    </main>
  );
}
