"use client";

import { useMemo, useState } from "react";
import { newId, tradePnl, type Trade } from "@/lib/journal";
import { PLAYBOOK_TEMPLATES, type Playbook } from "@/lib/journalExtras";
import { closedTrades } from "@/lib/journalStats";

const field = "w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm outline-none focus:border-emerald-600";
const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function stats(list: Trade[]) {
  const closed = closedTrades(list);
  const wins = closed.filter((t) => t._pnl > 0).length;
  const net = closed.reduce((a, t) => a + t._pnl, 0);
  const gw = closed.filter((t) => t._pnl > 0).reduce((a, t) => a + t._pnl, 0);
  const gl = Math.abs(closed.filter((t) => t._pnl < 0).reduce((a, t) => a + t._pnl, 0));
  return { n: closed.length, wins, net, winRate: closed.length ? (wins / closed.length) * 100 : 0, pf: gl ? gw / gl : gw ? Infinity : 0 };
}

function Editor({ initial, onSave, onCancel, onDelete }: { initial: Playbook; onSave: (p: Playbook) => void; onCancel: () => void; onDelete?: () => void }) {
  const [p, setP] = useState(initial);
  const [rules, setRules] = useState(initial.rules.join("\n"));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!p.name.trim()) return;
        onSave({ ...p, name: p.name.trim(), rules: rules.split("\n").map((r) => r.trim()).filter(Boolean) });
      }}
      className="space-y-3 rounded-lg border border-emerald-900 bg-zinc-950 p-4"
    >
      <div className="grid grid-cols-3 gap-2">
        <label className="col-span-1 text-xs text-zinc-400">
          Setup name
          <input required value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} placeholder="e.g. London breakout" className={`${field} mt-1`} />
        </label>
        <label className="text-xs text-zinc-400">
          Market
          <select value={p.market ?? "both"} onChange={(e) => setP({ ...p, market: e.target.value as Playbook["market"] })} className={`${field} mt-1`}>
            <option value="both">Forex & crypto</option>
            <option value="forex">Forex</option>
            <option value="crypto">Crypto</option>
          </select>
        </label>
        <label className="text-xs text-zinc-400">
          Timeframe
          <input value={p.timeframe ?? ""} onChange={(e) => setP({ ...p, timeframe: e.target.value })} placeholder="H1" className={`${field} mt-1`} />
        </label>
      </div>
      <label className="block text-xs text-zinc-400">
        Description
        <input value={p.description ?? ""} onChange={(e) => setP({ ...p, description: e.target.value })} placeholder="What the setup is and when it works" className={`${field} mt-1`} />
      </label>
      <label className="block text-xs text-zinc-400">
        Entry rules (one per line). You tick these on each trade.
        <textarea value={rules} onChange={(e) => setRules(e.target.value)} rows={6} placeholder={"Trend on H4\nPullback to EMA 50\nRejection candle\nAt least 2R"} className={`${field} mt-1`} />
      </label>
      <div className="flex gap-2">
        {onDelete && (
          <button type="button" onClick={onDelete} className="rounded px-3 py-1.5 text-sm text-red-400 hover:bg-zinc-900">
            Delete
          </button>
        )}
        <button type="button" onClick={onCancel} className="ml-auto rounded px-3 py-1.5 text-sm text-zinc-400 hover:bg-zinc-900">
          Cancel
        </button>
        <button className="rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-500">Save playbook</button>
      </div>
    </form>
  );
}

/** Setup playbooks: rules, and how each setup performs (overall and when all rules were followed). */
export default function PlaybooksTab({
  playbooks,
  onChange,
  trades,
  onOpenSetup,
}: {
  playbooks: Playbook[];
  onChange: (p: Playbook[]) => void;
  trades: Trade[];
  onOpenSetup: (name: string) => void;
}) {
  const [editing, setEditing] = useState<Playbook | null>(null);
  const known = new Set(playbooks.map((p) => p.name.toLowerCase()));
  const unplanned = useMemo(() => [...new Set(trades.map((t) => t.strategy).filter((s): s is string => !!s && !known.has(s.toLowerCase())))], [trades, playbooks]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (p: Playbook) => {
    onChange(playbooks.some((x) => x.id === p.id) ? playbooks.map((x) => (x.id === p.id ? p : x)) : [...playbooks, p]);
    setEditing(null);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-zinc-400">A playbook is a setup you trade on purpose, with the rules it must meet. Tick the rules on each trade to see if following them pays.</p>
        <button onClick={() => setEditing({ id: newId(), name: "", rules: [], market: "both" })} className="ml-auto rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-500">
          + New playbook
        </button>
      </div>

      {editing && <Editor key={editing.id} initial={editing} onSave={save} onCancel={() => setEditing(null)} onDelete={playbooks.some((x) => x.id === editing.id) ? () => { onChange(playbooks.filter((x) => x.id !== editing.id)); setEditing(null); } : undefined} />}

      {playbooks.length === 0 && !editing && (
        <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-4">
          <div className="text-sm font-medium">Start from a template</div>
          <div className="mt-2 flex flex-wrap gap-2">
            {PLAYBOOK_TEMPLATES.map((t) => (
              <button key={t.name} onClick={() => setEditing({ ...t, id: newId() })} className="rounded border border-zinc-700 px-3 py-1.5 text-sm hover:border-emerald-600">
                {t.name}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {playbooks.map((p) => {
          const list = trades.filter((t) => (t.strategy ?? "").toLowerCase() === p.name.toLowerCase());
          const all = stats(list);
          const full = stats(list.filter((t) => p.rules.length > 0 && p.rules.every((r) => t.checklist?.includes(r))));
          // Only trades whose checklist was reviewed count; untouched trades are "not reviewed".
          const partial = stats(list.filter((t) => p.rules.length > 0 && (t.checklist?.length ?? 0) > 0 && !p.rules.every((r) => t.checklist?.includes(r)) && tradePnl(t) !== undefined));
          const unreviewed = list.filter((t) => !(t.checklist?.length ?? 0)).length;
          return (
            <div key={p.id} className="flex flex-col rounded-lg border border-zinc-800 bg-zinc-950 p-4">
              <div className="flex items-start gap-2">
                <div>
                  <div className="font-semibold">{p.name}</div>
                  <div className="text-xs text-zinc-500">
                    {p.market === "forex" ? "Forex" : p.market === "crypto" ? "Crypto" : "Forex & crypto"}
                    {p.timeframe ? ` · ${p.timeframe}` : ""}
                  </div>
                </div>
                <button onClick={() => setEditing(p)} className="ml-auto rounded px-2 py-0.5 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100">
                  Edit
                </button>
              </div>
              {p.description && <p className="mt-2 text-sm text-zinc-400">{p.description}</p>}
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded bg-zinc-900 p-2">
                  <div className="text-[11px] text-zinc-500">Net P/L</div>
                  <div className={`font-mono text-sm ${all.net >= 0 ? "text-emerald-400" : "text-red-400"}`}>{money(all.net)}</div>
                </div>
                <div className="rounded bg-zinc-900 p-2">
                  <div className="text-[11px] text-zinc-500">Win rate</div>
                  <div className="font-mono text-sm">{all.winRate.toFixed(0)}%</div>
                </div>
                <div className="rounded bg-zinc-900 p-2">
                  <div className="text-[11px] text-zinc-500">Trades</div>
                  <div className="font-mono text-sm">{all.n}</div>
                </div>
              </div>
              {p.rules.length > 0 && (full.n > 0 || partial.n > 0) && (
                <div className="mt-2 rounded border border-zinc-800 p-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-emerald-400">All rules met ({full.n})</span>
                    <span className="font-mono">
                      {full.winRate.toFixed(0)}% · {money(full.net)}
                    </span>
                  </div>
                  <div className="mt-1 flex justify-between">
                    <span className="text-amber-400">Rules broken ({partial.n})</span>
                    <span className="font-mono">
                      {partial.winRate.toFixed(0)}% · {money(partial.net)}
                    </span>
                  </div>
                  {unreviewed > 0 && <div className="mt-1 text-zinc-500">{unreviewed} trades not ticked yet</div>}
                </div>
              )}
              <ul className="mt-3 space-y-1 text-sm text-zinc-300">
                {p.rules.map((r) => (
                  <li key={r} className="flex gap-2">
                    <span className="text-zinc-600">☐</span>
                    {r}
                  </li>
                ))}
              </ul>
              <button onClick={() => onOpenSetup(p.name)} className="mt-auto pt-3 text-left text-xs text-emerald-400 hover:underline">
                See {all.n} trade{all.n === 1 ? "" : "s"} ›
              </button>
            </div>
          );
        })}
      </div>

      {unplanned.length > 0 && (
        <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-sm">
          <span className="text-zinc-400">Setups in your trades without a playbook: </span>
          {unplanned.map((u) => (
            <button key={u} onClick={() => setEditing({ id: newId(), name: u, rules: [], market: "both" })} className="ml-1 rounded border border-zinc-700 px-2 py-0.5 text-xs hover:border-emerald-600">
              + {u}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
