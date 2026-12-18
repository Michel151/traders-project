"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Market } from "@/lib/journal";
import { allBinanceSymbols } from "@/lib/usePrices";

type Option = { symbol: string; label: string; market: Market; group: string };

const CCY = ["EUR", "GBP", "AUD", "NZD", "USD", "CAD", "CHF", "JPY"];
// The 28 majors and crosses, in market-convention order (base currency first)
const MAJORS_CROSSES = CCY.flatMap((a, i) => CCY.slice(i + 1).map((b) => `${a}${b}`));
const EXOTICS = ["USDSGD", "USDHKD", "USDZAR", "USDMXN", "USDTRY", "USDCNH", "USDNOK", "USDSEK", "USDPLN", "USDTHB", "USDIDR", "EURTRY", "EURNOK", "EURSEK", "EURPLN"];
const METALS: Option[] = [
  { symbol: "XAUUSD", label: "XAU/USD · Gold", market: "forex", group: "Metals" },
  { symbol: "XAGUSD", label: "XAG/USD · Silver", market: "forex", group: "Metals" },
  { symbol: "XPTUSD", label: "XPT/USD · Platinum", market: "forex", group: "Metals" },
];
const POPULAR_CRYPTO = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT", "DOGEUSDT", "ADAUSDT", "AVAXUSDT", "LINKUSDT", "SUIUSDT", "PEPEUSDT", "TONUSDT"];

const MAJORS = new Set(["EURUSD", "GBPUSD", "AUDUSD", "NZDUSD", "USDJPY", "USDCAD", "USDCHF"]);
const fx = (s: string, group: string): Option => ({ symbol: s, label: `${s.slice(0, 3)}/${s.slice(3)}`, market: "forex", group });
const FOREX: Option[] = [
  ...MAJORS_CROSSES.map((s) => fx(s, MAJORS.has(s) ? "Forex majors" : "Forex crosses")).sort((a, b) => (a.group === b.group ? 0 : a.group === "Forex majors" ? -1 : 1)),
  ...METALS,
  ...EXOTICS.map((s) => fx(s, "Forex exotics")),
];
const cryptoOpt = (s: string): Option => {
  const q = s.match(/(USDT|USDC|FDUSD)$/)?.[0] ?? "";
  return { symbol: s, label: `${s.slice(0, s.length - q.length)}/${q}`, market: "crypto", group: "Crypto" };
};

/** Searchable pair picker for the journal: forex majors/crosses/exotics, metals and every Binance USDT/USDC pair. */
export default function SymbolPicker({
  value,
  market,
  onChange,
  className = "",
}: {
  value: string;
  market: Market;
  onChange: (symbol: string, market: Market) => void;
  className?: string;
}) {
  const [q, setQ] = useState(value);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [binance, setBinance] = useState<string[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    allBinanceSymbols().then(setBinance);
  }, []);
  useEffect(() => {
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, []);

  const crypto = useMemo(() => {
    const all = new Set([...POPULAR_CRYPTO, ...binance]);
    return [...all].map(cryptoOpt);
  }, [binance]);

  const results = useMemo(() => {
    const s = q.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    const own = market === "forex" ? FOREX : crypto;
    if (!s) return own.slice(0, market === "forex" ? 40 : 30);
    // search both markets, the selected market first; picking sets the market
    const pool = [...own, ...(market === "forex" ? crypto : FOREX)];
    const score = (o: Option) => (o.symbol === s ? 0 : o.symbol.startsWith(s) ? 1 : o.label.replace(/\W/g, "").toUpperCase().includes(s) ? 2 : 9);
    return pool
      .map((o) => [o, score(o)] as const)
      .filter(([, sc]) => sc < 9)
      .sort((a, b) => Number(a[0].market !== market) - Number(b[0].market !== market) || a[1] - b[1] || a[0].symbol.length - b[0].symbol.length)
      .slice(0, 40)
      .map(([o]) => o);
  }, [q, market, crypto]);

  const typed = q.trim().toUpperCase().replace(/\s+/g, "");
  const showCustom = typed.length >= 3 && !results.some((o) => o.symbol === typed);

  function pick(o: { symbol: string; market: Market }) {
    setQ(o.symbol);
    onChange(o.symbol, o.market);
    setOpen(false);
  }

  function onKey(e: React.KeyboardEvent) {
    const n = results.length + (showCustom ? 1 : 0);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(n - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter" && open) {
      e.preventDefault();
      if (active < results.length) pick(results[active]);
      else if (showCustom) pick({ symbol: typed, market });
    } else if (e.key === "Escape") setOpen(false);
  }

  useEffect(() => {
    list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  return (
    <div ref={box} className="relative">
      <input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setActive(0);
          onChange(e.target.value.trim().toUpperCase(), market);
        }}
        onFocus={(e) => {
          setOpen(true);
          e.target.select();
        }}
        onKeyDown={onKey}
        placeholder={market === "forex" ? "Search pair, e.g. EURUSD or gold" : "Search coin, e.g. BTC"}
        role="combobox"
        aria-expanded={open}
        aria-controls="symbol-picker-list"
        aria-label="Symbol"
        autoComplete="off"
        spellCheck={false}
        className={className}
      />
      {open && (
        <ul ref={list} id="symbol-picker-list" role="listbox" className="absolute z-30 mt-1 max-h-72 w-full min-w-64 overflow-y-auto rounded-md border border-zinc-700 bg-zinc-900 py-1 text-sm shadow-2xl">
          {results.map((o, i) => {
            const header = i === 0 || results[i - 1].group !== o.group ? o.group : null;
            return (
              <li key={o.symbol}>
                {header && <div className="px-3 pb-0.5 pt-2 text-[10px] uppercase tracking-wide text-zinc-500">{header}</div>}
                <button
                  type="button"
                  data-i={i}
                  role="option"
                  aria-selected={i === active}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(o)}
                  className={`flex w-full items-center justify-between px-3 py-1.5 text-left ${i === active ? "bg-zinc-800" : ""}`}
                >
                  <span className="font-medium">{o.label}</span>
                  <span className="font-mono text-xs text-zinc-500">{o.symbol}</span>
                </button>
              </li>
            );
          })}
          {showCustom && (
            <li>
              <button
                type="button"
                data-i={results.length}
                onMouseEnter={() => setActive(results.length)}
                onClick={() => pick({ symbol: typed, market })}
                className={`w-full px-3 py-1.5 text-left text-zinc-300 ${active === results.length ? "bg-zinc-800" : ""}`}
              >
                Use “{typed}” <span className="text-xs text-zinc-500">(custom / broker symbol)</span>
              </button>
            </li>
          )}
          {!results.length && !showCustom && <li className="px-3 py-3 text-center text-zinc-500">Type at least 3 letters</li>}
        </ul>
      )}
    </div>
  );
}
