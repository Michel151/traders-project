"use client";

// Compact screener for the Markets sidebar: pick a preset, click a pair, and the chart changes without leaving the page.
import { useEffect, useMemo, useState } from "react";
import { formatPrice } from "@/lib/binance";
import { FOREX_UNIVERSE, PRESETS, SIGNAL_LABEL, analyze, cryptoCandles, cryptoUniverse, forexCandles, pool, type Row, type ScanTf, type SortKey } from "@/lib/screener";

type Market = "crypto" | "forex";
type Prefs = { market: Market; tf: ScanTf; preset: string };
const PREFS_KEY = "tradedesk.screenerPanel.v1";
const DEFAULTS: Prefs = { market: "crypto", tf: "4h", preset: "all" };
const FRESH_MS = 5 * 60_000;

// kept between tab switches so going back to the list doesn't rescan
const cache = new Map<string, { at: number; rows: Row[] }>();

const pct = (n: number | undefined) => (n === undefined || !Number.isFinite(n) ? "-" : `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`);

async function scan(market: Market, tf: ScanTf, signal: AbortSignal, onRows: (r: Row[]) => void) {
  const out: Row[] = [];
  const jobs: (() => Promise<Row | null>)[] = [];
  if (market === "crypto") {
    for (const u of await cryptoUniverse(50)) {
      jobs.push(async () => {
        const a = analyze(await cryptoCandles(u.symbol, tf), true);
        return a ? { ...a, chg24h: u.chg24h, id: u.symbol, symbol: u.symbol, label: `${u.symbol.replace(/USDT$/, "")}/USDT`, market: "crypto", volume24h: u.volume } : null;
      });
    }
  } else {
    for (const f of FOREX_UNIVERSE) {
      jobs.push(async () => {
        const a = analyze(await forexCandles(f.id, tf), false);
        return a ? { ...a, id: f.id, symbol: f.symbol, label: f.label, market: "forex" } : null;
      });
    }
  }
  let last = 0;
  await pool(
    jobs,
    8,
    (j) => j(),
    (_j, r) => {
      if (r) out.push(r);
      if (Date.now() - last > 300) {
        last = Date.now();
        onRows([...out]);
      }
    },
    signal,
  );
  return out;
}

export default function ScreenerPanel({ selected, onSelect }: { selected: string; onSelect: (id: string) => void }) {
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULTS);
  const [ready, setReady] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- one-time restore from localStorage */
    try {
      setPrefsState({ ...DEFAULTS, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") });
    } catch {
      // keep defaults
    }
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const setPrefs = (p: Partial<Prefs>) =>
    setPrefsState((old) => {
      const next = { ...old, ...p };
      localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      return next;
    });

  useEffect(() => {
    if (!ready) return;
    const key = `${prefs.market}|${prefs.tf}`;
    const hit = cache.get(key);
    if (hit && nonce === 0 && Date.now() - hit.at < FRESH_MS) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- cached scan result
      setRows(hit.rows);
      return;
    }
    const ctrl = new AbortController();
    setBusy(true);
    setError(null);
    setRows([]);
    scan(prefs.market, prefs.tf, ctrl.signal, (r) => !ctrl.signal.aborted && setRows(r))
      .then((r) => {
        if (ctrl.signal.aborted) return;
        cache.set(key, { at: Date.now(), rows: r });
        setRows(r);
        if (!r.length) setError("No data came back. Try again in a moment.");
      })
      .catch((e) => !ctrl.signal.aborted && setError(`Scan failed (${e instanceof Error ? e.message : e}).`))
      .finally(() => !ctrl.signal.aborted && setBusy(false));
    return () => ctrl.abort();
  }, [ready, prefs.market, prefs.tf, nonce]);

  const preset = PRESETS.find((p) => p.id === prefs.preset) ?? PRESETS[0];
  const counts = useMemo(() => Object.fromEntries(PRESETS.map((p) => [p.id, rows.filter(p.test).length])), [rows]);
  const shown = useMemo(() => {
    const s = preset.sort ?? { key: (prefs.market === "crypto" ? "volume24h" : "symbol") as SortKey, dir: (prefs.market === "crypto" ? -1 : 1) as 1 | -1 };
    const val = (r: Row) => (s.key === "symbol" ? r.symbol : (r[s.key] as number | undefined));
    return rows.filter(preset.test).sort((a, b) => {
      const x = val(a);
      const y = val(b);
      if (x === undefined || y === undefined) return x === undefined ? 1 : -1;
      if (typeof x === "string" || typeof y === "string") return String(x).localeCompare(String(y)) * s.dir;
      return (x - y) * s.dir;
    });
  }, [rows, preset, prefs.market]);

  const seg = <T extends string>(value: T, opts: [T, string][], set: (v: T) => void) => (
    <div className="flex rounded-md border border-zinc-800 p-0.5">
      {opts.map(([v, l]) => (
        <button key={v} onClick={() => set(v)} className={`rounded px-2 py-0.5 text-[11px] ${value === v ? "bg-zinc-800 text-zinc-50" : "text-zinc-400 hover:text-zinc-100"}`}>
          {l}
        </button>
      ))}
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-2 border-b border-zinc-900 p-2">
        <div className="flex items-center justify-between gap-2">
          {seg(prefs.market, [["crypto", "Crypto"], ["forex", "Forex"]], (market) => setPrefs({ market }))}
          {seg(prefs.tf, [["1h", "1H"], ["4h", "4H"], ["1d", "1D"]], (tf) => setPrefs({ tf }))}
          <button onClick={() => setNonce((n) => n + 1)} disabled={busy} className="rounded px-1.5 py-0.5 text-[11px] text-zinc-400 hover:text-zinc-100 disabled:opacity-40" title="Scan again">
            {busy ? "…" : "↻"}
          </button>
        </div>
        <select value={preset.id} onChange={(e) => setPrefs({ preset: e.target.value })} className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-200" title={preset.help}>
          {PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label} ({counts[p.id] ?? 0})
            </option>
          ))}
        </select>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {error && <p className="p-3 text-xs text-red-400">{error}</p>}
        {!error && shown.length === 0 && <p className="p-3 text-xs text-zinc-500">{busy ? "Scanning…" : "Nothing matches this filter."}</p>}
        <ul>
          {shown.map((r) => (
            <li key={r.id}>
              <button onClick={() => onSelect(r.id)} className={`flex w-full items-center gap-2 border-b border-zinc-900 px-3 py-1.5 text-left text-xs hover:bg-zinc-900 ${selected === r.id ? "bg-zinc-900" : ""}`}>
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${r.trend === "up" ? "bg-emerald-500" : r.trend === "down" ? "bg-red-500" : "bg-zinc-600"}`} title={`Trend: ${r.trend}`} />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-zinc-100">{r.label}</span>
                  {r.signals.length > 0 && <span className="block truncate text-[10px] text-zinc-500">{r.signals.map((s) => SIGNAL_LABEL[s]).join(" · ")}</span>}
                </span>
                <span className="text-right tabular-nums">
                  <span className="block text-zinc-200">{formatPrice(r.price)}</span>
                  <span className={`block text-[10px] ${(r.chg24h ?? 0) >= 0 ? "text-emerald-400" : "text-red-400"}`}>{pct(r.chg24h)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
