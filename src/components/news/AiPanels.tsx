"use client";

import { useEffect, useState } from "react";
import { AI_MODELS, type AiKind, type Briefing, type EventPrediction, type NewsAnalysis, type WeekAhead } from "@/lib/ai/schemas";
import { cached, costOf, runAi, type AiResult, type AiSettings } from "@/lib/ai/client";

/** Load a cached answer for (kind, key) and run a fresh one on demand. */
export function useAi<T>(kind: AiKind, cacheKey: string, settings: AiSettings) {
  const [result, setResult] = useState<AiResult<T> | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read an earlier answer from localStorage
    setResult(cached<T>(kind, cacheKey, settings.model));
  }, [kind, cacheKey, settings.model]);
  const run = async (payload: Record<string, unknown>) => {
    setLoading(true);
    setError(null);
    try {
      setResult(await runAi<T>(kind, cacheKey, payload, settings));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };
  return { result, loading, error, run };
}

const DIR: Record<string, { t: string; c: string }> = {
  up: { t: "▲ up", c: "text-emerald-400" },
  down: { t: "▼ down", c: "text-red-400" },
  mixed: { t: "◆ mixed", c: "text-amber-400" },
  unclear: { t: "? unclear", c: "text-zinc-400" },
  bullish: { t: "Bullish", c: "text-emerald-400" },
  bearish: { t: "Bearish", c: "text-red-400" },
  neutral: { t: "Neutral", c: "text-zinc-400" },
  beat: { t: "Beat", c: "text-emerald-400" },
  in_line: { t: "In line", c: "text-zinc-300" },
  miss: { t: "Miss", c: "text-red-400" },
};
const Tag = ({ v }: { v: string }) => <span className={`font-medium ${DIR[v]?.c ?? "text-zinc-300"}`}>{DIR[v]?.t ?? v}</span>;

function Footer({ r }: { r: AiResult<unknown> }) {
  const label = AI_MODELS.find((m) => m.id === r.model)?.label.replace(/ \(.*\)/, "") ?? r.model;
  return (
    <p className="mt-2 text-[10px] text-zinc-600">
      {label} · {new Date(r.at).toLocaleString([], { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" })} · cost about ${costOf(r).toFixed(3)}
      {r.cached ? " (cached)" : ""} · AI analysis, not financial advice
    </p>
  );
}

export function AiButton({ onClick, loading, done, label }: { onClick: () => void; loading: boolean; done: boolean; label: string }) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      disabled={loading}
      className="inline-flex items-center gap-1 rounded border border-violet-800/70 bg-violet-950/30 px-2 py-0.5 text-[11px] text-violet-200 hover:border-violet-500 disabled:opacity-60"
    >
      <span aria-hidden>✦</span> {loading ? "Thinking…" : done ? "Refresh" : label}
    </button>
  );
}

export function AiError({ error }: { error: string | null }) {
  if (!error) return null;
  return <p className="mt-2 rounded border border-red-900/60 bg-red-950/20 px-2 py-1 text-xs text-red-300">{error}</p>;
}

export function NewsAnalysisCard({ r }: { r: AiResult<NewsAnalysis> }) {
  const a = r.data;
  return (
    <div className="mt-2 rounded-md border border-violet-900/50 bg-violet-950/15 p-3 text-sm" data-testid="ai-news">
      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
        <span className="text-violet-300">✦ AI analysis</span>
        <Tag v={a.sentiment} />
        <span className="text-zinc-500">
          effect over {a.timeframe} · {a.confidence} confidence
        </span>
      </div>
      <p className="text-zinc-200">{a.summary}</p>
      {a.impacts.length > 0 && (
        <ul className="mt-2 space-y-1">
          {a.impacts.map((i) => (
            <li key={i.asset + i.reason} className="flex gap-2 text-xs">
              <span className="w-20 shrink-0 font-mono text-zinc-200">{i.asset}</span>
              <span className="w-16 shrink-0">
                <Tag v={i.direction} />
              </span>
              <span className="w-14 shrink-0 text-zinc-500">{i.strength}</span>
              <span className="text-zinc-400">{i.reason}</span>
            </li>
          ))}
        </ul>
      )}
      {a.watch.length > 0 && <p className="mt-2 text-xs text-zinc-400">Watch: {a.watch.join(" · ")}</p>}
      <Footer r={r} />
    </div>
  );
}

export function BriefingCard({ r }: { r: AiResult<Briefing> }) {
  const b = r.data;
  return (
    <div className="space-y-3 text-sm" data-testid="ai-briefing">
      <p className="text-base font-medium text-zinc-100">{b.headline}</p>
      <p className="text-zinc-300">{b.overview}</p>
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <h4 className="mb-1 text-xs font-semibold text-zinc-400">Themes</h4>
          <ul className="space-y-1.5">
            {b.themes.map((t) => (
              <li key={t.title} className="text-xs">
                <span className="font-medium text-zinc-200">{t.title}.</span> <span className="text-zinc-400">{t.detail}</span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h4 className="mb-1 text-xs font-semibold text-zinc-400">Bias by asset</h4>
          <ul className="space-y-1">
            {b.assets.map((a) => (
              <li key={a.asset} className="flex gap-2 text-xs">
                <span className="w-16 shrink-0 font-mono text-zinc-200">{a.asset}</span>
                <span className="w-14 shrink-0">
                  <Tag v={a.bias} />
                </span>
                <span className="text-zinc-400">{a.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {b.risks.length > 0 && <p className="text-xs text-amber-300/80">Risks: {b.risks.join(" · ")}</p>}
      <Footer r={r} />
    </div>
  );
}

export function PredictionCard({ r }: { r: AiResult<EventPrediction> }) {
  const p = r.data;
  return (
    <div className="mt-3 rounded-md border border-violet-900/50 bg-violet-950/15 p-3 text-sm" data-testid="ai-event">
      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
        <span className="text-violet-300">✦ AI preview</span>
        <span className="text-zinc-400">
          Most likely: <Tag v={p.lean} /> ({Math.round(p.leanProbability)}%)
        </span>
      </div>
      <p className="text-zinc-200">{p.reasoning}</p>
      <div className="mt-2 grid gap-2 md:grid-cols-3">
        {p.scenarios.map((s) => (
          <div key={s.case} className="rounded border border-zinc-800 bg-zinc-950 p-2 text-xs">
            <div className="mb-1 flex items-center justify-between">
              <Tag v={s.case} />
              <span className="font-mono text-zinc-300">{Math.round(s.probability)}%</span>
            </div>
            <div className="mb-1 h-1 rounded bg-zinc-800">
              <div className="h-1 rounded bg-violet-500" style={{ width: `${Math.min(100, s.probability)}%` }} />
            </div>
            <p className="text-zinc-400">{s.reaction}</p>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
              {s.pairs.map((x) => (
                <span key={x.pair} className="font-mono">
                  {x.pair} <Tag v={x.direction} />
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-amber-300/80">Key risk: {p.keyRisk}</p>
      <p className="mt-1 text-xs text-zinc-400">Trading notes: {p.tradingNotes}</p>
      <Footer r={r} />
    </div>
  );
}

export function WeekCard({ r }: { r: AiResult<WeekAhead> }) {
  const w = r.data;
  return (
    <div className="space-y-3 text-sm" data-testid="ai-week">
      <p className="text-zinc-200">{w.summary}</p>
      <div className="grid gap-3 md:grid-cols-2">
        <ul className="space-y-1.5">
          {w.keyEvents.map((e) => (
            <li key={e.event + e.when} className="text-xs">
              <span className="font-medium text-zinc-200">{e.event}</span> <span className="text-zinc-500">({e.when})</span> · <Tag v={e.lean} />
              <div className="text-zinc-400">{e.why}</div>
            </li>
          ))}
        </ul>
        <div>
          <ul className="space-y-1">
            {w.currencies.map((c) => (
              <li key={c.currency} className="flex gap-2 text-xs">
                <span className="w-12 shrink-0 font-mono text-zinc-200">{c.currency}</span>
                <span className="w-14 shrink-0">
                  <Tag v={c.bias} />
                </span>
                <span className="text-zinc-400">{c.reason}</span>
              </li>
            ))}
          </ul>
          {w.volatileDays.length > 0 && <p className="mt-2 text-xs text-amber-300/80">Most volatile: {w.volatileDays.join(" · ")}</p>}
        </div>
      </div>
      <Footer r={r} />
    </div>
  );
}

export function AiSettingsDialog({ settings, serverKey, onSave, onClose }: { settings: AiSettings; serverKey: boolean; onSave: (s: AiSettings) => void; onClose: () => void }) {
  const [key, setKey] = useState(settings.apiKey);
  const [model, setModel] = useState(settings.model);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onMouseDown={onClose}>
      <div className="w-full max-w-lg rounded-lg border border-zinc-700 bg-zinc-900 p-4 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <h2 className="mb-1 font-semibold">AI settings</h2>
        <p className="mb-3 text-xs text-zinc-400">
          AI analysis uses the Claude API, which is pay per use. Create a key at console.anthropic.com (Settings → API keys). The key stays in this browser and is sent only to this
          app&apos;s own server for each analysis; it is never saved there.
        </p>
        {serverKey && <p className="mb-3 rounded bg-emerald-950/40 px-2 py-1 text-xs text-emerald-300">This server already has a key (ANTHROPIC_API_KEY), so you can leave the field empty.</p>}
        <label className="block text-xs text-zinc-400">
          Claude API key
          <input
            type="password"
            autoComplete="off"
            value={key}
            onChange={(e) => setKey(e.target.value.trim())}
            placeholder="sk-ant-…"
            className="mt-1 w-full rounded border border-zinc-800 bg-zinc-950 px-2 py-1.5 font-mono text-sm outline-none focus:border-violet-600"
          />
        </label>
        <label className="mt-3 block text-xs text-zinc-400">
          Model
          <select value={model} onChange={(e) => setModel(e.target.value as AiSettings["model"])} className="mt-1 w-full rounded border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-sm">
            {AI_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label} · {m.per} per million tokens in / out
              </option>
            ))}
          </select>
        </label>
        <p className="mt-2 text-[11px] text-zinc-500">Typical cost with Opus 5.5: about $0.01 to $0.03 per headline, $0.05 to $0.15 for a briefing, preview or week outlook. Answers are cached, so opening one again is free.</p>
        <div className="mt-4 flex items-center gap-2">
          {settings.apiKey && (
            <button onClick={() => onSave({ ...settings, apiKey: "" })} className="text-xs text-red-400 hover:underline">
              Remove key
            </button>
          )}
          <button onClick={onClose} className="ml-auto rounded px-3 py-1.5 text-sm text-zinc-400 hover:bg-zinc-800">
            Cancel
          </button>
          <button onClick={() => onSave({ apiKey: key, model })} className="rounded bg-violet-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-500">
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
