"use client";

import { useEffect, useState } from "react";
import { GROUPS, TOOLS, type ToolGroup, type ToolType } from "@/lib/drawings";
import { CursorIcon, EyeIcon, EyeOffIcon, LockIcon, MagnetIcon, PencilLockIcon, RedoIcon, TrashIcon, UndoIcon, UnlockIcon } from "./icons";

const s = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
const dot = (x: number, y: number) => <circle cx={x} cy={y} r="1.8" fill="#09090b" />;

export const TOOL_ICONS: Record<ToolType, React.ReactNode> = {
  trendline: <svg {...s}><path d="M4 19L20 5" />{dot(4, 19)}{dot(20, 5)}</svg>,
  ray: <svg {...s}><path d="M4 19L23 2" />{dot(4, 19)}{dot(12, 12)}</svg>,
  infoline: <svg {...s}><path d="M4 19L16 8" />{dot(4, 19)}{dot(16, 8)}<rect x="15" y="13" width="7" height="6" rx="1" /></svg>,
  extended: <svg {...s}><path d="M1 22L23 2" />{dot(8, 15.6)}{dot(16, 8.4)}</svg>,
  hline: <svg {...s}><path d="M2 12h20" />{dot(12, 12)}</svg>,
  hray: <svg {...s}><path d="M6 12h17" />{dot(6, 12)}</svg>,
  vline: <svg {...s}><path d="M12 2v20" />{dot(12, 12)}</svg>,
  crossline: <svg {...s}><path d="M2 12h20M12 2v20" />{dot(12, 12)}</svg>,
  channel: <svg {...s}><path d="M3 14L15 4M9 20L21 10" />{dot(3, 14)}{dot(15, 4)}{dot(21, 10)}</svg>,
  fib: <svg {...s}><path d="M3 4h18M3 8.5h18M3 12h18M3 15.5h18M3 20h18" /></svg>,
  fibext: <svg {...s}><path d="M3 18l5-12 4 7" /><path d="M13 5h9M13 10h9M13 15h9M13 20h9" /></svg>,
  pitchfork: <svg {...s}><path d="M3 20L21 8M10 8l11 0M10 20h11M10 8v12" />{dot(3, 20)}{dot(10, 8)}{dot(10, 20)}</svg>,
  brush: <svg {...s}><path d="M3 17c3-6 6 2 9-4s5-6 9-8" /></svg>,
  rect: <svg {...s}><rect x="4" y="6" width="16" height="12" rx="1" />{dot(4, 6)}{dot(20, 18)}</svg>,
  arrow: <svg {...s}><path d="M4 20L19 5M11 5h8v8" /></svg>,
  arrowup: <svg {...s}><path d="M12 4l7 7h-4v9H9v-9H5z" /></svg>,
  arrowdown: <svg {...s}><path d="M12 20l7-7h-4V4H9v9H5z" /></svg>,
  text: <svg {...s}><path d="M5 6V4h14v2M12 4v16M9 20h6" /></svg>,
  long: <svg {...s}><rect x="4" y="4" width="16" height="9" fill="#22c55e44" stroke="#22c55e" /><rect x="4" y="13" width="16" height="6" fill="#ef444444" stroke="#ef4444" /></svg>,
  short: <svg {...s}><rect x="4" y="5" width="16" height="6" fill="#ef444444" stroke="#ef4444" /><rect x="4" y="11" width="16" height="9" fill="#22c55e44" stroke="#22c55e" /></svg>,
  pricerange: <svg {...s}><path d="M5 4h14M5 20h14M12 5v14M9 8l3-3 3 3M9 16l3 3 3-3" /></svg>,
  daterange: <svg {...s}><path d="M4 5v14M20 5v14M5 12h14M8 9l-3 3 3 3M16 9l3 3-3 3" /></svg>,
  measure: <svg {...s}><rect x="4" y="4" width="16" height="16" rx="1" strokeDasharray="3 2" /><path d="M12 6v12M6 12h12" /></svg>,
};

export default function DrawingToolbar({
  tool,
  onTool,
  magnet,
  onMagnet,
  stayInDrawing,
  onStayInDrawing,
  lockAll,
  onLockAll,
  hidden,
  onHidden,
  onClear,
  count,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
}: {
  tool: ToolType | null;
  onTool: (t: ToolType | null) => void;
  magnet: boolean;
  onMagnet: (v: boolean) => void;
  stayInDrawing: boolean;
  onStayInDrawing: (v: boolean) => void;
  lockAll: boolean;
  onLockAll: (v: boolean) => void;
  hidden: boolean;
  onHidden: (v: boolean) => void;
  onClear: () => void;
  count: number;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}) {
  // Last-used tool per group (like TradingView, the group button shows it).
  const [lastByGroup, setLastByGroup] = useState<Record<ToolGroup, ToolType>>({
    lines: "trendline",
    fib: "fib",
    shapes: "rect",
    notes: "text",
    measure: "long",
  });
  const [open, setOpen] = useState<ToolGroup | null>(null);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(null);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);

  const pick = (t: ToolType) => {
    const g = TOOLS.find((x) => x.type === t)!.group;
    setLastByGroup((m) => ({ ...m, [g]: t }));
    onTool(t);
    setOpen(null);
  };

  const btn = (active: boolean) =>
    `grid h-9 w-9 place-items-center rounded ${active ? "bg-emerald-600/25 text-emerald-300" : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"}`;

  return (
    <div className="relative z-30 flex w-12 shrink-0 flex-col items-center gap-0.5 border-r border-zinc-800 py-1">
      <button title="Cursor (Esc)" onClick={() => onTool(null)} className={btn(tool === null)}>
        <CursorIcon />
      </button>
      <span className="my-0.5 h-px w-7 bg-zinc-800" />

      {GROUPS.map((g) => {
        const shown = tool && TOOLS.find((x) => x.type === tool)?.group === g.id ? tool : lastByGroup[g.id];
        const active = tool !== null && TOOLS.find((x) => x.type === tool)?.group === g.id;
        const def = TOOLS.find((x) => x.type === shown)!;
        return (
          <div key={g.id} className="group/tool relative flex items-center">
            <button
              title={`${def.label}${def.hotkey ? ` (${def.hotkey})` : ""}`}
              onClick={() => (active ? onTool(null) : pick(shown))}
              className={btn(active)}
            >
              {TOOL_ICONS[shown]}
            </button>
            <button
              title={g.label}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setOpen(open === g.id ? null : g.id)}
              className={`absolute -right-1 bottom-0.5 h-4 w-3 text-[9px] leading-none text-zinc-500 hover:text-zinc-100 ${open === g.id ? "text-zinc-100" : "opacity-0 group-hover/tool:opacity-100"}`}
            >
              ›
            </button>
            {open === g.id && (
              <div
                className="absolute left-11 top-0 z-40 w-60 rounded-md border border-zinc-700 bg-zinc-900 py-1 shadow-2xl"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div className="px-3 py-1 text-[11px] uppercase tracking-wide text-zinc-500">{g.label}</div>
                {TOOLS.filter((t) => t.group === g.id).map((t) => (
                  <button
                    key={t.type}
                    onClick={() => pick(t.type)}
                    className={`flex w-full items-center gap-3 px-3 py-1.5 text-left text-sm hover:bg-zinc-800 ${tool === t.type ? "text-emerald-300" : "text-zinc-200"}`}
                  >
                    <span className="text-zinc-400">{TOOL_ICONS[t.type]}</span>
                    {t.label}
                    {t.hotkey && <span className="ml-auto text-[11px] text-zinc-500">{t.hotkey}</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}

      <span className="my-0.5 h-px w-7 bg-zinc-800" />
      <button title={`Magnet: snap to candle OHLC (${magnet ? "on" : "off"})`} onClick={() => onMagnet(!magnet)} className={btn(magnet)}>
        <MagnetIcon />
      </button>
      <button title={`Stay in drawing mode (${stayInDrawing ? "on" : "off"})`} onClick={() => onStayInDrawing(!stayInDrawing)} className={btn(stayInDrawing)}>
        <PencilLockIcon />
      </button>
      <button title={lockAll ? "Unlock all drawings" : "Lock all drawings"} onClick={() => onLockAll(!lockAll)} className={btn(lockAll)}>
        {lockAll ? <LockIcon /> : <UnlockIcon />}
      </button>
      <button title={hidden ? "Show all drawings" : "Hide all drawings"} onClick={() => onHidden(!hidden)} className={btn(hidden)}>
        {hidden ? <EyeOffIcon /> : <EyeIcon />}
      </button>
      <button title="Remove all drawings on this symbol" disabled={!count} onClick={onClear} className={`${btn(false)} disabled:opacity-30`}>
        <TrashIcon />
      </button>
      <span className="my-0.5 h-px w-7 bg-zinc-800" />
      <button title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={onUndo} className={`${btn(false)} disabled:opacity-30`}>
        <UndoIcon />
      </button>
      <button title="Redo (Ctrl+Y)" disabled={!canRedo} onClick={onRedo} className={`${btn(false)} disabled:opacity-30`}>
        <RedoIcon />
      </button>
    </div>
  );
}
