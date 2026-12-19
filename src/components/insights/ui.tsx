"use client";

import { useCallback, useEffect, useState } from "react";
import type { FlowPart } from "@/lib/flows/types";

export function Card({ title, help, right, children, testId }: { title: string; help?: string; right?: React.ReactNode; children: React.ReactNode; testId?: string }) {
  return (
    <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-4" data-testid={testId}>
      <div className="mb-3 flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">{title}</h2>
          {help && <p className="mt-0.5 max-w-3xl text-xs text-zinc-500">{help}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

export function Stat({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "up" | "down" }) {
  return (
    <div className="rounded-md bg-zinc-900 px-3 py-2">
      <div className="text-[11px] text-zinc-500">{label}</div>
      <div className={`font-mono text-lg ${tone === "up" ? "text-emerald-400" : tone === "down" ? "text-red-400" : "text-zinc-100"}`}>{value}</div>
      {sub && <div className="text-[11px] text-zinc-500">{sub}</div>}
    </div>
  );
}

export function Toggle<T extends string>({ value, options, onChange, labels }: { value: T; options: readonly T[]; onChange: (v: T) => void; labels?: Partial<Record<T, string>> }) {
  return (
    <div className="flex flex-wrap rounded-md border border-zinc-800 p-0.5">
      {options.map((o) => (
        <button key={o} onClick={() => onChange(o)} className={`rounded px-2.5 py-1 text-xs ${value === o ? "bg-zinc-800 text-zinc-50" : "text-zinc-400 hover:text-zinc-100"}`}>
          {labels?.[o] ?? o}
        </button>
      ))}
    </div>
  );
}

export type FlowState<T> = { loading: boolean; data?: T; errors: string[]; updated?: number };

/** Load one part of /api/flows, with a refresh that skips the server cache. */
export function useFlow<T>(part: FlowPart) {
  const [state, setState] = useState<FlowState<T>>({ loading: true, errors: [] });
  const load = useCallback(
    (fresh = false) => {
      setState((s) => ({ ...s, loading: true }));
      fetch(`/api/flows?part=${part}${fresh ? "&fresh=1" : ""}`)
        .then((r) => r.json())
        .then((j: { data: T | null; errors?: string[]; updated?: number }) => setState({ loading: false, data: j.data ?? undefined, errors: j.errors ?? [], updated: j.updated }))
        .catch((e) => setState({ loading: false, errors: [`Could not load: ${e instanceof Error ? e.message : e}`] }));
    },
    [part],
  );
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- start loading once on mount
    load();
  }, [load]);
  return { ...state, reload: () => load(true) };
}

export function Loading({ state, what }: { state: FlowState<unknown>; what: string }) {
  if (state.loading) return <div className="grid h-32 place-items-center text-sm text-zinc-500">Loading {what}…</div>;
  return <div className="grid h-32 place-items-center px-4 text-center text-sm text-zinc-500">{state.errors[0] ?? `No ${what} data.`}</div>;
}

/** Header row for a tab: title, short help, last update, refresh button, and any source errors. */
export function TabHeader({ title, help, state, onRefresh }: { title: string; help: string; state: FlowState<unknown>; onRefresh: () => void }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">{title}</h1>
        <span className="text-xs text-zinc-500">{help}</span>
        <div className="ml-auto flex items-center gap-3 text-xs text-zinc-500">
          {state.updated && <span>Updated {new Date(state.updated).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>}
          <button onClick={onRefresh} disabled={state.loading} className="rounded border border-zinc-700 px-3 py-1.5 text-sm text-zinc-200 hover:bg-zinc-900 disabled:opacity-50">
            {state.loading ? "Loading…" : "Refresh"}
          </button>
        </div>
      </div>
      {!state.loading && state.data !== undefined && state.errors.length > 0 && (
        <details className="rounded-md border border-amber-900/60 bg-amber-950/30 px-3 py-2 text-xs text-amber-300">
          <summary className="cursor-pointer">
            {state.errors.length} source{state.errors.length > 1 ? "s" : ""} could not load
          </summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {state.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export const usdShort = (n: number | undefined) => {
  if (n === undefined || !Number.isFinite(n)) return "-";
  const a = Math.abs(n);
  const s = n < 0 ? "-" : "";
  if (a >= 1e12) return `${s}$${(a / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(0)}K`;
  return `${s}$${a.toFixed(0)}`;
};
export const num = (n: number, d = 0) => (Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d }) : "-");
export const signed = (n: number, d = 0) => (Number.isFinite(n) ? `${n >= 0 ? "+" : ""}${num(n, d)}` : "-");
export const pct = (n: number | undefined, d = 1) => (n === undefined || !Number.isFinite(n) ? "-" : `${n >= 0 ? "+" : ""}${n.toFixed(d)}%`);
export const shortAddr = (a?: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
export function ago(sec: number, now: number) {
  const m = Math.max(0, Math.round((now - sec * 1000) / 60_000));
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}
