import { Suspense } from "react";
import JournalView from "@/components/journal/JournalView";

// The journal lives in the browser (localStorage), so it renders on the client inside Suspense.
export default function JournalPage() {
  return (
    <Suspense fallback={<main className="p-6 text-sm text-zinc-500">Loading journal…</main>}>
      <JournalView />
    </Suspense>
  );
}
