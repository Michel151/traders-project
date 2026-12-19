"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Markets" },
  { href: "/journal", label: "Journal" },
  { href: "/screener", label: "Screener" },
  { href: "/signals", label: "Signals" },
  { href: "/insights", label: "Insights" },
  { href: "/news", label: "News" },
];

const SOON = ["Education"];

export default function Nav() {
  const path = usePathname();
  return (
    <header className="border-b border-zinc-800 bg-zinc-950">
      <nav className="mx-auto flex max-w-7xl items-center gap-6 px-4 py-3 text-sm">
        <Link href="/" className="font-semibold tracking-tight text-emerald-400">
          TradeDesk
        </Link>
        {LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            className={(l.href === "/" ? path === "/" : path.startsWith(l.href)) ? "text-zinc-50" : "text-zinc-400 hover:text-zinc-200"}
          >
            {l.label}
          </Link>
        ))}
        <div className="ml-auto hidden gap-4 md:flex">
          {SOON.map((s) => (
            <span key={s} className="cursor-default text-zinc-600" title="Coming soon">
              {s}
            </span>
          ))}
        </div>
      </nav>
    </header>
  );
}
