import { Suspense } from "react";
import SignalsView from "@/components/signals/SignalsView";

export default function SignalsPage() {
  return (
    <Suspense fallback={<main className="p-6 text-sm text-zinc-500">Loading signals…</main>}>
      <SignalsView />
    </Suspense>
  );
}
