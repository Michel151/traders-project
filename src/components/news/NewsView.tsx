"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { explain, surprise, type CalEvent, type Impact } from "@/lib/news/events";
import type { NewsItem } from "@/lib/news/tags";
import { DEFAULT_AI, loadAi, saveAi, type AiSettings } from "@/lib/ai/client";
import type { Briefing, EventPrediction, NewsAnalysis, WeekAhead } from "@/lib/ai/schemas";
import { AiButton, AiError, AiSettingsDialog, BriefingCard, NewsAnalysisCard, PredictionCard, WeekCard, useAi } from "@/components/news/AiPanels";

type Tab = "news" | "calendar";
type Kind = "all" | "crypto" | "forex";
const MARKETS_KEY = "tradedesk.markets.v3";
const PREFS_KEY = "tradedesk.news.v1";
const IMPACTS: Impact[] = ["High", "Medium", "Low", "Holiday"];
const CCYS = ["USD", "EUR", "GBP", "JPY", "AUD", "NZD", "CAD", "CHF", "CNY"];
const IMPACT_DOT: Record<Impact, string> = { High: "bg-red-500", Medium: "bg-orange-400", Low: "bg-yellow-300/70", Holiday: "bg-zinc-500" };

type Prefs = { tab: Tab; kind: Kind; impacts: Impact[]; ccys: string[]; hidePast: boolean };
const DEFAULT_PREFS: Prefs = { tab: "news", kind: "all", impacts: ["High", "Medium"], ccys: [], hidePast: false };

function ago(ms: number, now: number) {
  const m = Math.max(0, Math.round((now - ms) / 60_000));
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}
function until(ms: number, now: number) {
  const m = Math.max(0, Math.round((ms - now) / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}
const dayLabel = (ms: number) => new Date(ms).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
const timeLabel = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
/** Markets page id for a pair code. */
const chartId = (p: string) => (p === "XAUUSD" ? "GC=F" : p === "XAGUSD" ? "SI=F" : p.endsWith("USDT") ? p : `${p}=X`);
const CRYPTO_TAGS = new Set(["BTC", "ETH", "SOL", "XRP", "BNB", "DOGE", "ADA", "TON", "LINK", "Stablecoins"]);

export default function NewsView() {
  const router = useRouter();
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULT_PREFS);
  const [news, setNews] = useState<{ items: NewsItem[]; errors: string[]; updated?: number; loading: boolean }>({ items: [], errors: [], loading: true });
  const [cal, setCal] = useState<{ events: CalEvent[]; errors: string[]; updated?: number; loading: boolean }>({ events: [], errors: [], loading: true });
  const [now, setNow] = useState(() => Date.now());
  const [tz, setTz] = useState("");
  const [asset, setAsset] = useState<string | null>(null);
  const [topic, setTopic] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [ai, setAi] = useState<AiSettings>(DEFAULT_AI);
  const [serverKey, setServerKey] = useState(false);
  const [showAi, setShowAi] = useState(false);
  const aiReady = Boolean(ai.apiKey) || serverKey;
  const needKey = () => setShowAi(true);

  const load = useCallback(() => {
    setNews((s) => ({ ...s, loading: true }));
    setCal((s) => ({ ...s, loading: true }));
    fetch("/api/news?part=news")
      .then((r) => r.json())
      .then((j) => setNews({ items: j.items ?? [], errors: j.errors ?? [], updated: j.updated, loading: false }))
      .catch((e) => setNews((s) => ({ ...s, loading: false, errors: [`Could not load news: ${e instanceof Error ? e.message : e}`] })));
    fetch("/api/news?part=calendar")
      .then((r) => r.json())
      .then((j) => setCal({ events: j.events ?? [], errors: j.errors ?? [], updated: j.updated, loading: false }))
      .catch((e) => setCal((s) => ({ ...s, loading: false, errors: [`Could not load the calendar: ${e instanceof Error ? e.message : e}`] })));
  }, []);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- one-time restore and first load on mount */
    try {
      setPrefsState({ ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") });
    } catch {
      // keep defaults
    }
    setTz(Intl.DateTimeFormat().resolvedOptions().timeZone);
    setAi(loadAi());
    load();
    /* eslint-enable react-hooks/set-state-in-effect */
    fetch("/api/ai")
      .then((r) => r.json())
      .then((j) => setServerKey(Boolean(j.serverKey)))
      .catch(() => {});
    const tick = window.setInterval(() => setNow(Date.now()), 30_000);
    const refresh = window.setInterval(load, 5 * 60_000);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(refresh);
    };
  }, [load]);

  const setPrefs = (p: Partial<Prefs>) =>
    setPrefsState((old) => {
      const next = { ...old, ...p };
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      return next;
    });

  const openChart = (pair: string) => {
    try {
      const s = JSON.parse(localStorage.getItem(MARKETS_KEY) ?? "null");
      if (s?.charts?.length) {
        const i = Math.min(s.active ?? 0, s.charts.length - 1);
        s.charts[i] = { ...s.charts[i], symbol: chartId(pair) };
        localStorage.setItem(MARKETS_KEY, JSON.stringify(s));
      } else localStorage.setItem(MARKETS_KEY, JSON.stringify({ layout: "1", active: 0, charts: [{ symbol: chartId(pair), interval: "1h" }] }));
    } catch {
      // the chart opens with its saved symbol
    }
    router.push("/");
  };

  // ---- news
  const byKind = useMemo(() => news.items.filter((n) => prefs.kind === "all" || (prefs.kind === "crypto" ? n.kind === "crypto" : n.kind !== "crypto")), [news.items, prefs.kind]);
  const shownNews = useMemo(() => {
    const s = q.trim().toLowerCase();
    return byKind.filter((n) => (!asset || n.assets.includes(asset)) && (!topic || n.topics.includes(topic)) && (!s || n.title.toLowerCase().includes(s) || n.summary?.toLowerCase().includes(s)));
  }, [byKind, asset, topic, q]);
  const mentions = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of news.items) if (now - n.time < 86_400_000) for (const a of n.assets) m.set(a, (m.get(a) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [news.items, now]);
  const assetChips = useMemo(() => {
    const m = new Map<string, number>();
    for (const n of byKind) for (const a of n.assets) m.set(a, (m.get(a) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14);
  }, [byKind]);
  const topics = useMemo(() => [...new Set(byKind.flatMap((n) => n.topics))].sort(), [byKind]);

  // ---- calendar
  const nextHigh = useMemo(() => cal.events.find((e) => e.impact === "High" && e.time > now), [cal.events, now]);
  const todayHigh = useMemo(() => cal.events.filter((e) => e.impact === "High" && e.time > now - 3 * 3600_000 && e.time < now + 36 * 3600_000), [cal.events, now]);
  const shownEvents = useMemo(
    () => cal.events.filter((e) => prefs.impacts.includes(e.impact) && (prefs.ccys.length === 0 || prefs.ccys.includes(e.currency)) && (!prefs.hidePast || e.time > now - 60 * 60_000)),
    [cal.events, prefs.impacts, prefs.ccys, prefs.hidePast, now],
  );
  const days = useMemo(() => {
    const m = new Map<string, CalEvent[]>();
    for (const e of shownEvents) {
      const k = new Date(e.time).toDateString();
      m.set(k, [...(m.get(k) ?? []), e]);
    }
    return [...m.entries()];
  }, [shownEvents]);
  const nextId = shownEvents.find((e) => e.time > now)?.id;

  const loading = news.loading || cal.loading;
  const errors = [...news.errors, ...cal.errors];

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">News &amp; calendar</h1>
        <div className="flex rounded-md border border-zinc-800 p-0.5">
          {(["news", "calendar"] as Tab[]).map((t) => (
            <button key={t} onClick={() => setPrefs({ tab: t })} className={`rounded px-3 py-1 text-sm ${prefs.tab === t ? "bg-zinc-800 text-zinc-50" : "text-zinc-400 hover:text-zinc-100"}`}>
              {t === "news" ? "News" : "Economic calendar"}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-3 text-xs text-zinc-500">
          <button onClick={() => setShowAi(true)} className="rounded border border-violet-800/70 px-3 py-1.5 text-sm text-violet-200 hover:border-violet-500">
            ✦ AI settings{aiReady ? "" : " (add key)"}
          </button>
          {news.updated && <span>Updated {timeLabel(news.updated)}</span>}
          <button onClick={load} disabled={loading} className="rounded border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 hover:bg-zinc-900 disabled:opacity-50">
            {loading ? "Loading…" : "Refresh"}
          </button>
        </div>
      </div>

      {nextHigh && (
        <button onClick={() => setPrefs({ tab: "calendar" })} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-red-900/50 bg-red-950/20 px-4 py-2 text-left text-sm hover:border-red-800" data-testid="next-high">
          <span className="flex items-center gap-2 text-red-300">
            <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" /> Next high-impact event
          </span>
          <span className="font-medium">
            {nextHigh.currency} {nextHigh.title}
          </span>
          <span className="text-zinc-400">
            in <span className="font-mono text-zinc-100">{until(nextHigh.time, now)}</span> · {dayLabel(nextHigh.time)} {timeLabel(nextHigh.time)}
          </span>
          {nextHigh.forecast && <span className="text-zinc-500">forecast {nextHigh.forecast}</span>}
        </button>
      )}

      {prefs.tab === "news" ? (
        <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
          <div className="space-y-3">
            <BriefingSection items={news.items} events={cal.events.filter((e) => e.impact === "High" && e.time > now)} settings={ai} ready={aiReady} needKey={needKey} hour={Math.floor(now / 3600_000)} />
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-md border border-zinc-800 p-0.5" role="group" aria-label="Market">
                {(
                  [
                    ["all", "All"],
                    ["crypto", "Crypto"],
                    ["forex", "Forex & macro"],
                  ] as [Kind, string][]
                ).map(([k, l]) => (
                  <button
                    key={k}
                    onClick={() => {
                      setPrefs({ kind: k });
                      setAsset(null);
                    }}
                    className={`rounded px-2.5 py-1 text-xs ${prefs.kind === k ? "bg-zinc-800 text-zinc-50" : "text-zinc-400 hover:text-zinc-100"}`}
                  >
                    {l}
                  </button>
                ))}
              </div>
              <select aria-label="Topic" value={topic ?? ""} onChange={(e) => setTopic(e.target.value || null)} className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-300">
                <option value="">All topics</option>
                {topics.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search headlines…" aria-label="Search headlines" className="ml-auto w-52 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600" />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {assetChips.map(([a, n]) => (
                <button
                  key={a}
                  onClick={() => setAsset(asset === a ? null : a)}
                  className={`rounded-full border px-2.5 py-0.5 text-xs ${asset === a ? "border-emerald-600 bg-emerald-600/15 text-emerald-300" : "border-zinc-800 text-zinc-400 hover:border-zinc-600"}`}
                >
                  {a} <span className="text-zinc-500">{n}</span>
                </button>
              ))}
            </div>

            <ul className="divide-y divide-zinc-900 rounded-lg border border-zinc-800" data-testid="news-list">
              {shownNews.slice(0, 150).map((n) => (
                <NewsRow key={n.id} n={n} now={now} settings={ai} ready={aiReady} needKey={needKey} context={news.items} onAsset={setAsset} onTopic={setTopic} />
              ))}
              {shownNews.length === 0 && <li className="p-8 text-center text-sm text-zinc-500">{news.loading ? "Loading news…" : "No headlines match."}</li>}
            </ul>
          </div>

          <aside className="space-y-3">
            <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
              <h2 className="mb-2 text-sm font-semibold">High impact, next 36 hours</h2>
              {todayHigh.length === 0 ? (
                <p className="text-xs text-zinc-500">{cal.loading ? "Loading…" : "Nothing high impact coming up."}</p>
              ) : (
                <ul className="space-y-1.5">
                  {todayHigh.map((e) => (
                    <li key={e.id} className={`flex gap-2 text-xs ${e.time < now ? "opacity-50" : ""}`}>
                      <span className="w-24 shrink-0 whitespace-nowrap font-mono text-zinc-400">
                        {new Date(e.time).toLocaleDateString(undefined, { weekday: "short" })} {timeLabel(e.time)}
                      </span>
                      <span className="w-8 shrink-0 font-medium">{e.currency}</span>
                      <span className="text-zinc-300">{e.title}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
              <h2 className="mb-2 text-sm font-semibold">Most mentioned, last 24 hours</h2>
              <ul className="space-y-1">
                {mentions.slice(0, 10).map(([a, n]) => (
                  <li key={a}>
                    <button onClick={() => setAsset(a)} className="flex w-full items-center gap-2 text-xs hover:text-zinc-100">
                      <span className="w-20 text-left text-zinc-300">{a}</span>
                      <span className="h-1.5 flex-1 rounded bg-zinc-900">
                        <span className={`block h-1.5 rounded ${CRYPTO_TAGS.has(a) ? "bg-amber-500/70" : "bg-emerald-500/70"}`} style={{ width: `${(n / (mentions[0]?.[1] || 1)) * 100}%` }} />
                      </span>
                      <span className="w-6 text-right font-mono text-zinc-500">{n}</span>
                    </button>
                  </li>
                ))}
                {mentions.length === 0 && <li className="text-xs text-zinc-500">{news.loading ? "Loading…" : "No data yet."}</li>}
              </ul>
            </section>
            <p className="px-1 text-[11px] text-zinc-600">Headlines link to the original publishers. Tags come from keywords, so a few may be off. Use ✦ AI analysis on any headline for an explanation of its impact.</p>
          </aside>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1" role="group" aria-label="Impact">
              {IMPACTS.map((i) => {
                const on = prefs.impacts.includes(i);
                return (
                  <button
                    key={i}
                    onClick={() => setPrefs({ impacts: on ? prefs.impacts.filter((x) => x !== i) : [...prefs.impacts, i] })}
                    className={`flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs ${on ? "border-zinc-600 text-zinc-100" : "border-zinc-800 text-zinc-500"}`}
                  >
                    <span className={`h-2 w-2 rounded-full ${IMPACT_DOT[i]} ${on ? "" : "opacity-40"}`} />
                    {i}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Currencies">
              {CCYS.map((c) => {
                const on = prefs.ccys.includes(c);
                return (
                  <button key={c} onClick={() => setPrefs({ ccys: on ? prefs.ccys.filter((x) => x !== c) : [...prefs.ccys, c] })} className={`rounded px-2 py-0.5 text-xs ${on ? "bg-emerald-600/20 text-emerald-300" : "text-zinc-400 hover:text-zinc-100"}`}>
                    {c}
                  </button>
                );
              })}
              {prefs.ccys.length > 0 && (
                <button onClick={() => setPrefs({ ccys: [] })} className="px-1 text-xs text-zinc-500 hover:text-zinc-200">
                  clear
                </button>
              )}
            </div>
            <label className="ml-auto flex items-center gap-1.5 text-xs text-zinc-400">
              <input type="checkbox" checked={prefs.hidePast} onChange={(e) => setPrefs({ hidePast: e.target.checked })} className="accent-emerald-500" />
              Hide past events
            </label>
          </div>
          <WeekSection events={cal.events} news={news.items} settings={ai} ready={aiReady} needKey={needKey} />
          <p className="text-xs text-zinc-500">Times are in your time zone{tz ? ` (${tz})` : ""}. Click an event to see why it matters and which pairs it moves.</p>

          <div className="overflow-hidden rounded-lg border border-zinc-800" data-testid="calendar">
            {days.map(([d, evs]) => (
              <div key={d}>
                <div className="sticky top-0 border-b border-zinc-800 bg-zinc-900/90 px-4 py-1.5 text-xs font-medium text-zinc-300">{dayLabel(evs[0].time)}</div>
                <table className="w-full text-sm">
                  <tbody>
                    {evs.map((e) => {
                      const x = explain(e);
                      const s = surprise(e);
                      const past = e.time < now;
                      return (
                        <FragmentRow key={e.id}>
                          {e.id === nextId && (
                            <tr>
                              <td colSpan={7} className="h-0.5 bg-emerald-600/70 p-0" title="Now" />
                            </tr>
                          )}
                          <tr onClick={() => setOpen(open === e.id ? null : e.id)} className={`cursor-pointer border-b border-zinc-900 hover:bg-zinc-900/50 ${past ? "text-zinc-500" : ""}`}>
                            <td className="w-24 whitespace-nowrap px-4 py-2 font-mono text-xs">{e.impact === "Holiday" ? "All day" : timeLabel(e.time)}</td>
                            <td className="w-12 px-1 py-2 text-xs font-semibold">{e.currency}</td>
                            <td className="w-6 px-1 py-2">
                              <span className={`block h-2.5 w-2.5 rounded-full ${IMPACT_DOT[e.impact]}`} title={`${e.impact} impact`} />
                            </td>
                            <td className={`px-2 py-2 ${past ? "" : "text-zinc-100"}`}>{e.title}</td>
                            <td className="w-24 px-2 py-2 text-right font-mono text-xs">
                              {e.actual ? <span className={s === "positive" ? "text-emerald-400" : s === "negative" ? "text-red-400" : "text-zinc-200"}>{e.actual}</span> : <span className="text-zinc-600">{past ? "-" : ""}</span>}
                              <div className="text-[10px] text-zinc-600">actual</div>
                            </td>
                            <td className="w-24 px-2 py-2 text-right font-mono text-xs">
                              {e.forecast ?? "-"}
                              <div className="text-[10px] text-zinc-600">forecast</div>
                            </td>
                            <td className="w-24 px-4 py-2 text-right font-mono text-xs">
                              {e.previous ?? "-"}
                              <div className="text-[10px] text-zinc-600">previous</div>
                            </td>
                          </tr>
                          {open === e.id && (
                            <tr className="border-b border-zinc-900 bg-zinc-950">
                              <td colSpan={7} className="px-4 py-3">
                                <p className="text-sm text-zinc-300">{x.what}</p>
                                {x.higher !== "speech" && (
                                  <p className="mt-1 text-xs text-zinc-500">
                                    For {e.currency}: a figure {x.higher === "up" ? "above" : "below"} the forecast is usually good for the currency, {x.higher === "up" ? "below" : "above"} is usually bad.
                                    {s && ` This release was ${s === "inline" ? "in line with" : s === "positive" ? "better than" : "worse than"} expected for ${e.currency}.`}
                                  </p>
                                )}
                                {x.riskNote && <p className="mt-1 text-xs text-zinc-500">{x.riskNote}</p>}
                                <EventAi event={e} past={past} all={cal.events} news={news.items} settings={ai} ready={aiReady} needKey={needKey} />
                                {x.pairs.length > 0 && (
                                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                    <span className="text-xs text-zinc-500">Pairs it moves:</span>
                                    {x.pairs.map((p) => (
                                      <button
                                        key={p}
                                        onClick={(ev) => {
                                          ev.stopPropagation();
                                          openChart(p);
                                        }}
                                        className="rounded border border-zinc-700 px-2 py-0.5 text-xs hover:border-emerald-600 hover:text-emerald-300"
                                      >
                                        {p} ↗
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </td>
                            </tr>
                          )}
                        </FragmentRow>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ))}
            {days.length === 0 && <div className="p-8 text-center text-sm text-zinc-500">{cal.loading ? "Loading the calendar…" : "No events match these filters this week."}</div>}
          </div>
          <p className="text-[11px] text-zinc-600">Calendar: Forex Factory weekly feed (this week and next). Actual figures appear when the feed provides them.</p>
        </div>
      )}

      {showAi && (
        <AiSettingsDialog
          settings={ai}
          serverKey={serverKey}
          onClose={() => setShowAi(false)}
          onSave={(s) => {
            saveAi(s);
            setAi(s);
            setShowAi(false);
          }}
        />
      )}

      {!loading && errors.length > 0 && (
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

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

type AiProps = { settings: AiSettings; ready: boolean; needKey: () => void };
/** Keep AI payloads small: only what the analyst needs. */
const slim = (n: NewsItem) => ({ ...n, summary: n.summary?.slice(0, 220), link: "" });

function NewsRow({ n, now, context, onAsset, onTopic, settings, ready, needKey }: AiProps & { n: NewsItem; now: number; context: NewsItem[]; onAsset: (a: string) => void; onTopic: (t: string) => void }) {
  const { result, loading, error, run } = useAi<NewsAnalysis>("news", n.id, settings);
  const go = () => (ready ? run({ item: slim(n), context: context.filter((x) => x.id !== n.id && Math.abs(x.time - n.time) < 2 * 86_400_000).slice(0, 15).map(slim) }) : needKey());
  return (
    <li className="px-4 py-3 hover:bg-zinc-900/40">
      <div className="mb-0.5 flex items-center gap-2 text-[11px] text-zinc-500">
        <span className={n.kind === "crypto" ? "text-amber-400/80" : n.kind === "macro" ? "text-sky-400/80" : "text-emerald-400/80"}>{n.source}</span>
        <span>·</span>
        <time dateTime={new Date(n.time).toISOString()} title={new Date(n.time).toLocaleString()}>
          {ago(n.time, now)}
        </time>
        <span className="ml-auto">
          <AiButton onClick={go} loading={loading} done={!!result} label="AI analysis" />
        </span>
      </div>
      <a href={n.link} target="_blank" rel="noopener noreferrer" className="font-medium leading-snug hover:text-emerald-300">
        {n.title}
      </a>
      {n.summary && <p className="mt-1 line-clamp-2 text-xs text-zinc-400">{n.summary}</p>}
      {(n.assets.length > 0 || n.topics.length > 0) && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {n.assets.map((a) => (
            <button key={a} onClick={() => onAsset(a)} className={`rounded px-1.5 py-0.5 text-[10px] ${CRYPTO_TAGS.has(a) ? "bg-amber-900/30 text-amber-300" : "bg-emerald-900/30 text-emerald-300"}`}>
              {a}
            </button>
          ))}
          {n.topics.map((t) => (
            <button key={t} onClick={() => onTopic(t)} className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
              {t}
            </button>
          ))}
        </div>
      )}
      <AiError error={error} />
      {result && <NewsAnalysisCard r={result} />}
    </li>
  );
}

function BriefingSection({ items, events, hour, settings, ready, needKey }: AiProps & { items: NewsItem[]; events: CalEvent[]; hour: number }) {
  const { result, loading, error, run } = useAi<Briefing>("briefing", String(hour), settings);
  const [open, setOpen] = useState(true);
  const go = () => (ready ? run({ tz: Intl.DateTimeFormat().resolvedOptions().timeZone, items: items.slice(0, 60).map(slim), events: events.slice(0, 15) }) : needKey());
  return (
    <section className="rounded-lg border border-violet-900/50 bg-violet-950/10 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold text-violet-200">✦ AI market briefing</h2>
        <span className="text-xs text-zinc-500">Reads the latest {Math.min(60, items.length)} headlines and upcoming events.</span>
        <span className="ml-auto flex items-center gap-2">
          {result && (
            <button onClick={() => setOpen((o) => !o)} className="text-xs text-zinc-500 hover:text-zinc-200">
              {open ? "Hide" : "Show"}
            </button>
          )}
          <AiButton onClick={go} loading={loading || items.length === 0} done={!!result} label="Write briefing" />
        </span>
      </div>
      <AiError error={error} />
      {result && open && <div className="mt-3">{<BriefingCard r={result} />}</div>}
    </section>
  );
}

function WeekSection({ events, news, settings, ready, needKey }: AiProps & { events: CalEvent[]; news: NewsItem[] }) {
  const week = events.length ? new Date(events[0].time).toISOString().slice(0, 10) : "none";
  const { result, loading, error, run } = useAi<WeekAhead>("week", `${week}|${events.length}`, settings);
  const go = () => (ready ? run({ tz: Intl.DateTimeFormat().resolvedOptions().timeZone, events: events.filter((e) => e.impact === "High" || e.impact === "Medium").slice(0, 60), news: news.slice(0, 30).map(slim) }) : needKey());
  return (
    <section className="rounded-lg border border-violet-900/50 bg-violet-950/10 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold text-violet-200">✦ AI week-ahead outlook</h2>
        <span className="text-xs text-zinc-500">Which events matter most, the likely result and the bias per currency.</span>
        <span className="ml-auto">
          <AiButton onClick={go} loading={loading || events.length === 0} done={!!result} label="Write outlook" />
        </span>
      </div>
      <AiError error={error} />
      {result && <div className="mt-3">{<WeekCard r={result} />}</div>}
    </section>
  );
}

function EventAi({ event, all, news, past, settings, ready, needKey }: AiProps & { event: CalEvent; all: CalEvent[]; news: NewsItem[]; past: boolean }) {
  const { result, loading, error, run } = useAi<EventPrediction>("event", `${event.id}|${event.actual ?? ""}`, settings);
  const go = () => {
    if (!ready) return needKey();
    const related = all.filter((x) => x.id !== event.id && (x.currency === event.currency || x.impact === "High"));
    const ccyNews = news.filter((n) => n.assets.includes(event.currency) || n.kind === "macro");
    run({ tz: Intl.DateTimeFormat().resolvedOptions().timeZone, event, related: related.slice(0, 25), news: (ccyNews.length >= 5 ? ccyNews : news).slice(0, 25).map(slim) });
  };
  return (
    <div className="mt-2" onClick={(e) => e.stopPropagation()}>
      <AiButton onClick={go} loading={loading} done={!!result} label={past ? "AI review" : "AI prediction"} />
      <AiError error={error} />
      {result && <PredictionCard r={result} />}
    </div>
  );
}
