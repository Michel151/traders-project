"use client";

import { TOOLS, type ToolType } from "@/lib/drawings";
import { CursorIcon, EyeIcon, EyeOffIcon, MagnetIcon, TrashIcon } from "./icons";

const s = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const };

const ICONS: Record<ToolType, React.ReactNode> = {
  trendline: <svg {...s}><path d="M4 19L20 5" /><circle cx="4" cy="19" r="1.6" /><circle cx="20" cy="5" r="1.6" /></svg>,
  ray: <svg {...s}><path d="M4 19L22 3" /><circle cx="4" cy="19" r="1.6" /><circle cx="12" cy="12" r="1.6" /></svg>,
  extended: <svg {...s}><path d="M2 21L22 3" /><circle cx="8" cy="15.6" r="1.6" /><circle cx="16" cy="8.4" r="1.6" /></svg>,
  hline: <svg {...s}><path d="M2 12h20" /><circle cx="12" cy="12" r="1.6" /></svg>,
  hray: <svg {...s}><path d="M6 12h16" /><circle cx="6" cy="12" r="1.6" /></svg>,
  vline: <svg {...s}><path d="M12 2v20" /><circle cx="12" cy="12" r="1.6" /></svg>,
  rect: <svg {...s}><rect x="4" y="6" width="16" height="12" rx="1" /></svg>,
  fib: <svg {...s}><path d="M3 5h18M3 9.5h18M3 13h18M3 16.5h18M3 20h18" /></svg>,
  long: <svg {...s}><rect x="4" y="4" width="16" height="9" fill="#22c55e44" stroke="#22c55e" /><rect x="4" y="13" width="16" height="6" fill="#ef444444" stroke="#ef4444" /></svg>,
  short: <svg {...s}><rect x="4" y="5" width="16" height="6" fill="#ef444444" stroke="#ef4444" /><rect x="4" y="11" width="16" height="9" fill="#22c55e44" stroke="#22c55e" /></svg>,
  measure: <svg {...s}><path d="M4 20L20 4M4 20h6M4 20v-6" /></svg>,
  text: <svg {...s}><path d="M5 6V4h14v2M12 4v16M9 20h6" /></svg>,
};

export default function DrawingToolbar({
  tool,
  onTool,
  magnet,
  onMagnet,
  hidden,
  onHidden,
  onClear,
  count,
}: {
  tool: ToolType | null;
  onTool: (t: ToolType | null) => void;
  magnet: boolean;
  onMagnet: (v: boolean) => void;
  hidden: boolean;
  onHidden: (v: boolean) => void;
  onClear: () => void;
  count: number;
}) {
  const btn = (active: boolean) =>
    `grid h-8 w-8 place-items-center rounded ${active ? "bg-emerald-600/25 text-emerald-300" : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"}`;
  return (
    <div className="flex w-10 shrink-0 flex-col items-center gap-0.5 overflow-y-auto border-r border-zinc-800 py-1">
      <button title="Cursor (Esc)" onClick={() => onTool(null)} className={btn(tool === null)}>
        <CursorIcon />
      </button>
      {TOOLS.map((t, i) => {
        const sep = TOOLS[i - 1]?.group !== t.group;
        return (
          <div key={t.type} className="flex flex-col items-center">
            {sep && <span className="my-1 h-px w-6 bg-zinc-800" />}
            <button
              title={`${t.label}${t.hotkey ? ` (${t.hotkey})` : ""}`}
              onClick={() => onTool(tool === t.type ? null : t.type)}
              className={btn(tool === t.type)}
            >
              {ICONS[t.type]}
            </button>
          </div>
        );
      })}
      <span className="my-1 h-px w-6 bg-zinc-800" />
      <button title={`Magnet: snap to candle OHLC (${magnet ? "on" : "off"})`} onClick={() => onMagnet(!magnet)} className={btn(magnet)}>
        <MagnetIcon />
      </button>
      <button title={hidden ? "Show drawings" : "Hide drawings"} onClick={() => onHidden(!hidden)} className={btn(hidden)}>
        {hidden ? <EyeOffIcon /> : <EyeIcon />}
      </button>
      <button title="Remove all drawings on this symbol" disabled={!count} onClick={onClear} className={`${btn(false)} disabled:opacity-30`}>
        <TrashIcon />
      </button>
    </div>
  );
}
