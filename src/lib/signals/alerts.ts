// Smart alerts: settings, the alert log and how one alert is delivered (browser, sound, Telegram).
import { formatPrice } from "@/lib/binance";
import type { CalEvent } from "@/lib/news/events";
import { STRATEGY_LABEL, type SigTf, type Strategy } from "./engine";
import { signalGrade, type SigMarket, type TradeSignal } from "./scan";

export type SmartAlertSettings = {
  autoScan: boolean;
  tfs: SigTf[];
  markets: SigMarket[];
  cryptoTop: number;
  signals: { enabled: boolean; minScore: number; strategies: Strategy[]; watchlistOnly: boolean; sdAdded?: boolean };
  events: { enabled: boolean; impact: "High" | "Medium"; currencies: string[]; minutesBefore: number };
  delivery: { browser: boolean; sound: boolean; telegram: { enabled: boolean; botToken: string; chatId: string } };
};

export const DEFAULT_SETTINGS: SmartAlertSettings = {
  autoScan: false,
  tfs: ["4h"],
  markets: ["crypto", "forex"],
  cryptoTop: 30,
  signals: { enabled: true, minScore: 65, strategies: ["pullback", "breakout", "reversal", "cross", "sd"], watchlistOnly: false },
  events: { enabled: true, impact: "High", currencies: [], minutesBefore: 15 },
  delivery: { browser: true, sound: true, telegram: { enabled: false, botToken: "", chatId: "" } },
};

const KEY = "tradedesk.smartalerts.v1";
const LOG_KEY = "tradedesk.smartalerts.log.v1";
export const UPDATED_EVENT = "tradedesk:signals-updated";

export function loadSettings(): SmartAlertSettings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (!s) return DEFAULT_SETTINGS;
    return {
      ...DEFAULT_SETTINGS,
      ...s,
      // S&D arrived later: switch it on once for settings saved before it existed
      signals: {
        ...DEFAULT_SETTINGS.signals,
        ...s.signals,
        strategies: s.signals?.sdAdded || !s.signals?.strategies ? (s.signals?.strategies ?? DEFAULT_SETTINGS.signals.strategies) : [...new Set([...s.signals.strategies, "sd"])],
        sdAdded: true,
      },
      events: { ...DEFAULT_SETTINGS.events, ...s.events },
      delivery: { ...DEFAULT_SETTINGS.delivery, ...s.delivery, telegram: { ...DEFAULT_SETTINGS.delivery.telegram, ...s.delivery?.telegram } },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}
export function saveSettings(s: SmartAlertSettings) {
  localStorage.setItem(KEY, JSON.stringify(s));
}

export type AlertLogItem = { id: string; time: number; kind: "signal" | "event" | "test"; title: string; body: string; delivered: string[]; error?: string };

export function loadLog(): AlertLogItem[] {
  try {
    return JSON.parse(localStorage.getItem(LOG_KEY) ?? "[]");
  } catch {
    return [];
  }
}
function addLog(item: AlertLogItem) {
  localStorage.setItem(LOG_KEY, JSON.stringify([item, ...loadLog()].slice(0, 100)));
  window.dispatchEvent(new Event(UPDATED_EVENT));
}

// ---------- message text ----------

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function signalMessage(s: TradeSignal): { title: string; body: string; html: string } {
  const title = `${s.side === "long" ? "LONG" : "SHORT"} ${s.label} ${s.tf} · ${STRATEGY_LABEL[s.strategy]} · score ${s.score} (${signalGrade(s)})`;
  const levels =
    s.strategy === "sd"
      ? `Entry ${formatPrice(s.entry)} · Stop ${formatPrice(s.stop)} · Target ${formatPrice(s.tp2)} (1:${Math.abs((s.tp2 - s.entry) / (s.entry - s.stop)).toFixed(1)}) · Stop to BE at ${formatPrice(s.tp1)}`
      : `Entry ${formatPrice(s.entry)} · Stop ${formatPrice(s.stop)} · TP1 ${formatPrice(s.tp1)} · TP2 ${formatPrice(s.tp2)}`;
  const why = s.reasons.slice(0, 3).join("; ");
  const watch = s.warnings.slice(0, 2).join("; ");
  const body = `${levels}\nWhy: ${why}${watch ? `\nWatch: ${watch}` : ""}`;
  const html = `${s.side === "long" ? "🟢" : "🔴"} <b>${esc(title)}</b>\n${esc(levels)}\n<i>Why:</i> ${esc(why)}${watch ? `\n<i>Watch:</i> ${esc(watch)}` : ""}`;
  return { title, body, html };
}

export function eventMessage(e: CalEvent, minutes: number): { title: string; body: string; html: string } {
  const at = new Date(e.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const title = `${e.currency} ${e.impact.toLowerCase()} impact in ${minutes} min: ${e.title}`;
  const figs = [e.forecast && `forecast ${e.forecast}`, e.previous && `previous ${e.previous}`].filter(Boolean).join(", ");
  const body = `At ${at}${figs ? ` (${figs})` : ""}. Expect volatility on ${e.currency} pairs; tighten stops or wait.`;
  return { title, body, html: `📅 <b>${esc(title)}</b>\n${esc(body)}` };
}

// ---------- delivery ----------

export async function sendTelegram(token: string, chatId: string, html: string): Promise<void> {
  const res = await fetch("/api/notify", {
    method: "POST",
    headers: { "content-type": "application/json", "x-telegram-token": token, "x-telegram-chat": chatId },
    body: JSON.stringify({ text: html }),
  });
  const j = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(j.error ?? `Telegram failed (${res.status})`);
}

/** Short two-tone chime. */
function chime() {
  try {
    const ctx = new AudioContext();
    [660, 990].forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.16);
      g.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + i * 0.16 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.16 + 0.15);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.16);
      o.stop(ctx.currentTime + i * 0.16 + 0.16);
    });
    setTimeout(() => ctx.close(), 700);
  } catch {
    // no audio
  }
}

/** Deliver one alert through every channel that is switched on, and log it. */
export async function deliver(kind: AlertLogItem["kind"], msg: { title: string; body: string; html: string }, settings: SmartAlertSettings, link = "/signals", already: string[] = []) {
  const delivered: string[] = [...already];
  let error: string | undefined;
  const d = settings.delivery;
  if (d.browser && typeof Notification !== "undefined" && Notification.permission === "granted") {
    try {
      const n = new Notification(msg.title, { body: msg.body, tag: msg.title });
      n.onclick = () => {
        window.focus();
        window.location.href = link;
      };
      delivered.push("browser");
    } catch {
      // some browsers only allow notifications from a service worker
    }
  }
  if (d.sound) {
    chime();
    delivered.push("sound");
  }
  if (d.telegram.enabled && d.telegram.botToken && d.telegram.chatId) {
    try {
      await sendTelegram(d.telegram.botToken, d.telegram.chatId, msg.html);
      delivered.push("telegram");
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  addLog({ id: Math.random().toString(36).slice(2, 10), time: Date.now(), kind, title: msg.title, body: msg.body, delivered, error });
}
