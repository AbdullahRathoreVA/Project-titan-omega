"use client";

/**
 * A subscriber's own account: what they have used this month, the plan they
 * are on, and a way to change their password.
 *
 * The cockpit enforces monthly limits, so the customer has to be able to see
 * them before one stops them; and a password nobody can change is a password
 * that stays leaked. Opened from the plan pill in the header.
 */

import { useEffect, useState } from "react";
import { Download, KeyRound, X } from "lucide-react";
import { errorText } from "@/lib/api";
import { getCustomerToken, isDemo, setCustomerToken } from "@/lib/session";

type Usage = {
  account: string;
  plan: string;
  usage: { audits?: number; ai_calls?: number } | null;
  limits: {
    clients?: number;
    audits_per_month?: number;
    ai_calls_per_month?: number;
    history_days?: number;
  } | null;
  /** The plan-only features, and whether this plan has each. */
  features?: Record<string, boolean> | null;
};

const FEATURE_LABEL: [string, string, string][] = [
  ["pdf", "PDF reports", "Student"],
  ["languages", "Content in 12 languages", "Student"],
  ["monitoring", "Around-the-clock monitoring", "Individual"],
  ["lead_finder", "Lead finder", "Individual"],
  ["logo", "Your client's logo on reports", "Agency"],
];

function Meter({ label, used, limit }: { label: string; used: number; limit: number | undefined }) {
  // -1 is "no limit": there is no bar to fill, so say so in words.
  const unlimited = limit === -1 || limit === undefined;
  const pct = unlimited || !limit ? 0 : Math.min(100, Math.round((used / limit) * 100));
  return (
    <div>
      <div className="flex items-baseline justify-between text-[11px]">
        <span className="text-slate-400">{label}</span>
        <span className="font-mono text-slate-200">
          {used} {unlimited ? "· no limit" : `of ${limit}`}
        </span>
      </div>
      {!unlimited && (
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-edge">
          <div
            className={`h-full rounded-full ${pct >= 90 ? "bg-hud-rose" : pct >= 70 ? "bg-hud-amber" : "bg-hud-cyan"}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
    </div>
  );
}

export function AccountPanel({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<Usage | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const demo = isDemo();
  const [exporting, setExporting] = useState(false);
  const [exportErr, setExportErr] = useState("");

  const downloadData = async () => {
    setExporting(true);
    setExportErr("");
    try {
      const r = await fetch("/api/account/export", {
        cache: "no-store",
        headers: { "X-Account-Token": getCustomerToken() ?? "" },
      });
      if (!r.ok) {
        setExportErr(errorText(await r.json().catch(() => null),
          "Your data could not be prepared just now. Try again in a minute."));
        return;
      }
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = "titan-omega-my-data.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setExportErr("Your data could not be prepared just now. Check your connection and try again.");
    } finally {
      setExporting(false);
    }
  };

  useEffect(() => {
    let alive = true;
    fetch("/api/account/usage", {
      cache: "no-store",
      headers: { "X-Account-Token": getCustomerToken() ?? "" },
    })
      .then(async (r) => {
        if (!alive) return;
        if (r.ok) setData((await r.json()) as Usage);
        else setLoadErr("Your usage could not be loaded just now.");
      })
      .catch(() => alive && setLoadErr("Your usage could not be loaded just now."));
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      alive = false;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/account/password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Account-Token": getCustomerToken() ?? "",
        },
        body: JSON.stringify({ current_password: current, new_password: next }),
      });
      const body = (await r.json().catch(() => null)) as { token?: string } | null;
      if (!r.ok) {
        setMsg({ ok: false, text: errorText(body, "The password was not changed.") });
        return;
      }
      // Every older session ended with the change; this one continues on the
      // fresh token the server hands back.
      if (body?.token) setCustomerToken(body.token);
      setCurrent("");
      setNext("");
      setMsg({ ok: true, text: "Password changed. Other devices have been signed out." });
    } catch {
      setMsg({ ok: false, text: "The server did not answer. Try again in a moment." });
    } finally {
      setBusy(false);
    }
  };

  const input =
    "mt-1 w-full rounded-lg border border-edge bg-panel-2/60 px-3 py-2 text-sm text-slate-100 focus:border-hud-cyan/40 focus:outline-none";

  return (
    <div
      className="fixed inset-0 z-[950] flex items-start justify-center overflow-y-auto bg-black/70 p-4 pt-16"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Your account"
        onClick={(e) => e.stopPropagation()}
        className="panel w-full max-w-md p-5"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">Your account</h2>
            <p className="mt-0.5 break-all text-[11px] text-slate-500">
              {demo ? "Read-only demo account" : data?.account ?? "…"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg border border-edge p-1.5 text-slate-400 hover:border-hud-cyan/40 hover:text-hud-cyan"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-4 flex items-center justify-between rounded-lg border border-edge bg-panel-2/40 px-3 py-2">
          <span className="text-xs text-slate-300">
            Plan: <span className="font-semibold capitalize text-hud-cyan">{data?.plan ?? "…"}</span>
          </span>
          <a href="/pricing" className="text-[11px] text-hud-cyan underline underline-offset-2">
            Change plan
          </a>
        </div>

        <div className="mb-5 space-y-3">
          <div className="hud-label">Used this month</div>
          {loadErr && <p className="text-[11px] text-hud-rose">{loadErr}</p>}
          {data && (
            <>
              <Meter
                label="AI answers"
                used={data.usage?.ai_calls ?? 0}
                limit={data.limits?.ai_calls_per_month}
              />
              <Meter
                label="Website audits"
                used={data.usage?.audits ?? 0}
                limit={data.limits?.audits_per_month}
              />
              <p className="text-[10.5px] leading-relaxed text-slate-500">
                An AI call that gets no answer is not counted. Both reset at the
                start of each billing month.
              </p>
              {data.features && (
                <ul className="space-y-1 border-t border-edge/60 pt-3 text-[11px]">
                  {FEATURE_LABEL.map(([key, label, from]) => (
                    <li key={key} className="flex items-center justify-between gap-3">
                      <span className={data.features![key] ? "text-slate-300" : "text-slate-500"}>
                        {label}
                      </span>
                      <span className={data.features![key] ? "text-hud-emerald" : "text-slate-600"}>
                        {data.features![key] ? "included" : `from ${from}`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>

        {!demo && (
          <form onSubmit={changePassword} className="border-t border-edge/70 pt-4">
            <div className="mb-2 flex items-center gap-2 text-xs font-medium text-slate-200">
              <KeyRound className="h-3.5 w-3.5 text-hud-cyan" /> Change password
            </div>
            <label className="hud-label" htmlFor="acct-current">Current password</label>
            <input
              id="acct-current"
              type="password"
              autoComplete="current-password"
              required
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              className={`${input} mb-3`}
            />
            <label className="hud-label" htmlFor="acct-new">New password (8 characters or more)</label>
            <input
              id="acct-new"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={next}
              onChange={(e) => setNext(e.target.value)}
              className={`${input} mb-3`}
            />
            {msg && (
              <p role="alert" className={`mb-3 text-[11px] ${msg.ok ? "text-hud-emerald" : "text-hud-rose"}`}>
                {msg.text}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg border border-hud-cyan/40 bg-hud-cyan/10 py-2 text-sm font-medium text-hud-cyan transition-colors hover:bg-hud-cyan/20 disabled:opacity-50"
            >
              {busy ? "Changing…" : "Change password"}
            </button>
          </form>
        )}

        {!demo && (
          <div className="border-t border-edge/70 pt-4">
            <div className="mb-1 flex items-center gap-2 text-xs font-medium text-slate-200">
              <Download className="h-3.5 w-3.5 text-hud-cyan" /> Your data
            </div>
            <p className="mb-2 text-[11px] text-slate-500">
              One file with everything Titan holds for this account: your businesses, leads,
              posts, finance and research. No passwords are in it.
            </p>
            <button
              type="button"
              onClick={downloadData}
              disabled={exporting}
              className="rounded-md border border-edge px-3 py-1.5 text-[11px] text-slate-200 transition hover:border-hud-cyan/50 hover:text-hud-cyan disabled:opacity-40"
            >
              {exporting ? "Preparing…" : "Download my data"}
            </button>
            {exportErr && <p role="alert" className="mt-2 text-[11px] text-hud-amber">{exportErr}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
