"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, Copy, Download, Filter, Loader2, Plus, Search, Telescope, Trash2, Upload, Users } from "lucide-react";
import { api, takeRefusal } from "@/lib/api";
import { IMPORT_MAX_BYTES, decodeSheet, downloadCsv, leadsCsv } from "@/lib/csv";
import { isCustomer } from "@/lib/session";
import type { LeadImportResult, LeadsState } from "@/lib/types";

type DiscoverResult = {
  created: { id: string; name: string; website?: string }[];
  researched: number;
  reason: string;
  rejected?: { directory: number; duplicate: number; already_known: number };
};

const STAGE_BAR: Record<string, string> = {
  new: "bg-hud-cyan",
  contacted: "bg-hud-amber",
  replied: "bg-hud-violet",
  won: "bg-hud-emerald",
};

const STAGE_LABEL: Record<string, string> = {
  new: "Leads added",
  contacted: "Contacted",
  replied: "Replied",
  won: "Won",
};

const STATUS_COLOR: Record<string, string> = {
  new: "text-hud-cyan border-hud-cyan/30",
  contacted: "text-hud-amber border-hud-amber/30",
  replied: "text-hud-violet border-hud-violet/30",
  won: "text-hud-emerald border-hud-emerald/30",
  lost: "text-slate-500 border-edge",
};

// Where a lead came from. The founder's list names the founder's own channels
// (Fiverr, schools for Career Mind); a subscriber's covers how any business
// meets people.
const FOUNDER_SOURCES: [string, string][] = [
  ["manual", "Manual"], ["fiverr", "Fiverr"], ["linkedin", "LinkedIn"],
  ["school", "School/Uni"], ["jobradar", "Job Radar"], ["instagram", "Instagram"],
];
const CUSTOMER_SOURCES: [string, string][] = [
  ["manual", "Manual"], ["website", "Website"], ["phone", "Phone / walk-in"],
  ["google", "Google"], ["instagram", "Instagram"], ["facebook", "Facebook"],
  ["linkedin", "LinkedIn"],
];

const NEXT_STATUS: Record<string, string> = {
  new: "contacted",
  contacted: "replied",
  replied: "won",
};

// CRM-lite: the leads pipeline — new → contacted → replied → won/lost.
export function CrmLite() {
  const [customer] = useState(() => isCustomer());
  const [state, setState] = useState<LeadsState | null>(null);
  const [name, setName] = useState("");
  const [source, setSource] = useState("manual");
  const [contact, setContact] = useState("");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState<DiscoverResult | null>(null);
  // A save or search the server did not accept; shown where it was asked for.
  const [findErr, setFindErr] = useState("");
  const [addErr, setAddErr] = useState("");
  // Research: which lead's result is open, which one is running, and why one failed.
  const [openLead, setOpenLead] = useState("");
  const [researching, setResearching] = useState("");
  const [leadErr, setLeadErr] = useState("");
  // Import: the chosen file's text and what the server says it would add.
  // Nothing is saved until the count has been read and confirmed.
  const fileRef = useRef<HTMLInputElement>(null);
  const [imp, setImp] = useState<{ file: string; text: string; res: LeadImportResult } | null>(null);
  const [importing, setImporting] = useState(false);
  const [importErr, setImportErr] = useState("");
  const [importDone, setImportDone] = useState("");

  const refresh = useCallback(async () => {
    setState(await api.leads());
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const discover = async () => {
    if (finding || query.trim().length < 3) return;
    setFinding(true);
    setFound(null);
    setFindErr("");
    try {
      const res = await api.discoverLeads(query.trim());
      setFound(res);
      if (!res) {
        setFindErr(takeRefusal() || "The search did not finish. It is limited per hour and can time out — try again in a few minutes.");
      }
      await refresh();
    } finally {
      setFinding(false);
    }
  };

  const add = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      setAddErr("");
      const saved = await api.createLead(name, source, contact, "");
      if (!saved) {
        // What was typed stays in the boxes.
        setAddErr("That lead was not saved. Check your connection and try again.");
        return;
      }
      setName("");
      setContact("");
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const research = async (id: string) => {
    if (researching) return;
    setResearching(id);
    setLeadErr("");
    try {
      const res = await api.researchLead(id);
      if (!res) {
        setLeadErr(takeRefusal() || "The research did not finish. Try again in a few minutes.");
        return;
      }
      await refresh();
      setOpenLead(id);
    } finally {
      setResearching("");
    }
  };

  const chooseFile = async (file: File | undefined) => {
    if (!file || importing) return;
    setImp(null);
    setImportErr("");
    setImportDone("");
    // A UTF-16 file is twice the size of its text, so the server makes the
    // exact check; this one keeps a huge file from being read at all.
    if (file.size > IMPORT_MAX_BYTES * 2) {
      setImportErr(
        `That file is too big. The most Titan reads in one go is ${IMPORT_MAX_BYTES / 1000} KB, about 500 leads. Split it into smaller files.`,
      );
      return;
    }
    setImporting(true);
    try {
      const text = decodeSheet(await file.arrayBuffer());
      const res = await api.importLeads(text, false);
      if (!res.ok) setImportErr(res.reason);
      else setImp({ file: file.name, text, res: res.data });
    } catch {
      setImportErr("That file could not be opened.");
    } finally {
      setImporting(false);
    }
  };

  const confirmImport = async () => {
    if (!imp || importing) return;
    setImporting(true);
    setImportErr("");
    try {
      const res = await api.importLeads(imp.text, true);
      if (!res.ok) {
        // The preview stays, so the same file can be confirmed again later.
        setImportErr(res.reason);
        return;
      }
      setImportDone(
        `Added ${res.data.created} lead${res.data.created === 1 ? "" : "s"} from ${imp.file}.`,
      );
      setImp(null);
      await refresh();
    } finally {
      setImporting(false);
    }
  };

  const advance = async (id: string, current: string) => {
    const next = NEXT_STATUS[current];
    if (!next) return;
    await api.setLeadStatus(id, next);
    await refresh();
  };

  const markLost = async (id: string) => {
    await api.setLeadStatus(id, "lost");
    await refresh();
  };

  const remove = async (id: string) => {
    await api.deleteLead(id);
    await refresh();
  };

  const counts = state?.counts ?? {};

  return (
    <div className="space-y-4">
      {/* Find real businesses, file them, audit their sites, draft the approach.
          Directories and duplicates are dropped server-side — see
          engines/prospecting.py for why that filtering is the whole value. */}
      <section className="panel">
        <header className="panel-header">
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4 text-hud-emerald" strokeWidth={1.6} />
            <h2 className="text-sm font-medium text-slate-200">Find leads</h2>
          </div>
          <span className="hud-label">audits their site · drafts nothing sent</span>
        </header>
        <div className="space-y-2 p-3">
          <div className="flex flex-wrap gap-2">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void discover()}
              aria-label="What kind of business to find, and where"
              placeholder="leather goods manufacturer Sialkot Pakistan"
              className="min-w-0 flex-1 rounded-lg border border-edge bg-black/40 px-3 py-2 text-xs text-slate-200 placeholder:text-slate-600"
            />
            <button
              onClick={() => void discover()}
              disabled={finding || query.trim().length < 3}
              className="rounded-lg border border-hud-emerald/40 bg-hud-emerald/10 px-4 py-2 text-xs font-medium text-hud-emerald transition hover:bg-hud-emerald/20 disabled:opacity-40"
            >
              {finding ? "Searching…" : "Find"}
            </button>
          </div>
          <p className="text-[10px] text-slate-600">
            A town and a trade works better than an industry alone. Titan audits
            the first three sites it finds and drafts outreach from the real
            findings — it never sends anything.
          </p>
          {findErr && <p className="text-[11px] text-hud-rose">{findErr}</p>}
          {found && (
            <div
              className={`rounded-lg border px-3 py-2 text-[11px] ${
                found.created.length
                  ? "border-hud-emerald/30 bg-hud-emerald/5 text-hud-emerald"
                  : "border-hud-amber/30 bg-hud-amber/5 text-hud-amber"
              }`}
            >
              {found.created.length ? (
                <>
                  Added {found.created.length} lead
                  {found.created.length === 1 ? "" : "s"}, audited{" "}
                  {found.researched}.{" "}
                  {found.rejected && (
                    <span className="text-slate-500">
                      Dropped {found.rejected.directory} director
                      {found.rejected.directory === 1 ? "y" : "ies"},{" "}
                      {found.rejected.duplicate} duplicate
                      {found.rejected.duplicate === 1 ? "" : "s"},{" "}
                      {found.rejected.already_known} already in your CRM.
                    </span>
                  )}
                </>
              ) : (
                found.reason
              )}
            </div>
          )}
        </div>
      </section>

      <div className="grid grid-cols-5 gap-2">
        {(state?.statuses ?? ["new", "contacted", "replied", "won", "lost"]).map((s) => (
          <div key={s} className="panel px-3 py-2 text-center">
            <div className={`font-mono text-xl font-semibold ${STATUS_COLOR[s]?.split(" ")[0] ?? "text-slate-300"}`}>
              {counts[s] ?? 0}
            </div>
            <div className="text-[9px] uppercase tracking-wide text-slate-500">{s}</div>
          </div>
        ))}
      </div>

      {/* Conversion funnel. Built from how far each lead EVER got, not from the
          status counts above — a lead that reached WON has already left
          CONTACTED, so a counts-based chart would show conversion rising. */}
      <section className="panel">
        <header className="panel-header">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-hud-cyan" strokeWidth={1.6} />
            <h2 className="text-sm font-medium text-slate-200">Lead → Won Funnel</h2>
          </div>
          <span className="hud-label">
            {(state?.conversion_pct ?? 0).toFixed(1)}% end-to-end
          </span>
        </header>
        <div className="space-y-3 p-3">
          {!state?.funnel?.length || state.items.length === 0 ? (
            <div className="py-5 text-center text-[11px] text-slate-600">
              No leads yet — the funnel fills in as you add and advance them.
            </div>
          ) : (
            <>
              {state.funnel.map((row) => (
                <div key={row.stage}>
                  <div className="mb-1 flex items-baseline justify-between">
                    <span className="text-[11px] text-slate-300">
                      {STAGE_LABEL[row.stage] ?? row.stage}
                      {row.dropped > 0 && (
                        <span className="ml-2 text-[10px] text-hud-rose">
                          −{row.dropped} dropped here
                        </span>
                      )}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">
                      {row.reached} · {row.pct.toFixed(0)}%
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-black/50">
                    <div
                      className={`h-full rounded-full ${STAGE_BAR[row.stage] ?? "bg-slate-500"}`}
                      style={{ width: `${Math.max(row.pct, row.reached > 0 ? 2 : 0)}%` }}
                    />
                  </div>
                </div>
              ))}
              <div className="pt-1 text-[10px] text-slate-600">
                {state.lost > 0
                  ? `${state.lost} lead(s) marked lost — each still counts at the furthest stage it reached, so you can see where they leak.`
                  : "No leads marked lost."}
              </div>
            </>
          )}
        </div>
      </section>

      <section className="panel">
        <header className="panel-header">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-hud-violet" strokeWidth={1.6} />
            <h2 className="text-sm font-medium text-slate-200">Leads Pipeline</h2>
          </div>
          <div className="flex items-center gap-3">
            <span className="hud-label hidden sm:inline">new → contacted → replied → won</span>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.tsv,.txt,text/csv"
              className="hidden"
              aria-label="Spreadsheet file to import leads from"
              onChange={(e) => {
                const file = e.target.files?.[0];
                // Cleared so choosing the same file again still fires.
                e.target.value = "";
                void chooseFile(file);
              }}
            />
            <button
              onClick={() => fileRef.current?.click()}
              disabled={importing}
              title="Add leads from a spreadsheet file (CSV). You see what it adds before anything is saved."
              className="flex items-center gap-1 rounded-md border border-edge px-2.5 py-1 text-[10px] text-slate-300 transition hover:border-hud-violet/50 hover:text-hud-violet disabled:opacity-50"
            >
              {importing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />} Import
            </button>
            {!!state?.items.length && (
              <button
                onClick={() => {
                  // Today where the person is, not in UTC: after midnight in
                  // Lahore the UTC date is still yesterday's.
                  const d = new Date();
                  const day = [d.getFullYear(), d.getMonth() + 1, d.getDate()]
                    .map((n) => String(n).padStart(2, "0")).join("-");
                  downloadCsv(`leads-${day}.csv`, leadsCsv(state.items));
                }}
                title="Download every lead as a spreadsheet file"
                className="flex items-center gap-1 rounded-md border border-edge px-2.5 py-1 text-[10px] text-slate-300 transition hover:border-hud-violet/50 hover:text-hud-violet"
              >
                <Download className="h-3 w-3" /> CSV
              </button>
            )}
          </div>
        </header>
        <div className="space-y-3 p-3">
          {importErr && <p role="alert" className="text-[11px] text-hud-rose">{importErr}</p>}
          {importDone && <p role="status" className="text-[11px] text-hud-emerald">{importDone}</p>}
          {/* What the file would add. Nothing has been saved at this point:
              the count is read first, then the button adds exactly that. */}
          {imp && (
            <div role="status" className="space-y-2 rounded-lg border border-hud-violet/30 bg-hud-violet/5 px-3 py-2 text-[11px] text-slate-300">
              <p className="break-words font-medium text-slate-100">
                {imp.file}: {imp.res.total_rows} row{imp.res.total_rows === 1 ? "" : "s"},{" "}
                {imp.res.new} new
              </p>
              <ul className="flex flex-wrap gap-x-4 gap-y-0.5 text-[10px] text-slate-400">
                {imp.res.already_present > 0 && <li>{imp.res.already_present} already in your list (skipped)</li>}
                {imp.res.repeated_in_file > 0 && <li>{imp.res.repeated_in_file} repeated in the file (skipped)</li>}
                {imp.res.no_name > 0 && <li>{imp.res.no_name} without a name (skipped)</li>}
                <li>Columns read: {imp.res.columns_read.join(", ")}</li>
                {imp.res.columns_ignored.length > 0 && (
                  <li className="break-words">Not used: {imp.res.columns_ignored.join(", ")}</li>
                )}
              </ul>
              {imp.res.sample.length > 0 && (
                <ul className="space-y-0.5 border-t border-edge/50 pt-1.5 text-[10px] text-slate-400">
                  {imp.res.sample.map((r, i) => (
                    <li key={i} className="truncate">
                      <span className="text-slate-200">{r.name}</span>
                      {r.contact ? ` · ${r.contact}` : ""} · {r.status}
                    </li>
                  ))}
                  {imp.res.new > imp.res.sample.length && (
                    <li>and {imp.res.new - imp.res.sample.length} more</li>
                  )}
                </ul>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {imp.res.new > 0 ? (
                  <button
                    onClick={() => void confirmImport()}
                    disabled={importing}
                    className="rounded-lg border border-hud-violet/40 bg-hud-violet/10 px-3 py-1.5 text-xs text-hud-violet hover:bg-hud-violet/20 disabled:opacity-50"
                  >
                    {importing ? "Adding…" : `Add ${imp.res.new} lead${imp.res.new === 1 ? "" : "s"}`}
                  </button>
                ) : (
                  <span className="text-slate-400">Nothing new in this file, so there is nothing to add.</span>
                )}
                <button onClick={() => setImp(null)} className="px-2 py-1.5 text-[11px] text-slate-500 hover:text-slate-300">
                  {imp.res.new > 0 ? "Cancel" : "Close"}
                </button>
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              aria-label="Lead name"
              placeholder="Lead name (person / school / business)"
              className="min-w-44 flex-1 rounded-lg border border-edge bg-panel-2/60 px-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-600 focus:border-hud-violet/40 focus:outline-none"
            />
            <select
              aria-label="Where the lead came from"
              value={source}
              onChange={(e) => setSource(e.target.value)}
              className="rounded-lg border border-edge bg-panel-2/60 px-2 py-1.5 text-xs text-slate-300 focus:outline-none"
            >
              {(customer ? CUSTOMER_SOURCES : FOUNDER_SOURCES).map(([v, label]) => (
                <option key={v} value={v}>{label}</option>
              ))}
            </select>
            <input
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void add()}
              aria-label="Lead's email or profile link"
              placeholder="Email / profile link"
              className="min-w-40 flex-1 rounded-lg border border-edge bg-panel-2/60 px-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-600 focus:border-hud-violet/40 focus:outline-none"
            />
            <button
              onClick={() => void add()}
              disabled={busy || !name.trim()}
              className="flex items-center gap-1.5 rounded-lg border border-hud-violet/40 bg-hud-violet/10 px-3 py-1.5 text-xs text-hud-violet hover:bg-hud-violet/20 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" /> Add lead
            </button>
          </div>
          {addErr && <p className="text-[11px] text-hud-rose">{addErr}</p>}

          {(state?.items ?? []).length === 0 ? (
            <div className="py-5 text-center text-[11px] text-slate-600">
              No leads yet — add the schools, businesses, and people you contact, and track them to WON.
            </div>
          ) : (
            <div className="scroll-thin max-h-[420px] space-y-1.5 overflow-y-auto pr-1">
              {leadErr && <p className="text-[11px] text-hud-amber">{leadErr}</p>}
              {state!.items.map((l) => (
                <div key={l.id} className="rounded-lg border border-edge/60 bg-panel-2/40">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2">
                  <span className={`rounded border px-1.5 py-0.5 text-[9px] uppercase ${STATUS_COLOR[l.status] ?? "text-slate-400 border-edge"}`}>
                    {l.status}
                  </span>
                  <div className="min-w-0 flex-1 basis-40">
                    <div className="truncate text-xs text-slate-200">{l.name}</div>
                    <div className="truncate text-[10px] text-slate-500">
                      {l.source}{l.contact ? ` · ${l.contact}` : ""}
                    </div>
                  </div>
                  {NEXT_STATUS[l.status] && (
                    <button
                      onClick={() => void advance(l.id, l.status)}
                      className="flex items-center gap-0.5 rounded border border-edge px-2 py-1 text-[10px] text-slate-300 hover:border-hud-emerald/40 hover:text-hud-emerald"
                    >
                      {NEXT_STATUS[l.status]} <ChevronRight className="h-3 w-3" />
                    </button>
                  )}
                  {l.status !== "lost" && l.status !== "won" && (
                    <button onClick={() => void markLost(l.id)} className="text-[10px] text-slate-600 hover:text-slate-400">
                      lost
                    </button>
                  )}
                  <button
                    onClick={() => (l.draft || l.research) && openLead !== l.id ? setOpenLead(l.id) : openLead === l.id ? setOpenLead("") : void research(l.id)}
                    disabled={researching === l.id}
                    title="Audit this lead's website and draft a first message. Uses one audit."
                    className="flex items-center gap-1 rounded border border-edge px-2 py-1 text-[10px] text-slate-300 hover:border-hud-cyan/40 hover:text-hud-cyan disabled:opacity-50"
                  >
                    {researching === l.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Telescope className="h-3 w-3" />}
                    {l.draft || l.research ? (openLead === l.id ? "Hide" : "Research") : "Research"}
                  </button>
                  <button onClick={() => void remove(l.id)} className="text-slate-600 hover:text-hud-rose" aria-label="Delete lead">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                {openLead === l.id && (l.research || l.draft) && (
                  <div className="space-y-2 border-t border-edge/50 px-3 py-2 text-[11px]">
                    <p className="text-slate-400">
                      {l.research?.ok
                        ? `Their site scored ${l.research.score ?? "?"}/100${l.research.grade ? ` (${l.research.grade})` : ""} with ${l.research.total_findings ?? 0} finding(s).`
                        : l.research?.reason || l.draft?.reason || "There was no website to read, so nothing was drafted."}
                    </p>
                    {l.draft?.message && (
                      <>
                        <p className="scroll-thin max-h-48 overflow-y-auto whitespace-pre-line rounded border border-edge/50 bg-black/30 p-2 leading-relaxed text-slate-300">
                          {l.draft.message}
                        </p>
                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            onClick={() => void navigator.clipboard.writeText(l.draft?.message ?? "")}
                            className="flex items-center gap-1 text-[10px] text-slate-400 hover:text-hud-cyan"
                          >
                            <Copy className="h-3 w-3" /> Copy the message
                          </button>
                          <button
                            onClick={() => void research(l.id)}
                            disabled={!!researching}
                            className="text-[10px] text-slate-500 hover:text-slate-300 disabled:opacity-50"
                          >
                            Research again
                          </button>
                          <span className="text-[10px] text-slate-600">A draft. Titan sends nothing.</span>
                        </div>
                      </>
                    )}
                  </div>
                )}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
