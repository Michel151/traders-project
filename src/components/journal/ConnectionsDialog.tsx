"use client";

import { useState } from "react";
import { EXCHANGES, mask, type Connection, type ExchangeId } from "@/lib/connections";
import { newId } from "@/lib/journal";
import { XIcon } from "../icons";

const field = "w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm outline-none focus:border-emerald-600";

function ago(ms?: number) {
  if (!ms) return "never";
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return new Date(ms).toLocaleDateString();
}

export default function ConnectionsDialog({
  connections,
  onChange,
  onSync,
  syncing,
  onClose,
}: {
  connections: Connection[];
  onChange: (list: Connection[]) => void;
  onSync: (c: Connection) => void;
  syncing: string | null;
  onClose: () => void;
}) {
  const [adding, setAdding] = useState(connections.length === 0);
  const [exchange, setExchange] = useState<ExchangeId>("binance-futures");
  const [label, setLabel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [symbols, setSymbols] = useState("");
  const [readOnlyOk, setReadOnlyOk] = useState(false);
  const [checks, setChecks] = useState<{ name: string; ok: boolean; message: string }[] | "loading" | null>(null);

  async function testConnection() {
    setChecks("loading");
    try {
      const res = await fetch("/api/sync", { cache: "no-store" });
      setChecks((await res.json()).checks);
    } catch {
      setChecks([{ name: "TradeDesk server", ok: false, message: "The app's own server did not answer. Is npm run dev still running?" }]);
    }
  }

  function add(e: React.FormEvent) {
    e.preventDefault();
    const c: Connection = {
      id: newId(),
      exchange,
      label: label.trim() || EXCHANGES[exchange].name.split(" ")[0],
      apiKey: apiKey.trim(),
      apiSecret: apiSecret.trim(),
      symbols: symbols
        .split(/[\s,]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean),
    };
    onChange([...connections, c]);
    setAdding(false);
    setLabel("");
    setApiKey("");
    setApiSecret("");
    setSymbols("");
    setReadOnlyOk(false);
    onSync(c);
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onMouseDown={onClose}>
      <div className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center border-b border-zinc-800 px-4 py-3">
          <h2 className="font-semibold">Exchange connections</h2>
          <button onClick={onClose} aria-label="Close" className="ml-auto rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100">
            <XIcon />
          </button>
        </div>
        <div className="space-y-3 overflow-y-auto p-4">
          {connections.map((c) => (
            <div key={c.id} className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
              <div className="flex items-center gap-2">
                <div>
                  <div className="font-medium">{c.label}</div>
                  <div className="text-xs text-zinc-500">
                    {EXCHANGES[c.exchange].name} · key {mask(c.apiKey)}
                  </div>
                </div>
                <div className="ml-auto flex items-center gap-2">
                  <button
                    onClick={() => onSync(c)}
                    disabled={!!syncing}
                    className="rounded bg-emerald-600 px-3 py-1 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {syncing === c.id ? "Syncing…" : "Sync now"}
                  </button>
                  <button
                    onClick={() => onChange(connections.filter((x) => x.id !== c.id))}
                    title="Remove this connection (synced trades stay in the journal)"
                    className="rounded px-2 py-1 text-sm text-zinc-500 hover:bg-zinc-800 hover:text-red-400"
                  >
                    Remove
                  </button>
                </div>
              </div>
              <div className="mt-2 text-xs text-zinc-500">
                Last sync: {ago(c.lastSync)}
                {c.lastResult && <span className="text-zinc-400"> · {c.lastResult}</span>}
              </div>
              {c.lastError && <div className="mt-1 text-xs text-red-400">{c.lastError}</div>}
            </div>
          ))}

          {!adding && (
            <button onClick={() => setAdding(true)} className="w-full rounded-lg border border-dashed border-zinc-700 py-2 text-sm text-zinc-400 hover:border-emerald-600 hover:text-zinc-100">
              + Connect an exchange
            </button>
          )}

          {adding && (
            <form onSubmit={add} className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-950 p-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs text-zinc-400">
                  Exchange
                  <select value={exchange} onChange={(e) => setExchange(e.target.value as ExchangeId)} className={`${field} mt-1`}>
                    {(Object.keys(EXCHANGES) as ExchangeId[]).map((x) => (
                      <option key={x} value={x}>
                        {EXCHANGES[x].name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs text-zinc-400">
                  Name
                  <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Binance main" className={`${field} mt-1`} />
                </label>
              </div>
              <ol className="list-decimal space-y-0.5 rounded bg-zinc-900 p-3 pl-7 text-xs text-zinc-400">
                {EXCHANGES[exchange].help.map((h) => (
                  <li key={h}>{h}</li>
                ))}
                <li>Imports closed trades from the {EXCHANGES[exchange].history}.</li>
              </ol>
              <label className="block text-xs text-zinc-400">
                API key
                <input required value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off" spellCheck={false} className={`${field} mt-1 font-mono`} />
              </label>
              <label className="block text-xs text-zinc-400">
                API secret
                <input
                  required
                  type="password"
                  value={apiSecret}
                  onChange={(e) => setApiSecret(e.target.value)}
                  autoComplete="new-password"
                  spellCheck={false}
                  className={`${field} mt-1 font-mono`}
                />
              </label>
              {exchange === "binance-futures" && (
                <label className="block text-xs text-zinc-400">
                  Symbols (optional, found automatically if empty)
                  <input value={symbols} onChange={(e) => setSymbols(e.target.value)} placeholder="BTCUSDT, ETHUSDT" className={`${field} mt-1 font-mono`} />
                </label>
              )}
              <label className="flex items-start gap-2 text-xs text-amber-300">
                <input type="checkbox" checked={readOnlyOk} onChange={(e) => setReadOnlyOk(e.target.checked)} className="mt-0.5" />
                <span>
                  This is a <b>read-only</b> key (no trading, no withdrawals). I understand the key is saved in this browser only and is sent to the exchange
                  through this app&apos;s server when syncing.
                </span>
              </label>
              <div className="flex justify-end gap-2">
                {connections.length > 0 && (
                  <button type="button" onClick={() => setAdding(false)} className="rounded px-3 py-1.5 text-sm text-zinc-400 hover:bg-zinc-800">
                    Cancel
                  </button>
                )}
                <button disabled={!readOnlyOk || !apiKey.trim() || !apiSecret.trim()} className="rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-40">
                  Connect and sync
                </button>
              </div>
            </form>
          )}
          <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
            <div className="flex items-center gap-2">
              <span className="text-sm">Sync not working?</span>
              <button onClick={testConnection} disabled={checks === "loading"} className="ml-auto rounded border border-zinc-700 px-3 py-1 text-sm hover:bg-zinc-800 disabled:opacity-50">
                {checks === "loading" ? "Testing…" : "Test connection"}
              </button>
            </div>
            {Array.isArray(checks) && (
              <ul className="mt-2 space-y-1.5 text-xs">
                {checks.map((c) => (
                  <li key={c.name} className="flex gap-2">
                    <span className={c.ok ? "text-emerald-400" : "text-red-400"}>{c.ok ? "✓" : "✗"}</span>
                    <span>
                      <span className="text-zinc-200">{c.name}</span>: <span className="text-zinc-400">{c.message}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <p className="text-xs text-zinc-500">
            MT4 / MT5: use the free exporter in <code className="text-zinc-400">integrations/</code> and <b>Import CSV</b>. Synced trades are matched by id, so
            syncing again only adds new trades and never overwrites your notes.
          </p>
        </div>
      </div>
    </div>
  );
}
