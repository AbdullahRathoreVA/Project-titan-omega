"""Faults found by the December 2026 audit, each pinned by a test.

Three kinds: one subscriber's data reaching or replacing another's, ways
around a plan's limits, and screens that failed without saying so.
"""

from __future__ import annotations

import os
import pathlib
import re

os.environ.setdefault("TITAN_HEARTBEAT_ENABLED", "0")

import pytest  # noqa: E402

from app import store as st  # noqa: E402

_ROOT = pathlib.Path(__file__).resolve().parents[2]
_FRONTEND = _ROOT / "frontend"
_STATIC = _ROOT / "backend" / "app" / "static"


def _read(path: pathlib.Path) -> str:
    return path.read_text(encoding="utf-8")


@pytest.fixture
def two_customers(monkeypatch, tmp_path):
    """Two signed-in subscribers and a TestClient, with isolated state."""
    from fastapi.testclient import TestClient
    from app import persistence
    from app.core import billing, ratelimit, workspaces
    from app.main import app
    monkeypatch.setattr(persistence, "STATE_FILE", str(tmp_path / "s.db"))
    workspaces.reset()
    billing.reset()
    ratelimit.reset()
    tokens = {}
    for who in ("alice@example.com", "bob@example.com"):
        billing.signup(who, "password123")
        tokens[who] = {"X-Account-Token": billing.authenticate(who, "password123")}
    leads_before = dict(st.founder_store().leads)
    with TestClient(app) as client:
        yield client, tokens["alice@example.com"], tokens["bob@example.com"]
    st.founder_store().leads.clear()
    st.founder_store().leads.update(leads_before)
    billing.reset()
    workspaces.reset()
    ratelimit.reset()


def _business(owner: str, name: str = "Test Co", website: str = "") -> str:
    import secrets
    from app.core import billing, clients
    rec = clients.create_client(business_name=name,
                                username=f"u-{secrets.token_hex(4)}",
                                password=secrets.token_urlsafe(12),
                                website=website, industry="retail", city="",
                                country="Pakistan")
    billing.attach_client(owner, rec["id"])
    return rec["id"]


# -- one subscriber's records never replace another's ------------------------


def test_two_subscribers_leads_never_share_an_id(two_customers):
    """Every account's leads live in one table. Ids used to come from each
    workspace's own counter, so both subscribers got "lead-00002" and the
    second lead replaced the first.
    """
    client, alice, bob = two_customers
    first = client.post("/api/me/leads", headers=alice,
                        json={"name": "Alice Prospect"}).json()
    second = client.post("/api/me/leads", headers=bob,
                         json={"name": "Bob Prospect"}).json()
    assert first["id"] != second["id"]
    hers = [l["name"] for l in client.get("/api/me/leads", headers=alice).json()["items"]]
    his = [l["name"] for l in client.get("/api/me/leads", headers=bob).json()["items"]]
    assert hers == ["Alice Prospect"] and his == ["Bob Prospect"]


def test_a_lead_id_is_never_one_the_table_already_holds():
    from app.core import crm
    table = {}
    for _ in range(200):
        table[crm.fresh_id(table)] = {}
    assert len(table) == 200


def test_ids_made_after_a_restart_do_not_repeat_restored_ones():
    """The counter starts at 1 with each process; restored records keep their
    ids. A new sale must not share an id with an old one, or deleting either
    removes both.
    """
    fresh = st.Store()
    fresh.revenue_entries = [{"id": "rev-00007", "amount": 5.0}]
    fresh.deliverables = {"deliv-00012": {"title": "kept"}}
    fresh.keep_ids_clear_of(fresh.restored_ids())
    made = fresh.new_id("rev")
    assert int(made.rpartition("-")[2]) > 12


def test_a_subscribers_queued_posts_survive_a_restart():
    """Titan never posts for a subscriber, so the queue is the only copy."""
    from app.core import workspaces
    from app.engines import publisher
    workspaces.reset()
    try:
        ws = workspaces.for_account("poster@example.com")
        publisher.schedule("Opening hours this week", ["instagram"], store=ws)
        state = workspaces.export_state()
        workspaces.reset()
        workspaces.import_state(state)
        again = workspaces.for_account("poster@example.com")
        posts = publisher.listing(again)
        assert [p["content"] for p in posts] == ["Opening hours this week"]
        # A new post must not take the restored one's id.
        publisher.schedule("Second post", ["instagram"], store=again)
        assert len(again.posts) == 2
    finally:
        workspaces.reset()


# -- billing: a cancellation only ends the subscription it names -------------

_WH_SECRET = "pdl_ntfset_test_secret"


@pytest.fixture
def paddle(monkeypatch, tmp_path):
    from app import persistence
    from app.core import analytics, billing, db
    monkeypatch.setattr(persistence, "STATE_FILE", str(tmp_path / "pay.db"))
    db.connect(persistence.STATE_FILE)
    billing.reset()
    analytics.reset()
    monkeypatch.setenv("PADDLE_API_KEY", "pdl_test_key")
    monkeypatch.setenv("PADDLE_PRICE_ID_STUDENT", "pri_student")
    monkeypatch.setenv("PADDLE_PRICE_ID_ENTERPRISE", "pri_enterprise")
    billing.signup("payer@example.com", "a-long-password-1", "free")
    yield billing
    billing.reset()
    analytics.reset()


def _event(n, status, sub, price="pri_enterprise", kind="subscription.updated"):
    return {"event_id": f"evt_{n}", "event_type": kind,
            "occurred_at": f"2026-12-01T10:{n:02d}:00Z",
            "data": {"id": sub, "status": status,
                     "custom_data": {"titan_email": "payer@example.com"},
                     "items": [{"price": {"id": price}}]}}


def test_cancelling_someone_elses_subscription_does_not_end_a_paid_plan(paddle):
    """The email on a checkout is typed into a browser, so a stranger can open
    a subscription in a customer's name and cancel it. That must not touch the
    plan the customer is paying for.
    """
    billing = paddle
    billing.apply_paddle_event(_event(1, "active", "sub_mine"))
    assert billing.public("payer@example.com")["plan"] == "enterprise"

    out = billing.apply_paddle_event(_event(2, "canceled", "sub_stranger",
                                            kind="subscription.canceled"))
    assert "ignored" in out
    assert billing.public("payer@example.com")["plan"] == "enterprise"

    # Opened and then cancelled in their name: still on their own plan.
    billing.apply_paddle_event(_event(3, "active", "sub_stranger2", price="pri_student"))
    assert billing.public("payer@example.com")["plan"] == "enterprise"
    billing.apply_paddle_event(_event(4, "canceled", "sub_stranger2",
                                      price="pri_student",
                                      kind="subscription.canceled"))
    assert billing.public("payer@example.com")["plan"] == "enterprise"


def test_an_upgrade_survives_cancelling_the_old_subscription(paddle):
    billing = paddle
    billing.apply_paddle_event(_event(1, "active", "sub_old", price="pri_student"))
    billing.apply_paddle_event(_event(2, "active", "sub_new"))
    assert billing.public("payer@example.com")["plan"] == "enterprise"
    billing.apply_paddle_event(_event(3, "canceled", "sub_old", price="pri_student",
                                      kind="subscription.canceled"))
    assert billing.public("payer@example.com")["plan"] == "enterprise"
    # Cancelling the last one running really does end the paid plan.
    billing.apply_paddle_event(_event(4, "canceled", "sub_new",
                                      kind="subscription.canceled"))
    assert billing.public("payer@example.com")["plan"] == "free"


def test_a_stray_cancellation_does_not_remove_a_seat_the_founder_granted(paddle):
    billing = paddle
    billing.set_plan("payer@example.com", "enterprise", subscription_id="granted:pilot")
    billing.apply_paddle_event(_event(1, "canceled", "sub_unknown",
                                      kind="subscription.canceled"))
    assert billing.public("payer@example.com")["plan"] == "enterprise"


# -- the public demo never shows what the founder did -------------------------


def test_a_demo_visitor_sees_only_titans_own_feed_lines():
    from app.core import demo_data
    founder = st.founder_store()
    agent = next(iter(founder.agents))
    shown = [
        {"kind": "system", "actor": "executive-core", "message": "Core online"},
        {"kind": "activity", "actor": agent, "message": "Drafting"},
        {"kind": "handoff", "actor": "executive-core", "message": "Passed on"},
    ]
    hidden = [
        {"kind": "metric", "actor": "finance-head", "message": "-$4321.00 (ads)"},
        {"kind": "discovery", "actor": "revenue-head", "message": "New lead: Acme"},
        {"kind": "command", "actor": "executive-core", "message": 'Command received: "x"'},
        {"kind": "activity", "actor": "job-radar", "message": "Applied: Senior role"},
        {"kind": "revenue", "actor": "revenue-head", "message": "REAL ORDER"},
    ]
    assert all(demo_data.guest_may_see(e, founder) for e in shown)
    assert not any(demo_data.guest_may_see(e, founder) for e in hidden)


# -- limits that could be walked around ---------------------------------------


class _Req:
    def __init__(self, headers, peer="203.0.113.9"):
        self.headers = headers
        self.client = type("C", (), {"host": peer})()


def test_a_forged_address_header_does_not_buy_a_fresh_rate_limit(monkeypatch):
    """The host can be reached without going through the Worker, where a caller
    writes any address into the header. With the edge secret set, only a
    request the Worker stamped is believed.
    """
    from app.core import ratelimit
    monkeypatch.setenv("TITAN_EDGE_SECRET", "edge-secret-value")
    forged = _Req({"cf-connecting-ip": "1.2.3.4"})
    stamped = _Req({"cf-connecting-ip": "1.2.3.4", "x-titan-edge": "edge-secret-value"})
    wrong = _Req({"cf-connecting-ip": "1.2.3.4", "x-titan-edge": "guess"})
    assert ratelimit.identity_for(forged) == "203.0.113.9"
    assert ratelimit.identity_for(wrong) == "203.0.113.9"
    assert ratelimit.identity_for(stamped) == "1.2.3.4"
    # Unset, it behaves as before: the deployment has not opted in yet.
    monkeypatch.delenv("TITAN_EDGE_SECRET")
    assert ratelimit.identity_for(forged) == "1.2.3.4"


def test_the_worker_stamps_what_it_forwards_and_strips_a_visitors_stamp():
    worker = _read(_ROOT / "deploy" / "cloudflare-worker.js")
    assert 'headers.delete("X-Titan-Edge");' in worker
    assert 'headers.set("X-Titan-Edge", env.TITAN_EDGE_SECRET)' in worker


def test_the_portal_login_is_rate_limited_like_the_others(two_customers):
    client, _, _ = two_customers
    codes = [client.post("/api/client/login",
                         json={"username": "nobody", "password": "wrong-password"}).status_code
             for _ in range(14)]
    assert codes[0] == 401 and codes[-1] == 429


def test_a_pdf_download_is_built_from_the_audit_on_file(two_customers, monkeypatch):
    """Every download used to crawl the site again: unmetered, uncharged, and
    open to the read-only demo account."""
    from app.core import clients
    from app.engines import client_seo
    client, alice, _ = two_customers
    cid = _business("alice@example.com", website="https://example.com")
    crawls = []
    monkeypatch.setattr(client_seo, "audit", lambda *a, **k: crawls.append(a) or {
        "ok": True, "score": 71, "grade": "C", "findings": [], "url": "https://example.com"})
    try:
        clients.update_raw(cid, last_audit={"ok": True, "score": 88, "grade": "B",
                                            "findings": [], "url": "https://example.com"})
        for _ in range(5):
            r = client.get(f"/api/me/mine/clients/{cid}/report.pdf", headers=alice)
            assert r.status_code == 200 and r.content.startswith(b"%PDF")
        assert crawls == []
    finally:
        clients.delete_client(cid)


def test_a_pdf_downloads_for_a_business_named_in_any_script(two_customers):
    """HTTP headers are Latin-1; an Urdu name in the filename used to fail the
    whole download with a 500."""
    from app.core import clients
    client, alice, _ = two_customers
    cid = _business("alice@example.com", name="لاہور بیکری")
    try:
        r = client.get(f"/api/me/mine/clients/{cid}/report.pdf", headers=alice)
        assert r.status_code == 200 and r.content.startswith(b"%PDF")
        disposition = r.headers["content-disposition"]
        assert 'filename="business-report.pdf"' in disposition
        assert "filename*=UTF-8''" in disposition
    finally:
        clients.delete_client(cid)


def test_researching_a_lead_spends_an_audit(two_customers, monkeypatch):
    """Research is a crawl of the lead's site. Uncharged, a plan that had used
    its audits could still have Titan fetch any address, as often as asked."""
    from app.core import billing
    from app.engines import outreach
    client, alice, _ = two_customers
    monkeypatch.setattr(outreach, "research", lambda lead: {
        "ok": False, "reason": "stubbed", "website": "https://lead.example"})
    lead = client.post("/api/me/leads", headers=alice, json={
        "name": "Lead Co", "contact": "https://lead.example"}).json()
    allowed = billing.PLANS["free"].audits_per_month
    for _ in range(allowed):
        assert client.post(f"/api/me/leads/{lead['id']}/research",
                           headers=alice, json={}).status_code == 200
    over = client.post(f"/api/me/leads/{lead['id']}/research", headers=alice, json={})
    assert over.status_code == 402
    assert billing.public("alice@example.com")["usage"]["audits"] == allowed


def test_every_redirect_hop_is_checked_before_it_is_followed(monkeypatch):
    """Checking only the address the customer typed lets a public site bounce
    Titan to an internal one and read the answer back."""
    from app.core import safe_fetch

    class Resp:
        def __init__(self, status, location=None):
            self.status_code, self.headers = status, {"location": location} if location else {}

    asked, sent = [], []

    def check(url):
        asked.append(url)
        if "internal" in url:
            raise safe_fetch.BlockedURL("not a public website")
        return url

    def send(url, **kw):
        sent.append((url, kw.get("headers")))
        return Resp(302, "http://internal.example/secret")

    monkeypatch.setattr(safe_fetch, "check", check)
    with pytest.raises(safe_fetch.BlockedURL):
        safe_fetch.checked_request(send, "https://shop.example/wp-json",
                                   headers={"Authorization": "Basic x"})
    assert asked == ["https://shop.example/wp-json", "http://internal.example/secret"]
    assert [u for u, _ in sent] == ["https://shop.example/wp-json"]


def test_a_website_must_be_a_web_address(two_customers):
    """It is shown as a link on other screens; "javascript:..." stored here
    would run when someone clicked it."""
    client, alice, _ = two_customers
    bad = client.post("/api/me/mine/clients", headers=alice, json={
        "business_name": "Trick Co", "website": "javascript:alert(document.cookie)",
        "run_audit": False})
    assert bad.status_code == 400 and "web address" in bad.json()["detail"]
    page = _read(_STATIC / "admin.html")
    assert "/^https?:\\/\\//i.test(c.website)" in page


# -- an AI call that returns nothing costs nothing ----------------------------


def test_an_unanswered_ai_call_is_not_charged(two_customers, monkeypatch):
    """With no model answering, eight War Room debates used to empty a Free
    plan's whole month while the screen said the AI could not be reached."""
    from app.core import billing, llm, quota
    monkeypatch.setattr(llm, "_provider_chain", lambda: [])
    quota.bind("alice@example.com")
    try:
        assert llm.complete("system", "prompt") is None
        assert billing.public("alice@example.com")["usage"]["ai_calls"] == 0
        # One that is answered still costs one.
        monkeypatch.setattr(llm, "_ask", lambda *a, **k: "an answer")
        assert llm.complete("system", "prompt") == "an answer"
        assert billing.public("alice@example.com")["usage"]["ai_calls"] == 1
    finally:
        quota.bind("")


def test_a_debate_nobody_answered_is_not_filed_as_a_decision(monkeypatch):
    from app.core import llm
    from app.engines import autonomous
    monkeypatch.setattr(llm, "complete", lambda *a, **k: None)
    ws = st.Store()
    out = autonomous.marketing_debate("", store=ws)
    assert out["confidence"] is None and out.get("answered") is False
    assert ws.decisions == []


def test_outreach_from_a_subscriber_is_never_signed_as_the_founder(monkeypatch):
    from app.core import cockpit_scope, llm
    from app.engines import outreach, owner
    monkeypatch.setattr(owner, "subscriber_businesses",
                        lambda: [{"business_name": "Lahore Bakery"}])
    asked = []
    monkeypatch.setattr(llm, "complete",
                        lambda **kw: asked.append(kw.get("system", "")) or None)
    res = {"ok": True, "website": "https://lead.example", "score": 60, "grade": "D",
           "total_findings": 1,
           "findings": [{"id": "title", "severity": "high",
                         "title": "No page title", "detail": "The page has no title."}]}
    out = outreach.draft({"name": "Lead Co"}, res)
    assert "Abdullah" not in out["message"] and "Abdullah" not in asked[0]
    assert out["message"].rstrip().endswith("— Lahore Bakery")
    del cockpit_scope


# -- the price list says only what a subscriber receives ----------------------


def test_no_plan_sells_a_feature_nothing_delivers():
    from app.core import billing
    sold = " | ".join(f for p in billing.PLANS.values() for f in p.features).lower()
    for gone in ("priority model routing", "api access", "custom branding"):
        assert gone not in sold, f"{gone!r} is sold again, and no code delivers it"


def test_content_is_written_in_the_language_asked_for(monkeypatch):
    from app.core import llm
    from app.engines import repurpose
    asked = []
    monkeypatch.setattr(llm, "complete",
                        lambda **kw: asked.append(kw.get("system", "")) or None)
    repurpose.repurpose("opening a second shop", lang="de", store=st.Store())
    assert "Write everything in German." in asked[0]
    assert len(repurpose.LANGUAGES) == 12
    page = _read(_FRONTEND / "components" / "ContentFactory.tsx")
    for code in repurpose.LANGUAGES:
        assert f'["{code}",' in page, f"the content factory does not offer {code}"


def test_history_is_kept_for_as_long_as_the_plan_says():
    """The plans are sold on days of history; it used to be the last 40 checks
    (about ten days) for everyone."""
    from app.engines import client_watch
    now = 1_800_000_000.0
    # Four checks a day for 400 days, oldest first.
    history = [{"ts": now - d * 86400 - h * 21600, "fingerprint": {}}
               for d in range(399, -1, -1) for h in (3, 2, 1, 0)]
    free = client_watch.retain(history, 30, at=now)
    year = client_watch.retain(history, 365, at=now)
    span = lambda rows: round((now - rows[0]["ts"]) / 86400)
    assert 29 <= span(free) <= 30 and 364 <= span(year) <= 365
    # Recent checks in full, older ones thinned to one a day.
    assert len(free) <= client_watch.MAX_HISTORY + 30
    assert len(year) <= client_watch.MAX_HISTORY + 365
    assert free[-1] is history[-1]


# -- the front door and the cockpit ------------------------------------------


def test_signing_up_opens_the_customers_own_cockpit():
    """/join kept its session in a place the cockpit never read, so a new
    customer was sent back to the sign-in page, and "Open your dashboard" led
    to the single-business portal instead of the cockpit they were sold."""
    join = _read(_STATIC / "join.html")
    pricing = _read(_STATIC / "pricing.html")
    assert 'localStorage.setItem("titan_customer", token);' in join
    assert 'localStorage.removeItem("titan_customer_profile");' in join
    assert join.count("rememberSession(TOKEN);") == 2
    assert 'id="r-cockpit"' in join and 'href="/" id="skipToCockpit"' in join
    assert "localStorage.setItem('titan_customer', login.token);" in pricing
    session = _read(_FRONTEND / "lib" / "session.ts")
    assert 'CUSTOMER_KEY = "titan_customer"' in session


def test_nothing_from_a_crawled_site_is_written_as_html_on_join():
    """A finding's title can quote the audited page's own markup."""
    join = _read(_STATIC / "join.html")
    code = re.sub(r"//[^\n]*", "", join)
    assert "esc(f.title || f.id)" in code
    assert 'esc(a.error || "unknown error")' in code
    assert 'esc(a.reason || "Audit skipped.")' in code
    assert "(f.title || f.id) + '</span>'" not in code.replace("esc(f.title || f.id) + '</span>'", "")


def test_the_front_door_shows_sign_in_and_a_failed_demo():
    login = _read(_FRONTEND / "components" / "Login.tsx")
    # Sign-in is a first-class action at the top, not a link under the plans.
    assert login.index('aria-controls="sign-in"') < login.index("plans.map(")
    # A demo that fails says so even when the sign-in form is closed.
    assert "{error && !showSignIn && (" in login
    # Five plans, five columns: none is left alone on a second row.
    assert "lg:grid-cols-5" in login
    assert "Your AI business command centre" in login


def test_signing_out_ends_the_session_on_the_server():
    gate = _read(_FRONTEND / "components" / "AuthGate.tsx")
    assert 'fetch("/api/account/logout", {' in gate
    # The button lives in the header now; it used to float over the figures.
    assert "fixed right-3 top-3" not in gate
    bar = _read(_FRONTEND / "components" / "StatusBar.tsx")
    assert "onSignOut" in bar and "AccountPanel" in bar


def test_an_expired_session_returns_to_sign_in():
    """A cockpit whose session the server no longer knows used to sit on zeros
    and "offline" until someone reloaded it."""
    shell = _read(_FRONTEND / "components" / "CommandCenter.tsx")
    assert "if (res.status === 401 && onSignOut) {" in shell


def test_an_empty_ledger_is_not_a_headline_and_traffic_is_not_a_zero():
    shell = _read(_FRONTEND / "components" / "CommandCenter.tsx")
    assert "First order incoming" not in shell
    assert '"0 — Connect analytics"' not in shell
    assert "not measured yet" in shell


def test_no_screen_renders_a_raw_error_detail():
    """`detail` is an object for a plan or rate limit and a list for a
    validation error; rendering it crashes React."""
    api = _read(_FRONTEND / "lib" / "api.ts")
    assert "export function errorText(" in api
    for name in ("SeoCommand.tsx", "ClientCommand.tsx", "Customers.tsx"):
        src = _read(_FRONTEND / "components" / name)
        assert "errorText(" in src, name
        assert "{ detail?: string }).detail" not in src, name
    assert (_FRONTEND / "app" / "error.tsx").exists(), "no error boundary"


def test_a_subscriber_can_see_their_usage_and_change_their_password():
    panel = _read(_FRONTEND / "components" / "AccountPanel.tsx")
    assert '"/api/account/usage"' in panel and '"/api/account/password"' in panel
    assert "setCustomerToken(body.token)" in panel


def test_a_watch_check_keeps_the_owners_plan_worth_of_history(two_customers, monkeypatch):
    import time
    from app.core import clients
    from app.engines import client_seo, client_watch
    monkeypatch.setattr(client_seo, "audit", lambda *a, **k: {
        "ok": True, "score": 80, "grade": "B", "findings": [], "url": "https://example.com"})
    cid = _business("alice@example.com", website="https://example.com")
    try:
        now = time.time()
        clients.update_raw(cid, watch_history=[
            {"ts": now - d * 86400, "fingerprint": {"reachable": True, "score": 50}}
            for d in range(200, 0, -1)])
        assert client_watch.check_client(cid)["ok"] is not False
        kept = clients.get(cid)["watch_history"]
        oldest_days = (now - kept[0]["ts"]) / 86400
        # Free keeps 30 days: more than the old 40-check window for a daily
        # check, and nothing older than the plan allows.
        assert 29 <= oldest_days <= 30.1
        assert len(kept) > 25
    finally:
        clients.delete_client(cid)


def test_agents_stop_waiting_for_a_business_once_there_is_one(two_customers):
    """They used to say "Waiting for your first business" for ever."""
    from app.core import clients, workspaces
    ws = workspaces.for_account("alice@example.com")
    assert all(r.current_task == workspaces.WAITING for r in ws.agents.values())
    cid = _business("alice@example.com", name="Lahore Bakery")
    try:
        ws = workspaces.for_account("alice@example.com")
        tasks = {r.current_task for r in ws.agents.values()}
        assert len(tasks) == 1 and "Standing by for Lahore Bakery" in tasks.pop()
    finally:
        clients.delete_client(cid)
        from app.core import billing
        billing.detach_client("alice@example.com", cid)
    ws = workspaces.for_account("alice@example.com")
    assert all(r.current_task == workspaces.WAITING for r in ws.agents.values())


def test_3d_labels_cannot_paint_over_a_dialog():
    """The scene's labels have a z-index in the millions; in the page's own
    stacking context they showed through the account and agent dialogs."""
    for name, mount in (("Universe.tsx", "<Scene"), ("AICity.tsx", "<City3D")):
        src = _read(_FRONTEND / "components" / name)
        wrapper = src[:src.index(mount)].rstrip().splitlines()[-2]
        assert "isolate" in wrapper, name


def test_nothing_slides_sideways_on_a_small_phone():
    """Measured at 320 px: these two rows were wider than the screen and took
    the whole cockpit with them."""
    assert 'className="flex flex-wrap gap-2">\n          {PERIODS.map' in _read(
        _FRONTEND / "components" / "ExecutiveCommand.tsx").replace("\r\n", "\n")
    factory = _read(_FRONTEND / "components" / "ContentFactory.tsx")
    assert "min-w-0 flex-1 basis-40" in factory
    css = _read(_FRONTEND / "app" / "globals.css")
    assert re.search(r"html\s*\{\s*overflow-x:\s*clip;", css)
