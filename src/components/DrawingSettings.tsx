"use client";

import { useEffect, useState } from "react";
import { DASH, PALETTE, toolDef, type Drawing, type LineStyleName } from "@/lib/drawings";
import { XIcon } from "./icons";

const toLocal = (sec: number) => {
  const d = new Date(sec * 1000);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

/** TradingView-style settings dialog for one drawing: Style, Text and Coordinates tabs. */
export default function DrawingSettings({
  drawing,
  onSave,
  onClose,
}: {
  drawing: Drawing;
  onSave: (d: Drawing) => void;
  onClose: () => void;
}) {
  const [d, setD] = useState(drawing);
  const def = toolDef(d.type);
  const hasText = d.type === "text";
  const hasFill = d.type === "rect" || d.type === "channel";
  const canExtend = ["trendline", "infoline", "arrow", "fib", "fibext"].includes(d.type);
  const coordLabels =
    d.type === "long" || d.type === "short" ? ["Entry", "Stop", "Target"] : d.points.length > 6 ? [] : d.points.map((_, i) => `Point ${i + 1}`);
  const tabs = ["Style", ...(hasText ? ["Text"] : []), ...(coordLabels.length ? ["Coordinates"] : [])];
  const [tab, setTab] = useState(tabs[0]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const row = "flex items-center justify-between gap-4 text-sm";
  const field = "rounded border border-zinc-700 bg-zinc-950 px-2 py-1 outline-none focus:border-emerald-600";

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onMouseDown={onClose}>
      <div className="w-full max-w-md overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center border-b border-zinc-800 px-4 py-3">
          <h2 className="font-semibold">{def.label}</h2>
          <button onClick={onClose} className="ml-auto rounded p-1 text-zinc-400 hover:bg-zinc-800" aria-label="Close">
            <XIcon />
          </button>
        </div>
        <div className="flex gap-4 border-b border-zinc-800 px-4 text-sm">
          {tabs.map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`-mb-px border-b-2 py-2 ${tab === t ? "border-emerald-500 text-zinc-50" : "border-transparent text-zinc-400"}`}>
              {t}
            </button>
          ))}
        </div>

        <div className="max-h-[60vh] space-y-3 overflow-y-auto p-4">
          {tab === "Style" && (
            <>
              <div className={row}>
                <span className="text-zinc-300">Colour</span>
                <div className="flex items-center gap-1">
                  {PALETTE.map((c) => (
                    <button key={c} onClick={() => setD({ ...d, color: c })} className={`h-5 w-5 rounded ${d.color === c ? "ring-2 ring-white" : ""}`} style={{ background: c }} />
                  ))}
                  <input type="color" value={d.color.slice(0, 7)} onChange={(e) => setD({ ...d, color: e.target.value })} className="ml-1 h-6 w-8 cursor-pointer bg-transparent" />
                </div>
              </div>
              <div className={row}>
                <span className="text-zinc-300">Line width</span>
                <select value={d.width} onChange={(e) => setD({ ...d, width: Number(e.target.value) })} className={field}>
                  {[1, 2, 3, 4].map((w) => <option key={w} value={w}>{w}px</option>)}
                </select>
              </div>
              <div className={row}>
                <span className="text-zinc-300">Line style</span>
                <div className="flex gap-1">
                  {(["solid", "dashed", "dotted"] as LineStyleName[]).map((s) => (
                    <button
                      key={s}
                      onClick={() => setD({ ...d, lineStyle: s })}
                      title={s}
                      className={`rounded border px-2 py-1 ${(d.lineStyle ?? "solid") === s ? "border-emerald-500" : "border-zinc-700"}`}
                    >
                      <svg width="28" height="6"><line x1="0" y1="3" x2="28" y2="3" stroke="currentColor" strokeWidth="2" strokeDasharray={DASH[s]} /></svg>
                    </button>
                  ))}
                </div>
              </div>
              {hasFill && (
                <div className={row}>
                  <span className="text-zinc-300">Background opacity</span>
                  <input type="range" min={0} max={0.6} step={0.05} value={d.fillOpacity ?? 0.15} onChange={(e) => setD({ ...d, fillOpacity: Number(e.target.value) })} />
                </div>
              )}
              {canExtend && (
                <div className={row}>
                  <span className="text-zinc-300">Extend</span>
                  <div className="flex gap-3">
                    {d.type !== "fib" && d.type !== "fibext" && (
                      <label className="flex items-center gap-1.5">
                        <input type="checkbox" checked={!!d.extendLeft} onChange={(e) => setD({ ...d, extendLeft: e.target.checked })} className="accent-emerald-500" /> Left
                      </label>
                    )}
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" checked={!!d.extendRight} onChange={(e) => setD({ ...d, extendRight: e.target.checked })} className="accent-emerald-500" /> Right
                    </label>
                  </div>
                </div>
              )}
            </>
          )}

          {tab === "Text" && (
            <>
              <textarea value={d.text ?? ""} onChange={(e) => setD({ ...d, text: e.target.value })} rows={4} className={`${field} w-full`} />
              <div className={row}>
                <span className="text-zinc-300">Font size</span>
                <select value={d.fontSize ?? 14} onChange={(e) => setD({ ...d, fontSize: Number(e.target.value) })} className={field}>
                  {[10, 12, 14, 16, 20, 24, 28, 32, 40].map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={!!d.textBg} onChange={(e) => setD({ ...d, textBg: e.target.checked })} className="accent-emerald-500" />
                Background and border
              </label>
            </>
          )}

          {tab === "Coordinates" &&
            coordLabels.map((label, i) => (
              <div key={i} className="space-y-1">
                <div className="text-xs text-zinc-400">{label}</div>
                <div className="flex gap-2">
                  <input
                    type="number"
                    step="any"
                    value={d.points[i].price}
                    onChange={(e) => {
                      const pts = d.points.map((p) => ({ ...p }));
                      pts[i].price = e.target.valueAsNumber;
                      setD({ ...d, points: pts });
                    }}
                    className={`${field} w-36`}
                  />
                  {!(d.type === "long" || d.type === "short") || i === 0 ? (
                    <input
                      type="datetime-local"
                      value={toLocal(d.points[i].time)}
                      onChange={(e) => {
                        const t = Math.round(new Date(e.target.value).getTime() / 1000);
                        if (!Number.isFinite(t)) return;
                        const pts = d.points.map((p) => ({ ...p }));
                        pts[i].time = t;
                        setD({ ...d, points: pts });
                      }}
                      className={`${field} flex-1`}
                    />
                  ) : null}
                </div>
              </div>
            ))}
        </div>

        <div className="flex justify-end gap-2 border-t border-zinc-800 px-4 py-3">
          <button onClick={onClose} className="rounded px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-800">Cancel</button>
          <button
            onClick={() => onSave({ ...d, points: d.points.map((p) => ({ time: p.time, price: Number.isFinite(p.price) ? p.price : 0 })) })}
            className="rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium hover:bg-emerald-500"
          >
            Ok
          </button>
        </div>
      </div>
    </div>
  );
}
