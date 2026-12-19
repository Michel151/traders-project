// Workaround for DNS-based blocking (common with Indonesian ISPs): when the normal lookup is hijacked
// (TLS "altname invalid", NXDOMAIN, ...), resolve the host with DNS-over-HTTPS (Cloudflare / Google,
// reached by IP so the hijacked DNS isn't used) and connect to the real address. TLS is still fully
// verified against the real hostname, so this cannot be used to spoof the exchange.
import https from "node:https";
import type { LookupFunction } from "node:net";

const cache = new Map<string, { ips: string[]; until: number }>();

const RESOLVERS = [
  (h: string) => `https://1.1.1.1/dns-query?name=${h}&type=A`,
  (h: string) => `https://8.8.8.8/resolve?name=${h}&type=A`,
  (h: string) => `https://1.0.0.1/dns-query?name=${h}&type=A`,
];

export async function resolveSecure(host: string): Promise<string[]> {
  const hit = cache.get(host);
  if (hit && hit.until > Date.now()) return hit.ips;
  let lastErr: unknown = null;
  for (const url of RESOLVERS) {
    try {
      const res = await fetch(url(host), { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(6000), cache: "no-store" });
      const body = (await res.json()) as { Answer?: { type: number; data: string; TTL: number }[] };
      const ips = (body.Answer ?? []).filter((a) => a.type === 1).map((a) => a.data);
      if (ips.length) {
        const ttl = Math.min(600, Math.max(60, body.Answer?.[0]?.TTL ?? 300));
        cache.set(host, { ips, until: Date.now() + ttl * 1000 });
        return ips;
      }
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`Secure DNS lookup for ${host} failed${lastErr ? `: ${(lastErr as Error).message}` : ""}`);
}

/** GET/POST over HTTPS, connecting to the IP from secure DNS. Returns a standard Response. */
export async function fetchViaSecureDns(url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}, timeoutMs = 20_000): Promise<Response> {
  const u = new URL(url);
  const ips = await resolveSecure(u.hostname);
  const lookup: LookupFunction = (_host, opts, cb) => {
    const ip = ips[Math.floor(Math.random() * ips.length)];
    if (typeof opts === "object" && opts && "all" in opts && opts.all) (cb as unknown as (e: null, a: { address: string; family: number }[]) => void)(null, [{ address: ip, family: 4 }]);
    else cb(null, ip, 4);
  };
  return new Promise((resolve, reject) => {
    const req = https.request(
      { protocol: u.protocol, hostname: u.hostname, port: u.port || 443, path: u.pathname + u.search, method: init.method ?? "GET", headers: init.headers, lookup, servername: u.hostname, timeout: timeoutMs },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => resolve(new Response(Buffer.concat(chunks), { status: res.statusCode ?? 500 })));
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })));
    req.on("error", reject);
    req.end(init.body);
  });
}

/** Errors that look like DNS hijacking / blocking, where secure DNS may help. */
export function looksBlocked(e: unknown): boolean {
  const err = e as { cause?: { code?: string; message?: string }; code?: string; message?: string };
  const s = `${err?.cause?.code ?? ""} ${err?.code ?? ""} ${err?.cause?.message ?? ""} ${err?.message ?? ""}`;
  return /ALTNAME|CERT|SSL|TLS|ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|CONNECT_TIMEOUT|ETIMEDOUT|self.signed/i.test(s);
}
