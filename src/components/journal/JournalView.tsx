"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import TradeForm from "@/components/TradeForm";
import ConnectionsDialog from "@/components/journal/ConnectionsDialog";
import AccountDialog from "@/components/journal/AccountDialog";
import NotebookTab from "@/components/journal/NotebookTab";
import PlaybooksTab from "@/components/journal/PlaybooksTab";
import RiskCalculator from "@/components/journal/RiskCalculator";
import {
  EMPTY_ACCOUNTS,
  capital,
  loadAccounts,
  loadNotebook,
  loadPlaybooks,
  saveAccounts,
  saveNotebook,
  savePlaybooks,
  type Accounts,
  type DayNote,
  type Playbook,
} from "@/lib/journalExtras";
import EquityChart from "@/components/journal/EquityChart";
import GroupTable from "@/components/journal/GroupTable";
import PnlCalendar from "@/components/journal/PnlCalendar";
import { CSV_TEMPLATE, importTradesCsv } from "@/lib/importCsv";
import { fmtHold, holdMinutes, tradePips, tradePnl, tradeR, type Market, type Trade } from "@/lib/journal";
import { fetchSynced, loadConnections, mergeInto, saveConnections, type Connection } from "@/lib/connections";
import {
  EMPTY_FILTER,
  GROUP_LABELS,
  applyFilter,
  dailyCount,
  dailyPnl,
  equityCurve,
  filterOptions,
  groupStats,
  summary,
  type GroupBy,
  type JournalFilter,
} from "@/lib/journalStats";
import { useJournal } from "@/lib/useJournal";

const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const tone = (n: number) => (n > 0 ? "up" : n < 0 ? "down" : undefined);
const AUTO_SYNC_MS = 30 * 60_000;

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "up" | "down" }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`mt-1 font-mono text-lg tabular-nums ${tone === "up" ? "text-emerald-400" : tone === "down" ? "text-red-400" : ""}`}>{value}</div>
      {sub && <div className="text-[11px] text-zinc-500">{sub}</div>}
    </div>
  );
}

type Tab = "dashboard" | "trades" | "reports" | "playbooks" | "notebook";
type Book = "all" | Market;
const BOOK_KEY = "tradedesk.journal.book";
const BOOKS: { id: Book; label: string }[] = [
  { id: "all", label: "All" },
  { id: "forex", label: "Forex" },
  { id: "crypto", label: "Crypto" },
];
type SortKey = "date" | "symbol" | "pnl" | "r" | "hold";

export default function JournalView() {
  const router = useRouter();
  const { trades, loaded, update } = useJournal();
  const [tab, setTab] = useState<Tab>("dashboard");
  const [book, setBookState] = useState<Book>("all");
  const setBook = (b: Book) => {
    setBookState(b);
    setFilter((f) => ({ ...f, symbol: "", setup: "", tag: "", source: "" }));
    localStorage.setItem(BOOK_KEY, b);
  };
  const [filter, setFilter] = useState<JournalFilter>(EMPTY_FILTER);
  const [groupBy, setGroupBy] = useState<GroupBy>("setup");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "date", dir: -1 });
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<{ text: string; errors: string[]; kind?: "error" } | null>(null);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [showConnections, setShowConnections] = useState(false);
  const [accounts, setAccountsState] = useState<Accounts>(EMPTY_ACCOUNTS);
  const [playbooks, setPlaybooksState] = useState<Playbook[]>([]);
  const [notebook, setNotebookState] = useState<Record<string, DayNote>>({});
  const [showAccount, setShowAccount] = useState(false);
  const [showCalc, setShowCalc] = useState(false);
  const [draft, setDraft] = useState<Partial<Trade> | undefined>(undefined);
  const setAccounts = (a: Accounts) => {
    setAccountsState(a);
    saveAccounts(a);
  };
  const setPlaybooks = (p: Playbook[]) => {
    setPlaybooksState(p);
    savePlaybooks(p);
  };
  const setNotebook = (n: Record<string, DayNote>) => {
    setNotebookState(n);
    saveNotebook(n);
  };
  const [syncing, setSyncing] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const changeConnections = useCallback((list: Connection[]) => {
    setConnections(list);
    saveConnections(list);
  }, []);

  const sync = useCallback(
    async (c: Connection, quiet = false) => {
      setSyncing(c.id);
      const patchConn = (p: Partial<Connection>) => {
        const list = loadConnections().map((x) => (x.id === c.id ? { ...x, ...p } : x));
        saveConnections(list);
        setConnections(list);
      };
      try {
        const res = await fetchSynced(c);
        let added = 0;
        let updated = 0;
        update((latest) => {
          const m = mergeInto(latest, res.trades);
          added = m.added;
          updated = m.updated;
          return m.trades;
        });
        const summaryText = `${res.trades.length} trades found, ${added} new, ${updated} updated`;
        const warnings = res.warnings;
        patchConn({ lastSync: Date.now(), lastResult: summaryText, lastError: undefined });
        if (!quiet || added) setNotice({ text: `${c.label}: ${summaryText}.`, errors: quiet ? [] : warnings });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        patchConn({ lastError: msg, lastSync: Date.now() });
        setNotice({ text: `${c.label}: sync failed.`, errors: [msg], kind: "error" });
      } finally {
        setSyncing(null);
      }
    },
    [update],
  );

  // Load connections and auto-sync stale ones once the journal is loaded.
  const autoSynced = useRef(false);
  useEffect(() => {
    if (!loaded || autoSynced.current) return;
    autoSynced.current = true;
    const list = loadConnections();
    const savedBook = localStorage.getItem(BOOK_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only available after mount
    if (savedBook === "forex" || savedBook === "crypto") setBookState(savedBook);
    setConnections(list);
    setAccountsState(loadAccounts());
    setPlaybooksState(loadPlaybooks());
    setNotebookState(loadNotebook());
    (async () => {
      for (const c of list) if (!c.lastSync || Date.now() - c.lastSync > AUTO_SYNC_MS) await sync(c, true);
    })();
  }, [loaded, sync]);

  const inBook = useMemo(() => (book === "all" ? trades : trades.filter((t) => t.market === book)), [trades, book]);
  const filtered = useMemo(() => applyFilter(inBook, filter), [inBook, filter]);
  const options = useMemo(() => filterOptions(inBook), [inBook]);
  const byMarket = useMemo(() => groupStats(applyFilter(trades, { ...filter, symbol: "", setup: "", tag: "", source: "" }), "market"), [trades, filter]);
  const netPips = useMemo(() => filtered.reduce((a, t) => a + (tradePips(t) ?? 0), 0), [filtered]);
  const cap = capital(accounts, book);
  const showPips = book !== "crypto" && filtered.some((t) => t.market === "forex");
  const s = useMemo(() => summary(filtered), [filtered]);
  // Balance figures always use the whole book, not the current filter.
  const bookStats = useMemo(() => summary(inBook), [inBook]);
  const curve = useMemo(() => equityCurve(filtered), [filtered]);
  const daily = useMemo(() => dailyPnl(filtered), [filtered]);
  const counts = useMemo(() => dailyCount(filtered), [filtered]);
  const groups = useMemo(() => groupStats(filtered, groupBy), [filtered, groupBy]);
  const bySetup = useMemo(() => groupStats(filtered, "setup").slice(0, 6), [filtered]);
  const bySide = useMemo(() => groupStats(filtered, "side"), [filtered]);

  const rows = useMemo(() => {
    const val = (t: Trade): number | string => {
      switch (sort.key) {
        case "symbol":
          return t.symbol;
        case "pnl":
          return tradePnl(t) ?? -Infinity;
        case "r":
          return tradeR(t) ?? -Infinity;
        case "hold":
          return holdMinutes(t) ?? -1;
        default:
          return t.closedAt ?? t.openedAt;
      }
    };
    return [...filtered].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [filtered, sort]);

  async function importFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const text = await file.text();
    let result = { trades: [] as Trade[], skipped: 0, errors: [] as string[] };
    update((prev) => {
      result = importTradesCsv(text, prev);
      return [...prev, ...result.trades];
    });
    setNotice({
      text: `Imported ${result.trades.length} trade${result.trades.length === 1 ? "" : "s"}${result.skipped ? `, skipped ${result.skipped} already in the journal` : ""}.`,
      errors: result.errors,
    });
  }
  function download(name: string, content: string, type: string) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = name;
    a.click();
  }
  const setF = (p: Partial<JournalFilter>) => setFilter((f) => ({ ...f, ...p }));
  const activeFilters = (Object.keys(EMPTY_FILTER) as (keyof JournalFilter)[]).filter((k) => filter[k] !== EMPTY_FILTER[k]).length;
  const sel = "rounded border border-zinc-800 bg-zinc-950 px-2 py-1 text-sm outline-none focus:border-emerald-600";
  const head = (key: SortKey, label: string, right = false) => (
    <th className={`px-3 py-2 font-normal ${right ? "text-right" : ""}`}>
      <button onClick={() => setSort((s0) => ({ key, dir: s0.key === key ? (-s0.dir as 1 | -1) : -1 }))} className="hover:text-zinc-200">
        {label}
        {sort.key === key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
      </button>
    </th>
  );

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold">Trading journal</h1>
        <span className="rounded bg-zinc-900 px-2 py-0.5 text-xs text-zinc-500">Saved in this browser</span>
        <div className="ml-auto flex flex-wrap gap-2">
          <button
            onClick={() => setShowConnections(true)}
            className="flex items-center gap-2 rounded border border-zinc-700 px-3 py-1.5 text-sm hover:bg-zinc-900"
            title="Auto-sync trades from Binance Futures or Bybit"
          >
            <span className={`h-2 w-2 rounded-full ${syncing ? "animate-pulse bg-amber-400" : connections.some((c) => c.lastError) ? "bg-red-500" : connections.length ? "bg-emerald-500" : "bg-zinc-600"}`} />
            {syncing ? "Syncing…" : connections.length ? `Connections (${connections.length})` : "Connect exchange"}
          </button>
          <input ref={fileInput} type="file" accept=".csv,text/csv" onChange={importFile} className="hidden" />
          <button onClick={() => fileInput.current?.click()} title="Import from the MT4/MT5 exporter or a CSV file" className="rounded border border-zinc-700 px-3 py-1.5 text-sm hover:bg-zinc-900">
            Import CSV
          </button>
          <button onClick={() => download("tradedesk-template.csv", CSV_TEMPLATE, "text/csv")} className="rounded px-3 py-1.5 text-sm text-zinc-400 hover:bg-zinc-900">
            CSV template
          </button>
          <button
            onClick={() => download(`journal-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(trades, null, 2), "application/json")}
            className="rounded px-3 py-1.5 text-sm text-zinc-400 hover:bg-zinc-900"
          >
            Export
          </button>
          <button onClick={() => setShowCalc(true)} className="rounded border border-zinc-700 px-3 py-1.5 text-sm hover:bg-zinc-900" title="Lot size and risk calculator">
            Position size
          </button>
          <button onClick={() => setShowAccount(true)} className="rounded border border-zinc-700 px-3 py-1.5 text-sm hover:bg-zinc-900" title="Starting balance, deposits and withdrawals">
            Balance
          </button>
          <button onClick={() => { setDraft(undefined); setAdding(true); }} className="rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium hover:bg-emerald-500">
            + New trade
          </button>
        </div>
      </div>

      {notice && (
        <div className={`rounded-lg border p-3 text-sm ${notice.kind === "error" ? "border-red-900 bg-red-950/40" : "border-emerald-900 bg-emerald-950/40"}`}>
          <div className="flex">
            <span>{notice.text}</span>
            <button onClick={() => setNotice(null)} className="ml-auto text-zinc-500 hover:text-zinc-200">
              Dismiss
            </button>
          </div>
          {notice.errors.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs text-amber-400">
              {notice.errors.slice(0, 10).map((e) => (
                <li key={e}>{e}</li>
              ))}
              {notice.errors.length > 10 && <li>…and {notice.errors.length - 10} more</li>}
            </ul>
          )}
        </div>
      )}

      {adding && (
        <TradeForm
          key={draft ? JSON.stringify(draft) : "new"}
          draft={draft}
          defaultMarket={book === "crypto" ? "crypto" : "forex"}
          onSave={(t) => {
            update((prev) => [...prev, t]);
            setAdding(false);
            setDraft(undefined);
            router.push(`/journal/${t.id}`);
          }}
          onCancel={() => setAdding(false)}
        />
      )}

      {/* Book: all / forex / crypto */}
      {trades.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
            {BOOKS.map((b) => {
              const n = b.id === "all" ? trades.length : trades.filter((t) => t.market === b.id).length;
              return (
                <button
                  key={b.id}
                  onClick={() => setBook(b.id)}
                  className={`rounded-md px-4 py-1.5 text-sm ${book === b.id ? "bg-emerald-600 font-medium text-white" : "text-zinc-400 hover:text-zinc-100"}`}
                >
                  {b.label} <span className={`ml-1 text-xs ${book === b.id ? "text-emerald-100" : "text-zinc-600"}`}>{n}</span>
                </button>
              );
            })}
          </div>
          <span className="text-xs text-zinc-500">
            {book === "all" ? "Combined performance of every account." : book === "forex" ? "Forex and metals (XAU, XAG), with results in pips." : "Crypto spot and futures."}
          </span>
        </div>
      )}

      {/* Tabs + filters */}
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-800 pb-2">
        {(["dashboard", "trades", "reports", "playbooks", "notebook"] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded px-3 py-1 text-sm capitalize ${tab === t ? "bg-zinc-800 text-zinc-50" : "text-zinc-400 hover:text-zinc-100"}`}
          >
            {t}
          </button>
        ))}
        <div className={`ml-auto flex-wrap items-center gap-1.5 ${tab === "notebook" ? "hidden" : "flex"}`}>
          <select aria-label="Date range" value={filter.range} onChange={(e) => setF({ range: e.target.value as JournalFilter["range"] })} className={sel}>
            <option value="all">All time</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
            <option value="90d">Last 90 days</option>
            <option value="ytd">This year</option>
            <option value="custom">Custom…</option>
          </select>
          {filter.range === "custom" && (
            <>
              <input aria-label="From" type="date" value={filter.from ?? ""} onChange={(e) => setF({ from: e.target.value })} className={sel} />
              <input aria-label="To" type="date" value={filter.to ?? ""} onChange={(e) => setF({ to: e.target.value })} className={sel} />
            </>
          )}
          <select aria-label="Symbol" value={filter.symbol} onChange={(e) => setF({ symbol: e.target.value })} className={sel}>
            <option value="">All symbols</option>
            {options.symbols.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <select aria-label="Side" value={filter.side} onChange={(e) => setF({ side: e.target.value as JournalFilter["side"] })} className={sel}>
            <option value="">Long & short</option>
            <option value="long">Long</option>
            <option value="short">Short</option>
          </select>
          <select aria-label="Setup" value={filter.setup} onChange={(e) => setF({ setup: e.target.value })} className={sel}>
            <option value="">All setups</option>
            {options.setups.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          {options.tags.length > 0 && (
            <select aria-label="Tag" value={filter.tag} onChange={(e) => setF({ tag: e.target.value })} className={sel}>
              <option value="">All tags</option>
              {options.tags.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          )}
          {options.sources.length > 1 && (
            <select aria-label="Account" value={filter.source} onChange={(e) => setF({ source: e.target.value })} className={sel}>
              <option value="">All accounts</option>
              {options.sources.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          )}
          <select aria-label="Result" value={filter.result} onChange={(e) => setF({ result: e.target.value as JournalFilter["result"] })} className={sel}>
            <option value="">Any result</option>
            <option value="win">Winners</option>
            <option value="loss">Losers</option>
            <option value="open">Open</option>
          </select>
          <input aria-label="Search notes" value={filter.search} onChange={(e) => setF({ search: e.target.value })} placeholder="Search notes…" className={`${sel} w-36`} />
          {activeFilters > 0 && (
            <button onClick={() => setFilter(EMPTY_FILTER)} className="rounded px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100">
              Clear ({activeFilters})
            </button>
          )}
        </div>
      </div>

      {loaded && trades.length === 0 && (
        <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-8 text-center">
          <div className="text-lg font-medium">Start your journal</div>
          <p className="mx-auto mt-1 max-w-lg text-sm text-zinc-400">
            Connect Binance Futures or Bybit with a read-only API key to import trades automatically, import a CSV from the free MT4/MT5 exporter, or add a
            trade by hand.
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <button onClick={() => setShowConnections(true)} className="rounded bg-emerald-600 px-3 py-1.5 text-sm font-medium hover:bg-emerald-500">
              Connect exchange
            </button>
            <button onClick={() => fileInput.current?.click()} className="rounded border border-zinc-700 px-3 py-1.5 text-sm hover:bg-zinc-900">
              Import CSV
            </button>
            <button onClick={() => setAdding(true)} className="rounded border border-zinc-700 px-3 py-1.5 text-sm hover:bg-zinc-900">
              Add trade
            </button>
          </div>
        </div>
      )}

      {trades.length > 0 && tab === "dashboard" && (
        <>
          {book === "all" && byMarket.length > 1 && (
            <div className="grid gap-3 md:grid-cols-2">
              {byMarket.map((m) => (
                <button
                  key={m.key}
                  onClick={() => setBook(m.key === "Forex" ? "forex" : "crypto")}
                  className="flex items-center gap-4 rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-left hover:border-emerald-700"
                  title={`Open the ${m.key} journal`}
                >
                  <div className="w-20 text-sm font-semibold">{m.key}</div>
                  <div>
                    <div className="text-xs text-zinc-500">Net P/L</div>
                    <div className={`font-mono ${m.net >= 0 ? "text-emerald-400" : "text-red-400"}`}>{money(m.net)}</div>
                  </div>
                  <div>
                    <div className="text-xs text-zinc-500">Win rate</div>
                    <div className="font-mono">{m.winRate.toFixed(1)}%</div>
                  </div>
                  <div>
                    <div className="text-xs text-zinc-500">Profit factor</div>
                    <div className="font-mono">{isFinite(m.profitFactor) ? m.profitFactor.toFixed(2) : "∞"}</div>
                  </div>
                  <div>
                    <div className="text-xs text-zinc-500">Trades</div>
                    <div className="font-mono">{m.trades}</div>
                  </div>
                  <span className="ml-auto text-xs text-zinc-500">Open ›</span>
                </button>
              ))}
            </div>
          )}
          {cap > 0 ? (
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2 text-sm">
              <span>
                <span className="text-zinc-500">Balance </span>
                <span className="font-mono">{money(cap + bookStats.netPnl)}</span>
              </span>
              <span>
                <span className="text-zinc-500">Return </span>
                <span className={`font-mono ${bookStats.netPnl >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                  {bookStats.netPnl >= 0 ? "+" : ""}
                  {((bookStats.netPnl / cap) * 100).toFixed(2)}%
                </span>
              </span>
              <span>
                <span className="text-zinc-500">Max drawdown </span>
                <span className="font-mono text-red-400">-{((bookStats.maxDrawdown / cap) * 100).toFixed(2)}%</span>
              </span>
              <span>
                <span className="text-zinc-500">Capital in </span>
                <span className="font-mono">{money(cap)}</span>
              </span>
              <button onClick={() => setShowAccount(true)} className="ml-auto text-xs text-zinc-500 hover:text-zinc-200">
                Edit balance
              </button>
            </div>
          ) : (
            <button onClick={() => setShowAccount(true)} className="w-full rounded-lg border border-dashed border-zinc-800 px-4 py-2 text-left text-sm text-zinc-500 hover:border-emerald-700 hover:text-zinc-300">
              + Set your starting balance to see balance, % return and % drawdown
            </button>
          )}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-8">
            <Stat
              label="Net P/L"
              value={money(s.netPnl)}
              tone={tone(s.netPnl)}
              sub={book === "forex" ? `${netPips >= 0 ? "+" : ""}${netPips.toFixed(1)} pips · ${s.closed} closed` : `${s.closed} closed · ${s.open} open`}
            />
            <Stat label="Win rate" value={`${s.winRate.toFixed(1)}%`} sub={`${s.wins}W / ${s.losses}L`} />
            <Stat label="Profit factor" value={isFinite(s.profitFactor) ? s.profitFactor.toFixed(2) : "∞"} />
            <Stat label="Expectancy" value={money(s.expectancy)} tone={tone(s.expectancy)} sub="per trade" />
            <Stat label="Avg win / loss" value={s.payoff === undefined ? "-" : `${s.payoff.toFixed(2)}`} sub={`${money(s.avgWin)} / ${money(s.avgLoss)}`} />
            <Stat label="Max drawdown" value={money(-s.maxDrawdown)} tone={s.maxDrawdown ? "down" : undefined} />
            <Stat label="Avg R" value={s.avgR === undefined ? "-" : `${s.avgR.toFixed(2)}R`} sub={s.totalR === undefined ? "add stop losses" : `total ${s.totalR.toFixed(1)}R`} />
            <Stat label="Streak" value={s.currentStreak} sub={`best ${s.maxWinStreak}W · worst ${s.maxLossStreak}L`} />
          </div>
          <div className="grid gap-4 lg:grid-cols-5">
            <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 lg:col-span-3">
              <h2 className="mb-2 text-sm font-semibold">Equity curve</h2>
              <EquityChart points={curve} />
            </section>
            <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 lg:col-span-2">
              <PnlCalendar
                key={`${daily.size}`}
                daily={daily}
                counts={counts}
                onPickDay={(d) => {
                  setFilter({ ...EMPTY_FILTER, range: "custom", from: d, to: d });
                  setTab("trades");
                }}
              />
            </section>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
              <h2 className="mb-2 text-sm font-semibold">Setups</h2>
              <GroupTable
                rows={bySetup}
                onPick={(k) => {
                  if (k !== "No setup") setF({ setup: k });
                  setTab("trades");
                }}
              />
            </section>
            <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
              <h2 className="mb-2 text-sm font-semibold">Long vs short</h2>
              <GroupTable rows={bySide} onPick={(k) => setF({ side: k === "Long" ? "long" : "short" })} />
              <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                <div>
                  <div className="text-zinc-500">Largest win</div>
                  <div className="font-mono text-emerald-400">{money(s.largestWin)}</div>
                </div>
                <div>
                  <div className="text-zinc-500">Largest loss</div>
                  <div className="font-mono text-red-400">{money(s.largestLoss)}</div>
                </div>
                <div>
                  <div className="text-zinc-500">Avg hold</div>
                  <div className="font-mono">{fmtHold(s.avgHoldMin)}</div>
                </div>
                <div>
                  <div className="text-zinc-500">Best day</div>
                  <div className="font-mono text-emerald-400">{money(s.bestDay)}</div>
                </div>
                <div>
                  <div className="text-zinc-500">Worst day</div>
                  <div className="font-mono text-red-400">{money(s.worstDay)}</div>
                </div>
                <div>
                  <div className="text-zinc-500">Green days</div>
                  <div className="font-mono">
                    {s.greenDays} / {s.tradingDays}
                  </div>
                </div>
              </div>
            </section>
          </div>
        </>
      )}

      {trades.length > 0 && tab === "trades" && (
        <div className="overflow-x-auto rounded-lg border border-zinc-800 bg-zinc-950">
          <table className="w-full text-sm">
            <thead className="text-xs text-zinc-500">
              <tr className="text-left">
                {head("date", "Closed")}
                {head("symbol", "Symbol")}
                <th className="px-3 py-2 font-normal">Side</th>
                <th className="px-3 py-2 font-normal">Setup</th>
                <th className="px-3 py-2 text-right font-normal">Qty</th>
                <th className="px-3 py-2 text-right font-normal">Entry</th>
                <th className="px-3 py-2 text-right font-normal">Exit</th>
                {head("pnl", "P/L", true)}
                {head("r", "R", true)}
                {showPips && <th className="px-3 py-2 text-right font-normal">Pips</th>}
                {head("hold", "Held", true)}
                <th className="px-3 py-2 font-normal">Review</th>
                <th className="px-3 py-2 font-normal">Account</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={13} className="px-3 py-10 text-center text-zinc-500">
                    No trades match these filters.
                  </td>
                </tr>
              )}
              {rows.map((t) => {
                const pnl = tradePnl(t);
                const r = tradeR(t);
                const reviewed = !!(t.strategy || t.analysis || t.emotion || t.mistakeTags?.length || t.rating);
                return (
                  <tr key={t.id} onClick={() => router.push(`/journal/${t.id}`)} className="cursor-pointer border-t border-zinc-900 hover:bg-zinc-900/60">
                    <td className="whitespace-nowrap px-3 py-2 text-zinc-400">{new Date(t.closedAt ?? t.openedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</td>
                    <td className="px-3 py-2 font-medium">
                      <Link href={`/journal/${t.id}`} onClick={(e) => e.stopPropagation()} className="hover:underline">
                        {t.symbol}
                      </Link>
                    </td>
                    <td className={`px-3 py-2 capitalize ${t.side === "long" ? "text-emerald-400" : "text-red-400"}`}>{t.side}</td>
                    <td className="px-3 py-2 text-zinc-300">{t.strategy ?? <span className="text-zinc-600">-</span>}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{t.quantity}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{t.entryPrice}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{t.exitPrice ??
                        (t.plan?.status === "waiting" ? (
                          <span className="text-sky-400" title="Limit order from an S&D plan, not filled yet">waiting</span>
                        ) : t.plan?.status === "missed" ? (
                          <span className="text-zinc-500" title="Price reached the target before the limit filled">not filled</span>
                        ) : (
                          <span className="text-amber-400">open</span>
                        ))}</td>
                    <td className={`px-3 py-2 text-right font-mono tabular-nums ${pnl === undefined ? "" : pnl >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                      {pnl === undefined ? "-" : money(pnl)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{r === undefined ? "-" : `${r.toFixed(2)}R`}</td>
                    {showPips && (
                      <td className={`px-3 py-2 text-right font-mono tabular-nums ${(tradePips(t) ?? 0) >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                        {tradePips(t) === undefined ? <span className="text-zinc-600">-</span> : `${tradePips(t)! > 0 ? "+" : ""}${tradePips(t)!.toFixed(1)}`}
                      </td>
                    )}
                    <td className="px-3 py-2 text-right text-zinc-400">{fmtHold(holdMinutes(t))}</td>
                    <td className="px-3 py-2 text-xs">
                      {reviewed ? (
                        <span className="text-emerald-400">
                          ✓{t.rating ? ` ${"★".repeat(t.rating)}` : ""}
                          {t.mistakeTags?.length ? <span className="ml-1 text-red-400">{t.mistakeTags.length} mistake{t.mistakeTags.length > 1 ? "s" : ""}</span> : null}
                          {t.screenshots?.length ? <span className="ml-1 text-zinc-400">📷{t.screenshots.length}</span> : null}
                        </span>
                      ) : (
                        <span className="text-amber-400">To review</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs text-zinc-500">{t.account ?? t.source}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length > 0 && (
            <div className="flex items-center gap-4 border-t border-zinc-900 px-3 py-2 text-xs text-zinc-500">
              <span>{rows.length} trades</span>
              <span>
                Net <span className={s.netPnl >= 0 ? "text-emerald-400" : "text-red-400"}>{money(s.netPnl)}</span>
              </span>
              <span>Win rate {s.winRate.toFixed(1)}%</span>
              <span className="ml-auto">Click a trade to review it, add notes and screenshots.</span>
            </div>
          )}
        </div>
      )}

      {trades.length > 0 && tab === "reports" && (
        <section className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
          <div className="mb-3 flex flex-wrap gap-1">
            {(Object.keys(GROUP_LABELS) as GroupBy[]).map((g) => (
              <button
                key={g}
                onClick={() => setGroupBy(g)}
                className={`rounded px-2.5 py-1 text-xs ${groupBy === g ? "bg-emerald-600/30 text-emerald-300" : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"}`}
              >
                {GROUP_LABELS[g]}
              </button>
            ))}
          </div>
          <GroupTable rows={groups} />
          <p className="mt-3 text-xs text-zinc-500">
            Tip: tag setups, emotions and mistakes on each trade. This report then shows which setups pay, which hours and sessions work best for you, and what
            your mistakes cost.
          </p>
        </section>
      )}

      {trades.length > 0 && tab === "playbooks" && (
        <PlaybooksTab
          playbooks={playbooks}
          onChange={setPlaybooks}
          trades={filtered}
          onOpenSetup={(name) => {
            setFilter({ ...EMPTY_FILTER, setup: name });
            setTab("trades");
          }}
        />
      )}

      {trades.length > 0 && tab === "notebook" && <NotebookTab notes={notebook} onChange={setNotebook} trades={inBook} />}

      {showAccount && <AccountDialog accounts={accounts} onChange={setAccounts} onClose={() => setShowAccount(false)} />}
      {showCalc && (
        <RiskCalculator
          balance={cap > 0 ? cap + bookStats.netPnl : 0}
          defaultRiskPct={accounts[book === "crypto" ? "crypto" : "forex"].riskPct ?? 1}
          defaultMarket={book === "crypto" ? "crypto" : "forex"}
          onClose={() => setShowCalc(false)}
          onCreateTrade={(d) => {
            setShowCalc(false);
            setDraft(d);
            setAdding(true);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />
      )}

      {showConnections && (
        <ConnectionsDialog connections={connections} onChange={changeConnections} onSync={(c) => sync(c)} syncing={syncing} onClose={() => setShowConnections(false)} />
      )}
    </main>
  );
}
