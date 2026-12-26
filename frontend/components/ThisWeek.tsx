"use client";

// What the subscriber did in the last seven days: four counts, each read by
// the server from the rows they saved. There is no score, no trend and no
// estimate here, and a zero says "nothing yet" instead of looking like a
// result.

import { useEffect, useState } from "react";
import { getCustomerToken } from "@/lib/session";

type Week = {
  days: number;
  leads: number | null;
  posts: number | null;
  orders: number | null;
  expenses: number | null;
};

const ROWS: { key: "leads" | "posts" | "orders" | "expenses"; label: string; view?: string }[] = [
  { key: "leads", label: "Leads added", view: "crm" },
  { key: "posts", label: "Posts queued" },
  { key: "orders", label: "Orders logged", view: "finance" },
  { key: "expenses", label: "Expenses logged", view: "finance" },
];

export default function ThisWeek({ onGo }: { onGo: (view: string) => void }) {
  const [week, setWeek] = useState<Week | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/account/this-week", {
      cache: "no-store",
      headers: { "X-Account-Token": getCustomerToken() ?? "" },
    })
      .then(async (r) => {
        if (alive && r.ok) setWeek((await r.json()) as Week);
      })
      .catch(() => {
        // Without the counts there is nothing true to show, so the line
        // stays away until the Dashboard is opened again.
      });
    return () => {
      alive = false;
    };
  }, []);

  // A count the server could not give is left out, never shown as 0.
  const rows = ROWS.filter((r) => typeof week?.[r.key] === "number");
  if (!week || rows.length === 0) return null;

  return (
    <section aria-label="This week" className="panel px-4 py-3">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h2 className="hud-label">This week</h2>
        <p className="text-[10px] text-slate-500">
          The last {week.days} days, counted from what you saved.
        </p>
      </div>
      <ul className="mt-2 grid grid-cols-2 gap-1.5 lg:grid-cols-4">
        {rows.map((r) => {
          const count = week[r.key] as number;
          const body = (
            <>
              <span className="block text-[10px] text-slate-400">{r.label}</span>
              {count > 0 ? (
                <span className="block font-mono text-lg font-semibold leading-tight text-white">
                  {count}
                </span>
              ) : (
                <span className="block text-xs leading-7 text-slate-500">nothing yet</span>
              )}
            </>
          );
          return (
            <li key={r.key} className="min-w-0">
              {r.view ? (
                <button
                  onClick={() => onGo(r.view as string)}
                  className="block w-full rounded-md border border-white/10 px-2.5 py-1.5 text-left transition hover:border-hud-cyan/40"
                >
                  {body}
                </button>
              ) : (
                <div className="rounded-md border border-white/10 px-2.5 py-1.5">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
