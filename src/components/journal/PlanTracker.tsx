"use client";

// Follows S&D plans logged to the journal and fills in their result (runs on every page, every 2 minutes).
import { useEffect } from "react";
import { trackPlans } from "@/lib/planJournal";

export default function PlanTracker() {
  useEffect(() => {
    let busy = false;
    const tick = async () => {
      if (busy) return;
      busy = true;
      try {
        await trackPlans();
      } finally {
        busy = false;
      }
    };
    const first = setTimeout(tick, 5000);
    const iv = setInterval(tick, 120_000);
    return () => {
      clearTimeout(first);
      clearInterval(iv);
    };
  }, []);
  return null;
}
