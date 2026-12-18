"use client";

import { useCallback, useEffect, useState } from "react";
import { loadTrades, saveTrades, type Trade } from "./journal";

const EVENT = "tradedesk:journal";

/** Journal trades from localStorage, kept in sync across pages and tabs. */
export function useJournal() {
  const [trades, setState] = useState<Trade[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const read = () => setState(loadTrades());
    read();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only available after mount
    setLoaded(true);
    const onStorage = (e: StorageEvent) => e.key === "tradedesk.journal.v1" && read();
    window.addEventListener("storage", onStorage);
    window.addEventListener(EVENT, read);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(EVENT, read);
    };
  }, []);

  /** Replace all trades (computed from the latest stored list, so concurrent updates don't get lost). */
  const update = useCallback((fn: (prev: Trade[]) => Trade[]) => {
    const next = fn(loadTrades());
    saveTrades(next);
    setState(next);
  }, []);

  return { trades, loaded, update };
}
