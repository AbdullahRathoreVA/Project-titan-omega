"""Per-client news watch, on the heartbeat.

Uses Google News RSS: no key, no quota, no cost. (GNews, Currents and
MarketAux all need a key and cap the free tier; GNews is wired as an
optional extra for sentiment tagging.)

Three watches per client:

  brand       Is anyone talking about this business? The most time-critical.
  industry    What happened in their trade today that they could post about?
  local       Industry news in their city - what converts for a local business.

Nothing is posted. This produces post angles; a person approves and sends
them.
"""

from __future__ import annotations

import threading
import time
from typing import Optional

from ..core import events, sensitive_news
from . import news

# Every three hours: day-old news isn't worth posting about, and each client
# costs three cheap RSS requests per cycle.
INTERVAL = 3 * 3600
# Per cycle, so a large portfolio doesn't stall the heartbeat.
MAX_CLIENTS_PER_CYCLE = 4
MAX_STORED = 12

_lock = threading.RLock()
_watch: dict[str, dict] = {}       # client_id -> {items, checked_at}
_cursor = 0


def _queries(rec: dict) -> list:
    """(kind, query) pairs. Empty fields are skipped - searching for an empty
    string returns everything.
    """
    name = (rec.get("business_name") or "").strip()
    industry = (rec.get("industry") or "").strip()
    city = (rec.get("city") or "").strip()
    out = []
    if name:
        out.append(("brand", f'"{name}"'))
    if industry:
        out.append(("industry", industry))
    if industry and city:
        out.append(("local", f"{industry} {city}"))
    return out


def _angle(kind: str, title: str, business: str, sensitive: bool = False) -> str:
    """Why this headline matters to this business, in one line.

    Template-based so it works without an LLM, and so it never gets the client's
    own trade wrong. A headline about people being hurt is never described
    as something to post about.
    """
    if sensitive and kind == "brand":
        return (f'Names "{business}". Check it is about this business - another '
                f"one can share the name. It is about people being hurt, so "
                f"it is not something to post about.")
    if sensitive:
        return ("About people being hurt. Worth knowing for your trade or your "
                "city, and not something to post about: Titan will not draft "
                "a post on it.")
    if kind == "brand":
        # The search matches the name, not the business: a bakery in another
        # country can share it. Say what was matched and let a person decide.
        return (f'Names "{business}". Check it is about this business - another '
                f"one can share the name. If it is, a bad mention is "
                f"time-critical and a good one is a post.")
    if kind == "local":
        return ("Local trade news. Posting about something happening in their "
                "own city is the angle most likely to be seen by a buyer there.")
    return ("Industry development. A short post taking a position on this "
            "shows expertise without needing anything new to announce.")


def _edition(rec: dict, query: str) -> "news.Edition":
    """Where this search is sent: the news of the business's own country,
    in that country's language.

    Only an edition whose language the tragedy check reads is used. Without
    that, a headline about people being hurt would arrive with a draft
    button, in a language nothing here can refuse.
    """
    edition = news.edition_for(rec.get("country", ""), query)
    if edition.language not in sensitive_news.languages():
        return news.DEFAULT
    return edition


def check_client(client_id: str, rec: Optional[dict] = None) -> dict:
    """Run the three watches for one client. Never raises."""
    from ..core import clients

    rec = rec or clients.get(client_id) or {}
    if not rec:
        return {"ok": False, "error": "Client not found"}

    business = rec.get("business_name", "")
    seen: set = set()
    items: list = []
    searched: list = []
    for kind, query in _queries(rec):
        edition = _edition(rec, query)
        if edition.label not in searched:
            searched.append(edition.label)
        try:
            for h in news.fetch_headlines(query, limit=4, edition=edition):
                title = (h.get("title") or "").strip()
                if not title or title.lower() in seen:
                    continue
                seen.add(title.lower())
                # About people being hurt, in any of the languages Titan
                # writes in: shown, but never offered as a post.
                sensitive = sensitive_news.is_sensitive(title, edition.language)
                items.append({
                    "kind": kind,
                    "title": title[:220],
                    "url": h.get("link") or h.get("url") or "",
                    "source": h.get("source") or "",
                    "published": h.get("published") or "",
                    "angle": _angle(kind, title, business, sensitive),
                    "sensitive": sensitive,
                })
        except Exception:
            continue          # one failed query shouldn't lose the others

    # Brand mentions first - they're the time-critical ones.
    order = {"brand": 0, "local": 1, "industry": 2}
    items.sort(key=lambda i: order.get(i["kind"], 9))
    items = items[:MAX_STORED]

    snapshot = {"ok": True, "client_id": client_id, "business": business,
                "checked_at": time.time(), "items": items,
                # Which country's news was asked, in which language, so the
                # screen can say it instead of leaving it to be assumed.
                "searched": searched,
                "brand_mentions": sum(1 for i in items if i["kind"] == "brand")}
    with _lock:
        _watch[client_id] = snapshot

    if snapshot["brand_mentions"]:
        events.emit(events.KNOWLEDGE_INDEXED, {
            "client": business, "brand_mentions": snapshot["brand_mentions"],
        }, actor="news-watch", severity="warn")
    return snapshot


def cycle() -> int:
    """Heartbeat entry point. Round-robin, so every client gets reached."""
    global _cursor
    from ..core import clients

    rows = [c for c in clients.all_clients() if c.get("business_name")]
    if not rows:
        return 0

    now = time.time()
    due = []
    with _lock:
        for c in rows:
            last = (_watch.get(c["id"]) or {}).get("checked_at", 0)
            if now - last >= INTERVAL:
                due.append(c)
    if not due:
        return 0

    # Round-robin rather than always starting at the top, or clients past
    # MAX_CLIENTS_PER_CYCLE would never be checked.
    _cursor = _cursor % len(due)
    batch = (due + due)[_cursor:_cursor + MAX_CLIENTS_PER_CYCLE]
    _cursor = (_cursor + len(batch)) % max(1, len(due))

    done = 0
    for c in batch:
        try:
            check_client(c["id"], c)
            done += 1
        except Exception:
            continue
    return done


def summary(only: Optional[set] = None) -> dict:
    """Every watched business, or just the ones in `only`.

    A subscriber passes their own business ids; without it this is the
    founder's view of everything.
    """
    with _lock:
        rows = [dict(v) for k, v in _watch.items()
                if only is None or k in only]
    rows.sort(key=lambda r: -r.get("checked_at", 0))
    total_brand = sum(r.get("brand_mentions", 0) for r in rows)
    return {
        "clients_watched": len(rows),
        "brand_mentions": total_brand,
        "interval_hours": round(INTERVAL / 3600, 1),
        "recent": rows[:8],
        # Every watched business, not just the newest eight, so a badge on
        # each row can be right for a long list.
        "mentions": {r.get("client_id", ""): r.get("brand_mentions", 0)
                     for r in rows},
        "source": "Google News RSS — no API key, no quota, no bill.",
        "note": ("Nothing here is posted automatically. These are angles; a "
                 "human approves and sends. An auto-posted mistake, or a "
                 "platform ban, ends the service a client is paying for."),
    }


def for_client(client_id: str) -> dict:
    with _lock:
        return dict(_watch.get(client_id) or {"ok": False,
                                              "error": "Not checked yet"})


def export_state() -> dict:
    with _lock:
        return {k: dict(v) for k, v in _watch.items()}


def import_state(data) -> None:
    """Put saved snapshots back. Anything that isn't a snapshot is skipped."""
    if not isinstance(data, dict):
        return
    with _lock:
        for cid, snap in data.items():
            if (isinstance(cid, str) and isinstance(snap, dict)
                    and isinstance(snap.get("items"), list)):
                _watch[cid] = snap


def forget(client_id: str) -> None:
    """Drop a deleted business's headlines."""
    with _lock:
        _watch.pop(client_id, None)


def reset() -> None:
    with _lock:
        _watch.clear()
