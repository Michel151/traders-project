"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import InsightsView from "@/components/insights/InsightsView";
import WhalesTab from "@/components/insights/WhalesTab";
import SmartMoneyTab from "@/components/insights/SmartMoneyTab";
import CorrelationTab from "@/components/insights/CorrelationTab";
import UnlocksTab from "@/components/insights/UnlocksTab";
import DollarTab from "@/components/insights/DollarTab";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "whales", label: "Whales" },
  { id: "smart", label: "Smart money" },
  { id: "corr", label: "Correlation" },
  { id: "unlocks", label: "Token unlocks" },
  { id: "dollar", label: "USD / USDT" },
] as const;
type TabId = (typeof TABS)[number]["id"];

/** Insights with one tab per topic. The tab lives in the URL (?tab=whales) so it can be linked and survives a reload. */
export default function InsightsShell() {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const raw = params.get("tab");
  const tab: TabId = TABS.some((t) => t.id === raw) ? (raw as TabId) : "overview";

  return (
    <div className="flex flex-1 flex-col">
      <nav className="mx-auto flex w-full max-w-7xl gap-1 overflow-x-auto px-4 pt-3" aria-label="Insights sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => router.replace(t.id === "overview" ? path : `${path}?tab=${t.id}`, { scroll: false })}
            className={`shrink-0 rounded-md px-3 py-1.5 text-sm ${tab === t.id ? "bg-zinc-800 text-zinc-50" : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"}`}
            aria-current={tab === t.id ? "page" : undefined}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {tab === "overview" && <InsightsView />}
      {tab === "whales" && <WhalesTab />}
      {tab === "smart" && <SmartMoneyTab />}
      {tab === "corr" && <CorrelationTab />}
      {tab === "unlocks" && <UnlocksTab />}
      {tab === "dollar" && <DollarTab />}
    </div>
  );
}
