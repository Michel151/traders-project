// Exchange connections for journal auto-sync. Keys stay in this browser (localStorage) and are sent
// only to this app's own /api/sync route, which calls the exchange. Use READ-ONLY keys.
import { mergeSynced, type SyncedTrade } from "./sync/positions";
import { newId, type Trade } from "./journal";

export type ExchangeId = "binance-futures" | "bybit";

export type Connection = {
  id: string;
  exchange: ExchangeId;
  label: string;
  apiKey: string;
  apiSecret: string;
  symbols?: string[]; // optional: limit / force symbols (Binance)
  lastSync?: number; // ms
  lastResult?: string;
  lastError?: string;
};

export const EXCHANGES: Record<ExchangeId, { name: string; history: string; help: string[] }> = {
  "binance-futures": {
    name: "Binance USDⓈ-M Futures",
    history: "last 90 days",
    help: [
      "Binance > Profile > API Management > Create API > System generated.",
      "Tick only “Enable Reading”. Leave trading and withdrawals OFF.",
      "Optional but safer: restrict the key to your IP address.",
    ],
  },
  bybit: {
    name: "Bybit Derivatives (USDT/USDC perpetuals)",
    history: "last 2 years",
    help: [
      "Bybit > Account > API > Create New Key > System-generated API Keys.",
      "Choose “Read-Only” and tick Contract (Orders, Positions).",
      "Optional but safer: bind the key to your IP address.",
    ],
  },
};

const KEY = "tradedesk.connections.v1";

export function loadConnections(): Connection[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function saveConnections(list: Connection[]) {
  localStorage.setItem(KEY, JSON.stringify(list));
}

export const mask = (k: string) => (k.length <= 8 ? "••••" : `${k.slice(0, 4)}••••${k.slice(-4)}`);

/** Call the server route and return the exchange's trades (not yet merged). Throws a readable message on failure. */
export async function fetchSynced(c: Connection): Promise<{ trades: SyncedTrade[]; warnings: string[] }> {
  const res = await fetch("/api/sync", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ exchange: c.exchange, apiKey: c.apiKey, apiSecret: c.apiSecret, symbols: c.symbols, sinceMs: 0 }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) throw new Error(body?.error ?? `Sync failed (HTTP ${res.status}).`);
  return { trades: (body.trades as SyncedTrade[]).map((t) => ({ ...t, account: c.label })), warnings: body.warnings ?? [] };
}

/** Merge into the journal: new trades are added, known ones get fresh prices, notes are never touched. */
export function mergeInto(existing: Trade[], synced: SyncedTrade[]) {
  return mergeSynced(existing, synced, newId);
}
