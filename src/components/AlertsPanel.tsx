"use client";

import { formatPrice } from "@/lib/binance";
import { conditionText, type PriceAlert } from "@/lib/alerts";
import { TrashIcon } from "./icons";

export default function AlertsPanel({
  alerts,
  onChange,
  onOpen,
}: {
  alerts: PriceAlert[];
  onChange: (a: PriceAlert[]) => void;
  onOpen: (symbol: string) => void;
}) {
  const sorted = [...alerts].sort((a, b) => (a.status === b.status ? b.createdAt - a.createdAt : a.status === "active" ? -1 : 1));
  if (!alerts.length)
    return (
      <div className="px-4 py-8 text-center text-sm text-zinc-500">
        No alerts yet. Use the bell button on the chart, or select a drawn line and click its bell.
      </div>
    );
  return (
    <div>
      <div className="flex items-center justify-between px-3 py-2 text-xs text-zinc-500">
        <span>{alerts.filter((a) => a.status === "active").length} active</span>
        {alerts.some((a) => a.status === "triggered") && (
          <button onClick={() => onChange(alerts.filter((a) => a.status !== "triggered"))} className="hover:text-zinc-200">
            Clear triggered
          </button>
        )}
      </div>
      {sorted.map((a) => (
        <div key={a.id} className="group flex items-start gap-2 border-t border-zinc-900 px-3 py-2 text-sm hover:bg-zinc-900">
          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${a.status === "active" ? "bg-emerald-500" : "bg-zinc-600"}`} />
          <button onClick={() => onOpen(a.symbol)} className="min-w-0 flex-1 text-left">
            <div className="font-medium">
              {a.label} <span className="font-normal text-zinc-400">{conditionText[a.condition]}</span>{" "}
              {a.price !== undefined ? <span className="font-mono">{formatPrice(a.price)}</span> : <span className="text-zinc-400">drawn line</span>}
            </div>
            {a.message && <div className="truncate text-xs text-zinc-400">{a.message}</div>}
            <div className="text-[11px] text-zinc-500">
              {a.status === "triggered" && a.triggeredAt
                ? `Triggered ${new Date(a.triggeredAt).toLocaleString()} at ${formatPrice(a.lastPrice ?? NaN)}`
                : a.repeat
                  ? "Every time"
                  : "Once"}
            </div>
          </button>
          {a.status === "triggered" && (
            <button
              onClick={() => onChange(alerts.map((x) => (x.id === a.id ? { ...x, status: "active" } : x)))}
              className="text-xs text-zinc-400 hover:text-emerald-400"
            >
              Restart
            </button>
          )}
          <button onClick={() => onChange(alerts.filter((x) => x.id !== a.id))} title="Delete" className="text-zinc-500 hover:text-red-400">
            <TrashIcon />
          </button>
        </div>
      ))}
    </div>
  );
}
