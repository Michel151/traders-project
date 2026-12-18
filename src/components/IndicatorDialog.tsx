"use client";

import { useEffect, useMemo, useState } from "react";
import { INDICATOR_DEFS, type IndicatorType } from "@/lib/indicators";
import { SearchIcon, XIcon } from "./icons";

/** TradingView-style "Indicators" picker: search, click to add (can add the same one several times). */
export default function IndicatorDialog({ onAdd, onClose }: { onAdd: (t: IndicatorType) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [added, setAdded] = useState<IndicatorType | null>(null);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return INDICATOR_DEFS.filter((d) => !s || `${d.name} ${d.short}`.toLowerCase().includes(s));
  }, [q]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onMouseDown={onClose}>
      <div
        className="flex max-h-[70vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center border-b border-zinc-800 px-4 py-3">
          <h2 className="font-semibold">Indicators</h2>
          <button onClick={onClose} className="ml-auto rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100" aria-label="Close">
            <XIcon />
          </button>
        </div>
        <div className="flex items-center gap-2 border-b border-zinc-800 px-4 py-2">
          <SearchIcon className="text-zinc-500" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search"
            className="flex-1 bg-transparent py-1 text-sm outline-none"
          />
        </div>
        <div className="overflow-y-auto py-1">
          {list.map((d) => (
            <button
              key={d.type}
              onClick={() => {
                onAdd(d.type);
                setAdded(d.type);
                window.setTimeout(() => setAdded((a) => (a === d.type ? null : a)), 1200);
              }}
              className="flex w-full items-start gap-3 px-4 py-2 text-left hover:bg-zinc-800"
            >
              <div className="flex-1">
                <div className="text-sm">{d.name}</div>
                <div className="text-xs text-zinc-500">{d.description}</div>
              </div>
              <span className="mt-0.5 shrink-0 text-[11px] text-zinc-500">
                {added === d.type ? <span className="text-emerald-400">Added ✓</span> : d.pane === "price" ? "On chart" : "New pane"}
              </span>
            </button>
          ))}
          {list.length === 0 && <div className="px-4 py-6 text-center text-sm text-zinc-500">No indicator matches “{q}”</div>}
        </div>
      </div>
    </div>
  );
}
