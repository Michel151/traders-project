"use client";

import { useEffect, useState } from "react";
import { defOf, paramsOf, type IndicatorInstance } from "@/lib/indicators";
import { XIcon } from "./icons";

/** Settings dialog for one indicator: inputs (lengths) and style (colours). */
export default function IndicatorSettings({
  instance,
  onSave,
  onClose,
}: {
  instance: IndicatorInstance;
  onSave: (i: IndicatorInstance) => void;
  onClose: () => void;
}) {
  const def = defOf(instance.type);
  const [tab, setTab] = useState<"inputs" | "style">("inputs");
  // older saved charts may miss newer params: start from their defaults
  const [params, setParams] = useState(() => paramsOf(instance));
  const [colors, setColors] = useState(instance.colors);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const valid = def.params.every(
    (p) =>
      Number.isFinite(params[p.key]) &&
      params[p.key] >= p.min &&
      params[p.key] <= p.max,
  );

  function reset() {
    setParams(Object.fromEntries(def.params.map((p) => [p.key, p.default])));
    setColors(Object.fromEntries(def.outputs.map((o) => [o.key, o.color])));
  }

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
      onMouseDown={onClose}
    >
      <div
        className="w-full max-w-sm overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center border-b border-zinc-800 px-4 py-3">
          <h2 className="font-semibold">{def.name}</h2>
          <button
            onClick={onClose}
            className="ml-auto rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            aria-label="Close"
          >
            <XIcon />
          </button>
        </div>
        <div className="flex gap-4 border-b border-zinc-800 px-4 text-sm">
          {(["inputs", "style"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`-mb-px border-b-2 py-2 capitalize ${tab === t ? "border-emerald-500 text-zinc-50" : "border-transparent text-zinc-400"}`}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="space-y-3 p-4">
          {tab === "inputs" &&
            def.params.map((p) => (
              <label
                key={p.key}
                className="flex items-center justify-between gap-4 text-sm"
              >
                <span className="text-zinc-300">{p.label}</span>
                {p.options ? (
                  <select
                    value={params[p.key] ?? p.default}
                    onChange={(e) =>
                      setParams({ ...params, [p.key]: Number(e.target.value) })
                    }
                    className="w-28 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 outline-none focus:border-emerald-600"
                  >
                    {p.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="number"
                    min={p.min}
                    max={p.max}
                    step={p.step ?? 1}
                    value={Number.isFinite(params[p.key]) ? params[p.key] : ""}
                    onChange={(e) =>
                      setParams({ ...params, [p.key]: e.target.valueAsNumber })
                    }
                    className="w-28 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-right outline-none focus:border-emerald-600"
                  />
                )}
              </label>
            ))}
          {tab === "style" &&
            def.outputs.map((o) => (
              <label
                key={o.key}
                className="flex items-center justify-between gap-4 text-sm"
              >
                <span className="text-zinc-300">{o.label}</span>
                <input
                  type="color"
                  value={colors[o.key]?.slice(0, 7) ?? o.color}
                  onChange={(e) =>
                    setColors({ ...colors, [o.key]: e.target.value })
                  }
                  className="h-7 w-12 cursor-pointer rounded border border-zinc-700 bg-zinc-950"
                />
              </label>
            ))}
        </div>
        <div className="flex items-center gap-2 border-t border-zinc-800 px-4 py-3">
          <button
            onClick={reset}
            className="text-xs text-zinc-400 hover:text-zinc-100"
          >
            Defaults
          </button>
          <button
            onClick={onClose}
            className="ml-auto rounded px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-800"
          >
            Cancel
          </button>
          <button
            disabled={!valid}
            onClick={() => onSave({ ...instance, params, colors })}
            className="rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium hover:bg-emerald-500 disabled:opacity-40"
          >
            Ok
          </button>
        </div>
      </div>
    </div>
  );
}
