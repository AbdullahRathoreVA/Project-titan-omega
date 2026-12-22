"use client";

/**
 * Fixing a subscriber's own WordPress site from the cockpit.
 *
 * The audit says what is wrong; this is where Titan is allowed to put it
 * right. Three steps, each one the owner's decision: connect the site with a
 * WordPress application password, read the proposed changes, then approve and
 * apply them one at a time. Nothing reaches the site without an approval, and
 * an applied change can be undone.
 */

import { useCallback, useEffect, useState } from "react";
import { Check, Loader2, Plug, RotateCcw, Wrench, X } from "lucide-react";
import { errorText } from "@/lib/api";
import { customerProfile, getCustomerToken } from "@/lib/session";

type Status = {
  connected: boolean; site_url?: string; username?: string; note?: string;
};

type Fix = {
  id: string; status: string; title: string; why: string; field: string;
  current: string | null; proposed: string | null; risk?: string;
  error?: string; verified?: boolean | null; verify_note?: string;
  target?: { link?: string };
};

type Skipped = { finding_id: string; reason: string };

type Guide = {
  steps?: string[]; requirements?: string[];
  why_not_your_password?: string; to_revoke?: string;
  if_you_cannot_sign_in_to_wordpress?: {
    note?: string; hosts?: { host: string; steps: string[] }[];
  };
};

const STATUS_STYLE: Record<string, string> = {
  proposed: "border-hud-cyan/40 text-hud-cyan",
  approved: "border-hud-amber/40 text-hud-amber",
  applied: "border-hud-emerald/40 text-hud-emerald",
  failed: "border-hud-rose/40 text-hud-rose",
  rolled_back: "border-edge text-slate-400",
  rejected: "border-edge text-slate-500",
  drifted: "border-hud-amber/40 text-hud-amber",
};

const STATUS_WORD: Record<string, string> = {
  proposed: "waiting for you", approved: "approved", applied: "live on the site",
  failed: "did not go live", rolled_back: "undone", rejected: "declined",
  drifted: "changed on the site since",
};

export default function SiteFix({
  clientId, businessName, website, onClose,
}: {
  clientId: string; businessName: string; website?: string; onClose: () => void;
}) {
  const base = `/api/account/clients/${encodeURIComponent(clientId)}`;
  const [status, setStatus] = useState<Status | null>(null);
  const [fixes, setFixes] = useState<Fix[]>([]);
  const [skipped, setSkipped] = useState<Skipped[]>([]);
  const [guide, setGuide] = useState<Guide | null>(null);
  const [showGuide, setShowGuide] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [form, setForm] = useState({
    site_url: website || "", username: "", application_password: "",
  });

  const call = useCallback(
    async (path: string, method = "GET", body?: unknown) => {
      const res = await fetch(`${base}${path}`, {
        method,
        cache: "no-store",
        headers: {
          "X-Account-Token": getCustomerToken() ?? "",
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(errorText(data, `The server answered ${res.status}. Try again in a moment.`));
      }
      return data;
    },
    [base],
  );

  const load = useCallback(async () => {
    try {
      const s = (await call("/site")) as Status;
      setStatus(s);
      if (s.connected) {
        const f = (await call("/fixes")) as { fixes: Fix[] };
        setFixes(f.fixes ?? []);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load this site.");
    }
  }, [call]);

  useEffect(() => {
    void load();
    fetch("/api/account/site/guide")
      .then((r) => (r.ok ? r.json() : null))
      .then((g) => setGuide(g))
      .catch(() => undefined);
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // One request at a time; every outcome is said in words.
  const run = async (key: string, work: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    setErr("");
    setNote("");
    try {
      await work();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That did not work. Try again.");
    } finally {
      setBusy("");
    }
  };

  const connect = () =>
    run("connect", async () => {
      await call("/site", "POST", { provider: "wordpress", ...form });
      // The key is stored encrypted on the server; it has no reason to stay here.
      setForm((f) => ({ ...f, application_password: "" }));
      setNote("Connected. Titan can now read this site and propose fixes.");
      await load();
    });

  const disconnect = () =>
    run("disconnect", async () => {
      await call("/site", "DELETE");
      setFixes([]);
      setSkipped([]);
      setNote("Disconnected. Titan no longer holds a key to this site.");
      await load();
    });

  const propose = () =>
    run("propose", async () => {
      const out = (await call("/fixes/propose", "POST")) as {
        note?: string; skipped?: Skipped[];
      };
      setSkipped(out.skipped ?? []);
      setNote(out.note ?? "");
      await load();
    });

  const who = customerProfile()?.email || "the account owner";
  const act = (fix: Fix, verb: "approve" | "reject" | "apply" | "rollback") =>
    run(`${verb}:${fix.id}`, async () => {
      const needsName = verb === "approve" || verb === "reject";
      await call(`/fixes/${fix.id}/${verb}`, "POST", needsName ? { approver: who } : undefined);
      setNote(
        verb === "apply"
          ? "Applied, and read back from the live site to confirm."
          : verb === "rollback"
          ? "Undone. The site has its earlier text back."
          : verb === "approve"
          ? "Approved. Apply it when you are ready."
          : "Declined. Nothing was changed.",
      );
      await load();
    });

  const input =
    "mt-1 w-full rounded-lg border border-edge bg-panel-2/60 px-3 py-2 text-sm text-slate-100 focus:border-hud-cyan/40 focus:outline-none";
  const button =
    "flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] transition disabled:opacity-40";

  return (
    <div
      className="fixed inset-0 z-[950] flex items-start justify-center overflow-y-auto bg-black/70 p-3 pt-10 sm:p-4 sm:pt-16"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Fix the website of ${businessName}`}
        onClick={(e) => e.stopPropagation()}
        className="panel w-full max-w-2xl p-4 sm:p-5"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Wrench className="h-4 w-4 text-hud-cyan" strokeWidth={1.6} />
              Fix this website
            </h2>
            <p className="mt-0.5 truncate text-[11px] text-slate-500">{businessName}</p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="rounded-md border border-edge p-1.5 text-slate-400 hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {err && (
          <p role="alert" className="mb-3 rounded-lg border border-hud-rose/30 bg-hud-rose/5 px-3 py-2 text-[11px] text-hud-rose">
            {err}
          </p>
        )}
        {note && (
          <p role="status" className="mb-3 rounded-lg border border-hud-emerald/30 bg-hud-emerald/5 px-3 py-2 text-[11px] text-hud-emerald">
            {note}
          </p>
        )}

        {!status ? (
          <p className="flex items-center gap-2 py-6 text-xs text-slate-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking the connection…
          </p>
        ) : !status.connected ? (
          <div className="space-y-3">
            <p className="text-xs leading-relaxed text-slate-400">
              Titan can fix what its audit finds on a WordPress site: page titles, schema
              markup and image descriptions. It needs a WordPress{" "}
              <span className="text-slate-200">application password</span>, a separate key
              you create in a minute and can cancel at any time. It never asks for your
              real WordPress password, and nothing is changed without your approval.
            </p>
            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              aria-expanded={showGuide}
              className="text-[11px] text-hud-cyan underline underline-offset-2"
            >
              {showGuide ? "Hide the steps" : "How do I create an application password?"}
            </button>
            {showGuide && guide && (
              <div className="rounded-lg border border-edge/60 bg-panel-2/40 p-3 text-[11px] leading-relaxed text-slate-400">
                <ol className="list-decimal space-y-1 pl-4">
                  {(guide.steps ?? []).map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
                {(guide.requirements ?? []).length > 0 && (
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-slate-500">
                    {guide.requirements!.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                )}
                {guide.to_revoke && <p className="mt-2 text-slate-500">To cancel it: {guide.to_revoke}</p>}
                {guide.if_you_cannot_sign_in_to_wordpress && (
                  <details className="mt-3 border-t border-edge/50 pt-2">
                    <summary className="cursor-pointer text-slate-300">
                      If you cannot sign in to WordPress
                    </summary>
                    <p className="mt-2">{guide.if_you_cannot_sign_in_to_wordpress.note}</p>
                    {(guide.if_you_cannot_sign_in_to_wordpress.hosts ?? []).map((h) => (
                      <div key={h.host} className="mt-2">
                        <div className="text-slate-300">{h.host}</div>
                        <ol className="list-decimal space-y-0.5 pl-4">
                          {h.steps.map((s) => (
                            <li key={s}>{s}</li>
                          ))}
                        </ol>
                      </div>
                    ))}
                  </details>
                )}
              </div>
            )}
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                void connect();
              }}
            >
              <label className="block">
                <span className="hud-label">Website address</span>
                <input
                  className={input}
                  required
                  inputMode="url"
                  placeholder="https://example.com"
                  value={form.site_url}
                  onChange={(e) => setForm({ ...form, site_url: e.target.value })}
                />
              </label>
              <label className="block">
                <span className="hud-label">WordPress username</span>
                <input
                  className={input}
                  required
                  autoComplete="off"
                  value={form.username}
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                />
              </label>
              <label className="block">
                <span className="hud-label">Application password</span>
                <input
                  className={input}
                  required
                  type="password"
                  autoComplete="off"
                  placeholder="abcd EFGH ijkl MNOP qrst UVWX"
                  value={form.application_password}
                  onChange={(e) => setForm({ ...form, application_password: e.target.value })}
                />
              </label>
              <button
                type="submit"
                disabled={busy === "connect"}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-hud-cyan/40 bg-hud-cyan/10 px-3 py-2 text-sm text-hud-cyan hover:bg-hud-cyan/20 disabled:opacity-50"
              >
                {busy === "connect" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plug className="h-4 w-4" />}
                {busy === "connect" ? "Checking the key with your site…" : "Connect this site"}
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-edge/60 bg-panel-2/40 px-3 py-2">
              <div className="min-w-0 text-[11px] text-slate-400">
                Connected to <span className="break-all text-slate-200">{status.site_url}</span> as{" "}
                <span className="text-slate-200">{status.username}</span>
              </div>
              <button
                onClick={() => void disconnect()}
                disabled={!!busy}
                className={`${button} border-edge text-slate-400 hover:text-hud-rose`}
              >
                Disconnect
              </button>
            </div>

            <button
              onClick={() => void propose()}
              disabled={!!busy}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-hud-cyan/40 bg-hud-cyan/10 px-3 py-2 text-sm text-hud-cyan hover:bg-hud-cyan/20 disabled:opacity-50"
            >
              {busy === "propose" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wrench className="h-4 w-4" />}
              {busy === "propose" ? "Reading the site…" : "Find what Titan can fix"}
            </button>
            <p className="text-[10px] text-slate-600">
              Built from the latest audit of this business. Nothing changes on the site at this step.
            </p>

            {fixes.length === 0 && skipped.length === 0 && (
              <p className="py-3 text-center text-[11px] text-slate-600">
                No proposed changes yet.
              </p>
            )}

            {fixes.map((f) => (
              <div key={f.id} className="rounded-lg border border-edge/60 bg-panel-2/40 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 text-xs font-medium text-slate-200">{f.title}</div>
                  <span className={`rounded border px-1.5 py-0.5 text-[9px] uppercase ${STATUS_STYLE[f.status] ?? "border-edge text-slate-400"}`}>
                    {STATUS_WORD[f.status] ?? f.status}
                  </span>
                </div>
                {f.why && <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{f.why}</p>}
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <div>
                    <div className="hud-label">On the site now</div>
                    <pre className="scroll-thin mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words rounded border border-edge/50 bg-black/30 p-2 text-[10px] text-slate-400">
                      {f.current || "(empty)"}
                    </pre>
                  </div>
                  <div>
                    <div className="hud-label">Titan would write</div>
                    <pre className="scroll-thin mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words rounded border border-hud-cyan/20 bg-black/30 p-2 text-[10px] text-slate-200">
                      {f.proposed || "(empty)"}
                    </pre>
                  </div>
                </div>
                {f.error && <p className="mt-2 text-[11px] text-hud-rose">{f.error}</p>}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {f.status === "proposed" && (
                    <>
                      <button
                        onClick={() => void act(f, "approve")}
                        disabled={!!busy}
                        className={`${button} border-hud-emerald/40 text-hud-emerald hover:bg-hud-emerald/10`}
                      >
                        <Check className="h-3 w-3" /> Approve
                      </button>
                      <button
                        onClick={() => void act(f, "reject")}
                        disabled={!!busy}
                        className={`${button} border-edge text-slate-400 hover:text-slate-200`}
                      >
                        Decline
                      </button>
                    </>
                  )}
                  {f.status === "approved" && (
                    <button
                      onClick={() => void act(f, "apply")}
                      disabled={!!busy}
                      className={`${button} border-hud-amber/50 text-hud-amber hover:bg-hud-amber/10`}
                    >
                      {busy === `apply:${f.id}` ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wrench className="h-3 w-3" />}
                      Apply to the live site
                    </button>
                  )}
                  {f.status === "applied" && (
                    <button
                      onClick={() => void act(f, "rollback")}
                      disabled={!!busy}
                      className={`${button} border-edge text-slate-300 hover:text-hud-amber`}
                    >
                      <RotateCcw className="h-3 w-3" /> Undo
                    </button>
                  )}
                </div>
              </div>
            ))}

            {skipped.length > 0 && (
              <div className="rounded-lg border border-edge/60 p-3">
                <div className="hud-label">What Titan will not change by itself, and why</div>
                <ul className="mt-2 space-y-2 text-[11px] leading-relaxed text-slate-500">
                  {skipped.map((s) => (
                    <li key={s.finding_id + s.reason.slice(0, 20)}>
                      <span className="text-slate-300">{s.finding_id.replace(/_/g, " ")}:</span> {s.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
