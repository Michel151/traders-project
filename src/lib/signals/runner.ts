// One full signals run (used by the Signals page and by the background smart-alerts engine).
import { mergeStats, type BtStat, type SigTf } from "./engine";
import { loadContext, loadHistory, mergeHistory, saveHistory, scan, universe, type SigMarket, type TradeSignal } from "./scan";

export type RunResult = {
  signals: TradeSignal[]; // currently active setups from this run
  added: TradeSignal[]; // not seen before
  backtest: Record<SigMarket, BtStat[]>;
  errors: string[];
  scanned: number;
  at: number;
};

export async function runSignals(opts: { tf: SigTf; markets: SigMarket[]; cryptoTop: number; onProgress?: (done: number, total: number) => void; signal?: AbortSignal }): Promise<RunResult> {
  const [items, ctx] = await Promise.all([universe(opts.markets, opts.cryptoTop), loadContext()]);
  const r = await scan({ tf: opts.tf, items, ctx, onProgress: opts.onProgress, signal: opts.signal });
  // merge with what is stored now (another tab may have written meanwhile)
  const { list, added } = mergeHistory(loadHistory(), r.signals);
  saveHistory(list);
  const result: RunResult = {
    signals: r.signals,
    added,
    backtest: { crypto: mergeStats(r.backtest.crypto), forex: mergeStats(r.backtest.forex) },
    errors: [...ctx.errors, ...r.errors],
    scanned: r.scanned,
    at: Date.now(),
  };
  saveLastRun(opts.tf, result);
  return result;
}

const LAST = "tradedesk.signals.last.v1";
export type LastRuns = Partial<Record<SigTf, Omit<RunResult, "added">>>;

export function loadLastRuns(): LastRuns {
  try {
    return JSON.parse(localStorage.getItem(LAST) ?? "{}");
  } catch {
    return {};
  }
}
function saveLastRun(tf: SigTf, r: RunResult) {
  const all = loadLastRuns();
  const { added: _added, ...rest } = r;
  void _added;
  all[tf] = rest;
  try {
    localStorage.setItem(LAST, JSON.stringify(all));
  } catch {
    // storage full: the page still shows this run
  }
}
