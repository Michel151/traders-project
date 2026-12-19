// Server-side only: free news RSS feeds and the weekly economic calendar. No API keys.
import { createHash } from "node:crypto";
import { netFetch } from "@/lib/sync/exchanges";
import { tagItem, type NewsItem } from "./tags";
import type { CalEvent, Impact } from "./events";

export const FEEDS: { source: string; url: string; kind: NewsItem["kind"] }[] = [
  { source: "CoinDesk", url: "https://www.coindesk.com/arc/outboundfeeds/rss/", kind: "crypto" },
  { source: "Cointelegraph", url: "https://cointelegraph.com/rss", kind: "crypto" },
  { source: "Decrypt", url: "https://decrypt.co/feed", kind: "crypto" },
  { source: "The Block", url: "https://www.theblock.co/rss.xml", kind: "crypto" },
  { source: "Bitcoin Magazine", url: "https://bitcoinmagazine.com/.rss/full/", kind: "crypto" },
  { source: "FXStreet", url: "https://www.fxstreet.com/rss/news", kind: "forex" },
  { source: "investingLive", url: "https://investinglive.com/feed/", kind: "forex" },
  { source: "Federal Reserve", url: "https://www.federalreserve.gov/feeds/press_all.xml", kind: "macro" },
  { source: "ECB", url: "https://www.ecb.europa.eu/rss/press.html", kind: "macro" },
];

const UA = { "user-agent": "Mozilla/5.0 (TradeDesk news reader)", accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5" };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—" };
export function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z#0-9]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}
/** Plain text from (possibly HTML) feed content. */
export function plain(s: string, max = 280): string {
  const t = decode(decode(s).replace(/<[^>]+>/g, " "))
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}
const tag = (block: string, name: string) => new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i").exec(block)?.[1];

/** Parse RSS 2.0 or Atom into items (exported for tests). */
export function parseFeed(xml: string, source: string, kind: NewsItem["kind"]): NewsItem[] {
  const blocks = [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)].map((m) => m[0]);
  const atom = blocks.length === 0;
  const list = atom ? [...xml.matchAll(/<entry[\s>][\s\S]*?<\/entry>/gi)].map((m) => m[0]) : blocks;
  const out: NewsItem[] = [];
  for (const b of list) {
    const title = plain(tag(b, "title") ?? "", 300);
    let link = atom ? (/<link[^>]*rel="alternate"[^>]*href="([^"]+)"/i.exec(b)?.[1] ?? /<link[^>]*href="([^"]+)"/i.exec(b)?.[1]) : decode(tag(b, "link") ?? "").trim();
    if (!link) link = decode(tag(b, "guid") ?? "").trim();
    const date = tag(b, "pubDate") ?? tag(b, "published") ?? tag(b, "updated") ?? tag(b, "dc:date");
    const time = date ? Date.parse(decode(date).trim()) : NaN;
    const summary = plain(tag(b, "description") ?? tag(b, "summary") ?? tag(b, "content") ?? "");
    // only real web links are shown to the user
    if (!title || !/^https:\/\//i.test(link ?? "") || !Number.isFinite(time)) continue;
    const { assets, topics } = tagItem(title, summary);
    out.push({ id: createHash("sha1").update(link!).digest("hex").slice(0, 16), title, link: link!, source, kind, time, summary: summary && summary !== title ? summary : undefined, assets, topics });
  }
  return out;
}

export async function loadNews(): Promise<{ items: NewsItem[]; errors: string[] }> {
  const results = await Promise.allSettled(
    FEEDS.map(async (f) => {
      const res = await netFetch(f.url, { headers: UA }, 12_000);
      if (!res.ok) throw new Error(`answered ${res.status}`);
      return parseFeed(await res.text(), f.source, f.kind);
    }),
  );
  const errors: string[] = [];
  const seen = new Set<string>();
  const items: NewsItem[] = [];
  results.forEach((r, i) => {
    if (r.status === "rejected") errors.push(`${FEEDS[i].source}: ${r.reason instanceof Error ? r.reason.message : r.reason}`);
    else
      for (const it of r.value) {
        const key = it.title.toLowerCase();
        if (seen.has(it.id) || seen.has(key)) continue;
        seen.add(it.id);
        seen.add(key);
        items.push(it);
      }
  });
  // newest first, nothing from the future (bad feed dates), keep it to a readable size
  const now = Date.now() + 5 * 60_000;
  return { items: items.filter((x) => x.time <= now).sort((a, b) => b.time - a.time).slice(0, 300), errors };
}

// ---------- Economic calendar (Forex Factory weekly JSON) ----------

type FFEvent = { title: string; country: string; date: string; impact: string; forecast?: string; previous?: string; actual?: string };
const CAL = ["https://nfs.faireconomy.media/ff_calendar_thisweek.json", "https://nfs.faireconomy.media/ff_calendar_nextweek.json"];

export function mapFF(rows: FFEvent[]): CalEvent[] {
  const impacts: Impact[] = ["High", "Medium", "Low", "Holiday"];
  return rows
    .map((r) => {
      const time = Date.parse(r.date);
      const impact = (impacts.find((x) => x.toLowerCase() === String(r.impact).toLowerCase()) ?? "Low") as Impact;
      return {
        id: createHash("sha1").update(`${r.country}|${r.title}|${r.date}`).digest("hex").slice(0, 16),
        title: r.title,
        currency: r.country === "ALL" ? "ALL" : r.country,
        time,
        impact,
        forecast: r.forecast || undefined,
        previous: r.previous || undefined,
        actual: r.actual || undefined,
      };
    })
    .filter((e) => Number.isFinite(e.time))
    .sort((a, b) => a.time - b.time);
}

export async function loadCalendar(): Promise<{ events: CalEvent[]; errors: string[] }> {
  const results = await Promise.allSettled(
    CAL.map(async (url) => {
      const res = await netFetch(url, { headers: { ...UA, accept: "application/json" } }, 12_000);
      if (!res.ok) throw new Error(`answered ${res.status}`);
      return mapFF((await res.json()) as FFEvent[]);
    }),
  );
  const errors: string[] = [];
  const byId = new Map<string, CalEvent>();
  results.forEach((r, i) => {
    if (r.status === "fulfilled") r.value.forEach((e) => byId.set(e.id, e));
    // next week's file only exists part of the week, so only this week's failure is worth reporting
    else if (i === 0) errors.push(`Economic calendar (Forex Factory): ${r.reason instanceof Error ? r.reason.message : r.reason}`);
  });
  return { events: [...byId.values()].sort((a, b) => a.time - b.time), errors };
}
