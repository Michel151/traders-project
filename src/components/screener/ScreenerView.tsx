"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatPrice } from "@/lib/binance";
import { loadWatchlists, saveWatchlists, type Watchlist } from "@/lib/markets";
import {
  BULLISH,
  FOREX_UNIVERSE,
  PRESETS,
  SIGNAL_LABEL,
  analyze,
  cryptoCandles,
  cryptoUniverse,
  forexCandles,
  pool,
  type Row,
  type ScanTf,
  type SortKey,
} from "@/lib/screener";

type MarketSel = "crypto" | "forex" | "both";
type Prefs = { market: MarketSel; tf: ScanTf; top: number; minVol: number; preset: string };
const PREFS_KEY = "tradedesk.screener.v1";
const DEFAULT_PREFS: Prefs = { market: "both", tf: "4h", top: 100, minVol: 0, preset: "all" };
const MARKETS_KEY = "tradedesk.markets.v3";

const pct = (n: number | undefined, d = 2) => (n === undefined || !Number.isFinite(n) ? "-" : `${n >= 0 ? "+" : ""}${n.toFixed(d)}%`);
const tone = (n: number | undefined) => (n === undefined ? "text-zinc-500" : n >= 0 ? "text-emerald-400" : "text-red-400");
const usdShort = (n: number) => (n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${(n / 1e3).toFixed(0)}K`);

function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: { v: T; l: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="flex items-center rounded-md border border-zinc-800 p-0.5" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.v)} onClick={() => onChange(o.v)} className={`rounded px-2.5 py-1 text-xs ${value === o.v ? "bg-zinc-800 text-zinc-50" : "text-zinc-400 hover:text-zinc-100"}`}>
          {o.l}
        </button>
      ))}
    </div>
  );
}

export default function ScreenerView() {
  const router = useRouter();
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULT_PREFS);
  const [ready, setReady] = useState(false);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [progress, setProgress] = useState({ done: 0, total: 0, failed: 0 });
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updated, setUpdated] = useState<number | null>(null);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null);
  const [lists, setLists] = useState<Watchlist[]>([]);
  const [nonce, setNonce] = useState(0);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- one-time restore from localStorage */
    try {
      setPrefsState({ ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") });
    } catch {
      // keep defaults
    }
    setLists(loadWatchlists());
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const setPrefs = (p: Partial<Prefs>) =>
    setPrefsState((old) => {
      const next = { ...old, ...p };
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      return next;
    });

  // ---- scan
  useEffect(() => {
    if (!ready) return;
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    const { market, tf, top } = prefs;

    (async () => {
      setScanning(true);
      setError(null);
      setRows({});
      const jobs: { id: string; run: () => Promise<Row | null> }[] = [];
      if (market !== "forex") {
        try {
          const uni = await cryptoUniverse(top);
          for (const u of uni) {
            jobs.push({
              id: u.symbol,
              run: async () => {
                const a = analyze(await cryptoCandles(u.symbol, tf), true);
                if (!a) return null;
                const base = u.symbol.replace(/USDT$/, "");
                // 24h change from Binance's own rolling ticker is exact; keep the candle-based 7d change
                return { ...a, chg24h: u.chg24h, id: u.symbol, symbol: u.symbol, label: `${base}/USDT`, market: "crypto", volume24h: u.volume };
              },
            });
          }
        } catch (e) {
          setError(`Could not load the crypto list from Binance (${e instanceof Error ? e.message : e}).`);
        }
      }
      if (market !== "crypto") {
        for (const f of FOREX_UNIVERSE) {
          jobs.push({
            id: f.id,
            run: async () => {
              const a = analyze(await forexCandles(f.id, tf), false);
              return a ? { ...a, id: f.id, symbol: f.symbol, label: f.label, market: "forex" } : null;
            },
          });
        }
      }
      if (ctrl.signal.aborted) return;
      setProgress({ done: 0, total: jobs.length, failed: 0 });
      let buffer: Row[] = [];
      let done = 0;
      let failed = 0;
      const flush = () => {
        if (ctrl.signal.aborted) return;
        const batch = buffer;
        buffer = [];
        setRows((r) => ({ ...r, ...Object.fromEntries(batch.map((x) => [x.id, x])) }));
        setProgress({ done, total: jobs.length, failed });
      };
      const timer = window.setInterval(flush, 300);
      await pool(
        jobs,
        8,
        (j) => j.run(),
        (_j, r, err) => {
          done++;
          if (err) failed++;
          if (r) buffer.push(r);
        },
        ctrl.signal,
      );
      window.clearInterval(timer);
      flush();
      if (!ctrl.signal.aborted) {
        setScanning(false);
        setUpdated(Date.now());
      }
    })();
    return () => ctrl.abort();
  }, [ready, prefs.market, prefs.tf, prefs.top, nonce]); // eslint-disable-line react-hooks/exhaustive-deps -- rescan only when the scan inputs change

  // ---- filter + sort
  const all = useMemo(() => Object.values(rows), [rows]);
  const base = useMemo(() => {
    const s = q.trim().toUpperCase().replace(/[\s/]/g, "");
    return all.filter((r) => (!s || r.symbol.includes(s) || r.label.toUpperCase().replace(/[\s/]/g, "").includes(s)) && (r.market === "forex" || prefs.minVol === 0 || (r.volume24h ?? 0) >= prefs.minVol));
  }, [all, q, prefs.minVol]);
  const preset = PRESETS.find((p) => p.id === prefs.preset) ?? PRESETS[0];
  const counts = useMemo(() => Object.fromEntries(PRESETS.map((p) => [p.id, base.filter(p.test).length])), [base]);
  const shown = useMemo(() => {
    const s = sort ?? preset.sort ?? { key: "volume24h" as SortKey, dir: -1 as const };
    const val = (r: Row) => (s.key === "symbol" ? r.symbol : (r[s.key] as number | undefined));
    return base.filter(preset.test).sort((a, b) => {
      const x = val(a);
      const y = val(b);
      if (x === undefined && y === undefined) return a.symbol.localeCompare(b.symbol);
      if (x === undefined) return 1;
      if (y === undefined) return -1;
      if (typeof x === "string" || typeof y === "string") return String(x).localeCompare(String(y)) * s.dir;
      return (x - y) * s.dir || a.symbol.localeCompare(b.symbol);
    });
  }, [base, preset, sort]);

  // ---- actions
  const watched = useMemo(() => new Set(lists[0]?.symbols ?? []), [lists]);
  const toggleWatch = (id: string) => {
    const cur = loadWatchlists();
    const first = cur[0];
    const symbols = first.symbols.includes(id) ? first.symbols.filter((s) => s !== id) : [...first.symbols, id];
    const next = [{ ...first, symbols }, ...cur.slice(1)];
    saveWatchlists(next);
    setLists(next);
  };
  const openChart = useCallback(
    (id: string) => {
      try {
        const s = JSON.parse(localStorage.getItem(MARKETS_KEY) ?? "null");
        if (s?.charts?.length) {
          const i = Math.min(s.active ?? 0, s.charts.length - 1);
          s.charts[i] = { ...s.charts[i], symbol: id, interval: prefs.tf };
          localStorage.setItem(MARKETS_KEY, JSON.stringify(s));
        } else {
          localStorage.setItem(MARKETS_KEY, JSON.stringify({ layout: "1", active: 0, charts: [{ symbol: id, interval: prefs.tf }] }));
        }
      } catch {
        // ignore: the chart opens with its saved symbol
      }
      router.push("/");
    },
    [prefs.tf, router],
  );

  const head = (key: SortKey, label: string, cls = "text-right") => {
    const active = (sort ?? preset.sort)?.key === key;
    const dir = (sort ?? preset.sort)?.dir;
    return (
      <th className={`cursor-pointer select-none px-2 py-2 font-medium hover:text-zinc-200 ${cls} ${active ? "text-zinc-100" : ""}`} onClick={() => setSort({ key, dir: active && dir === -1 ? 1 : -1 })}>
        {label}
        {active ? (dir === -1 ? " ↓" : " ↑") : ""}
      </th>
    );
  };
  const showCrypto = prefs.market !== "forex";

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Screener</h1>
        <span className="text-xs text-zinc-500">Scan crypto and forex for moves, trends and setups. Click a row to open its chart.</span>
        <div className="ml-auto flex items-center gap-3 text-xs text-zinc-500">
          {scanning ? (
            <span className="flex items-center gap-2">
              <span className="h-1.5 w-24 overflow-hidden rounded bg-zinc-800">
                <span className="block h-full bg-emerald-500 transition-all" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
              </span>
              Scanning {progress.done}/{progress.total}
            </span>
          ) : (
            updated && <span>Updated {new Date(updated).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
          )}
          <button onClick={() => setNonce((n) => n + 1)} disabled={scanning} className="rounded border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 hover:bg-zinc-900 disabled:opacity-50">
            Rescan
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Seg label="Market" value={prefs.market} onChange={(market) => setPrefs({ market })} options={[{ v: "both", l: "All" }, { v: "crypto", l: "Crypto" }, { v: "forex", l: "Forex" }]} />
        <Seg label="Timeframe" value={prefs.tf} onChange={(tf) => setPrefs({ tf })} options={[{ v: "1h", l: "1h" }, { v: "4h", l: "4h" }, { v: "1d", l: "1D" }]} />
        {showCrypto && (
          <>
            <select aria-label="Crypto pairs to scan" value={prefs.top} onChange={(e) => setPrefs({ top: Number(e.target.value) })} className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-300">
              {[50, 100, 200].map((n) => (
                <option key={n} value={n}>
                  Top {n} crypto by volume
                </option>
              ))}
            </select>
            <select aria-label="Minimum volume" value={prefs.minVol} onChange={(e) => setPrefs({ minVol: Number(e.target.value) })} className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-300">
              <option value={0}>Any volume</option>
              <option value={10e6}>Volume over $10M</option>
              <option value={50e6}>Volume over $50M</option>
              <option value={100e6}>Volume over $100M</option>
            </select>
          </>
        )}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search pair…" aria-label="Search pair" className="ml-auto w-44 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-600" />
      </div>

      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Presets">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            role="tab"
            aria-selected={preset.id === p.id}
            onClick={() => {
              setPrefs({ preset: p.id });
              setSort(null);
            }}
            title={p.help}
            className={`rounded-full border px-3 py-1 text-xs ${preset.id === p.id ? "border-emerald-600 bg-emerald-600/15 text-emerald-300" : "border-zinc-800 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"}`}
          >
            {p.label} <span className="ml-0.5 text-zinc-500">{counts[p.id] ?? 0}</span>
          </button>
        ))}
      </div>
      <p className="text-xs text-zinc-500">
        {preset.help} Readings use {prefs.tf === "1d" ? "daily" : prefs.tf} candles.
      </p>

      {error && <div className="rounded border border-amber-900/50 bg-amber-950/20 px-3 py-2 text-xs text-amber-200/80">{error}</div>}

      <div className="overflow-x-auto rounded-lg border border-zinc-800">
        <table className="w-full min-w-[1000px] text-sm">
          <thead className="bg-zinc-950 text-xs text-zinc-500">
            <tr className="border-b border-zinc-800">
              <th className="w-8 px-2 py-2" aria-label="Watchlist" />
              {head("symbol", "Pair", "text-left")}
              {head("price", "Price")}
              {head("chg24h", "24h")}
              {head("chg7d", "7d")}
              {showCrypto && head("volume24h", "Volume 24h")}
              {showCrypto && head("relVol", "Rel. vol")}
              {head("rsi", "RSI 14")}
              <th className="px-2 py-2 text-left font-medium">Trend</th>
              {head("atrPct", "ATR %")}
              {head("fromHigh", "vs 20-bar high")}
              <th className="px-2 py-2 text-left font-medium">Signals</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} onClick={() => openChart(r.id)} className="cursor-pointer border-b border-zinc-900 hover:bg-zinc-900/60" data-symbol={r.symbol}>
                <td className="px-2 py-1.5 text-center">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleWatch(r.id);
                    }}
                    aria-label={watched.has(r.id) ? `Remove ${r.label} from watchlist` : `Add ${r.label} to watchlist`}
                    title={watched.has(r.id) ? `In ${lists[0]?.name ?? "watchlist"}` : `Add to ${lists[0]?.name ?? "watchlist"}`}
                    className={watched.has(r.id) ? "text-amber-400" : "text-zinc-600 hover:text-amber-300"}
                  >
                    {watched.has(r.id) ? "★" : "☆"}
                  </button>
                </td>
                <td className="px-2 py-1.5">
                  <div className="font-medium">{r.label}</div>
                  <div className="text-[10px] uppercase text-zinc-500">{r.market}</div>
                </td>
                <td className="px-2 py-1.5 text-right font-mono">{formatPrice(r.price)}</td>
                <td className={`px-2 py-1.5 text-right font-mono ${tone(r.chg24h)}`}>{pct(r.chg24h)}</td>
                <td className={`px-2 py-1.5 text-right font-mono ${tone(r.chg7d)}`}>{pct(r.chg7d)}</td>
                {showCrypto && <td className="px-2 py-1.5 text-right font-mono text-zinc-300">{r.volume24h ? usdShort(r.volume24h) : "-"}</td>}
                {showCrypto && <td className={`px-2 py-1.5 text-right font-mono ${r.relVol !== undefined && r.relVol >= 2 ? "text-sky-400" : "text-zinc-400"}`}>{r.relVol !== undefined ? `${r.relVol.toFixed(1)}x` : "-"}</td>}
                <td className="px-2 py-1.5 text-right">
                  {r.rsi !== undefined ? (
                    <div className="flex items-center justify-end gap-2">
                      <div className="relative h-1.5 w-12 rounded bg-zinc-800">
                        <div className="absolute inset-y-0 left-[30%] right-[30%] bg-zinc-700" />
                        <div className={`absolute top-1/2 h-2.5 w-1 -translate-y-1/2 rounded ${r.rsi < 30 ? "bg-emerald-400" : r.rsi > 70 ? "bg-red-400" : "bg-zinc-300"}`} style={{ left: `calc(${r.rsi}% - 2px)` }} />
                      </div>
                      <span className={`w-8 font-mono ${r.rsi < 30 ? "text-emerald-400" : r.rsi > 70 ? "text-red-400" : "text-zinc-300"}`}>{r.rsi.toFixed(0)}</span>
                    </div>
                  ) : (
                    "-"
                  )}
                </td>
                <td className="px-2 py-1.5">
                  <span className={`rounded px-1.5 py-0.5 text-[11px] ${r.trend === "up" ? "bg-emerald-900/50 text-emerald-300" : r.trend === "down" ? "bg-red-900/50 text-red-300" : "bg-zinc-800 text-zinc-400"}`}>
                    {r.trend === "up" ? "Up" : r.trend === "down" ? "Down" : "Mixed"}
                  </span>
                </td>
                <td className="px-2 py-1.5 text-right font-mono text-zinc-400">{r.atrPct !== undefined ? `${r.atrPct.toFixed(2)}%` : "-"}</td>
                <td className={`px-2 py-1.5 text-right font-mono ${r.fromHigh !== undefined && r.fromHigh > 0 ? "text-emerald-400" : "text-zinc-400"}`}>{pct(r.fromHigh)}</td>
                <td className="px-2 py-1.5">
                  <div className="flex flex-wrap gap-1">
                    {r.signals.map((s) => (
                      <span key={s} className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] ${s === "volSpike" ? "bg-sky-900/50 text-sky-300" : BULLISH.includes(s) ? "bg-emerald-900/40 text-emerald-300" : "bg-red-900/40 text-red-300"}`}>
                        {SIGNAL_LABEL[s]}
                      </span>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <div className="p-8 text-center text-sm text-zinc-500">{scanning ? "Scanning…" : "Nothing matches right now. Try another preset or timeframe."}</div>}
      </div>
      <p className="text-[11px] text-zinc-600">
        {shown.length} of {all.length} pairs shown{progress.failed > 0 ? ` · ${progress.failed} could not be loaded` : ""}. Crypto: Binance spot USDT pairs. Forex and metals: Yahoo Finance (delayed). Not financial advice.
      </p>
    </main>
  );
}
