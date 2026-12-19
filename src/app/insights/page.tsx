import { Suspense } from "react";
import InsightsShell from "@/components/insights/InsightsShell";

export default function InsightsPage() {
  return (
    <Suspense fallback={<main className="p-6 text-sm text-zinc-500">Loading insights…</main>}>
      <InsightsShell />
    </Suspense>
  );
}
