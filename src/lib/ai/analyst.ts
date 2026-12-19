// Server-side only: AI analysis of news and the economic calendar with the Claude API.
// The API key comes from the server's environment (ANTHROPIC_API_KEY) or from the user's browser per request.
// It is never stored or logged on the server.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import type { CalEvent } from "@/lib/news/events";
import type { NewsItem } from "@/lib/news/tags";
import { AI_MODELS, BriefingSchema, EventPredictionSchema, NewsAnalysisSchema, WeekAheadSchema, type AiModel } from "./schemas";

export class AiError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

const SYSTEM = `You are the market analyst inside TradeDesk, a trading app for forex (majors, crosses, gold) and crypto traders.
Explain in plain, short English for a retail trader. Use only the information you are given plus general market knowledge;
never invent figures, quotes or prices. Talk in probabilities and scenarios, not certainties, and say when the evidence is thin.
Pair names use broker style without slashes (EURUSD, XAUUSD, BTCUSDT); single currencies or coins are fine too (USD, BTC).
This is educational analysis, not financial advice.`;

export function hasServerKey() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

function client(userKey?: string) {
  if (userKey) return new Anthropic({ apiKey: userKey });
  if (hasServerKey()) return new Anthropic();
  throw new AiError("No Claude API key yet. Add one under AI settings on the News page.", 401);
}

async function ask<S extends z.ZodType>(opts: { key?: string; model: AiModel; schema: S; prompt: string; effort: "low" | "medium" | "high" }): Promise<{ data: z.infer<S>; usage: { input: number; output: number }; model: string }> {
  const model = AI_MODELS.some((m) => m.id === opts.model) ? opts.model : "claude-opus-5-5";
  const c = client(opts.key);
  try {
    const res = await c.beta.messages.parse({
      model,
      max_tokens: 16000,
      system: SYSTEM,
      // fall back to another model if this one declines on safety grounds (not available for Haiku)
      ...(model === "claude-haiku-5-5" ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
      output_config: { effort: opts.effort, format: betaZodOutputFormat(opts.schema) },
      messages: [{ role: "user", content: opts.prompt }],
    });
    if (res.stop_reason === "refusal") throw new AiError("The AI declined to analyse this item.", 422);
    if (res.stop_reason === "max_tokens" || !res.parsed_output) throw new AiError("The AI answer was cut off. Try again.", 502);
    return { data: res.parsed_output as z.infer<S>, usage: { input: res.usage.input_tokens, output: res.usage.output_tokens }, model: res.model };
  } catch (e) {
    if (e instanceof AiError) throw e;
    if (e instanceof Anthropic.AuthenticationError) throw new AiError("The Claude API key was not accepted. Check it under AI settings.", 401);
    if (e instanceof Anthropic.PermissionDeniedError) throw new AiError("This API key has no access to that model.", 403);
    if (e instanceof Anthropic.RateLimitError) throw new AiError("Claude API rate limit reached. Wait a minute and try again.", 429);
    if (e instanceof Anthropic.BadRequestError) throw new AiError(`Claude API rejected the request: ${e.message}`, 400);
    if (e instanceof Anthropic.APIConnectionError) throw new AiError("Could not reach the Claude API. Check your internet connection.", 502);
    if (e instanceof Anthropic.APIError) throw new AiError(`Claude API error ${e.status ?? ""}: ${e.message}`, 502);
    throw e;
  }
}

/** Time in the trader's own time zone when it is known, else UTC. */
let zone = "UTC";
const when = (ms: number) => {
  try {
    return `${new Date(ms).toLocaleString("en-GB", { timeZone: zone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} (${zone})`;
  } catch {
    return new Date(ms).toISOString().replace("T", " ").slice(0, 16) + " UTC";
  }
};
const validZone = (tz?: string) => {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
};
const headline = (n: NewsItem) => `- [${when(n.time)}] ${n.source}: ${n.title}${n.summary ? ` | ${n.summary}` : ""}${n.assets.length ? ` (tags: ${n.assets.join(", ")})` : ""}`;
const eventLine = (e: CalEvent) =>
  `- ${when(e.time)} ${e.currency} ${e.title} [${e.impact}] forecast ${e.forecast ?? "n/a"}, previous ${e.previous ?? "n/a"}${e.actual ? `, actual ${e.actual}` : ""}`;

export function analyzeNews(p: { tz?: string; key?: string; model: AiModel; item: NewsItem; context: NewsItem[] }) {
  zone = validZone(p.tz);
  return ask({
    ...p,
    effort: "medium",
    schema: NewsAnalysisSchema,
    prompt: `Now: ${when(Date.now())}.
Analyse this headline for forex and crypto traders: which assets move, which way, how strongly and for how long.

Headline:
${headline(p.item)}

Other recent headlines for context (may be unrelated):
${p.context.slice(0, 15).map(headline).join("\n") || "none"}`,
  });
}

export function briefing(p: { tz?: string; key?: string; model: AiModel; items: NewsItem[]; events: CalEvent[] }) {
  zone = validZone(p.tz);
  return ask({
    ...p,
    effort: "high",
    schema: BriefingSchema,
    prompt: `Now: ${when(Date.now())}.
Write today's market briefing for a forex and crypto trader from these recent headlines and the upcoming high-impact events.

Headlines (newest first):
${p.items.slice(0, 60).map(headline).join("\n")}

Upcoming high-impact events:
${p.events.slice(0, 15).map(eventLine).join("\n") || "none"}`,
  });
}

export function predictEvent(p: { tz?: string; key?: string; model: AiModel; event: CalEvent; related: CalEvent[]; news: NewsItem[] }) {
  zone = validZone(p.tz);
  return ask({
    ...p,
    effort: "high",
    schema: EventPredictionSchema,
    prompt: `Now: ${when(Date.now())}.
Give a probabilistic preview of this economic calendar event: the likely result versus the forecast, three scenarios
(beat, in line, miss) with probabilities and the likely market reaction for the main pairs (and gold and BTC if relevant).
Base it on the forecast versus previous, related releases this week and recent headlines. Say when the edge is small.

Event:
${eventLine(p.event)}

Other releases this week (same and other currencies):
${p.related.slice(0, 25).map(eventLine).join("\n") || "none"}

Recent headlines:
${p.news.slice(0, 25).map(headline).join("\n") || "none"}`,
  });
}

export function weekAhead(p: { tz?: string; key?: string; model: AiModel; events: CalEvent[]; news: NewsItem[] }) {
  zone = validZone(p.tz);
  return ask({
    ...p,
    effort: "high",
    schema: WeekAheadSchema,
    prompt: `Now: ${when(Date.now())}.
Write a week-ahead outlook for forex and crypto traders from this calendar and the recent headlines.
Give "when" in the same time zone as the times below.

Calendar (high and medium impact):
${p.events.slice(0, 60).map(eventLine).join("\n")}

Recent headlines:
${p.news.slice(0, 30).map(headline).join("\n") || "none"}`,
  });
}
