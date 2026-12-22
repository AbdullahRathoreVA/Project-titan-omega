"use client";

/**
 * ClientCommand - the agency side of Titan, inside the command centre.
 *
 * Client management lives in the same shell as Universe, Mission and War
 * Room, so managing a client business is a first-class view rather than a
 * separate page.
 *
 * Everything here reads /api/admin/*, which stays behind the founder token.
 */

import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { adminFetch, errorText } from "@/lib/api";
import { isCustomer } from "@/lib/session";
import {
  AlertTriangle, Building2, Euro, FileText, ImageIcon, Loader2, Newspaper, Plus,
  RefreshCw, Search, ShieldAlert, Trash2, TrendingUp, Wrench,
} from "lucide-react";
import NewsPanel from "./NewsPanel";
import SiteFix from "./SiteFix";

type Metrics = {
  seo_audits: number; posts_drafted: number; posts_approved: number;
  issues_found: number; issues_fixed: number;
};

type Client = {
  id: string; business_name: string; industry?: string; website?: string;
  instagram?: string; status: string; trial_days_left: number;
  last_login?: number | null; metrics: Metrics; logo_url?: string;
};

type Overview = {
  total: number; active: number; expired: number;
  expiring_soon: { id: string; business_name: string; days_left: number }[];
  totals: Metrics; clients: Client[];
};

type Opportunity = {
  id: string; offer: string; affected: number; clients: string[];
  unit_price_eur: number; total_eur: number; effort: string;
  pitch: string; urgent: boolean; evidence: string;
};

type Risk = { id: string; severity: string; title: string; detail: string; action: string };

type Discovery = {
  opportunities: Opportunity[]; risks: Risk[];
  pipeline_value_eur: number; urgent_value_eur: number;
};

const SEV: Record<string, string> = {
  critical: "text-rose-400 border-rose-500/40 bg-rose-500/5",
  high: "text-amber-400 border-amber-500/40 bg-amber-500/5",
  medium: "text-sky-400 border-sky-500/40 bg-sky-500/5",
  low: "text-slate-400 border-slate-600/40 bg-slate-500/5",
};

// Founder: /api/admin/*. Subscriber: /api/me/mine/*, their own businesses only.
const api = adminFetch;

export default function ClientCommand() {
  // A subscriber manages their own businesses: no trials to extend, no portal
  // logins to hand out, and their plan (not a countdown) decides access.
  const [customer] = useState(() => isCustomer());
  const [limit, setLimit] = useState<{ allowed?: boolean; reason?: string } | null>(null);
  const [ov, setOv] = useState<Overview | null>(null);
  const [disc, setDisc] = useState<Discovery | null>(null);
  const [busy, setBusy] = useState<string>("");
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState("");
  // Why a button on a business row did nothing (a plan limit, a failed PDF).
  const [rowErr, setRowErr] = useState("");
  // The business whose website is being fixed, and the one whose logo is being set.
  const [fixing, setFixing] = useState<Client | null>(null);
  const [logoFor, setLogoFor] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  // The business whose news is open, and how many headlines name each business.
  const [newsFor, setNewsFor] = useState("");
  const [mentions, setMentions] = useState<Record<string, number>>({});

  useEffect(() => {
    let alive = true;
    api("/admin/news")
      .then(async (r) => {
        if (!r.ok || !alive) return;
        const d = (await r.json()) as { mentions?: Record<string, number> };
        setMentions(d.mentions ?? {});
      })
      .catch(() => {
        // The badge is a hint; the panel itself reports a failed search.
      });
    return () => {
      alive = false;
    };
  }, []);
  const [form, setForm] = useState({
    business_name: "", username: "", password: "", website: "",
    instagram: "", industry: "Restaurant", city: "", country: "Germany",
    logo_url: "", trial_days: 60,
  });

  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([
        api("/admin/clients"),
        api("/admin/discovery"),
      ]);
      if (a.ok) {
        const data = await a.json();
        setOv(data);
        if (data.limit) setLimit(data.limit);
      }
      if (b.ok) setDisc(await b.json());
    } catch {
      /* dashboard polls again shortly */
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  const runAudit = async (id: string) => {
    setBusy(id);
    setRowErr("");
    try {
      const r = await api(`/admin/clients/${id}/seo`, { method: "POST" });
      // A plan limit answers 402 with the reason; say it, don't swallow it.
      if (!r.ok) {
        setRowErr(errorText(await r.json().catch(() => null), "The audit could not run."));
        return;
      }
      await load();
    } catch {
      setRowErr("The server did not answer. Try again in a moment.");
    } finally {
      setBusy("");
    }
  };

  const extend = async (id: string) => {
    setBusy(id);
    try {
      await api(`/admin/clients/${id}/extend?days=30`, { method: "POST" });
      await load();
    } finally {
      setBusy("");
    }
  };

  const downloadPdf = async (c: Client) => {
    // A plain link cannot carry a sign-in token (the founder's or the
    // subscriber's), so fetch and save.
    setBusy(c.id);
    setRowErr("");
    try {
      const r = await api(`/admin/clients/${c.id}/report.pdf`);
      if (!r.ok) {
        setRowErr(errorText(await r.json().catch(() => null), "The report could not be generated."));
        return;
      }
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `${c.business_name.toLowerCase().replace(/\s+/g, "-").slice(0, 40)}-report.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setRowErr("The server did not answer. Try again in a moment.");
    } finally {
      setBusy("");
    }
  };

  const saveLogo = async (c: Client) => {
    setBusy(c.id);
    setRowErr("");
    try {
      const r = await api(`/admin/clients/${c.id}/logo`, {
        method: "POST", body: JSON.stringify({ logo_url: logoUrl.trim() }),
      });
      if (!r.ok) {
        setRowErr(errorText(await r.json().catch(() => null), "The logo was not saved."));
        return;
      }
      setLogoFor("");
      await load();
    } catch {
      setRowErr("The server did not answer. Try again in a moment.");
    } finally {
      setBusy("");
    }
  };

  const remove = async (c: Client) => {
    const question = customer
      ? `Remove ${c.business_name} from your account? Its audits and history go permanently.`
      : `Delete ${c.business_name}? Their login and history go permanently.`;
    if (!confirm(question)) return;
    setBusy(c.id);
    try {
      await api(`/admin/clients/${c.id}`, { method: "DELETE" });
      await load();
    } finally {
      setBusy("");
    }
  };

  const create = async () => {
    setErr("");
    if (customer ? !form.business_name : !form.business_name || !form.username || !form.password) {
      setErr(customer
        ? "Your business needs a name."
        : "Business name, username and password are required.");
      return;
    }
    // A subscriber's business goes through the same onboarding as /join:
    // added to their account, counted against their plan, audited at once.
    const body = customer
      ? {
          business_name: form.business_name, website: form.website,
          industry: form.industry, instagram: form.instagram,
          city: form.city, country: form.country, run_audit: true,
        }
      : form;
    setBusy("new");
    try {
      const r = await api("/admin/clients", { method: "POST", body: JSON.stringify(body) });
      if (!r.ok) {
        setErr(errorText(await r.json().catch(() => null), "Could not add the business."));
        return;
      }
      setForm({ ...form, business_name: "", username: "", password: "", website: "", instagram: "" });
      setAdding(false);
      load();
    } catch {
      // Without this the button stays on "Adding…" for good.
      setErr("The server did not answer. Try again in a moment.");
    } finally {
      setBusy("");
    }
  };

  const kpi = (label: string, value: string | number, tone = "text-hud-amber") => (
    <div className="rounded-xl border border-white/10 bg-black/30 px-4 py-3">
      <div className={`text-2xl font-semibold leading-none ${tone}`}>{value}</div>
      <div className="mt-1 text-[10px] uppercase tracking-widest text-slate-500">{label}</div>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold tracking-widest text-white">
            <Building2 className="h-4 w-4 text-hud-amber" /> CLIENT COMMAND
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {customer
              ? "Your businesses · SEO, compliance and content"
              : "Every business you manage · SEO, compliance and content"}
          </div>
        </div>
        <div className="flex gap-2">
          <button
            onClick={load}
            className="flex items-center gap-1 rounded-lg border border-white/10 px-3 py-1.5 text-[11px] text-slate-300 transition hover:border-hud-amber/50 hover:text-hud-amber"
          >
            <RefreshCw className="h-3 w-3" /> Refresh
          </button>
          <button
            onClick={() => setAdding((v) => !v)}
            className="flex items-center gap-1 rounded-lg border border-emerald-500/40 px-3 py-1.5 text-[11px] text-emerald-300 transition hover:bg-emerald-500/10"
          >
            <Plus className="h-3 w-3" /> Onboard
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className={`grid grid-cols-2 gap-3 ${customer ? "md:grid-cols-4" : "md:grid-cols-6"}`}>
        {kpi(customer ? "Businesses" : "Clients", ov?.total ?? 0)}
        {!customer && kpi("Active", ov?.active ?? 0, "text-emerald-400")}
        {!customer && kpi("Expired", ov?.expired ?? 0, "text-rose-400")}
        {kpi("Audits", ov?.totals.seo_audits ?? 0, "text-sky-400")}
        {kpi("Issues found", ov?.totals.issues_found ?? 0, "text-violet-400")}
        {kpi(
          "Pipeline",
          disc ? `€${disc.pipeline_value_eur.toLocaleString()}` : "€0",
          "text-hud-amber",
        )}
      </div>

      {/* A subscriber at their plan's business limit is told before they try. */}
      {customer && limit && limit.allowed === false && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/5 px-4 py-3 text-[12px] text-amber-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            {limit.reason ?? "Your plan's business limit is reached."}{" "}
            <a href="/pricing" className="underline underline-offset-2">See plans</a>
          </div>
        </div>
      )}

      {/* expiring trials (businesses the founder onboards by hand) */}
      {!customer && ov?.expiring_soon?.length ? (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/5 px-4 py-3 text-[12px] text-amber-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <b>Trials ending soon:</b>{" "}
            {ov.expiring_soon
              .map((e) => `${e.business_name} (${e.days_left}d)`)
              .join(" · ")}
            . Convert or extend before they lapse.
          </div>
        </div>
      ) : null}

      {/* onboarding */}
      {adding && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          className="overflow-hidden rounded-xl border border-white/10 bg-black/30 p-4"
        >
          <div className="mb-3 text-[10px] uppercase tracking-widest text-slate-500">
            Onboard a business
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {([
              ["business_name", "Business name"],
              ["industry", "Industry"],
              ["website", "Website"],
              ["city", "City"],
              ["instagram", "Instagram handle"],
              ["logo_url", "Logo URL"],
              ["username", "Login username"],
              ["password", "Login password"],
            ] as const)
              // A subscriber signs in as themselves; portal logins and logos
              // are for businesses the founder manages for someone else.
              .filter(([k]) => !customer || !["logo_url", "username", "password"].includes(k))
              .map(([k, label]) => (
              <label key={k} className="block">
                <span className="mb-1 block text-[9px] uppercase tracking-widest text-slate-500">
                  {label}
                </span>
                <input
                  type={k === "password" ? "password" : "text"}
                  value={(form as never)[k] as string}
                  onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                  className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-[12px] text-slate-200 outline-none focus:border-hud-amber/60"
                />
              </label>
            ))}
            <label className="block">
              <span className="mb-1 block text-[9px] uppercase tracking-widest text-slate-500">
                Country — sets the legal rules checked
              </span>
              <select
                value={form.country}
                onChange={(e) => setForm({ ...form, country: e.target.value })}
                className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-[12px] text-slate-200 outline-none focus:border-hud-amber/60"
              >
                {["Germany","Austria","Switzerland","France","Italy","Spain",
                  "Netherlands","United Kingdom","United States","Pakistan"].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          </div>
          {err && <div className="mt-2 text-[11px] text-rose-400">{err}</div>}
          <button
            onClick={create}
            disabled={busy === "new"}
            className="mt-3 rounded-lg border border-emerald-500/40 px-4 py-2 text-[11px] text-emerald-300 transition hover:bg-emerald-500/10 disabled:opacity-50"
          >
            {busy === "new" ? "Adding and auditing…" : customer ? "Add business" : "Create client"}
          </button>
        </motion.div>
      )}

      {/* clients */}
      <div className="rounded-xl border border-white/10 bg-black/30 p-4">
        <div className="mb-3 text-[10px] uppercase tracking-widest text-slate-500">
          {customer ? "Your businesses" : "Clients"}
        </div>
        {rowErr && (
          <div role="alert" className="mb-3 rounded-lg border border-rose-500/40 bg-rose-500/5 px-3 py-2 text-[11px] text-rose-400">
            {rowErr}{" "}
            {/ plan /.test(rowErr) && (
              <a href="/pricing" className="underline underline-offset-2">See plans</a>
            )}
          </div>
        )}
        {!ov?.clients.length ? (
          <div className="py-8 text-center text-[12px] text-slate-500">
            {customer
              ? "No businesses yet. Use Onboard to add your first."
              : "No clients yet. Use Onboard to add the first."}
          </div>
        ) : (
          <div className="space-y-2">
            {ov.clients.map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/5 bg-black/20 px-3 py-3 transition hover:border-hud-amber/30"
              >
                <div className="min-w-[200px] flex-1">
                  <div className="text-[13px] text-white">{c.business_name}</div>
                  <div className="mt-0.5 text-[10px] text-slate-500">
                    {c.industry}
                    {c.website ? ` · ${c.website.replace(/^https?:\/\//, "")}` : " · no website"}
                    {c.instagram ? ` · @${c.instagram}` : ""}
                  </div>
                </div>
                {!customer && (
                <div className="text-center">
                  <div
                    className={`text-lg leading-none ${
                      c.trial_days_left <= 0
                        ? "text-rose-400"
                        : c.trial_days_left <= 14
                        ? "text-amber-400"
                        : "text-emerald-400"
                    }`}
                  >
                    {c.trial_days_left}
                  </div>
                  <div className="text-[9px] uppercase tracking-wider text-slate-600">
                    days left
                  </div>
                </div>
                )}
                <div className="text-[10px] text-slate-500">
                  {c.metrics.seo_audits} audits
                  <br />
                  {c.metrics.issues_found} issues
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    disabled={busy === c.id}
                    onClick={() => runAudit(c.id)}
                    className="flex items-center gap-1 rounded-md border border-white/10 px-2.5 py-1 text-[10px] text-slate-300 transition hover:border-sky-400/50 hover:text-sky-300 disabled:opacity-40"
                  >
                    {busy === c.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Search className="h-3 w-3" />
                    )}
                    Audit
                  </button>
                  <button
                    disabled={busy === c.id}
                    onClick={() => downloadPdf(c)}
                    className="flex items-center gap-1 rounded-md border border-white/10 px-2.5 py-1 text-[10px] text-slate-300 transition hover:border-hud-amber/50 hover:text-hud-amber disabled:opacity-40"
                  >
                    <FileText className="h-3 w-3" /> PDF
                  </button>
                  {customer && c.website && (
                    <button
                      onClick={() => setFixing(c)}
                      title="Connect this WordPress site and let Titan fix what the audit found"
                      className="flex items-center gap-1 rounded-md border border-white/10 px-2.5 py-1 text-[10px] text-slate-300 transition hover:border-hud-cyan/50 hover:text-hud-cyan"
                    >
                      <Wrench className="h-3 w-3" /> Fix site
                    </button>
                  )}
                  <button
                    onClick={() => setNewsFor(newsFor === c.id ? "" : c.id)}
                    aria-expanded={newsFor === c.id}
                    title="What the news says about this business, its trade and its city"
                    className="flex items-center gap-1 rounded-md border border-white/10 px-2.5 py-1 text-[10px] text-slate-300 transition hover:border-sky-400/50 hover:text-sky-300"
                  >
                    <Newspaper className="h-3 w-3" /> News
                    {mentions[c.id] > 0 && (
                      <span
                        className="rounded-full bg-rose-500/20 px-1.5 text-[9px] font-semibold text-rose-300"
                        title={`${mentions[c.id]} headline${mentions[c.id] === 1 ? "" : "s"} naming this business`}
                      >
                        {mentions[c.id]}
                      </span>
                    )}
                  </button>
                  {customer && (
                    <button
                      onClick={() => {
                        setLogoFor(logoFor === c.id ? "" : c.id);
                        setLogoUrl(c.logo_url ?? "");
                      }}
                      aria-expanded={logoFor === c.id}
                      title="This client's logo on their portal and PDF report (Agency plan)"
                      className="flex items-center gap-1 rounded-md border border-white/10 px-2.5 py-1 text-[10px] text-slate-300 transition hover:border-violet-400/50 hover:text-violet-300"
                    >
                      <ImageIcon className="h-3 w-3" /> Logo
                    </button>
                  )}
                  {!customer && (
                    <button
                      disabled={busy === c.id}
                      onClick={() => extend(c.id)}
                      className="rounded-md border border-white/10 px-2.5 py-1 text-[10px] text-slate-300 transition hover:border-emerald-400/50 hover:text-emerald-300 disabled:opacity-40"
                    >
                      +30d
                    </button>
                  )}
                  <button
                    disabled={busy === c.id}
                    onClick={() => remove(c)}
                    className="rounded-md border border-rose-500/30 px-2.5 py-1 text-[10px] text-rose-400 transition hover:bg-rose-500/10 disabled:opacity-40"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
                {logoFor === c.id && (
                  <form
                    className="flex w-full flex-wrap items-end gap-2 border-t border-white/5 pt-3"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void saveLogo(c);
                    }}
                  >
                    <label className="min-w-0 flex-1 basis-56 text-[10px] uppercase tracking-wider text-slate-500">
                      Logo image address
                      <input
                        value={logoUrl}
                        onChange={(e) => setLogoUrl(e.target.value)}
                        inputMode="url"
                        placeholder="https://example.com/logo.png"
                        className="mt-1 w-full rounded-md border border-white/10 bg-black/40 px-2.5 py-1.5 text-[12px] normal-case tracking-normal text-white focus:border-violet-400/50 focus:outline-none"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={busy === c.id}
                      className="rounded-md border border-violet-400/40 px-3 py-1.5 text-[11px] text-violet-300 transition hover:bg-violet-500/10 disabled:opacity-40"
                    >
                      {logoUrl.trim() ? "Save logo" : "Remove logo"}
                    </button>
                    <p className="w-full text-[10px] text-slate-600">
                      Shown on this client&apos;s portal and at the top of their PDF report.
                    </p>
                  </form>
                )}
                {newsFor === c.id && <NewsPanel clientId={c.id} business={c.business_name} />}
              </div>
            ))}
          </div>
        )}
      </div>

      {fixing && (
        <SiteFix
          clientId={fixing.id}
          businessName={fixing.business_name}
          website={fixing.website}
          onClose={() => setFixing(null)}
        />
      )}

      {/* discovery */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-black/30 p-4">
          <div className="mb-3 flex items-center gap-2 text-[10px] uppercase tracking-widest text-slate-500">
            <TrendingUp className="h-3.5 w-3.5 text-emerald-400" /> Sellable work found
          </div>
          {!disc?.opportunities.length ? (
            <div className="py-6 text-center text-[11px] text-slate-500">
              Run audits to surface recurring work worth selling.
            </div>
          ) : (
            <div className="space-y-2">
              {disc.opportunities.slice(0, 6).map((o) => (
                <div key={o.id} className="rounded-lg border border-white/5 bg-black/20 px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] text-white">
                      {o.offer}
                      {o.urgent && (
                        <span className="ml-2 rounded-full bg-rose-500/15 px-2 py-0.5 text-[9px] uppercase tracking-wider text-rose-400">
                          urgent
                        </span>
                      )}
                    </span>
                    <span className="flex items-center gap-0.5 text-[13px] text-emerald-400">
                      <Euro className="h-3 w-3" />
                      {o.total_eur.toLocaleString()}
                    </span>
                  </div>
                  <div className="mt-1 text-[10px] text-slate-500">
                    {o.evidence} · {o.effort}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-white/10 bg-black/30 p-4">
          <div className="mb-3 flex items-center gap-2 text-[10px] uppercase tracking-widest text-slate-500">
            <ShieldAlert className="h-3.5 w-3.5 text-amber-400" /> Portfolio risks
          </div>
          {!disc?.risks.length ? (
            <div className="py-6 text-center text-[11px] text-slate-500">
              Nothing at risk.
            </div>
          ) : (
            <div className="space-y-2">
              {disc.risks.map((r) => (
                <div
                  key={r.id}
                  className={`rounded-lg border px-3 py-2.5 ${SEV[r.severity] || SEV.low}`}
                >
                  <div className="text-[12px]">{r.title}</div>
                  <div className="mt-1 text-[10px] text-slate-400">{r.detail}</div>
                  <div className="mt-1 text-[10px] italic text-slate-500">{r.action}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
