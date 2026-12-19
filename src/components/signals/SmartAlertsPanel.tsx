"use client";

import { useEffect, useState } from "react";
import { DEFAULT_SETTINGS, UPDATED_EVENT, deliver, loadLog, loadSettings, saveSettings, sendTelegram, type AlertLogItem, type SmartAlertSettings } from "@/lib/signals/alerts";
import { STRATEGIES, type SigTf } from "@/lib/signals/engine";

const CURRENCIES = ["USD", "EUR", "GBP", "JPY", "AUD", "CAD", "CHF", "NZD", "CNY"];
const TFS: SigTf[] = ["15m", "30m", "1h", "4h", "1d"];

function Section({ title, help, children }: { title: string; help?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-4">
      <h2 className="font-semibold">{title}</h2>
      {help && <p className="mt-0.5 mb-3 text-xs text-zinc-500">{help}</p>}
      <div className="space-y-3 text-sm">{children}</div>
    </section>
  );
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex items-center gap-2 text-zinc-300">
      <input type="checkbox" className="accent-sky-500" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}

const chip = (on: boolean) => `rounded border px-2 py-0.5 text-xs ${on ? "border-sky-600 bg-sky-950 text-sky-200" : "border-zinc-800 text-zinc-400 hover:text-zinc-200"}`;
const input = "rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-sm";

export default function SmartAlertsPanel() {
  const [s, setS] = useState<SmartAlertSettings>(DEFAULT_SETTINGS);
  const [log, setLog] = useState<AlertLogItem[]>([]);
  const [perm, setPerm] = useState<string>("default");
  const [test, setTest] = useState<{ busy: boolean; msg?: string; ok?: boolean }>({ busy: false });

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read saved settings after mount (localStorage)
    setS(loadSettings());
    setLog(loadLog());
    setPerm(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
    const on = () => setLog(loadLog());
    window.addEventListener(UPDATED_EVENT, on);
    return () => window.removeEventListener(UPDATED_EVENT, on);
  }, []);

  const save = (next: SmartAlertSettings) => {
    setS(next);
    saveSettings(next);
  };
  const toggleIn = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const askPermission = async () => {
    if (typeof Notification === "undefined") return;
    setPerm(await Notification.requestPermission());
  };

  const sendTest = async () => {
    setTest({ busy: true });
    const tg = s.delivery.telegram;
    try {
      const viaTelegram = tg.enabled && tg.botToken && tg.chatId;
      if (viaTelegram) await sendTelegram(tg.botToken, tg.chatId, "✅ <b>TradeDesk test</b>\nSmart alerts will arrive here.");
      await deliver("test", { title: "TradeDesk test alert", body: "Smart alerts are working.", html: "" }, { ...s, delivery: { ...s.delivery, telegram: { ...tg, enabled: false } } }, "/signals", viaTelegram ? ["telegram"] : []);
      setTest({ busy: false, ok: true, msg: tg.enabled ? "Sent. Check Telegram and your notifications." : "Sent. Check your notifications." });
    } catch (e) {
      setTest({ busy: false, ok: false, msg: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2" data-testid="smart-alerts">
      <div className="space-y-4">
        <div className="rounded-lg border border-sky-900/60 bg-sky-950/30 px-3 py-2 text-xs text-sky-200">
          Smart alerts run while TradeDesk is open in any tab (it can be in the background). Alerts that run with the app closed need a server, which comes with accounts and hosting.
        </div>

        <Section title="Automatic scan" help="Scans again right after each candle closes on the chosen timeframes and saves every setup to the history.">
          <Check checked={s.autoScan} onChange={(v) => save({ ...s, autoScan: v })}>
            Scan automatically
          </Check>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-zinc-500">Timeframes</span>
            {TFS.map((t) => (
              <button key={t} onClick={() => save({ ...s, tfs: toggleIn(s.tfs, t) })} className={chip(s.tfs.includes(t))}>
                {t}
              </button>
            ))}
            <span className="ml-3 text-xs text-zinc-500">Markets</span>
            {(["crypto", "forex"] as const).map((m) => (
              <button key={m} onClick={() => save({ ...s, markets: toggleIn(s.markets, m) })} className={chip(s.markets.includes(m))}>
                {m === "crypto" ? "Crypto" : "Forex & gold"}
              </button>
            ))}
            <select value={s.cryptoTop} onChange={(e) => save({ ...s, cryptoTop: Number(e.target.value) })} className={input} aria-label="Crypto coins">
              {[20, 30, 50, 80].map((n) => (
                <option key={n} value={n}>
                  Top {n} coins
                </option>
              ))}
            </select>
          </div>
        </Section>

        <Section title="Signal alerts" help="Get told when a new setup appears on the bar that just closed.">
          <Check checked={s.signals.enabled} onChange={(v) => save({ ...s, signals: { ...s.signals, enabled: v } })}>
            Alert me on new signals
          </Check>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-zinc-500">Minimum score</span>
            <select value={s.signals.minScore} onChange={(e) => save({ ...s, signals: { ...s.signals, minScore: Number(e.target.value) } })} className={input} aria-label="Minimum score">
              {[50, 60, 65, 70, 75, 80].map((n) => (
                <option key={n} value={n}>
                  {n}
                  {n === 60 ? " (grade B)" : n === 75 ? " (grade A)" : ""}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-zinc-500">Strategies</span>
            {STRATEGIES.map((x) => (
              <button key={x.id} onClick={() => save({ ...s, signals: { ...s.signals, strategies: toggleIn(s.signals.strategies, x.id) } })} className={chip(s.signals.strategies.includes(x.id))} title={x.help}>
                {x.label}
              </button>
            ))}
          </div>
          <Check checked={s.signals.watchlistOnly} onChange={(v) => save({ ...s, signals: { ...s.signals, watchlistOnly: v } })}>
            Only markets in my watchlists
          </Check>
        </Section>

        <Section title="News alerts" help="A reminder before high-impact economic news, so you can tighten stops or stay out.">
          <Check checked={s.events.enabled} onChange={(v) => save({ ...s, events: { ...s.events, enabled: v } })}>
            Remind me before news
          </Check>
          <div className="flex flex-wrap items-center gap-2">
            <select value={s.events.impact} onChange={(e) => save({ ...s, events: { ...s.events, impact: e.target.value as "High" | "Medium" } })} className={input} aria-label="Impact">
              <option value="High">High impact only</option>
              <option value="Medium">High and medium impact</option>
            </select>
            <select value={s.events.minutesBefore} onChange={(e) => save({ ...s, events: { ...s.events, minutesBefore: Number(e.target.value) } })} className={input} aria-label="Minutes before">
              {[5, 10, 15, 30, 60].map((n) => (
                <option key={n} value={n}>
                  {n} min before
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-zinc-500">Currencies</span>
            {CURRENCIES.map((c) => (
              <button key={c} onClick={() => save({ ...s, events: { ...s.events, currencies: toggleIn(s.events.currencies, c) } })} className={chip(s.events.currencies.includes(c))}>
                {c}
              </button>
            ))}
            <span className="text-xs text-zinc-500">{s.events.currencies.length ? "" : "(none picked = all)"}</span>
          </div>
        </Section>
      </div>

      <div className="space-y-4">
        <Section title="Where alerts go">
          <div className="flex flex-wrap items-center gap-3">
            <Check checked={s.delivery.browser} onChange={(v) => save({ ...s, delivery: { ...s.delivery, browser: v } })}>
              Desktop notification
            </Check>
            {perm === "granted" ? (
              <span className="text-xs text-emerald-400">Allowed</span>
            ) : perm === "denied" ? (
              <span className="text-xs text-red-400">Blocked in the browser: allow notifications for this site in its settings</span>
            ) : perm === "unsupported" ? (
              <span className="text-xs text-zinc-500">Not supported in this browser</span>
            ) : (
              <button onClick={askPermission} className="rounded border border-zinc-700 px-2 py-1 text-xs hover:bg-zinc-900">
                Allow notifications
              </button>
            )}
          </div>
          <Check checked={s.delivery.sound} onChange={(v) => save({ ...s, delivery: { ...s.delivery, sound: v } })}>
            Sound
          </Check>
          <div className="rounded-md border border-zinc-800 p-3">
            <Check checked={s.delivery.telegram.enabled} onChange={(v) => save({ ...s, delivery: { ...s.delivery, telegram: { ...s.delivery.telegram, enabled: v } } })}>
              Telegram
            </Check>
            <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-xs text-zinc-400">
              <li>In Telegram, open @BotFather, send /newbot and copy the bot token.</li>
              <li>Open your new bot and press Start (it can only message people who started it).</li>
              <li>Get your chat ID from @userinfobot, or use @yourchannel after adding the bot as admin.</li>
            </ol>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <input
                type="password"
                autoComplete="off"
                placeholder="Bot token 123456789:ABC…"
                value={s.delivery.telegram.botToken}
                onChange={(e) => save({ ...s, delivery: { ...s.delivery, telegram: { ...s.delivery.telegram, botToken: e.target.value.trim() } } })}
                className={input}
                aria-label="Telegram bot token"
              />
              <input
                placeholder="Chat ID"
                value={s.delivery.telegram.chatId}
                onChange={(e) => save({ ...s, delivery: { ...s.delivery, telegram: { ...s.delivery.telegram, chatId: e.target.value.trim() } } })}
                className={input}
                aria-label="Telegram chat ID"
              />
            </div>
            <p className="mt-1 text-[11px] text-zinc-500">The token stays in this browser and is only passed to this app&apos;s own server to send each message.</p>
          </div>
          <div className="flex items-center gap-3">
            <button onClick={sendTest} disabled={test.busy} className="rounded bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-500 disabled:opacity-50">
              {test.busy ? "Sending…" : "Send a test alert"}
            </button>
            {test.msg && <span className={`text-xs ${test.ok ? "text-emerald-400" : "text-red-400"}`}>{test.msg}</span>}
          </div>
        </Section>

        <Section title="Recent alerts">
          {log.length ? (
            <ul className="max-h-[420px] space-y-2 overflow-auto" data-testid="alert-log">
              {log.map((l) => (
                <li key={l.id} className="rounded-md bg-zinc-900 px-3 py-2">
                  <div className="flex items-center gap-2 text-xs text-zinc-500">
                    <span>{new Date(l.time).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                    <span>{l.kind}</span>
                    <span className="ml-auto">{l.delivered.join(", ") || "not delivered"}</span>
                  </div>
                  <div className="text-sm text-zinc-100">{l.title}</div>
                  <div className="whitespace-pre-line text-xs text-zinc-400">{l.body}</div>
                  {l.error && <div className="text-xs text-red-400">Telegram: {l.error}</div>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-zinc-500">Nothing yet.</p>
          )}
        </Section>
      </div>
    </div>
  );
}
