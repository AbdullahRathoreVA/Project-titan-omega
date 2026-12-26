"""Financial Center and CRM-lite APIs.

Finance: an expense ledger next to the revenue ledger. Profit is revenue minus
expenses, and the forecast is a plain run-rate projection from the last 30
days, labelled as such.

CRM-lite: a leads pipeline (new -> contacted -> replied -> won/lost) so leads
from the lead finder and Job Radar have somewhere to go.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from .. import persistence
from ..store import STORE, now

router = APIRouter(prefix="/api")

LEAD_STATUSES = ["new", "contacted", "replied", "won", "lost"]

# The ordered progress path. "lost" is an outcome, not a stage - a lead can be
# lost from anywhere, so it never appears here.
LEAD_STAGES = ["new", "contacted", "replied", "won"]


def _owner() -> str:
    """Whose pipeline this request works on: the subscriber served through
    /api/me, or the founder. Always from the session, never from the body.
    """
    from ..core import cockpit_scope, crm
    return cockpit_scope.customer_email() or crm.FOUNDER


def _leads() -> dict:
    """The one owner-tagged leads table. Customers' leads already live here (see
    /api/account/leads), so a subscriber's cockpit reads it too, filtered to
    their own, rather than a copy in their workspace.
    """
    from ..store import founder_store
    return founder_store().leads


def _stage_reached(lead: dict) -> int:
    """Furthest stage index this lead ever reached.

    Stored on the lead now; for older leads it's derived from the current
    status. An older lead already marked 'lost' can't be placed (nothing
    recorded how far it got), so it only counts at 'new'.
    """
    stored = lead.get("stage_reached")
    if isinstance(stored, int):
        return max(0, min(stored, len(LEAD_STAGES) - 1))
    status = lead.get("status", "new")
    return LEAD_STAGES.index(status) if status in LEAD_STAGES else 0


def _funnel(items: list) -> dict:
    """How many leads ever reached each stage, newest stage last.

    Not built from `counts`: counts say where leads are right now, so a lead
    that reached 'won' has already left 'contacted', and a counts-based chart
    would show conversion increasing down the funnel.
    """
    top = len(items)
    rows = []
    for i, stage in enumerate(LEAD_STAGES):
        reached = sum(1 for l in items if _stage_reached(l) >= i)
        rows.append({
            "stage": stage,
            "reached": reached,
            "pct": round(100.0 * reached / top, 1) if top else 0.0,
        })
    # Drop-off is only meaningful between adjacent stages.
    for i, row in enumerate(rows):
        row["dropped"] = (rows[i - 1]["reached"] - row["reached"]) if i else 0
    won = rows[-1]["reached"] if rows else 0
    return {
        "funnel": rows,
        "lost": sum(1 for l in items if l.get("status") == "lost"),
        "conversion_pct": round(100.0 * won / top, 1) if top else 0.0,
    }


# --- Financial Center --------------------------------------------------------

def _recent_total(entries: list, days: int) -> float:
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    total = 0.0
    for e in entries:
        try:
            ts = datetime.fromisoformat(str(e.get("created_at", "")).replace("Z", "+00:00"))
        except ValueError:
            continue
        if ts >= cutoff:
            total += float(e.get("amount", 0.0))
    return total


@router.get("/finance", tags=["finance"])
def finance_state() -> dict:
    revenue_total = float(STORE.metrics.get("mrr", 0.0))
    expenses_total = sum(float(e.get("amount", 0.0)) for e in STORE.expenses)
    rev_30 = _recent_total(STORE.revenue_entries, 30)
    exp_30 = _recent_total(STORE.expenses, 30)
    return {
        "revenue_total": revenue_total,
        "expenses_total": expenses_total,
        "profit": revenue_total - expenses_total,
        "revenue_30d": rev_30,
        "expenses_30d": exp_30,
        # Run-rate: last-30-days pace projected one month forward.
        "forecast_monthly_revenue": rev_30,
        "forecast_monthly_profit": rev_30 - exp_30,
        "expenses": list(reversed(STORE.expenses))[:100],
    }


class ExpenseLog(BaseModel):
    amount: float = Field(..., gt=0)
    category: str = Field(default="other", description="tools | ads | fees | other")
    note: str = Field(default="")


@router.post("/finance/expense", tags=["finance"])
def log_expense(entry: ExpenseLog) -> dict:
    record = {
        "id": STORE.new_id("exp"),
        "amount": float(entry.amount),
        "category": (entry.category or "other").lower(),
        "note": entry.note or "",
        "created_at": now().isoformat(),
    }
    STORE.expenses.append(record)
    STORE.emit("finance-head", "metric",
               f"Expense logged: -${entry.amount:.2f} ({record['category']}) {entry.note[:40]}",
               "warn")
    persistence.save(STORE)
    return record


@router.delete("/finance/expense/{expense_id}", tags=["finance"])
def delete_expense(expense_id: str) -> dict:
    idx = next((i for i, e in enumerate(STORE.expenses) if e.get("id") == expense_id), None)
    if idx is None:
        raise HTTPException(status_code=404, detail="Expense not found")
    rec = STORE.expenses.pop(idx)
    persistence.save(STORE)
    return {"deleted": expense_id, "amount": rec.get("amount", 0.0)}


# --- CRM-lite ---------------------------------------------------------------

@router.get("/leads", tags=["crm"])
def list_leads() -> dict:
    """The founder's pipeline.

    Filtered through crm.visible_to() like every other read. Customers own
    their leads, so reading the table directly would show a paying customer's
    prospects on the founder screen.
    """
    from ..core import crm
    items = sorted(crm.visible_to(_leads(), _owner()),
                   key=lambda l: l.get("updated_at", ""), reverse=True)
    counts = {s: sum(1 for l in items if l.get("status") == s) for s in LEAD_STATUSES}
    return {"items": items, "counts": counts, "statuses": LEAD_STATUSES,
            "stages": LEAD_STAGES, **_funnel(items)}


class LeadCreate(BaseModel):
    name: str = Field(..., min_length=1)
    source: str = Field(default="manual", description="e.g. fiverr | linkedin | school | jobradar")
    contact: str = Field(default="", description="email / profile URL / phone")
    note: str = Field(default="")


@router.post("/leads", tags=["crm"])
def create_lead(req: LeadCreate) -> dict:
    from ..core import crm
    lead = crm.new_lead(
        lead_id=crm.fresh_id(_leads()), account=_owner(),
        name=req.name, source=req.source, contact=req.contact, note=req.note,
        created_at=now().isoformat(), updated_at=now().isoformat())
    _leads()[lead["id"]] = lead
    STORE.emit("revenue-head", "discovery", f"New lead: {lead['name']} ({lead['source']})", "info")
    persistence.save(STORE)
    return lead


class LeadImport(BaseModel):
    # The file's text. Its size is checked in the handler, where the refusal
    # can say what the limit is.
    csv: str = Field(...)
    # False shows what would be added; True adds it.
    commit: bool = Field(default=False)


@router.post("/leads/import", tags=["crm"])
def import_leads(req: LeadImport, request: Request) -> dict:
    """Add leads from a spreadsheet file, after showing what it would add.

    Called twice with the same text: first for the preview (nothing is
    saved), then with `commit` once the person has read the count. Rows
    already in the caller's own pipeline are skipped, and every row added is
    tagged with its owner like any other lead.
    """
    from ..core import crm, lead_import, ratelimit

    owner = _owner()
    try:
        found = lead_import.read(req.csv, crm.visible_to(_leads(), owner))
    except lead_import.Refused as why:
        raise HTTPException(status_code=413 if "too big" in str(why) else 400,
                            detail=str(why))
    rows = found.pop("rows")
    result = {**found, "committed": False, "created": 0,
              # Enough to recognise the file by, not the whole of it.
              "sample": [{k: r[k] for k in ("name", "contact", "source", "status")}
                         for r in rows[:5]]}
    if not req.commit or not rows:
        return result

    # After the file has been read, so a file that adds nothing doesn't use
    # up one of the hour's imports.
    limited = ratelimit.check("import", owner or ratelimit.identity_for(request))
    if not limited["allowed"]:
        raise HTTPException(status_code=429, detail=limited)

    stamp = now().isoformat()
    for row in rows:
        lead = crm.new_lead(
            lead_id=crm.fresh_id(_leads()), account=owner,
            name=row["name"], source=row["source"], contact=row["contact"],
            note=row["note"], created_at=row["created_at"], updated_at=stamp)
        lead["status"] = row["status"]
        lead["stage_reached"] = lead_import.stage_reached(row["status"])
        # The sheet's own date stays as the lead's date; this is the day it
        # arrived here, which is what "added this week" counts.
        lead["imported_at"] = stamp
        if row["message"]:
            lead["draft"] = {"message": row["message"]}
        _leads()[lead["id"]] = lead
    STORE.emit("revenue-head", "discovery",
               f"Imported {len(rows)} lead{'' if len(rows) == 1 else 's'} from a file.",
               "info")
    persistence.save(STORE)
    return {**result, "committed": True, "created": len(rows)}


class LeadStatus(BaseModel):
    status: str = Field(...)


@router.post("/leads/{lead_id}/status", tags=["crm"])
def set_lead_status(lead_id: str, req: LeadStatus) -> dict:
    from ..core import crm
    try:
        lead = crm.require_owned(_leads(), lead_id, _owner())
    except crm.NotYours:
        # Same 404 whether it doesn't exist or belongs to a customer; two different
        # answers would reveal other people's records.
        raise HTTPException(status_code=404, detail="Lead not found")
    status = req.status.lower()
    if status not in LEAD_STATUSES:
        raise HTTPException(status_code=400, detail=f"Status must be one of {LEAD_STATUSES}")
    # Record the high-water mark before overwriting status, and never lower it:
    # marking a lead lost mustn't erase how far it got, and correcting a mis-click
    # (won -> contacted) mustn't un-count stages it really reached.
    if status in LEAD_STAGES:
        lead["stage_reached"] = max(_stage_reached(lead), LEAD_STAGES.index(status))
    else:
        lead["stage_reached"] = _stage_reached(lead)
    lead["status"] = status
    lead["updated_at"] = now().isoformat()
    if status == "won":
        STORE.emit("revenue-head", "revenue", f"🏆 Lead WON: {lead['name']} — log the order in the Revenue Ledger!", "success")
    persistence.save(STORE)
    return lead


class LeadDiscover(BaseModel):
    query: str = Field(..., min_length=3)
    limit: int = Field(default=6, ge=1, le=15)
    # Auditing a prospect's site is a real crawl of someone else's server, so it's
    # hard-capped below - fifteen at once would be slow and rude.
    research: bool = Field(default=True)
    research_limit: int = Field(default=3, ge=0, le=6)
    lang: str = Field(default="en")


@router.post("/leads/discover", tags=["crm"])
def discover_leads(req: LeadDiscover, request: Request) -> dict:
    """Find real businesses, file them as leads, and prepare the approach.

    The whole pipeline in one call: search -> drop directories and duplicates
    -> create CRM records -> audit the first few sites -> draft outreach citing
    what was found. Nothing is sent to anyone.
    """
    from ..core import billing, crm, ratelimit
    from ..engines import outreach, prospecting

    allowed = billing.allows(_owner() or "", "lead_finder")
    if not allowed["allowed"]:
        raise HTTPException(status_code=402, detail=allowed)

    # Lead discovery spends Tavily quota, so it's rate-limited per caller.
    verdict = ratelimit.check("discover", _owner() or ratelimit.identity_for(request))
    if not verdict["allowed"]:
        raise HTTPException(status_code=429, detail=verdict)

    # Don't re-file a business already in the pipeline. Scoped to the caller's own
    # leads, so one pipeline can't suppress a lead in another.
    known = set()
    for lead in crm.visible_to(_leads(), _owner()):
        site = outreach.find_website(lead)
        if site:
            d = prospecting.registrable(site)
            if d:
                known.add(d)

    found = prospecting.discover(req.query, req.limit, known)
    if not found.get("candidates"):
        return {**found, "created": [], "researched": 0}

    created = []
    for c in found["candidates"]:
        lead = crm.new_lead(
            lead_id=crm.fresh_id(_leads()), account=_owner(),
            name=c["name"], source="discovered", contact=c["website"],
            note=(c["why"] or ""), website=c["website"],
            created_at=now().isoformat(), updated_at=now().isoformat())
        _leads()[lead["id"]] = lead
        created.append(lead)

    # Audit the first few and draft from the findings. Bounded, since each one
    # crawls someone's website.
    researched = 0
    if req.research:
        owner = _owner()
        for lead in created[:req.research_limit]:
            # Each one is a crawl, so a subscriber's comes out of their audits.
            if owner:
                from ..core import billing
                if not billing.consume(owner, "audits")["allowed"]:
                    break
            res = outreach.research(lead)
            lead["research"] = res
            lead["draft"] = outreach.draft(lead, res, req.lang)
            lead["updated_at"] = now().isoformat()
            if res.get("ok"):
                researched += 1

    STORE.emit("revenue-head", "discovery",
               f"Discovered {len(created)} leads for '{req.query}', "
               f"audited {researched}", "success")
    persistence.save(STORE)
    return {
        **found,
        "created": created,
        "researched": researched,
        "next": ("Open each lead to read the draft. Nothing has been sent — "
                 "send it yourself from your own mailbox."),
    }


class LeadResearch(BaseModel):
    lang: str = Field(default="en")


@router.post("/leads/{lead_id}/research", tags=["crm"])
def research_lead(lead_id: str, req: LeadResearch | None = None) -> dict:
    """Audit this lead's own website, then draft outreach from what was found.

    Every claim comes from crawling the site, so it can be checked. With no
    website, or one that can't be read, it says so and writes nothing -
    outreach citing a problem the recipient doesn't have loses the deal.

    Returns a draft. Nothing is sent to anyone.
    """
    from ..core import billing as _plans, crm
    from ..engines import outreach

    try:
        lead = crm.require_owned(_leads(), lead_id, _owner())
    except crm.NotYours:
        raise HTTPException(status_code=404, detail="Lead not found")
    allowed = _plans.allows(_owner() or "", "lead_finder")
    if not allowed["allowed"]:
        raise HTTPException(status_code=402, detail=allowed)

    # Research crawls the lead's site: the same work as an audit, so a
    # subscriber's is limited and charged like one. Without this a plan at its
    # audit limit could still have Titan crawl any address, as often as asked.
    owner = _owner()
    if owner and outreach.find_website(lead):
        from ..core import billing, ratelimit
        limited = ratelimit.check("onboard", owner)
        if not limited["allowed"]:
            raise HTTPException(status_code=429, detail=limited)
        verdict = billing.consume(owner, "audits")
        if not verdict["allowed"]:
            raise HTTPException(status_code=402, detail=verdict)

    lang = (req.lang if req else "en") or "en"
    res = outreach.research(lead)
    msg = outreach.draft(lead, res, lang)

    # Store it on the lead so the research isn't lost when the tab closes.
    lead["research"] = res
    lead["draft"] = msg
    lead["updated_at"] = now().isoformat()
    STORE.emit("revenue-head", "discovery",
               (f"Researched {lead['name']}: "
                + (f"scored {res['score']}/100, {res['total_findings']} findings"
                   if res.get("ok") else "no site to audit")),
               "info" if res.get("ok") else "warn")
    persistence.save(STORE)
    return {"lead_id": lead_id, "research": res, "draft": msg}


@router.delete("/leads/{lead_id}", tags=["crm"])
def delete_lead(lead_id: str) -> dict:
    from ..core import crm
    try:
        crm.require_owned(_leads(), lead_id, _owner())
    except crm.NotYours:
        raise HTTPException(status_code=404, detail="Lead not found")
    del _leads()[lead_id]
    persistence.save(STORE)
    return {"deleted": lead_id}
