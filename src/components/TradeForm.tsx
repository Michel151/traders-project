"use client";

import { useState } from "react";
import { newId, type Market, type Side, type Trade } from "@/lib/journal";
import SymbolPicker from "./journal/SymbolPicker";

const MARKETS: Market[] = ["forex", "crypto"];
const EMOTIONS = ["Calm", "Confident", "FOMO", "Fearful", "Greedy", "Revenge", "Bored"];

const field = "w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-sm outline-none focus:border-emerald-600";
const label = "mb-1 block text-xs text-zinc-400";

function nowLocal() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}
const num = (v: FormDataEntryValue | null) => (v === null || v === "" ? undefined : Number(v));
const str = (v: FormDataEntryValue | null) => (v === null || v === "" ? undefined : String(v));

export default function TradeForm({ initial, draft, onSave, onCancel, defaultMarket = "forex" }: {
  initial?: Trade;
  /** Prefilled values for a new trade (e.g. from the position size calculator). */
  draft?: Partial<Trade>;
  defaultMarket?: Market;
  onSave: (t: Trade) => void;
  onCancel: () => void;
}) {
  const base: Partial<Trade> | undefined = initial ?? draft;
  const [side, setSide] = useState<Side>(base?.side ?? "long");
  const [market, setMarket] = useState<Market>(base?.market ?? defaultMarket);
  const [symbol, setSymbol] = useState(base?.symbol ?? "");
  const [symbolError, setSymbolError] = useState(false);

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!symbol.trim()) {
      setSymbolError(true);
      return;
    }
    const f = new FormData(e.currentTarget);
    const opened = str(f.get("openedAt"));
    const closed = str(f.get("closedAt"));
    onSave({
      ...initial, // keep fields this form doesn't show (screenshots, checklist, account, ...)
      id: initial?.id ?? newId(),
      source: initial?.source ?? "manual",
      externalId: initial?.externalId,
      market,
      symbol: symbol.toUpperCase().trim(),
      side,
      entryPrice: Number(f.get("entryPrice")),
      exitPrice: num(f.get("exitPrice")),
      quantity: Number(f.get("quantity")),
      stopLoss: num(f.get("stopLoss")),
      takeProfit: num(f.get("takeProfit")),
      fees: num(f.get("fees")),
      pnl: num(f.get("pnl")),
      openedAt: opened ? new Date(opened).toISOString() : new Date().toISOString(),
      closedAt: closed ? new Date(closed).toISOString() : undefined,
      strategy: str(f.get("strategy")),
      timeframe: str(f.get("timeframe")),
      analysis: str(f.get("analysis")),
      emotion: str(f.get("emotion")),
      mistakes: str(f.get("mistakes")),
      rating: num(f.get("rating")),
      tags: String(f.get("tags") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
      screenshotUrl: str(f.get("screenshotUrl")),
      riskAmount: initial?.riskAmount ?? draft?.riskAmount,
    });
  }

  const toLocal = (iso?: string) => {
    if (!iso) return "";
    const d = new Date(iso);
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
  };

  return (
    <form onSubmit={submit} className="space-y-4 rounded-lg border border-zinc-800 bg-zinc-950 p-4">
      <h2 className="font-semibold">{initial ? "Edit trade" : "New trade"}</h2>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div>
          <label className={label}>Market</label>
          <div className="flex gap-1">
            {MARKETS.map((m) => (
              <button
                type="button"
                key={m}
                onClick={() => setMarket(m)}
                className={`flex-1 rounded px-2 py-1.5 text-sm capitalize ${market === m ? "bg-zinc-700 text-zinc-50" : "bg-zinc-900 text-zinc-400"}`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className={label}>Symbol</label>
          <SymbolPicker
            value={symbol}
            market={market}
            onChange={(s, m) => {
              setSymbol(s);
              setMarket(m);
              setSymbolError(false);
            }}
            className={`${field} ${symbolError ? "border-red-600" : ""}`}
          />
          {symbolError && <p className="mt-1 text-xs text-red-400">Pick a pair</p>}
        </div>
        <div>
          <label className={label}>Side</label>
          <div className="flex gap-1">
            {(["long", "short"] as Side[]).map((s) => (
              <button
                type="button"
                key={s}
                onClick={() => setSide(s)}
                className={`flex-1 rounded px-2 py-1.5 text-sm capitalize ${
                  side === s ? (s === "long" ? "bg-emerald-700" : "bg-red-700") : "bg-zinc-900 text-zinc-400"
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className={label}>Quantity (lots / units)</label>
          <input name="quantity" type="number" step="any" required defaultValue={base?.quantity} className={field} />
        </div>
        <div>
          <label className={label}>Entry price</label>
          <input name="entryPrice" type="number" step="any" required defaultValue={base?.entryPrice} className={field} />
        </div>
        <div>
          <label className={label}>Exit price (empty if open)</label>
          <input name="exitPrice" type="number" step="any" defaultValue={base?.exitPrice} className={field} />
        </div>
        <div>
          <label className={label}>Stop loss</label>
          <input name="stopLoss" type="number" step="any" defaultValue={base?.stopLoss} className={field} />
        </div>
        <div>
          <label className={label}>Take profit</label>
          <input name="takeProfit" type="number" step="any" defaultValue={base?.takeProfit} className={field} />
        </div>
        <div>
          <label className={label}>Opened</label>
          <input name="openedAt" type="datetime-local" defaultValue={toLocal(base?.openedAt) || nowLocal()} className={field} />
        </div>
        <div>
          <label className={label}>Closed</label>
          <input name="closedAt" type="datetime-local" defaultValue={toLocal(base?.closedAt)} className={field} />
        </div>
        <div>
          <label className={label}>Fees / commission</label>
          <input name="fees" type="number" step="any" defaultValue={base?.fees} className={field} />
        </div>
        <div>
          <label className={label}>Realised P/L (optional override)</label>
          <input name="pnl" type="number" step="any" defaultValue={base?.pnl} placeholder="From broker" className={field} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div>
          <label className={label}>Strategy / setup</label>
          <input name="strategy" defaultValue={base?.strategy} placeholder="Breakout, SMC, S/R…" className={field} />
        </div>
        <div>
          <label className={label}>Timeframe</label>
          <input name="timeframe" defaultValue={base?.timeframe} placeholder="H1" className={field} />
        </div>
        <div>
          <label className={label}>Emotion</label>
          <select name="emotion" defaultValue={base?.emotion ?? ""} className={field}>
            <option value="">-</option>
            {EMOTIONS.map((e) => <option key={e}>{e}</option>)}
          </select>
        </div>
        <div>
          <label className={label}>Execution rating (1-5)</label>
          <input name="rating" type="number" min={1} max={5} defaultValue={base?.rating} className={field} />
        </div>
      </div>

      <div>
        <label className={label}>Analysis (why you took it, confluences, news)</label>
        <textarea name="analysis" rows={3} defaultValue={base?.analysis} className={field} />
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <div className="md:col-span-1">
          <label className={label}>Mistakes / lessons</label>
          <input name="mistakes" defaultValue={base?.mistakes} className={field} />
        </div>
        <div>
          <label className={label}>Tags (comma separated)</label>
          <input name="tags" defaultValue={base?.tags?.join(", ")} placeholder="london, a+ setup" className={field} />
        </div>
        <div>
          <label className={label}>Chart screenshot URL</label>
          <input name="screenshotUrl" type="url" defaultValue={base?.screenshotUrl} placeholder="https://www.tradingview.com/x/…" className={field} />
        </div>
      </div>

      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded px-3 py-1.5 text-sm text-zinc-400 hover:bg-zinc-900">
          Cancel
        </button>
        <button className="rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium hover:bg-emerald-500">Save trade</button>
      </div>
    </form>
  );
}
