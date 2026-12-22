"use client";

// The first things to do in a new workspace. Every tick comes from the
// server, read from what the subscriber really has (a business, a lead, a
// queued post), so nothing is marked done because a button was pressed. It
// leaves by itself once every step is done, and can be hidden before that.

import { useEffect, useState } from "react";
import { CheckCircle2, Circle, X } from "lucide-react";
import { getCustomerToken } from "@/lib/session";

type Step = { key: string; title: string; why: string; view: string; done: boolean };
type Steps = { steps: Step[]; done: number; total: number };

const HIDE_KEY = "titan_first_steps_hidden";

export default function FirstSteps({
  view,
  onGo,
}: {
  /** The open tab. Changing tabs re-reads the list, so a step ticks off when you come back. */
  view: string;
  onGo: (view: string) => void;
}) {
  const [data, setData] = useState<Steps | null>(null);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    try {
      setHidden(window.localStorage.getItem(HIDE_KEY) === "1");
    } catch {
      setHidden(false);
    }
  }, []);

  useEffect(() => {
    if (hidden) return;
    let alive = true;
    fetch("/api/account/first-steps", {
      cache: "no-store",
      headers: { "X-Account-Token": getCustomerToken() ?? "" },
    })
      .then(async (r) => {
        if (alive && r.ok) setData((await r.json()) as Steps);
      })
      .catch(() => {
        // A list of suggestions is not worth an error on screen; it tries again
        // on the next tab change.
      });
    return () => {
      alive = false;
    };
  }, [view, hidden]);

  if (hidden || !data || !data.total || data.done >= data.total) return null;

  const hide = () => {
    setHidden(true);
    try {
      window.localStorage.setItem(HIDE_KEY, "1");
    } catch {
      // Private mode: it stays hidden for this visit only.
    }
  };
  const next = data.steps.find((s) => !s.done);

  return (
    <section
      aria-label="First steps"
      className="rounded-lg border border-hud-cyan/25 bg-hud-cyan/5 px-4 py-3"
    >
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-hud-cyan">
            Getting started · {data.done} of {data.total} done
          </div>
          <div
            className="mt-1.5 h-1 w-full max-w-xs overflow-hidden rounded-full bg-white/10"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={data.total}
            aria-valuenow={data.done}
            aria-label="First steps done"
          >
            <div
              className="h-full rounded-full bg-hud-cyan"
              style={{ width: `${(data.done / data.total) * 100}%` }}
            />
          </div>
        </div>
        <button
          onClick={hide}
          aria-label="Hide the first steps"
          title="Hide this list"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 transition hover:text-slate-200"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <ol className="mt-2 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-5">
        {data.steps.map((s) => (
          // On a phone the list sits above the tabs, so it stays short there:
          // finished steps are left to the count, and only the next step
          // explains itself.
          <li key={s.key} className={s.done ? "hidden sm:block" : ""}>
            <button
              onClick={() => onGo(s.view)}
              disabled={s.done}
              title={s.why}
              className={`flex w-full items-start gap-2 rounded-md border px-2.5 py-2 text-left text-[11px] transition ${
                s.done
                  ? "border-white/5 text-slate-500"
                  : s === next
                    ? "border-hud-cyan/40 bg-hud-cyan/10 text-slate-100 hover:border-hud-cyan/70"
                    : "border-white/10 text-slate-300 hover:border-hud-cyan/40"
              }`}
            >
              {s.done ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-hud-emerald" aria-hidden />
              ) : (
                <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden />
              )}
              <span className="min-w-0">
                <span className={s.done ? "line-through" : "font-medium"}>{s.title}</span>
                <span className="sr-only">{s.done ? " (done)" : " (to do)"}</span>
                {!s.done && (
                  <span className={`mt-0.5 text-[10px] text-slate-500 ${s === next ? "block" : "hidden sm:block"}`}>
                    {s.why}
                  </span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
