// Import closed trades from CSV (TradeDesk format, produced by the MT4/MT5 exporters in /integrations,
// or written by hand). Required columns: symbol, side, quantity, entryPrice, openedAt.
// Optional: source, externalId, market, exitPrice, stopLoss, takeProfit, closedAt, fees, pnl, strategy, tags.
import { newId, type Market, type Trade, type TradeSource } from "./journal";

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === "," || ch === ";" || ch === "\t") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

const SOURCES: TradeSource[] = ["manual", "mt4", "mt5", "binance", "bybit"];
const MARKETS: Market[] = ["forex", "crypto", "stocks", "indices", "commodities"];
const FIAT = ["USD", "EUR", "GBP", "JPY", "AUD", "NZD", "CAD", "CHF", "SGD", "HKD", "IDR", "ZAR", "MXN", "NOK", "SEK", "TRY", "CNH", "PLN"];

export function guessMarket(symbol: string, source: TradeSource): Market {
  const s = symbol.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (/^X(AU|AG|PT|PD)/.test(s) || /(OIL|WTI|BRENT|NGAS)/.test(s)) return "commodities";
  if (/(US30|US500|SPX|NAS|NDX|DJ|GER|DAX|UK100|JP225|NIKKEI|HK50|AUS200)/.test(s)) return "indices";
  if (FIAT.includes(s.slice(0, 3)) && FIAT.includes(s.slice(3, 6))) return "forex";
  if (/(USDT|USDC|BUSD|BTC|ETH)$/.test(s) || source === "binance" || source === "bybit") return "crypto";
  return source === "mt4" || source === "mt5" ? "forex" : "stocks";
}

export type ImportResult = { trades: Trade[]; skipped: number; errors: string[] };

export function importTradesCsv(text: string, existing: Trade[]): ImportResult {
  const rows = parseCsv(text.replace(/^\uFEFF/, ""));
  if (rows.length < 2) return { trades: [], skipped: 0, errors: ["The file has no data rows."] };
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = (name: string) => header.indexOf(name.toLowerCase());
  for (const req of ["symbol", "side", "quantity", "entryPrice", "openedAt"]) {
    if (col(req) < 0) return { trades: [], skipped: 0, errors: [`Missing column "${req}".`] };
  }
  const seen = new Set(existing.filter((t) => t.externalId).map((t) => `${t.source}:${t.externalId}`));
  const trades: Trade[] = [];
  const errors: string[] = [];
  let skipped = 0;

  rows.slice(1).forEach((r, idx) => {
    const get = (name: string) => {
      const i = col(name);
      const v = i < 0 ? "" : (r[i] ?? "").trim();
      return v === "" ? undefined : v;
    };
    const n = (name: string) => {
      const v = get(name);
      return v === undefined || isNaN(Number(v)) ? undefined : Number(v);
    };
    const line = idx + 2;
    const source = (SOURCES.includes(get("source") as TradeSource) ? get("source") : "manual") as TradeSource;
    const externalId = get("externalId");
    if (externalId && seen.has(`${source}:${externalId}`)) { skipped++; return; }

    const symbol = get("symbol")?.toUpperCase();
    const sideRaw = get("side")?.toLowerCase();
    const side = sideRaw === "buy" || sideRaw === "long" ? "long" : sideRaw === "sell" || sideRaw === "short" ? "short" : undefined;
    const entryPrice = n("entryPrice");
    const quantity = n("quantity");
    const opened = get("openedAt");
    const openedDate = opened ? new Date(opened) : undefined;
    if (!symbol || !side || entryPrice === undefined || quantity === undefined || !openedDate || isNaN(+openedDate)) {
      errors.push(`Line ${line}: missing or invalid symbol, side, quantity, entryPrice or openedAt.`);
      return;
    }
    const closed = get("closedAt");
    const marketRaw = get("market")?.toLowerCase() as Market | undefined;

    trades.push({
      id: newId(),
      source,
      externalId,
      market: marketRaw && MARKETS.includes(marketRaw) ? marketRaw : guessMarket(symbol, source),
      symbol,
      side,
      entryPrice,
      exitPrice: n("exitPrice"),
      quantity,
      stopLoss: n("stopLoss") || undefined, // brokers write 0 when no SL was set
      takeProfit: n("takeProfit") || undefined,
      fees: n("fees"),
      pnl: n("pnl"),
      openedAt: openedDate.toISOString(),
      closedAt: closed && !isNaN(+new Date(closed)) ? new Date(closed).toISOString() : undefined,
      strategy: get("strategy"),
      tags: (get("tags") ?? "").split("|").map((t) => t.trim()).filter(Boolean),
    });
    if (externalId) seen.add(`${source}:${externalId}`);
  });

  return { trades, skipped, errors };
}

export const CSV_TEMPLATE =
  "source,externalId,market,symbol,side,quantity,entryPrice,exitPrice,stopLoss,takeProfit,openedAt,closedAt,fees,pnl,strategy,tags\n" +
  "manual,,forex,EURUSD,buy,0.10,1.08500,1.08800,1.08300,1.08900,2026-12-01T08:15:00Z,2026-12-01T11:40:00Z,0.70,29.30,Breakout,london|a+\n";
