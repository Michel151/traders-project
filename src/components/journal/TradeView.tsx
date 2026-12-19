"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import TradeChart from "@/components/journal/TradeChart";
import Screenshots from "@/components/journal/Screenshots";
import TradeForm from "@/components/TradeForm";
import { EMOTIONS, MISTAKES, fmtHold, holdMinutes, tradePips, tradePnl, tradeR, type Trade } from "@/lib/journal";
import { useJournal } from "@/lib/useJournal";
import { loadPlaybooks, type Playbook } from "@/lib/journalExtras";

const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const field = "w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-sm outline-none focus:border-emerald-600";

function Info({ label, value, tone }: { label: string; value: React.ReactNode; tone?: "up" | "down" }) {
  return (
    <div>
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`font-mono text-sm tabular-nums ${tone === "up" ? "text-emerald-400" : tone === "down" ? "text-red-400" : "text-zinc-200"}`}>{value}</div>
    </div>
  );
}

function Chip({ on, onClick, children, tone = "emerald" }: { on: boolean; onClick: () => void; children: React.ReactNode; tone?: "emerald" | "red" }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border px-2.5 py-0.5 text-xs ${
        on ? (tone === "red" ? "border-red-600 bg-red-950/60 text-red-300" : "border-emerald-600 bg-emerald-950/60 text-emerald-300") : "border-zinc-700 text-zinc-400 hover:border-zinc-500"
      }`}
    >
      {children}
    </button>
  );
}

export default function TradeView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { trades, loaded, update } = useJournal();
  const [editing, setEditing] = useState(false);
  const [tagDraft, setTagDraft] = useState("");

  const sorted = useMemo(() => [...trades].sort((a, b) => b.openedAt.localeCompare(a.openedAt)), [trades]);
  const idx = sorted.findIndex((t) => t.id === id);
  const t = sorted[idx];
  const [playbooks, setPlaybooks] = useState<Playbook[]>([]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read saved playbooks once on mount
    setPlaybooks(loadPlaybooks());
  }, []);
  const setups = useMemo(() => [...new Set([...playbooks.map((p) => p.name), ...trades.map((x) => x.strategy)].filter(Boolean))] as string[], [trades, playbooks]);
  // the chart only needs to reload when prices / times change, not when notes change
  const chartKey = t ? [t.symbol, t.side, t.entryPrice, t.exitPrice, t.stopLoss, t.takeProfit, t.openedAt, t.closedAt].join("|") : "";
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on chartKey on purpose
  const chartTrade = useMemo(() => t, [chartKey]);

  if (!loaded) return <main className="p-6 text-sm text-zinc-500">Loading…</main>;
  if (!t)
    return (
      <main className="mx-auto max-w-3xl p-6 text-sm text-zinc-400">
        Trade not found. <Link href="/journal" className="text-emerald-400 hover:underline">Back to the journal</Link>
      </main>
    );

  const patch = (p: Partial<Trade>) => update((all) => all.map((x) => (x.id === t.id ? { ...x, ...p } : x)));
  const pnl = tradePnl(t);
  const r = tradeR(t);
  const prev = sorted[idx + 1];
  const next = sorted[idx - 1];
  const toggle = (list: string[] | undefined, v: string) => (list?.includes(v) ? list.filter((x) => x !== v) : [...(list ?? []), v]);

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/journal" className="text-sm text-zinc-400 hover:text-zinc-100">
          ← Journal
        </Link>
        <h1 className="text-xl font-semibold">{t.symbol}</h1>
        <span className={`rounded px-2 py-0.5 text-xs font-medium uppercase ${t.side === "long" ? "bg-emerald-900/60 text-emerald-300" : "bg-red-900/60 text-red-300"}`}>{t.side}</span>
        {t.plan && (
          <span className="rounded bg-sky-950 px-2 py-0.5 text-xs text-sky-300" title="Logged from the S&D plan. TradeDesk follows the chart and fills in the result.">
            S&D plan · {t.plan.status === "waiting" ? "waiting for the limit" : t.plan.status === "open" ? (t.plan.beMoved ? "running, stop at entry" : "running") : t.plan.status === "missed" ? "not filled" : "closed"}
            {t.plan.auto && (t.plan.status === "waiting" || t.plan.status === "open") ? " · auto tracked" : ""}
          </span>
        )}
        {pnl === undefined ? (
          t.plan?.status === "waiting" || t.plan?.status === "missed" ? null : <span className="rounded bg-amber-900/50 px-2 py-0.5 text-xs text-amber-300">Open</span>
        ) : (
          <span className={`font-mono text-lg ${pnl >= 0 ? "text-emerald-400" : "text-red-400"}`}>
            {money(pnl)}
            {r !== undefined && <span className="ml-2 text-sm">{r >= 0 ? "+" : ""}{r.toFixed(2)}R</span>}
            {tradePips(t) !== undefined && (
              <span className="ml-2 text-sm">
                {tradePips(t)! >= 0 ? "+" : ""}
                {tradePips(t)!.toFixed(1)} pips
              </span>
            )}
          </span>
        )}
        <span className="text-xs text-zinc-500">
          {t.account ? `${t.account} · ` : ""}
          {t.source}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <button disabled={!prev} onClick={() => prev && router.push(`/journal/${prev.id}`)} className="rounded px-2 py-1 text-sm text-zinc-400 hover:bg-zinc-900 disabled:opacity-30">
            ‹ Older
          </button>
          <button disabled={!next} onClick={() => next && router.push(`/journal/${next.id}`)} className="rounded px-2 py-1 text-sm text-zinc-400 hover:bg-zinc-900 disabled:opacity-30">
            Newer ›
          </button>
          <button onClick={() => setEditing((e) => !e)} className="ml-2 rounded border border-zinc-700 px-3 py-1 text-sm hover:bg-zinc-900">
            {editing ? "Close editor" : "Edit prices / times"}
          </button>
        </div>
      </div>

      {editing && (
        <TradeForm
          initial={t}
          onSave={(nt) => {
            update((all) => all.map((x) => (x.id === nt.id ? nt : x)));
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      )}

      <div className="grid grid-cols-3 gap-3 rounded-lg border border-zinc-800 bg-zinc-950 p-3 md:grid-cols-10">
        <Info label="Entry" value={t.entryPrice} />
        <Info label="Exit" value={t.exitPrice ?? "-"} />
        <Info label="Quantity" value={t.quantity} />
        <Info label="Stop loss" value={t.stopLoss ?? "-"} />
        <Info label="Take profit" value={t.takeProfit ?? "-"} />
        <Info label="Fees" value={t.fees !== undefined ? money(t.fees) : "-"} />
        {t.riskAmount ? <Info label="Planned risk" value={money(t.riskAmount)} /> : null}
        <Info label="Held" value={fmtHold(holdMinutes(t))} />
        <Info label="Opened" value={new Date(t.openedAt).toLocaleString()} />
        <Info label="Closed" value={t.closedAt ? new Date(t.closedAt).toLocaleString() : "-"} />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-3">
          <div className="overflow-hidden rounded-lg border border-zinc-800">{chartTrade && <TradeChart trade={chartTrade} />}</div>
          <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
            <h2 className="mb-2 text-sm font-semibold">Screenshots</h2>
            <Screenshots ids={t.screenshots ?? []} onChange={(screenshots) => patch({ screenshots })} />
            {t.screenshotUrl && (
              <a href={t.screenshotUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block text-xs text-emerald-400 hover:underline">
                Linked chart: {t.screenshotUrl}
              </a>
            )}
          </section>
        </div>

        <div key={t.id} className="space-y-4 lg:col-span-2">
          <section className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-950 p-3">
            <h2 className="text-sm font-semibold">Plan</h2>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-zinc-400">
                Setup / strategy
                <input list="setups" defaultValue={t.strategy} onBlur={(e) => patch({ strategy: e.target.value.trim() || undefined })} placeholder="Breakout, SMC…" className={`${field} mt-1`} />
                <datalist id="setups">
                  {setups.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </label>
              <label className="text-xs text-zinc-400">
                Timeframe
                <input defaultValue={t.timeframe} onBlur={(e) => patch({ timeframe: e.target.value.trim() || undefined })} placeholder="H1" className={`${field} mt-1`} />
              </label>
              <label className="text-xs text-zinc-400">
                Stop loss (for R)
                <input
                  type="number"
                  step="any"
                  defaultValue={t.stopLoss}
                  onBlur={(e) => patch({ stopLoss: e.target.value === "" ? undefined : Number(e.target.value) })}
                  className={`${field} mt-1`}
                />
              </label>
              <label className="text-xs text-zinc-400">
                Take profit
                <input
                  type="number"
                  step="any"
                  defaultValue={t.takeProfit}
                  onBlur={(e) => patch({ takeProfit: e.target.value === "" ? undefined : Number(e.target.value) })}
                  className={`${field} mt-1`}
                />
              </label>
            </div>
            <div className="flex items-center gap-3 text-xs text-zinc-400">
              Followed my plan?
              <Chip on={t.followedPlan === true} onClick={() => patch({ followedPlan: t.followedPlan === true ? undefined : true })}>
                Yes
              </Chip>
              <Chip on={t.followedPlan === false} tone="red" onClick={() => patch({ followedPlan: t.followedPlan === false ? undefined : false })}>
                No
              </Chip>
            </div>
            <div className="flex items-center gap-1 text-xs text-zinc-400">
              <span className="mr-2">Execution</span>
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  onClick={() => patch({ rating: t.rating === n ? undefined : n })}
                  aria-label={`${n} star${n > 1 ? "s" : ""}`}
                  className={`text-lg leading-none ${t.rating && n <= t.rating ? "text-amber-400" : "text-zinc-700 hover:text-zinc-500"}`}
                >
                  ★
                </button>
              ))}
            </div>
            {(() => {
              const pb = playbooks.find((p) => p.name.toLowerCase() === (t.strategy ?? "").toLowerCase());
              if (!pb) {
                return playbooks.length > 0 ? (
                  <p className="text-xs text-zinc-500">Pick a playbook as the setup to tick its rules here.</p>
                ) : null;
              }
              const done = pb.rules.filter((rule) => t.checklist?.includes(rule)).length;
              return (
                <div className="rounded border border-zinc-800 p-2" data-testid="playbook-checklist">
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-300">{pb.name} rules</span>
                    <span className={done === pb.rules.length ? "text-emerald-400" : "text-amber-400"}>
                      {done}/{pb.rules.length} rules met
                    </span>
                  </div>
                  <ul className="space-y-1">
                    {pb.rules.map((rule) => (
                      <li key={rule}>
                        <label className="flex cursor-pointer items-start gap-2 text-sm text-zinc-300">
                          <input type="checkbox" className="mt-1 accent-emerald-500" checked={!!t.checklist?.includes(rule)} onChange={() => patch({ checklist: toggle(t.checklist, rule) })} />
                          {rule}
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })()}
          </section>

          <section className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950 p-3">
            <h2 className="text-sm font-semibold">Emotion</h2>
            <div className="flex flex-wrap gap-1.5">
              {EMOTIONS.map((e) => (
                <Chip key={e} on={t.emotion === e} tone={["FOMO", "Fearful", "Greedy", "Revenge", "Bored", "Tired"].includes(e) ? "red" : "emerald"} onClick={() => patch({ emotion: t.emotion === e ? undefined : e })}>
                  {e}
                </Chip>
              ))}
            </div>
            <h2 className="pt-2 text-sm font-semibold">Mistakes</h2>
            <div className="flex flex-wrap gap-1.5">
              {MISTAKES.map((m) => (
                <Chip key={m} tone="red" on={!!t.mistakeTags?.includes(m)} onClick={() => patch({ mistakeTags: toggle(t.mistakeTags, m) })}>
                  {m}
                </Chip>
              ))}
            </div>
            <h2 className="pt-2 text-sm font-semibold">Tags</h2>
            <div className="flex flex-wrap items-center gap-1.5">
              {t.tags.map((g) => (
                <span key={g} className="flex items-center gap-1 rounded-full bg-zinc-800 px-2.5 py-0.5 text-xs">
                  {g}
                  <button aria-label={`Remove tag ${g}`} onClick={() => patch({ tags: t.tags.filter((x) => x !== g) })} className="text-zinc-500 hover:text-red-400">
                    ×
                  </button>
                </span>
              ))}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = tagDraft.trim();
                  if (v && !t.tags.includes(v)) patch({ tags: [...t.tags, v] });
                  setTagDraft("");
                }}
              >
                <input value={tagDraft} onChange={(e) => setTagDraft(e.target.value)} placeholder="+ tag, Enter" className="w-28 rounded bg-transparent px-1 py-0.5 text-xs outline-none placeholder:text-zinc-600" />
              </form>
            </div>
          </section>

          <section className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950 p-3">
            <label className="block text-sm font-semibold">
              Analysis
              <span className="ml-2 text-xs font-normal text-zinc-500">why you took it, confluences, news</span>
              <textarea key={`a-${t.id}`} defaultValue={t.analysis} onBlur={(e) => patch({ analysis: e.target.value || undefined })} rows={5} className={`${field} mt-1 font-normal`} />
            </label>
            <label className="block text-sm font-semibold">
              Lessons
              <span className="ml-2 text-xs font-normal text-zinc-500">what to repeat or avoid next time</span>
              <textarea key={`l-${t.id}`} defaultValue={t.lessons ?? t.mistakes} onBlur={(e) => patch({ lessons: e.target.value || undefined })} rows={3} className={`${field} mt-1 font-normal`} />
            </label>
            <p className="text-[11px] text-zinc-600">Notes save when you click outside the box.</p>
          </section>
        </div>
      </div>
    </main>
  );
}
