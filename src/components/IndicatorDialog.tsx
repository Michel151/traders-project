"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BUILTIN_TEMPLATES,
  INDICATOR_DEFS,
  applyTemplate,
  defOf,
  loadTemplates,
  saveTemplates,
  type IndicatorInstance,
  type IndicatorTemplate,
  type IndicatorType,
} from "@/lib/indicators";
import { SearchIcon, XIcon } from "./icons";

/** TradingView-style "Indicators" picker: search, click to add (can add the same one several times). */
export default function IndicatorDialog({
  onAdd,
  onClose,
  current,
  onApply,
}: {
  onAdd: (t: IndicatorType) => void;
  onClose: () => void;
  current: IndicatorInstance[];
  onApply: (list: IndicatorInstance[]) => void;
}) {
  const [tab, setTab] = useState<"indicators" | "templates">("indicators");
  const [mine, setMine] = useState<IndicatorTemplate[]>(() =>
    typeof window === "undefined" ? [] : loadTemplates(),
  );
  const [name, setName] = useState("");
  const [applied, setApplied] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [added, setAdded] = useState<IndicatorType | null>(null);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return INDICATOR_DEFS.filter(
      (d) => !s || `${d.name} ${d.short}`.toLowerCase().includes(s),
    );
  }, [q]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
      onMouseDown={onClose}
    >
      <div
        className="flex max-h-[70vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center border-b border-zinc-800 px-4 py-3">
          <div className="flex gap-1">
            {(["indicators", "templates"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`rounded px-2 py-1 text-sm font-semibold capitalize ${tab === t ? "bg-zinc-800 text-zinc-50" : "text-zinc-500 hover:text-zinc-200"}`}
              >
                {t}
              </button>
            ))}
          </div>
          <button
            onClick={onClose}
            className="ml-auto rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            aria-label="Close"
          >
            <XIcon />
          </button>
        </div>
        {tab === "templates" && (
          <div className="overflow-y-auto">
            <form
              className="flex gap-2 border-b border-zinc-800 px-4 py-3"
              onSubmit={(e) => {
                e.preventDefault();
                const n = name.trim();
                if (!n || !current.length) return;
                const t: IndicatorTemplate = {
                  id: Math.random().toString(36).slice(2, 10),
                  name: n,
                  indicators: current.map(
                    ({ id: _id, ...rest }) => (void _id, rest),
                  ),
                };
                const next = [...mine.filter((m) => m.name !== n), t];
                setMine(next);
                saveTemplates(next);
                setName("");
              }}
            >
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={
                  current.length
                    ? `Save current ${current.length} indicator(s) as…`
                    : "Add indicators first, then save them here"
                }
                disabled={!current.length}
                className="flex-1 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-sm outline-none focus:border-emerald-600 disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={!name.trim() || !current.length}
                className="rounded bg-emerald-600 px-3 py-1 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-40"
              >
                Save template
              </button>
            </form>
            {[
              { title: "My templates", list: mine },
              { title: "Built-in", list: BUILTIN_TEMPLATES },
            ].map((g) => (
              <div key={g.title} className="py-1">
                <div className="px-4 pb-1 pt-2 text-[11px] uppercase tracking-wide text-zinc-500">
                  {g.title}
                </div>
                {g.list.length === 0 && (
                  <div className="px-4 py-2 text-xs text-zinc-500">
                    No saved templates yet.
                  </div>
                )}
                {g.list.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center gap-3 px-4 py-2 hover:bg-zinc-800"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm">{t.name}</div>
                      <div className="truncate text-xs text-zinc-500">
                        {t.indicators
                          .filter((i) =>
                            INDICATOR_DEFS.some((d) => d.type === i.type),
                          )
                          .map((i) => defOf(i.type).short)
                          .join(" · ")}
                      </div>
                    </div>
                    {applied === t.id ? (
                      <span className="text-[11px] text-emerald-400">
                        Applied ✓
                      </span>
                    ) : (
                      <>
                        <button
                          title="Replace the chart's indicators with this template"
                          onClick={() => {
                            onApply(applyTemplate(t));
                            setApplied(t.id);
                            window.setTimeout(
                              () => setApplied((a) => (a === t.id ? null : a)),
                              1200,
                            );
                          }}
                          className="rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-200 hover:border-emerald-600"
                        >
                          Apply
                        </button>
                        <button
                          title="Add these indicators to the ones on the chart"
                          onClick={() => {
                            onApply([...current, ...applyTemplate(t)]);
                            setApplied(t.id);
                            window.setTimeout(
                              () => setApplied((a) => (a === t.id ? null : a)),
                              1200,
                            );
                          }}
                          className="rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-400 hover:border-emerald-600 hover:text-zinc-200"
                        >
                          + Add
                        </button>
                      </>
                    )}
                    {!t.builtIn && (
                      <button
                        title="Delete template"
                        aria-label={`Delete template ${t.name}`}
                        onClick={() => {
                          const next = mine.filter((m) => m.id !== t.id);
                          setMine(next);
                          saveTemplates(next);
                        }}
                        className="rounded p-1 text-zinc-500 hover:bg-zinc-700 hover:text-red-400"
                      >
                        <XIcon />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
        {tab === "indicators" && (
          <>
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
                    window.setTimeout(
                      () => setAdded((a) => (a === d.type ? null : a)),
                      1200,
                    );
                  }}
                  className="flex w-full items-start gap-3 px-4 py-2 text-left hover:bg-zinc-800"
                >
                  <div className="flex-1">
                    <div className="text-sm">{d.name}</div>
                    <div className="text-xs text-zinc-500">{d.description}</div>
                  </div>
                  <span className="mt-0.5 shrink-0 text-[11px] text-zinc-500">
                    {added === d.type ? (
                      <span className="text-emerald-400">Added ✓</span>
                    ) : d.pane === "price" ? (
                      "On chart"
                    ) : (
                      "New pane"
                    )}
                  </span>
                </button>
              ))}
              {list.length === 0 && (
                <div className="px-4 py-6 text-center text-sm text-zinc-500">
                  No indicator matches “{q}”
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
