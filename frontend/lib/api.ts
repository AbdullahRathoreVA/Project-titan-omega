// Thin API client for the backend.

import type {
  AgentView,
  ChannelTile,
  CommandResponse,
  Connector,
  Debate,
  DecisionEntry,
  Deliverable,
  DivisionView,
  EmpireStatus,
  ExecutionItem,
  ExpenseItem,
  FeedEvent,
  FinanceState,
  Lead,
  LeadDraft,
  LeadImportResult,
  LeadResearch,
  LeadsState,
  GrowthIntel,
  IntelligenceStatus,
  JobItem,
  JobsState,
  NextPost,
  Opportunity,
  Performance,
  PrResult,
  Progress,
  RepurposePack,
  RevenueEntry,
  ScheduledPost,
  SeoReport,
  TelegramLogEntry,
  TelegramStatus,
} from "./types";

const EMPTY_INTEL: GrowthIntel = {
  opportunities: [],
  competitors: [],
  keywords: [],
  headlines: [],
  summary: "",
  live: false,
  last_run: null,
};
import { MOCK } from "./mock";
import {
  getCustomerToken,
  isCustomer,
  setCustomerProfile,
  setCustomerToken,
} from "./session";

const TOKEN_KEY = "titan_token";

/** Subscribers read their own workspace through /api/me; the founder and the
 *  demo read /api. The backend only answers allowlisted routes under /api/me. */
export function apiBase(): string {
  return isCustomer() ? "/api/me" : "/api";
}

/**
 * The founder cockpit falls back to sample figures when the backend is
 * unreachable. A subscriber must never be shown those as if they were theirs.
 */
function fb<T>(founder: T, customer: T): T {
  return isCustomer() ? customer : founder;
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}
export function setToken(token: string | null) {
  if (typeof window === "undefined") return;
  if (token) window.localStorage.setItem(TOKEN_KEY, token);
  else window.localStorage.removeItem(TOKEN_KEY);
}

export function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const token = getCustomerToken() ?? getToken();
  return token ? { ...extra, Authorization: `Bearer ${token}` } : extra;
}

/** The Clients and SEO tabs call the founder's /api/admin/* routes. In a
 *  subscriber's cockpit the same paths go to /api/me/mine/*, which serve only
 *  their own businesses in the same shapes (backend api/mine.py). */
export function adminFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const url = isCustomer() ? `/api/me/mine${path.replace(/^\/admin/, "")}` : `/api${path}`;
  return fetch(url, {
    ...init,
    headers: authHeaders({
      "Content-Type": "application/json",
      ...((init.headers as Record<string, string> | undefined) ?? {}),
    }),
    cache: "no-store",
  }).then((res) => {
    noticeDemoRefusal(res);
    return res;
  });
}

/**
 * The API answers an error three ways: a sentence, a verdict object (a plan
 * or rate limit, carrying a `reason`), and FastAPI's list of validation
 * errors. Putting the raw `detail` on screen crashes React when it is not a
 * string, so every screen turns it into a sentence here.
 */
export function errorText(body: unknown, fallback: string): string {
  const d = (body as { detail?: unknown } | null)?.detail;
  if (typeof d === "string" && d) return d;
  if (Array.isArray(d)) {
    const first = d[0] as { msg?: unknown; loc?: unknown } | undefined;
    if (typeof first?.msg !== "string" || !first.msg) return fallback;
    const loc = Array.isArray(first.loc) ? first.loc : [];
    const field = String(loc[loc.length - 1] ?? "");
    return field && field !== "body" ? `${field}: ${first.msg}` : first.msg;
  }
  if (d && typeof d === "object") {
    const v = d as { reason?: unknown; upgrade_gives?: unknown };
    if (typeof v.reason === "string" && v.reason) {
      const gives = typeof v.upgrade_gives === "string" ? v.upgrade_gives : "";
      return `${v.reason} ${gives}`.trim();
    }
  }
  return fallback;
}

/**
 * The answer to "is this session good?". `unreachable` means the host didn't
 * answer (Hugging Face's proxy fails in bursts), which says nothing about the
 * session - so it must never sign anyone out.
 */
export type SessionCheck = "ok" | "invalid" | "unreachable";

const GATEWAY_ERRORS = [502, 503, 504];
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** fetch() that tries again when the host answers with a gateway error or the
 *  request fails outright. Only for requests that are safe to repeat; GETs are
 *  already retried by the Cloudflare Worker. Null if the host never answered. */
async function fetchRetrying(url: string, init: RequestInit, tries = 3): Promise<Response | null> {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, init);
      if (!GATEWAY_ERRORS.includes(res.status) || i === tries - 1) return res;
    } catch {
      if (i === tries - 1) return null;
    }
    await pause(1000 * (i + 1));
  }
  return null;
}

/** Is the stored subscriber session still good? Saves their profile for the
 *  greeting. The token is only cleared when the server rejects it. */
export async function verifyCustomer(): Promise<SessionCheck> {
  const token = getCustomerToken();
  if (!token) return "invalid";
  try {
    const res = await fetch("/api/account", {
      cache: "no-store",
      headers: { "X-Account-Token": token },
    });
    if (res.status === 401 || res.status === 403) {
      setCustomerToken(null);
      return "invalid";
    }
    if (!res.ok) return "unreachable";
    const acct = (await res.json()) as {
      email: string; plan?: string; plan_name?: string; demo?: boolean;
    };
    setCustomerProfile({ email: acct.email, plan: acct.plan, plan_name: acct.plan_name,
                         demo: Boolean(acct.demo) });
    return "ok";
  } catch {
    return "unreachable";
  }
}

/** Open the public demo: the subscriber cockpit itself, on the read-only demo
 *  account that holds Titan's own demonstration businesses. Opening it twice
 *  only issues a second demo session, so the request is safe to retry. */
export async function enterCockpitDemo(): Promise<SessionCheck> {
  const res = await fetchRetrying("/api/demo/cockpit", { method: "POST" });
  if (!res || GATEWAY_ERRORS.includes(res.status)) return "unreachable";
  if (!res.ok) return "invalid";
  try {
    const data = (await res.json()) as { token: string };
    setCustomerToken(data.token, false);
    // Marked as the demo straight away; the profile check fills in the rest
    // when the host answers, and isn't needed to open the cockpit.
    setCustomerProfile({ email: "", demo: true });
    return (await verifyCustomer()) === "invalid" ? "invalid" : "ok";
  } catch {
    return "unreachable";
  }
}

export async function verifyToken(): Promise<SessionCheck> {
  if (!getToken()) return "invalid";
  try {
    const res = await fetch("/api/status", { cache: "no-store", headers: authHeaders() });
    if (res.ok) return "ok";
    return res.status === 401 || res.status === 403 ? "invalid" : "unreachable";
  } catch {
    return "unreachable";
  }
}

/**
 * Questions about the session itself (is auth on? what is this founder
 * token?) always go to /api with the founder token, whoever is signed in.
 * Null when the host didn't answer, so start-up never mistakes an outage for
 * an answer.
 */
async function getRootOrNull<T>(path: string): Promise<T | null> {
  try {
    const token = getToken();
    const res = await fetch(`/api${path}`, {
      cache: "no-store",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function get<T>(path: string, fallback: T): Promise<T> {
  try {
    const res = await fetch(`${apiBase()}${path}`, { cache: "no-store", headers: authHeaders() });
    if (!res.ok) throw new Error(`${res.status}`);
    return (await res.json()) as T;
  } catch {
    return fallback;
  }
}

/**
 * The demo account can look at everything and change nothing; the server
 * answers every write with 403 {demo: true}. Most screens treat a failed
 * write as "nothing happened", so the cockpit is told once, here, and shows
 * the visitor why (CommandCenter listens for this event).
 */
export const DEMO_READ_ONLY_EVENT = "titan-demo-read-only";

export function noticeDemoRefusal(res: Response): void {
  if (res.status !== 403 || typeof window === "undefined") return;
  void res
    .clone()
    .json()
    .then((d: { demo?: boolean }) => {
      if (d?.demo) window.dispatchEvent(new Event(DEMO_READ_ONLY_EVENT));
    })
    .catch(() => undefined);
}

/**
 * A plan that does not include the feature (402) or an hourly limit (429).
 * `post` answers null for any failure, so a screen could only say "nothing
 * came back". The reason is announced here instead: the cockpit shows it
 * wherever the click happened, and `takeRefusal()` hands it to a screen that
 * wants to show it next to its own button.
 */
export const PLAN_REFUSAL_EVENT = "titan-plan-refusal";
let lastRefusal = "";

export function takeRefusal(): string {
  const said = lastRefusal;
  lastRefusal = "";
  return said;
}

async function noticeRefusal(res: Response): Promise<void> {
  if (res.status !== 402 && res.status !== 429) return;
  const body = await res.clone().json().catch(() => null);
  const message = errorText(
    body,
    res.status === 429 ? "That is limited per hour. Try again in a little while." : "",
  );
  if (!message) return;
  lastRefusal = message;
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(PLAN_REFUSAL_EVENT, {
        detail: { message, upgrade: res.status === 402 },
      }),
    );
  }
}

async function post<T>(path: string, body?: unknown): Promise<T | null> {
  try {
    lastRefusal = "";
    const res = await fetch(`${apiBase()}${path}`, {
      method: "POST",
      headers: authHeaders(body ? { "Content-Type": "application/json" } : {}),
      body: body ? JSON.stringify(body) : undefined,
    });
    noticeDemoRefusal(res);
    await noticeRefusal(res);
    if (!res.ok) throw new Error(`${res.status}`);
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function del<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${apiBase()}${path}`, { method: "DELETE", headers: authHeaders() });
    noticeDemoRefusal(res);
    if (!res.ok) throw new Error(`${res.status}`);
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export const api = {
  // External API command centre. `get` returns the fallback on any error, so
  // these pass a failure object rather than null and the panel can show the
  // reason.
  apisIntegrated: () =>
    get<any>("/apis/integrated", { integrated: { capabilities: [], count: 0, providers: [], note: "" }, catalogued: 0, adapters_written: 0 }),
  apisRates: (base = "USD", symbols = "PKR,EUR,GBP") =>
    get<any>(`/apis/live/rates?base=${encodeURIComponent(base)}&symbols=${encodeURIComponent(symbols)}`,
      { ok: false, error: "Could not reach the rates endpoint." }),
  apisWeather: (place: string) =>
    get<any>(`/apis/live/weather?place=${encodeURIComponent(place)}`,
      { ok: false, error: "Could not reach the weather endpoint." }),
  apisSearch: (q: string, limit = 8) =>
    get<any>(`/apis?q=${encodeURIComponent(q)}&limit=${limit}`,
      { total: 0, results: [] }),

  status: () => get<EmpireStatus | null>("/status", fb<EmpireStatus | null>(MOCK.status, null)),
  divisions: () => get<DivisionView[]>("/divisions", fb(MOCK.divisions, [])),
  agents: () => get<AgentView[]>("/agents", fb(MOCK.agents, [])),
  opportunities: () => get<Opportunity[]>("/opportunities", fb(MOCK.opportunities, [])),
  feed: (limit = 40) => get<FeedEvent[]>(`/feed?limit=${limit}`, fb(MOCK.feed, [])),
  deliverables: () => get<Deliverable[]>("/deliverables", []),
  executions: () => get<ExecutionItem[]>("/executions", []),
  decisions: () => get<DecisionEntry[]>("/decisions", []),
  connectors: () => get<Connector[]>("/connectors", []),
  posts: () => get<ScheduledPost[]>("/posts", []),
  intelligence: () =>
    get<IntelligenceStatus>("/intelligence", {
      claude_connected: false,
      model: null,
      mode: "free",
    }),

  // auth
  /** Null when the host didn't answer; the caller retries rather than guess. */
  authStatus: () =>
    getRootOrNull<{
      required: boolean;
      demo: boolean;
      guest?: boolean;
      guest_available?: boolean;
      /**
       * Which login is answering. `identity` = real accounts with roles;
       * `legacy` = the single TITAN_USERNAME/TITAN_PASSWORD gate. The sign-in form
       * asks for an email under one and a username under the other, so the label
       * comes from here. Carries no address: this endpoint answers before anyone
       * has signed in.
       */
      identity?: {
        mode: "identity" | "legacy";
        founder_email_configured: boolean;
        founder_account_exists: boolean;
        environment_gate_reachable: boolean;
      };
    }>("/auth"),
  /**
   * What kind of session the stored token represents. Authoritative - never
   * infer this from browser storage. Null when the host didn't answer.
   */
  sessionKind: () => getRootOrNull<{ founder: boolean; guest: boolean }>("/session"),
  /** Start the public read-only demo session (no login). */
  async enterDemo(): Promise<boolean> {
    try {
      const res = await fetch("/api/demo/enter", { method: "POST" });
      if (!res.ok) return false;
      const data = (await res.json()) as { token: string };
      setToken(data.token);
      return true;
    } catch {
      return false;
    }
  },
  /**
   * Sign in at whichever of the two doors this person belongs to.
   *
   * There are two account systems: the founder (core/auth.py, `/api/login`)
   * and subscribers (core/billing.py, `/api/account/login`). The login box
   * serves both, so a customer created from the Executive screen can sign in
   * here with their own credentials.
   *
   * Founder first, since that's the common case on this screen and a
   * subscriber's email can never match the environment gate anyway.
   */
  async login(
    username: string,
    password: string,
  ): Promise<"founder" | "account" | "limited" | "unreachable" | null> {
    // Checking a password changes nothing, so a gateway error is retried.
    const json = { "Content-Type": "application/json" };
    const founderDoor = () =>
      fetchRetrying("/api/login", {
        method: "POST",
        headers: json,
        body: JSON.stringify({ username, password }),
      });
    const accountDoor = () =>
      fetchRetrying("/api/account/login", {
        method: "POST",
        headers: json,
        body: JSON.stringify({ email: username, password }),
      });
    // Two doors, one box. An email address is almost always a subscriber, so
    // their door is tried first: knocking on the owner's door first cost every
    // subscriber a refused attempt there, counted against its hourly limit.
    const subscriberFirst = username.includes("@");
    let res: Response | null = null;
    let acct: Response | null = null;
    if (subscriberFirst) acct = await accountDoor();
    if (!acct?.ok) {
      res = await founderDoor();
      if (res && res.ok) {
        const data = (await res.json()) as { token: string };
        setToken(data.token);
        return "founder";
      }
    }
    if (!subscriberFirst) acct = await accountDoor();
    // Rate-limited isn't "wrong password"; saying so would send people round in
    // circles retyping a password that was right.
    if (acct?.status === 429 || res?.status === 429) return "limited";
    if (acct && acct.ok) {
      const data = (await acct.json()) as { token: string };
      // A subscriber gets their own cockpit. The token is also mirrored to the
      // key /join reads, so setting up a business there needs no second sign-in.
      setCustomerToken(data.token);
      await verifyCustomer();
      return "account";
    }
    // "Wrong password" only when both doors actually answered and said no. A
    // door that never answered may have held the right account.
    const answered = (r: Response | null) => r !== null && !GATEWAY_ERRORS.includes(r.status)
      && r.status < 500;
    return answered(res) && answered(acct) ? null : "unreachable";
  },
  logout: () => {
    setToken(null);
    setCustomerToken(null);
  },

  // actions (all auth-aware via post())
  schedulePost: (content: string, channels: string[], image_url?: string | null) =>
    post<ScheduledPost>("/posts", { content, channels, image_url: image_url ?? null }),
  publishPost: (id: string) => post<ScheduledPost>(`/posts/${id}/publish`),
  executeOpportunity: (id: string) => post<Deliverable>(`/deliverables/from-opportunity/${id}`),
  scanOpportunities: () => post<Opportunity[]>("/opportunities/scan"),
  refreshConnectors: () => post<Connector[]>("/connectors/refresh"),
  weeklyReport: () => post<Deliverable>("/report/weekly"),

  // revenue ledger
  logRevenue: (amount: number, source: string, note: string) =>
    post<{ entry: RevenueEntry; total: number; source_total: number }>("/revenue/log", {
      amount,
      source,
      note,
    }),
  revenueEntries: () => get<RevenueEntry[]>("/revenue/entries", []),
  cancelRevenue: (id: string) => del<{ cancelled: string; total: number }>(`/revenue/entry/${id}`),

  // growth studio
  intelGenerate: (kind: string, topic: string) =>
    post<{ kind: string; content: string }>("/intel/generate", { kind, topic }),
  intelNews: (topic: string) => post<{ content: string }>("/intel/news", { topic }),
  findLeads: (query: string) => post<{ content: string; live: boolean }>("/leads/find", { query }),

  // HUD: channels rail + next-post card
  channels: () => get<{ channels: ChannelTile[] }>("/channels", { channels: [] }),
  nextPost: () => get<NextPost | null>("/next-post", null),
  approveNextPost: () =>
    post<{ scheduled_id: string; channels: string[]; next_post: NextPost }>("/next-post/approve"),
  regenerateNextPost: (topic = "") => post<NextPost>("/next-post/regenerate", { topic }),
  // A draft that comments on a news headline. Sent as `headline`, not `topic`:
  // the server treats it as somebody else's text and forbids putting the
  // business inside the story.
  draftPostFromHeadline: (headline: string) =>
    post<NextPost>("/next-post/regenerate", { headline }),

  // action-taking agents
  act: (instruction: string) => post<CommandResponse>("/agent/act", { instruction }),

  // talk to one specific agent (it replies in character)
  agentChat: (agentId: string, message: string, lang = "en") =>
    post<{ agent_id: string; name: string; reply: string }>(`/agents/${agentId}/chat`, {
      message,
      lang,
    }),

  // autonomous growth engine + war room + SEO co-pilot
  growthIntel: () => get<GrowthIntel>("/growth/intel", EMPTY_INTEL),
  growthScan: () => post<GrowthIntel>("/growth/scan"),
  warroomDebate: (topic = "") => post<Debate>("/warroom/debate", { topic }),
  seoReport: (keyword = "") => post<SeoReport>("/seo/report", { keyword }),
  openPr: (instruction: string, opts?: { owner?: string; repo?: string; path?: string }) =>
    post<PrResult>("/devops/pr", { instruction, ...(opts ?? {}) }),

  // content factory + gamification + performance
  repurpose: (idea: string, lang = "en") =>
    post<RepurposePack>("/content/repurpose", { idea, lang }),
  progress: () =>
    get<Progress>("/progress", { xp: 0, level: 1, level_floor: 0, next_level_xp: 100, milestones: [] }),
  performance: () => get<Performance | null>("/performance", null),

  // telegram command center
  telegramStatus: () =>
    get<TelegramStatus>("/telegram/status", { configured: false, locked: false, handled: 0 }),
  telegramLog: (limit = 50) => get<TelegramLogEntry[]>(`/telegram/log?limit=${limit}`, []),
  // A subscriber links their own chat to Titan's bot with a one-time code.
  telegramLinkCode: () =>
    post<{ code: string; expires_in: number; url: string }>("/telegram/link-code"),
  telegramUnlink: () => del<{ unlinked: boolean }>("/telegram/link"),

  // financial center
  finance: () =>
    get<FinanceState>("/finance", {
      revenue_total: 0, expenses_total: 0, profit: 0, revenue_30d: 0, expenses_30d: 0,
      forecast_monthly_revenue: 0, forecast_monthly_profit: 0, expenses: [],
    }),
  logExpense: (amount: number, category: string, note: string) =>
    post<ExpenseItem>("/finance/expense", { amount, category, note }),
  deleteExpense: (id: string) => del<{ deleted: string }>(`/finance/expense/${id}`),

  // crm-lite
  leads: () =>
    get<LeadsState>("/leads", {
      items: [], counts: {}, statuses: [], stages: [],
      funnel: [], lost: 0, conversion_pct: 0,
    }),
  /** Find real businesses, file them, audit their sites, draft the approach.
   *  Directories and duplicates are dropped server-side. Sends nothing. */
  discoverLeads: (query: string) =>
    post<{
      created: { id: string; name: string; website?: string }[];
      researched: number;
      reason: string;
      rejected?: { directory: number; duplicate: number; already_known: number };
    }>("/leads/discover", { query, limit: 6, research: true, research_limit: 3 }),
  /** Audit one lead's own website and draft a first message from what was
   *  found. Spends one audit. Sends nothing. */
  researchLead: (id: string) =>
    post<{ lead_id: string; research: LeadResearch; draft: LeadDraft }>(
      `/leads/${id}/research`, {}),
  createLead: (name: string, source: string, contact: string, note: string) =>
    post<Lead>("/leads", { name, source, contact, note }),
  /** Read a spreadsheet file's text. Without `commit` nothing is saved: the
   *  answer says what the file would add. A refused file comes back with the
   *  server's own reason (too big, no Name column), which `post` would drop. */
  async importLeads(
    csv: string,
    commit: boolean,
  ): Promise<{ ok: true; data: LeadImportResult } | { ok: false; reason: string }> {
    try {
      const res = await fetch(`${apiBase()}/leads/import`, {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ csv, commit }),
      });
      noticeDemoRefusal(res);
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          ok: false,
          reason: errorText(
            body,
            res.status === 429
              ? "Imports are limited per hour. Try again in a little while."
              : "That file was not read. Try again in a minute.",
          ),
        };
      }
      return { ok: true, data: body as LeadImportResult };
    } catch {
      return { ok: false, reason: "That file was not read. Check your connection and try again." };
    }
  },
  setLeadStatus: (id: string, status: string) => post<Lead>(`/leads/${id}/status`, { status }),
  deleteLead: (id: string) => del<{ deleted: string }>(`/leads/${id}`),

  // job radar
  jobs: () => get<JobsState>("/jobs", { items: [], live: false, last_scan: null }),
  jobsScan: (query = "") => post<JobsState>("/jobs/scan", { query }),
  jobProposal: (title: string, url: string, why: string) =>
    post<{ proposal: string }>("/jobs/proposal", { title, url, why }),
  jobApplied: (id: string) => post<JobItem>(`/jobs/${id}/applied`),
  // A subscriber's Job Radar works from what they say they offer.
  jobsProfile: (profile: string) => post<JobsState>("/jobs/profile", { profile }),

  async command(text: string): Promise<CommandResponse> {
    const res = await post<CommandResponse>("/agent/act", { instruction: text });
    return (
      res ?? {
        understood: false,
        intent: "offline",
        response: "Core unreachable — try again in a moment.",
        routed_to: null,
        actions: [],
      }
    );
  },
};
