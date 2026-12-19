// Shapes of the AI analyses (shared by the server route and the UI).
import { z } from "zod";

const Direction = z.enum(["up", "down", "mixed", "unclear"]);
const Level = z.enum(["low", "medium", "high"]);

export const NewsAnalysisSchema = z.object({
  summary: z.string().describe("Two or three plain sentences: what happened and why traders care."),
  sentiment: z.enum(["bullish", "bearish", "mixed", "neutral"]).describe("Overall tone for risk assets."),
  impacts: z
    .array(
      z.object({
        asset: z.string().describe("Pair or coin, e.g. EURUSD, XAUUSD, BTC, USD"),
        direction: Direction,
        strength: Level,
        reason: z.string().describe("One sentence on the mechanism."),
      }),
    )
    .describe("Most affected assets first, at most 5."),
  timeframe: z.enum(["hours", "days", "weeks"]).describe("How long the effect is likely to matter."),
  watch: z.array(z.string()).describe("Up to 3 things to watch next (levels, data, follow-up events)."),
  confidence: Level,
});
export type NewsAnalysis = z.infer<typeof NewsAnalysisSchema>;

export const BriefingSchema = z.object({
  headline: z.string().describe("One-line takeaway for today."),
  overview: z.string().describe("A short paragraph on the overall market mood."),
  themes: z.array(z.object({ title: z.string(), detail: z.string() })).describe("3 to 5 main themes from the headlines."),
  assets: z
    .array(z.object({ asset: z.string(), bias: z.enum(["bullish", "bearish", "neutral"]), reason: z.string() }))
    .describe("Bias for the most discussed assets, at most 8."),
  risks: z.array(z.string()).describe("Up to 4 risks or events that could change the picture."),
});
export type Briefing = z.infer<typeof BriefingSchema>;

export const EventPredictionSchema = z.object({
  lean: z.enum(["beat", "in_line", "miss", "unclear"]).describe("Most likely result versus the forecast. For speeches: beat = hawkish, miss = dovish."),
  leanProbability: z.number().describe("Probability in percent (0-100) of the lean."),
  reasoning: z.string().describe("Why, in 2 to 4 sentences, using the data given."),
  scenarios: z
    .array(
      z.object({
        case: z.enum(["beat", "in_line", "miss"]),
        probability: z.number().describe("Percent, the three cases add up to about 100."),
        reaction: z.string().describe("Likely market reaction in one or two sentences."),
        pairs: z.array(z.object({ pair: z.string(), direction: Direction })).describe("Up to 4 pairs or coins and their likely direction."),
      }),
    )
    .describe("Exactly three scenarios: beat, in_line, miss."),
  keyRisk: z.string().describe("The main thing that could make this call wrong."),
  tradingNotes: z.string().describe("Practical notes: volatility, spreads, waiting for the candle close, position size."),
});
export type EventPrediction = z.infer<typeof EventPredictionSchema>;

export const WeekAheadSchema = z.object({
  summary: z.string().describe("The week in a short paragraph."),
  keyEvents: z
    .array(z.object({ event: z.string(), when: z.string(), why: z.string(), lean: z.enum(["beat", "in_line", "miss", "unclear"]) }))
    .describe("The most important events, at most 6, in date order."),
  currencies: z.array(z.object({ currency: z.string(), bias: z.enum(["bullish", "bearish", "neutral"]), reason: z.string() })).describe("Bias per major currency or crypto."),
  volatileDays: z.array(z.string()).describe("Days or sessions likely to be most volatile."),
});
export type WeekAhead = z.infer<typeof WeekAheadSchema>;

export type AiKind = "news" | "briefing" | "event" | "week";
export const AI_MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 (best)", per: "$4 / $20" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 (faster)", per: "$2 / $10" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 (cheapest)", per: "$0.10 / $0.50" },
] as const;
export type AiModel = (typeof AI_MODELS)[number]["id"];
