"use client";

import { useEffect, useMemo, useState } from "react";
import type { Market, Trade } from "@/lib/journal";
import { calcRisk, conversionSymbol, defaultContractSize, quoteOf } from "@/lib/risk";
import { XIcon } from "../icons";
import SymbolPicker from "./SymbolPicker";

const field = "w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm outline-none focus:border-emerald-600";
const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (s: string) => (s.trim() === "" ? NaN : Number(s));

function yahooTicker(symbol: string) {
  const s = symbol.toUpperCase().replace(/[^A-Z]/g, "");
  if (s.startsWith("XAU")) return "GC=F";
  if (s.startsWith("XAG")) return "SI=F";
  return `${s.slice(0, 6)}=X`;
}

async function livePrice(symbol: string, market: Market): Promise<number | null> {
  try {
    if (market === "crypto") {
      const r = await fetch(`https://data-api.binance.vision/api/v3/ticker/price?symbol=${symbol.replace(/[^A-Z0-9]/gi, "").toUpperCase()}`);
      const j = await r.json();
      return Number(j.price) || null;
    }
    const r = await fetch(`/api/yahoo/quotes?symbols=${encodeURIComponent(yahooTicker(symbol))}`);
    const j = (await r.json()) as { last: number }[];
    return j[0]?.last ?? null;
  } catch {
    return null;
  }
}

/** Lot size / position size calculator. */
export default function RiskCalculator({
  balance,
  defaultRiskPct = 1,
  defaultMarket,
  onClose,
  onCreateTrade,
}: {
  balance: number;
  defaultRiskPct?: number;
  defaultMarket: Market;
  onClose: () => void;
  onCreateTrade: (draft: Partial<Trade>) => void;
}) {
  const [market, setMarket] = useState<Market>(defaultMarket);
  const [symbol, setSymbol] = useState(defaultMarket === "forex" ? "EURUSD" : "BTCUSDT");
  const [bal, setBal] = useState(balance ? String(Math.round(balance * 100) / 100) : "");
  const [riskMode, setRiskMode] = useState<"percent" | "amount">("percent");
  const [risk, setRisk] = useState(String(defaultRiskPct));
  const [entry, setEntry] = useState("");
  const [stop, setStop] = useState("");
  const [target, setTarget] = useState("");
  const [contract, setContract] = useState("");
  const [rate, setRate] = useState("");
  const [loadingPrice, setLoadingPrice] = useState(false);

  // When the pair changes: fetch the live price for the entry and, for crosses, the quote->USD rate.
  useEffect(() => {
    if (symbol.length < 6) return;
    let alive = true;
    const conv = market === "forex" ? conversionSymbol(symbol) : null;
    (async () => {
      setLoadingPrice(true);
      const [p, r] = await Promise.all([
        livePrice(symbol, market),
        conv ? fetch(`/api/yahoo/quotes?symbols=${encodeURIComponent(conv)}`).then((x) => x.json()).then((j: { last: number }[]) => j[0]?.last ?? null).catch(() => null) : Promise.resolve(null),
      ]);
      if (!alive) return;
      setLoadingPrice(false);
      if (p) setEntry(String(p));
      setRate(r ? String(r) : "");
    })();
    return () => {
      alive = false;
    };
  }, [symbol, market]);

  const res = useMemo(
    () =>
      calcRisk({
        market,
        symbol,
        balance: num(bal) || 0,
        riskMode,
        risk: num(risk),
        entry: num(entry),
        stop: num(stop),
        target: target ? num(target) : undefined,
        contractSize: contract ? num(contract) : undefined,
        quoteToUsd: rate ? num(rate) : undefined,
      }),
    [market, symbol, bal, riskMode, risk, entry, stop, target, contract, rate],
  );
  const needsRate = market === "forex" && !!conversionSymbol(symbol);
  const ok = !res.error && (market === "crypto" ? res.units > 0 : (res.lots ?? 0) > 0);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onMouseDown={onClose}>
      <div className="w-full max-w-3xl overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center border-b border-zinc-800 px-4 py-3">
          <h2 className="font-semibold">Position size calculator</h2>
          <span className="ml-2 text-xs text-zinc-500">account in USD</span>
          <button onClick={onClose} aria-label="Close" className="ml-auto rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100">
            <XIcon />
          </button>
        </div>
        <div className="grid gap-4 p-4 md:grid-cols-2">
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="flex gap-1">
                {(["forex", "crypto"] as Market[]).map((m) => (
                  <button
                    key={m}
                    onClick={() => {
                      setMarket(m);
                      setSymbol(m === "forex" ? "EURUSD" : "BTCUSDT");
                      setStop("");
                      setTarget("");
                    }}
                    className={`flex-1 rounded px-2 py-1.5 text-sm capitalize ${market === m ? "bg-zinc-700 text-zinc-50" : "bg-zinc-950 text-zinc-400"}`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <SymbolPicker
                key={market}
                value={symbol}
                market={market}
                onChange={(s, m) => {
                  if (m !== market) setMarket(m);
                  setSymbol(s);
                }}
                className={field}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-zinc-400">
                Account balance ($)
                <input type="number" step="any" value={bal} onChange={(e) => setBal(e.target.value)} className={`${field} mt-1`} />
              </label>
              <label className="text-xs text-zinc-400">
                <span className="flex items-center gap-2">
                  Risk
                  <button onClick={() => setRiskMode(riskMode === "percent" ? "amount" : "percent")} className="rounded bg-zinc-800 px-1.5 text-[11px] text-zinc-300 hover:bg-zinc-700">
                    {riskMode === "percent" ? "% of balance" : "$ amount"} ⇄
                  </button>
                </span>
                <input type="number" step="any" value={risk} onChange={(e) => setRisk(e.target.value)} className={`${field} mt-1`} />
              </label>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="text-xs text-zinc-400">
                Entry {loadingPrice && <span className="text-zinc-600">…</span>}
                <input type="number" step="any" value={entry} onChange={(e) => setEntry(e.target.value)} className={`${field} mt-1`} />
              </label>
              <label className="text-xs text-zinc-400">
                Stop loss
                <input type="number" step="any" value={stop} onChange={(e) => setStop(e.target.value)} className={`${field} mt-1 border-red-900`} />
              </label>
              <label className="text-xs text-zinc-400">
                Take profit
                <input type="number" step="any" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="optional" className={`${field} mt-1 border-emerald-900`} />
              </label>
            </div>
            {market === "forex" && (
              <details className="text-xs text-zinc-400">
                <summary className="cursor-pointer text-zinc-500 hover:text-zinc-300">Advanced</summary>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <label>
                    Contract size (units per lot)
                    <input type="number" step="any" value={contract} onChange={(e) => setContract(e.target.value)} placeholder={String(defaultContractSize(symbol))} className={`${field} mt-1`} />
                  </label>
                  {needsRate && (
                    <label>
                      {quoteOf(symbol)} → USD rate
                      <input type="number" step="any" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="auto" className={`${field} mt-1`} />
                    </label>
                  )}
                </div>
              </details>
            )}
            <p className="text-[11px] text-zinc-500">Entry fills with the live price. Stop and target decide long or short.</p>
          </div>

          <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-4">
            {res.error && <div className="mb-3 rounded bg-amber-950/50 p-2 text-xs text-amber-300">{res.error}</div>}
            <div className="text-xs text-zinc-500">{market === "forex" ? "Position size" : "Position size (coins)"}</div>
            <div className="font-mono text-3xl text-emerald-400">
              {market === "forex" ? (res.lots !== undefined ? `${res.lots.toFixed(2)} lots` : "-") : res.units ? res.units.toPrecision(6) : "-"}
            </div>
            {market === "forex" && res.lots !== undefined && (
              <div className="text-xs text-zinc-500">
                {Math.round(res.units).toLocaleString()} units · {(res.lots * 10).toFixed(1)} mini · {(res.lots * 100).toFixed(0)} micro
              </div>
            )}
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <dt className="text-zinc-500">Direction</dt>
              <dd className={`text-right capitalize ${res.side === "long" ? "text-emerald-400" : "text-red-400"}`}>{num(stop) > 0 ? res.side : "-"}</dd>
              <dt className="text-zinc-500">Risk</dt>
              <dd className="text-right font-mono text-red-400">{ok ? usd(res.actualRisk) : usd(res.riskAmount || 0)}</dd>
              {res.stopPips !== undefined && (
                <>
                  <dt className="text-zinc-500">Stop distance</dt>
                  <dd className="text-right font-mono">{res.stopPips.toFixed(1)} pips</dd>
                  <dt className="text-zinc-500">Pip value (1 lot)</dt>
                  <dd className="text-right font-mono">{res.pipValuePerLot !== undefined ? usd(res.pipValuePerLot) : "-"}</dd>
                </>
              )}
              {market === "crypto" && (
                <>
                  <dt className="text-zinc-500">Stop distance</dt>
                  <dd className="text-right font-mono">{num(entry) > 0 ? `${((res.stopDistance / num(entry)) * 100).toFixed(2)}%` : "-"}</dd>
                </>
              )}
              <dt className="text-zinc-500">Reward</dt>
              <dd className="text-right font-mono text-emerald-400">{res.reward !== undefined && ok ? usd(res.reward) : "-"}</dd>
              <dt className="text-zinc-500">Risk : reward</dt>
              <dd className={`text-right font-mono ${res.rr !== undefined && res.rr < 1 ? "text-amber-400" : ""}`}>{res.rr !== undefined ? `1 : ${res.rr.toFixed(2)}` : "-"}</dd>
              <dt className="text-zinc-500">Position value</dt>
              <dd className="text-right font-mono">{ok ? usd(res.notional) : "-"}</dd>
              <dt className="text-zinc-500">Leverage used</dt>
              <dd className={`text-right font-mono ${res.leverage > 20 ? "text-amber-400" : ""}`}>{ok && res.leverage ? `${res.leverage.toFixed(1)}x` : "-"}</dd>
            </dl>
            <button
              disabled={!ok}
              onClick={() =>
                onCreateTrade({
                  market,
                  symbol,
                  side: res.side,
                  entryPrice: num(entry),
                  stopLoss: num(stop),
                  takeProfit: target ? num(target) : undefined,
                  quantity: market === "forex" ? res.lots! : Number(res.units.toPrecision(6)),
                  riskAmount: Math.round(res.actualRisk * 100) / 100,
                })
              }
              className="mt-4 w-full rounded bg-emerald-600 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-40"
            >
              Log this trade in the journal
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
