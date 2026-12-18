"use client";

import { useState } from "react";
import type { Market } from "@/lib/journal";
import { newId } from "@/lib/journal";
import type { Accounts } from "@/lib/journalExtras";
import { XIcon } from "../icons";

const field = "w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-sm outline-none focus:border-emerald-600";
const usd = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Starting balance, deposits / withdrawals and default risk per book (forex / crypto). */
export default function AccountDialog({ accounts, onChange, onClose }: { accounts: Accounts; onChange: (a: Accounts) => void; onClose: () => void }) {
  const [book, setBook] = useState<Market>("forex");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState("");
  const a = accounts[book];
  const set = (p: Partial<Accounts[Market]>) => onChange({ ...accounts, [book]: { ...a, ...p } });
  const flows = [...a.cashflows].sort((x, y) => y.date.localeCompare(x.date));

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onMouseDown={onClose}>
      <div className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center border-b border-zinc-800 px-4 py-3">
          <h2 className="font-semibold">Account balance</h2>
          <button onClick={onClose} aria-label="Close" className="ml-auto rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100">
            <XIcon />
          </button>
        </div>
        <div className="space-y-4 overflow-y-auto p-4">
          <div className="flex gap-1">
            {(["forex", "crypto"] as Market[]).map((m) => (
              <button key={m} onClick={() => setBook(m)} className={`flex-1 rounded px-2 py-1.5 text-sm capitalize ${book === m ? "bg-emerald-600 text-white" : "bg-zinc-950 text-zinc-400"}`}>
                {m} account
              </button>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <label className="text-xs text-zinc-400">
              Starting balance ($)
              <input type="number" step="any" value={a.startBalance || ""} onChange={(e) => set({ startBalance: Number(e.target.value) || 0 })} className={`${field} mt-1`} />
            </label>
            <label className="text-xs text-zinc-400">
              Start date
              <input type="date" value={a.startDate ?? ""} onChange={(e) => set({ startDate: e.target.value || undefined })} className={`${field} mt-1`} />
            </label>
            <label className="text-xs text-zinc-400">
              Default risk %
              <input type="number" step="0.1" value={a.riskPct ?? 1} onChange={(e) => set({ riskPct: Number(e.target.value) || 0 })} className={`${field} mt-1`} />
            </label>
          </div>

          <div>
            <h3 className="mb-2 text-sm font-semibold">Deposits and withdrawals</h3>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const v = Number(amount);
                if (!v) return;
                set({ cashflows: [...a.cashflows, { id: newId(), date, amount: v, note: note.trim() || undefined }] });
                setAmount("");
                setNote("");
              }}
            >
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${field} w-36`} aria-label="Date" />
              <input type="number" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="+500 or -200" className={`${field} w-32`} aria-label="Amount" />
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note" className={field} aria-label="Note" />
              <button className="rounded bg-zinc-700 px-3 text-sm hover:bg-zinc-600">Add</button>
            </form>
            <ul className="mt-2 divide-y divide-zinc-800 text-sm">
              {flows.map((c) => (
                <li key={c.id} className="flex items-center gap-3 py-1.5">
                  <span className="w-24 text-zinc-400">{c.date}</span>
                  <span className={`w-28 font-mono ${c.amount >= 0 ? "text-emerald-400" : "text-red-400"}`}>{usd(c.amount)}</span>
                  <span className="flex-1 truncate text-zinc-400">{c.note ?? (c.amount >= 0 ? "Deposit" : "Withdrawal")}</span>
                  <button onClick={() => set({ cashflows: a.cashflows.filter((x) => x.id !== c.id) })} aria-label="Remove" className="text-zinc-500 hover:text-red-400">
                    ×
                  </button>
                </li>
              ))}
              {!flows.length && <li className="py-2 text-xs text-zinc-500">No deposits or withdrawals yet.</li>}
            </ul>
          </div>
          <p className="text-xs text-zinc-500">
            Balance = starting balance + deposits − withdrawals + net P/L of the trades in this journal. Return % is net P/L divided by the money you put in.
          </p>
        </div>
      </div>
    </div>
  );
}
