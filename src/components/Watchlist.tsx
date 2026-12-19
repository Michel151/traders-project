"use client";

import { useEffect, useMemo, useState } from "react";
import { formatPrice } from "@/lib/binance";
import { GROUPS, INSTRUMENTS, crypto, resolveInstrument, type Instrument, type Watchlist as WL } from "@/lib/markets";
import { allBinanceSymbols, usePrices } from "@/lib/usePrices";
import { cryptoUniverse } from "@/lib/screener";
import { StarIcon, XIcon } from "./icons";

type SortKey = "symbol" | "last" | "chg";
const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

export default function Watchlist({ selected, onSelect, lists, onListsChange }: { selected: Instrument; onSelect: (i: Instrument) => void; lists: WL[]; onListsChange: (l: WL[]) => void }) {
  // Tabs: user lists (Favourites first) + built-in Crypto / Forex
  const [tab, setTab] = useState<string>("fav");
  const [query, setQuery] = useState("");
  const [binance, setBinance] = useState<string[]>([]);
  // Crypto tab: the 50 most traded USDT pairs on Binance (24h volume), loaded when the tab opens
  const [topCrypto, setTopCrypto] = useState<string[]>([]);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);

  const fav = lists.find((l) => l.id === "fav");
  const isFav = (id: string) => !!fav?.symbols.includes(id);
  const activeList = lists.find((l) => l.id === tab);

  const q = norm(query.trim());
  const rows: Instrument[] = useMemo(() => {
    if (q) {
      const known = INSTRUMENTS.filter((i) => [i.id.replace(/=X$/, ""), i.label].some((t) => norm(t).includes(q)));
      const extra = binance
        .filter((s) => s.includes(q) && !known.some((k) => k.id === s))
        .slice(0, 40)
        .map(crypto);
      return [...known, ...extra];
    }
    if (activeList) return activeList.symbols.map(resolveInstrument).filter((x): x is Instrument => !!x);
    if (tab === "Crypto" && topCrypto.length) return topCrypto.map(crypto);
    return INSTRUMENTS.filter((i) => i.group === tab);
  }, [q, binance, activeList, tab, topCrypto]);

  useEffect(() => {
    if (tab !== "Crypto" || topCrypto.length) return;
    let cancelled = false;
    cryptoUniverse(50)
      .then((l) => !cancelled && setTopCrypto(l.map((x) => x.symbol)))
      .catch(() => {}); // keep the built-in list
    return () => {
      cancelled = true;
    };
  }, [tab, topCrypto.length]);

  const prices = usePrices(rows.map((r) => r.id));

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const val = (i: Instrument) => (sort.key === "symbol" ? i.label : sort.key === "last" ? (prices[i.id]?.last ?? -Infinity) : (prices[i.id]?.changePct ?? -Infinity));
    return [...rows].sort((a, b) => {
      const x = val(a),
        y = val(b);
      return (typeof x === "string" ? x.localeCompare(y as string) : (x as number) - (y as number)) * sort.dir;
    });
  }, [rows, sort, prices]);

  // Full Binance symbol list for search (loaded the first time the user searches).
  useEffect(() => {
    if (!q || binance.length) return;
    allBinanceSymbols().then(setBinance);
  }, [q, binance.length]);

  function toggleIn(listId: string, id: string) {
    onListsChange(lists.map((l) => (l.id === listId ? { ...l, symbols: l.symbols.includes(id) ? l.symbols.filter((s) => s !== id) : [...l.symbols, id] } : l)));
  }
  function newList() {
    const id = Math.random().toString(36).slice(2, 8);
    onListsChange([...lists, { id, name: `List ${lists.length}`, symbols: [] }]);
    setTab(id);
    setRenaming(id);
  }

  const head = (key: SortKey, label: string, align: string) => (
    <th
      className={`cursor-pointer select-none px-3 py-2 font-normal hover:text-zinc-300 ${align}`}
      onClick={() => setSort((s) => (s?.key === key ? (s.dir === 1 ? { key, dir: -1 } : null) : { key, dir: 1 }))}
    >
      {label}
      {sort?.key === key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
    </th>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-zinc-800 p-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search any Binance coin or forex pair…"
          className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-sm outline-none focus:border-emerald-600"
        />
      </div>
      {!q && (
        <div className="flex flex-wrap items-center gap-1 border-b border-zinc-800 p-2">
          {lists.map((l) =>
            renaming === l.id ? (
              <input
                key={l.id}
                autoFocus
                defaultValue={l.name}
                onBlur={(e) => {
                  onListsChange(lists.map((x) => (x.id === l.id ? { ...x, name: e.target.value.trim() || x.name } : x)));
                  setRenaming(null);
                }}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                className="w-24 rounded bg-zinc-800 px-2 py-1 text-xs outline-none"
              />
            ) : (
              <button
                key={l.id}
                onClick={() => setTab(l.id)}
                onDoubleClick={() => l.id !== "fav" && setRenaming(l.id)}
                title={l.id !== "fav" ? "Double-click to rename" : undefined}
                className={`flex items-center gap-1 rounded px-2 py-1 text-xs ${tab === l.id ? "bg-zinc-700 text-zinc-50" : "text-zinc-400 hover:bg-zinc-800"}`}
              >
                {l.id === "fav" && <StarIcon filled className="text-amber-400" />}
                {l.name}
              </button>
            ),
          )}
          {GROUPS.map((g) => (
            <button key={g} onClick={() => setTab(g)} className={`rounded px-2 py-1 text-xs ${tab === g ? "bg-zinc-700 text-zinc-50" : "text-zinc-400 hover:bg-zinc-800"}`}>
              {g}
            </button>
          ))}
          <button onClick={newList} title="New watchlist" className="rounded px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200">
            + List
          </button>
          {activeList && activeList.id !== "fav" && (
            <button
              onClick={() => {
                if (!window.confirm(`Delete watchlist "${activeList.name}"?`)) return;
                onListsChange(lists.filter((l) => l.id !== activeList.id));
                setTab("fav");
              }}
              className="ml-auto text-[11px] text-zinc-500 hover:text-red-400"
            >
              Delete list
            </button>
          )}
        </div>
      )}
      {/* only the pairs scroll; search and tabs stay put, and the page does not move */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-zinc-950 text-xs text-zinc-500">
            <tr>
              <th className="w-6" />
              {head("symbol", "Symbol", "text-left")}
              {head("last", "Last", "text-right")}
              {head("chg", "Chg%", "text-right")}
              <th className="w-6" />
            </tr>
          </thead>
          <tbody>
            {sorted.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-xs text-zinc-500">
                  {q ? `No match for “${query}”` : "This list is empty. Search for a symbol and press + to add it."}
                </td>
              </tr>
            )}
            {sorted.map((i) => {
              const p = prices[i.id];
              const up = (p?.changePct ?? 0) >= 0;
              const inActive = activeList?.symbols.includes(i.id);
              return (
                <tr key={i.id} onClick={() => onSelect(i)} className={`group cursor-pointer border-t border-zinc-900 hover:bg-zinc-900 ${i.id === selected.id ? "bg-zinc-900" : ""}`}>
                  <td className="pl-2">
                    <button
                      title={isFav(i.id) ? "Remove from favourites" : "Add to favourites"}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleIn("fav", i.id);
                      }}
                      className={isFav(i.id) ? "text-amber-400" : "text-zinc-700 hover:text-zinc-400"}
                    >
                      <StarIcon filled={isFav(i.id)} />
                    </button>
                  </td>
                  <td className="px-2 py-2 font-medium">
                    {i.label}
                    {q && <span className="ml-1 text-[10px] text-zinc-500">{i.group}</span>}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{p ? formatPrice(p.last) : "…"}</td>
                  <td className={`px-3 py-2 text-right font-mono tabular-nums ${up ? "text-emerald-400" : "text-red-400"}`}>{p ? `${up ? "+" : ""}${p.changePct.toFixed(2)}%` : ""}</td>
                  <td className="pr-2 text-right">
                    {activeList && activeList.id !== "fav" && q && (
                      <button
                        title={inActive ? `Remove from ${activeList.name}` : `Add to ${activeList.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleIn(activeList.id, i.id);
                        }}
                        className="text-zinc-500 hover:text-emerald-400"
                      >
                        {inActive ? "✓" : "+"}
                      </button>
                    )}
                    {activeList && !q && (
                      <button
                        title={`Remove from ${activeList.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleIn(activeList.id, i.id);
                        }}
                        className="invisible text-zinc-500 hover:text-red-400 group-hover:visible"
                      >
                        <XIcon />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
