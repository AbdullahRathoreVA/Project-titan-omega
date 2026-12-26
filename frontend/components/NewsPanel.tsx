"use client";

// What the news watch found for one business: mentions of its name, news in
// its trade, and trade news in its city. Each headline carries the reason it
// matters. Nothing here is posted - a subscriber can turn a headline into a
// draft on their Next Post card, and that still waits for their approval.

import { useCallback, useEffect, useState } from "react";
import { ExternalLink, Loader2, Newspaper, PenLine, RefreshCw } from "lucide-react";
import { adminFetch, api, errorText, takeRefusal } from "@/lib/api";
import { isCustomer, isDemo } from "@/lib/session";

type Item = {
  kind: string; title: string; url: string; source: string;
  published: string; angle: string;
  /** About people being hurt: shown, never offered as a post. */
  sensitive?: boolean;
};

type Snapshot = {
  ok?: boolean; error?: string; business?: string;
  checked_at?: number; items?: Item[]; brand_mentions?: number;
  /** The Google News editions asked, e.g. "France, in French". */
  searched?: string[];
};

const KIND: Record<string, { label: string; cls: string }> = {
  // "Names", not "about": the search matches the name, and a namesake
  // elsewhere matches too.
  brand: { label: "Names the business", cls: "border-rose-400/40 text-rose-300" },
  local: { label: "In your city", cls: "border-amber-400/40 text-amber-300" },
  industry: { label: "Your trade", cls: "border-sky-400/40 text-sky-300" },
};

/** A feed's date ("Tue, 22 Dec 2026 16:06:00 GMT") as a short local one. */
function day(published: string): string {
  const d = new Date(published);
  return Number.isNaN(d.getTime())
    ? published
    : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function ago(ts?: number): string {
  if (!ts) return "";
  const mins = Math.max(0, Math.round((Date.now() / 1000 - ts) / 60));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  return hours < 24 ? `${hours} h ago` : `${Math.round(hours / 24)} d ago`;
}

export default function NewsPanel({ clientId, business }: { clientId: string; business: string }) {
  const [customer] = useState(() => isCustomer());
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // Which headline is being drafted, and the one a draft was made from.
  const [drafting, setDrafting] = useState("");
  const [drafted, setDrafted] = useState("");

  const check = useCallback(async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await adminFetch(`/admin/clients/${clientId}/news`, { method: "POST" });
      const body = await r.json().catch(() => null);
      if (!r.ok) {
        setErr(errorText(body, "The news search did not finish. Try again in a minute."));
        return;
      }
      setSnap(body as Snapshot);
    } catch {
      setErr("The news search did not finish. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }, [clientId]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const r = await adminFetch(`/admin/clients/${clientId}/news`);
        const body = r.ok ? ((await r.json()) as Snapshot) : null;
        if (!alive) return;
        if (body?.ok) setSnap(body);
        // Never searched for this business: search once, so the panel is not
        // an empty box. The demo is read-only, so it just says so.
        else if (!isDemo()) void check();
        else setSnap({ ok: false });
      } catch {
        if (alive) setErr("The news could not be loaded just now.");
      }
    })();
    return () => {
      alive = false;
    };
  }, [clientId, check]);

  const draft = async (item: Item) => {
    setDrafting(item.title);
    setErr("");
    setDrafted("");
    try {
      const post = await api.draftPostFromHeadline(item.title);
      if (!post) {
        setErr(takeRefusal() || "The draft was not written. Try again in a minute.");
      } else if (post.unavailable) {
        setErr(post.caption);
      } else {
        setDrafted(item.title);
      }
    } finally {
      setDrafting("");
    }
  };

  const items = snap?.items ?? [];

  return (
    <div className="w-full border-t border-white/5 pt-3" aria-live="polite">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Newspaper className="h-3.5 w-3.5 text-sky-300" />
        <span className="min-w-0 flex-1 basis-40 text-[11px] text-slate-300">
          News for {business}
          {snap?.checked_at ? (
            <span className="text-slate-500"> · searched {ago(snap.checked_at)}</span>
          ) : null}
        </span>
        <button
          onClick={() => void check()}
          disabled={busy || isDemo()}
          className="flex items-center gap-1 rounded-md border border-white/10 px-2.5 py-1 text-[10px] text-slate-300 transition hover:border-sky-400/50 hover:text-sky-300 disabled:opacity-40"
        >
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
          Search now
        </button>
      </div>

      {err && <p role="alert" className="mb-2 text-[11px] text-amber-300">{err}</p>}
      {drafted && (
        <p className="mb-2 text-[11px] text-emerald-300">
          Drafted. It is on your Dashboard, in the Next Post card, waiting for you to approve it.
        </p>
      )}

      {busy && !items.length && (
        <p className="text-[11px] text-slate-500">Searching Google News for this business…</p>
      )}
      {!busy && snap && !items.length && !err && (
        <p className="text-[11px] text-slate-500">
          {snap.ok === false && isDemo()
            ? "Not searched yet. In your own workspace Titan searches every three hours."
            : "Nothing in the news about this business, its trade or its city right now. Titan looks again every three hours."}
        </p>
      )}

      <ul className="space-y-2">
        {items.map((it) => {
          const kind = KIND[it.kind] ?? KIND.industry;
          const link = /^https?:\/\//i.test(it.url) ? it.url : "";
          return (
            <li key={`${it.kind}-${it.title}`} className="rounded-md border border-white/5 bg-black/20 p-2.5">
              <div className="flex flex-wrap items-start gap-2">
                <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[9px] uppercase tracking-wider ${kind.cls}`}>
                  {kind.label}
                </span>
                <div className="min-w-0 flex-1 basis-48">
                  {link ? (
                    <a
                      href={link}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="break-words text-[12px] text-slate-200 underline-offset-2 hover:underline"
                    >
                      {it.title} <ExternalLink className="inline h-3 w-3 text-slate-500" aria-hidden />
                    </a>
                  ) : (
                    <span className="break-words text-[12px] text-slate-200">{it.title}</span>
                  )}
                  {(it.source || it.published) && (
                    <div className="mt-0.5 text-[10px] text-slate-500">
                      {[it.source, it.published && day(it.published)].filter(Boolean).join(" · ")}
                    </div>
                  )}
                  <p className="mt-1 text-[11px] text-slate-400">{it.angle}</p>
                </div>
                {/* Not for a name match: that headline may be about another
                    business with the same name, and a post built on it would
                    state something untrue. Trade and city news are safe to
                    comment on. */}
                {customer && !isDemo() && it.kind !== "brand" && it.sensitive && (
                  <span
                    title="This headline is about people being hurt, so Titan will not write a post that promotes your business on it."
                    className="shrink-0 rounded-md border border-white/5 px-2.5 py-1 text-[10px] text-slate-500"
                  >
                    No post on this
                  </span>
                )}
                {customer && !isDemo() && it.kind !== "brand" && !it.sensitive && (
                  <button
                    onClick={() => void draft(it)}
                    disabled={!!drafting}
                    title="Titan drafts your business's own take on this news. It waits for your approval."
                    className="flex shrink-0 items-center gap-1 rounded-md border border-white/10 px-2.5 py-1 text-[10px] text-slate-300 transition hover:border-emerald-400/50 hover:text-emerald-300 disabled:opacity-40"
                  >
                    {drafting === it.title ? <Loader2 className="h-3 w-3 animate-spin" /> : <PenLine className="h-3 w-3" />}
                    Draft a post
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <p className="mt-2 text-[10px] text-slate-600">
        From Google News{snap?.searched?.length ? ` for ${snap.searched.join(" and ")}` : ""}. Titan posts nothing by itself: a headline only becomes a post after you approve the draft.
      </p>
    </div>
  );
}
