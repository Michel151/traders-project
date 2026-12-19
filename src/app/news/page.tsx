import { Suspense } from "react";
import NewsView from "@/components/news/NewsView";

export default function NewsPage() {
  return (
    <Suspense fallback={<main className="p-6 text-sm text-zinc-500">Loading news…</main>}>
      <NewsView />
    </Suspense>
  );
}
