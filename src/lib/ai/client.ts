// Browser side of the AI analyst: settings, a local cache of answers, and the call to /api/ai.
import type { AiKind, AiModel } from "./schemas";

export type AiSettings = { apiKey: string; model: AiModel };
const SETTINGS_KEY = "tradedesk.ai.v1";
const CACHE_KEY = "tradedesk.ai.cache.v1";
export const DEFAULT_AI: AiSettings = { apiKey: "", model: "claude-opus-5-5" };

export function loadAi(): AiSettings {
  try {
    return { ...DEFAULT_AI, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}") };
  } catch {
    return DEFAULT_AI;
  }
}
export function saveAi(s: AiSettings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

export type AiResult<T> = { data: T; usage: { input: number; output: number }; model: string; at: number; cached?: boolean };

const PRICE: Record<string, [number, number]> = { "claude-opus-5-5": [4, 20], "claude-sonnet-5-5": [2, 10], "claude-haiku-5-5": [0.1, 0.5] };
/** Rough cost in USD of one answer (fallback models are priced as the requested one). */
export function costOf(r: { usage: { input: number; output: number }; model: string }): number {
  const [i, o] = PRICE[r.model] ?? PRICE["claude-opus-5-5"];
  return (r.usage.input * i + r.usage.output * o) / 1e6;
}

type Cache = Record<string, AiResult<unknown>>;
function readCache(): Cache {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? "{}");
  } catch {
    return {};
  }
}
export function cached<T>(kind: AiKind, cacheKey: string, model: AiModel): AiResult<T> | undefined {
  return readCache()[`${kind}|${model}|${cacheKey}`] as AiResult<T> | undefined;
}
function remember(k: string, r: AiResult<unknown>) {
  const c = readCache();
  c[k] = r;
  // keep the newest 150 answers
  const keys = Object.keys(c).sort((a, b) => c[b].at - c[a].at);
  for (const old of keys.slice(150)) delete c[old];
  localStorage.setItem(CACHE_KEY, JSON.stringify(c));
}

export async function runAi<T>(kind: AiKind, cacheKey: string, payload: Record<string, unknown>, s: AiSettings): Promise<AiResult<T>> {
  const res = await fetch("/api/ai", {
    method: "POST",
    headers: { "content-type": "application/json", ...(s.apiKey ? { "x-claude-key": s.apiKey } : {}) },
    body: JSON.stringify({ kind, model: s.model, cacheKey, ...payload }),
  });
  const j = await res.json().catch(() => ({ error: `Server answered ${res.status}` }));
  if (!res.ok || j.error) throw new Error(j.error ?? `Server answered ${res.status}`);
  const r = j as AiResult<T>;
  remember(`${kind}|${s.model}|${cacheKey}`, r);
  return r;
}
