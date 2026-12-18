import { Suspense } from "react";
import ScreenerView from "@/components/screener/ScreenerView";

export default function ScreenerPage() {
  return (
    <Suspense fallback={<main className="p-6 text-sm text-zinc-500">Loading screener…</main>}>
      <ScreenerView />
    </Suspense>
  );
}
