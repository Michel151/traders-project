// Journal extras kept in the browser: account balances, setup playbooks and the daily notebook.
import type { Market } from "./journal";

function load<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "null");
    return v ?? fallback;
  } catch {
    return fallback;
  }
}
const save = (key: string, v: unknown) => localStorage.setItem(key, JSON.stringify(v));

// ---------- Account balance ----------

export type CashFlow = { id: string; date: string; amount: number; note?: string }; // + deposit, - withdrawal
export type BookAccount = { startBalance: number; startDate?: string; cashflows: CashFlow[]; riskPct?: number };
export type Accounts = Record<Market, BookAccount>;

const ACCOUNTS_KEY = "tradedesk.journal.accounts.v1";
export const EMPTY_ACCOUNTS: Accounts = {
  forex: { startBalance: 0, cashflows: [], riskPct: 1 },
  crypto: { startBalance: 0, cashflows: [], riskPct: 1 },
};
export const loadAccounts = (): Accounts => ({ ...EMPTY_ACCOUNTS, ...load<Partial<Accounts>>(ACCOUNTS_KEY, {}) });
export const saveAccounts = (a: Accounts) => save(ACCOUNTS_KEY, a);

/** Capital put in for a book (or both): start balance + deposits - withdrawals. */
export function capital(accounts: Accounts, book: "all" | Market): number {
  const books: Market[] = book === "all" ? ["forex", "crypto"] : [book];
  return books.reduce((sum, b) => sum + (accounts[b].startBalance || 0) + accounts[b].cashflows.reduce((a, c) => a + c.amount, 0), 0);
}

// ---------- Playbooks ----------

export type Playbook = {
  id: string;
  name: string; // matches Trade.strategy
  market?: Market | "both";
  timeframe?: string;
  description?: string;
  rules: string[]; // entry checklist
  color?: string;
};

const PLAYBOOKS_KEY = "tradedesk.playbooks.v1";
export const loadPlaybooks = () => load<Playbook[]>(PLAYBOOKS_KEY, []);
export const savePlaybooks = (p: Playbook[]) => save(PLAYBOOKS_KEY, p);

export const PLAYBOOK_TEMPLATES: Omit<Playbook, "id">[] = [
  {
    name: "Breakout",
    market: "both",
    timeframe: "H1",
    description: "Trade the break of a clear range or level with momentum.",
    rules: ["Clear range / level tested at least twice", "Candle closes beyond the level", "Volume or momentum expands on the break", "Higher timeframe trend agrees", "Stop beyond the opposite side of the range or the retest", "At least 2R to the next level"],
  },
  {
    name: "Pullback",
    market: "both",
    timeframe: "H1",
    description: "Join an existing trend after a pullback into support / resistance or the moving average.",
    rules: ["Trend on the higher timeframe (higher highs / lower lows)", "Pullback into a level, EMA 20/50 or 50% retracement", "Rejection candle or lower timeframe break of structure", "Stop beyond the pullback swing", "No high-impact news in the next hour"],
  },
  {
    name: "Range fade",
    market: "forex",
    timeframe: "M15",
    description: "Sell the top and buy the bottom of a established range.",
    rules: ["Range is clear and flat (ADX low)", "Price at the range edge", "Rejection wick / failed break", "Target the range middle or opposite edge", "No session open or news breakout expected"],
  },
];

// ---------- Daily notebook ----------

export type DayNote = {
  date: string; // YYYY-MM-DD (local)
  bias?: string; // market bias / plan
  levels?: string; // key levels & pairs to watch
  news?: string; // events to watch
  mood?: number; // 1-5
  sleep?: number; // 1-5
  focus?: number; // 1-5
  review?: string; // after the session
  wentWell?: string;
  improve?: string;
  followedPlan?: boolean;
};

const NOTEBOOK_KEY = "tradedesk.notebook.v1";
export const loadNotebook = () => load<Record<string, DayNote>>(NOTEBOOK_KEY, {});
export const saveNotebook = (n: Record<string, DayNote>) => save(NOTEBOOK_KEY, n);
