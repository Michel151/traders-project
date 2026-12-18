"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

export type MenuItem =
  | "sep"
  | {
      label: ReactNode;
      onClick: () => void;
      hint?: string; // keyboard shortcut shown on the right
      icon?: ReactNode;
      checked?: boolean; // shows a tick (toggle items)
      danger?: boolean;
      disabled?: boolean;
    };

/** TradingView-style right-click menu. x / y are relative to the positioned parent; it stays inside `bounds`. */
export default function ContextMenu({
  x,
  y,
  bounds,
  items,
  onClose,
}: {
  x: number;
  y: number;
  bounds: { w: number; h: number };
  items: MenuItem[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  // Flip / clamp once the real size is known.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const left = x + w > bounds.w ? Math.max(0, x - w) : x;
    const top = y + h > bounds.h ? Math.max(0, bounds.h - h) : y;
    setPos({ left, top });
  }, [x, y, bounds.w, bounds.h]);

  return (
    <>
      <div
        className="fixed inset-0 z-40"
        onPointerDown={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div
        ref={ref}
        role="menu"
        data-chart-menu
        className="absolute z-50 min-w-64 overflow-hidden whitespace-nowrap rounded-md border border-zinc-700 bg-zinc-900 py-1 text-sm shadow-2xl"
        style={pos}
        onContextMenu={(e) => e.preventDefault()}
      >
        {items.map((it, i) =>
          it === "sep" ? (
            <div key={i} className="my-1 border-t border-zinc-800" />
          ) : (
            <button
              key={i}
              role="menuitem"
              disabled={it.disabled}
              onClick={() => {
                it.onClick();
                onClose();
              }}
              className={`flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-zinc-800 disabled:pointer-events-none disabled:opacity-40 ${
                it.danger ? "text-red-400" : "text-zinc-200"
              }`}
            >
              <span className="flex w-4 shrink-0 justify-center text-zinc-400">{it.checked ? <span className="text-emerald-400">✓</span> : it.icon}</span>
              <span className="flex-1">{it.label}</span>
              {it.hint && <span className="pl-6 text-xs text-zinc-500">{it.hint}</span>}
            </button>
          ),
        )}
      </div>
    </>
  );
}
