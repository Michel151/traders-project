import { Suspense } from "react";
import TradeView from "@/components/journal/TradeView";

export default function TradePage() {
  return (
    <Suspense fallback={<main className="p-6 text-sm text-zinc-500">Loading trade…</main>}>
      <TradeView />
    </Suspense>
  );
}
