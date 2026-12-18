import { Suspense } from "react";
import InsightsView from "@/components/insights/InsightsView";

export default function InsightsPage() {
  return (
    <Suspense fallback={<main className="p-6 text-sm text-zinc-500">Loading insights…</main>}>
      <InsightsView />
    </Suspense>
  );
}
