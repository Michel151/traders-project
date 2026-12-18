"use client";

import { useEffect, useState } from "react";
import { alertId, conditionText, type AlertCondition, type PriceAlert } from "@/lib/alerts";
import { XIcon } from "./icons";

export type AlertDraft = { symbol: string; label: string; price?: number; drawingId?: string; drawingLabel?: string };

export default function AlertDialog({
  draft,
  onCreate,
  onClose,
}: {
  draft: AlertDraft;
  onCreate: (a: PriceAlert) => void;
  onClose: () => void;
}) {
  const [condition, setCondition] = useState<AlertCondition>("crossing");
  const [price, setPrice] = useState<number>(draft.price ?? NaN);
  const [message, setMessage] = useState("");
  const [repeat, setRepeat] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const onLine = !!draft.drawingId;
  const valid = onLine || Number.isFinite(price);

  function create() {
    if (typeof Notification !== "undefined" && Notification.permission === "default") Notification.requestPermission();
    onCreate({
      id: alertId(),
      symbol: draft.symbol,
      label: draft.label,
      condition,
      price: onLine ? undefined : price,
      drawingId: draft.drawingId,
      message: message.trim() || undefined,
      repeat,
      status: "active",
      createdAt: Date.now(),
    });
  }

  const field = "w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm outline-none focus:border-emerald-600";
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onMouseDown={onClose}>
      <div className="w-full max-w-sm overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center border-b border-zinc-800 px-4 py-3">
          <h2 className="font-semibold">Create alert on {draft.label}</h2>
          <button onClick={onClose} className="ml-auto rounded p-1 text-zinc-400 hover:bg-zinc-800" aria-label="Close">
            <XIcon />
          </button>
        </div>
        <div className="space-y-3 p-4 text-sm">
          <label className="block">
            <span className="mb-1 block text-xs text-zinc-400">Condition</span>
            <select value={condition} onChange={(e) => setCondition(e.target.value as AlertCondition)} className={field}>
              {(Object.keys(conditionText) as AlertCondition[]).map((c) => (
                <option key={c} value={c}>{conditionText[c]}</option>
              ))}
            </select>
          </label>
          {onLine ? (
            <div className="rounded border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-zinc-300">Follows your {draft.drawingLabel ?? "line"}</div>
          ) : (
            <label className="block">
              <span className="mb-1 block text-xs text-zinc-400">Price</span>
              <input type="number" step="any" autoFocus value={Number.isFinite(price) ? price : ""} onChange={(e) => setPrice(e.target.valueAsNumber)} className={field} />
            </label>
          )}
          <label className="block">
            <span className="mb-1 block text-xs text-zinc-400">Message (optional)</span>
            <input value={message} onChange={(e) => setMessage(e.target.value)} placeholder="e.g. Retest of support, look for long" className={field} />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} className="accent-emerald-500" />
            <span>Repeat every time (otherwise only once)</span>
          </label>
          <p className="text-xs text-zinc-500">Alerts run while TradeDesk is open in your browser.</p>
        </div>
        <div className="flex justify-end gap-2 border-t border-zinc-800 px-4 py-3">
          <button onClick={onClose} className="rounded px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-800">Cancel</button>
          <button disabled={!valid} onClick={create} className="rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium hover:bg-emerald-500 disabled:opacity-40">
            Create
          </button>
        </div>
      </div>
    </div>
  );
}
