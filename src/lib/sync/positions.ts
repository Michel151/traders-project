// Turns exchange fills into journal trades (one trade = from flat to flat), and merges synced
// trades into the journal without touching the trader's own notes.
import type { Trade } from "../journal";

/** Trade fields filled by a sync. Everything else (strategy, notes, emotion, ...) belongs to the trader. */
export type SyncedTrade = Pick<
  Trade,
  "source" | "externalId" | "account" | "market" | "symbol" | "side" | "entryPrice" | "exitPrice" | "quantity" | "fees" | "pnl" | "openedAt" | "closedAt"
>;

export type Fill = {
  id: string;
  symbol: string;
  positionSide: string; // "BOTH" in one-way mode, "LONG"/"SHORT" in hedge mode
  side: "BUY" | "SELL";
  price: number;
  qty: number;
  realizedPnl: number;
  commission: number; // in the quote / margin asset; 0 when paid in BNB etc.
  time: number; // ms
};

const EPS = 1e-12;

/**
 * Rebuild positions from fills. Works for one-way mode (a fill can flip the position)
 * and hedge mode (LONG and SHORT legs are tracked separately).
 */
export function fillsToTrades(fills: Fill[], source: Trade["source"], idPrefix: string): SyncedTrade[] {
  const out: SyncedTrade[] = [];
  const byLeg = new Map<string, Fill[]>();
  for (const f of fills) {
    const k = `${f.symbol}|${f.positionSide}`;
    if (!byLeg.has(k)) byLeg.set(k, []);
    byLeg.get(k)!.push(f);
  }
  for (const list of byLeg.values()) {
    list.sort((a, b) => a.time - b.time || Number(a.id) - Number(b.id));
    type Open = { dir: 1 | -1; pos: number; entryQty: number; entryCost: number; exitQty: number; exitValue: number; fees: number; pnl: number; first: Fill };
    let cur: Open | null = null;
    const close = (c: Open, at: number | null) => {
      out.push({
        source,
        externalId: `${idPrefix}${c.first.symbol}-${c.first.id}`,
        market: "crypto",
        symbol: c.first.symbol,
        side: c.dir === 1 ? "long" : "short",
        entryPrice: c.entryCost / c.entryQty,
        exitPrice: at === null ? undefined : c.exitValue / c.exitQty,
        quantity: round(c.entryQty),
        fees: round(c.fees),
        pnl: at === null ? undefined : round(c.pnl - c.fees),
        openedAt: new Date(c.first.time).toISOString(),
        closedAt: at === null ? undefined : new Date(at).toISOString(),
      });
    };
    for (const f of list) {
      const signed = f.side === "BUY" ? f.qty : -f.qty;
      let remaining = Math.abs(signed);
      const fdir: 1 | -1 = signed > 0 ? 1 : -1;
      const feePerQty = f.qty ? f.commission / f.qty : 0;
      // A fill that only reduces/closes carries realized P/L; share it over the closed part.
      while (remaining > EPS) {
        if (!cur) {
          cur = { dir: fdir, pos: 0, entryQty: 0, entryCost: 0, exitQty: 0, exitValue: 0, fees: 0, pnl: 0, first: f };
        }
        if (fdir === cur.dir) {
          cur.pos += remaining;
          cur.entryQty += remaining;
          cur.entryCost += remaining * f.price;
          cur.fees += remaining * feePerQty;
          remaining = 0;
        } else {
          const q = Math.min(remaining, cur.pos);
          cur.pos -= q;
          cur.exitQty += q;
          cur.exitValue += q * f.price;
          cur.fees += q * feePerQty;
          cur.pnl += f.realizedPnl * (q / f.qty);
          remaining -= q;
          if (cur.pos <= EPS * Math.max(1, cur.entryQty)) {
            close(cur, f.time);
            cur = null;
            // anything left over opens a position the other way (one-way mode flip)
            if (remaining > EPS) cur = { dir: fdir, pos: 0, entryQty: 0, entryCost: 0, exitQty: 0, exitValue: 0, fees: 0, pnl: 0, first: { ...f, id: `${f.id}f` } };
          }
        }
      }
    }
    if (cur && cur.pos > EPS) close(cur, null);
  }
  return out;
}

const round = (n: number) => Math.round(n * 1e8) / 1e8;

export type MergeResult = { trades: Trade[]; added: number; updated: number };

/** Upsert synced trades by source + externalId. The trader's analysis fields are kept. */
export function mergeSynced(existing: Trade[], synced: SyncedTrade[], newId: () => string): MergeResult {
  const index = new Map(existing.map((t, i) => [`${t.source}:${t.externalId ?? ""}`, i]));
  const trades = [...existing];
  let added = 0;
  let updated = 0;
  for (const s of synced) {
    const i = index.get(`${s.source}:${s.externalId}`);
    if (i === undefined) {
      trades.push({ ...s, id: newId(), tags: [] });
      index.set(`${s.source}:${s.externalId}`, trades.length - 1);
      added++;
    } else {
      const old = trades[i];
      const changed = (Object.keys(s) as (keyof SyncedTrade)[]).some((k) => old[k] !== s[k]);
      if (changed) {
        trades[i] = { ...old, ...s };
        updated++;
      }
    }
  }
  return { trades, added, updated };
}
