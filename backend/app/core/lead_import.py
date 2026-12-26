"""Leads from a spreadsheet file.

Reads the CSV the CRM's own download writes, and an ordinary sheet with a
name column and an email, phone or note beside it. Nothing here saves
anything: `read()` turns a file's text into rows and counts, the route shows
those as a preview, and the same text is read again when the person confirms.

Two rules run through it:

  * A file is refused whole when it is too big or has no name column. A
    half-imported sheet is worse than none - nobody can tell which half.
  * A row already in the caller's own pipeline (same name and contact) is
    skipped and counted, so importing the same file twice adds nothing. The
    same name with one e-mail address or phone number in common is the same
    lead too, even when one row has more written beside it.
"""

from __future__ import annotations

import csv
import io
import re
from datetime import datetime, timezone
from typing import Iterable, Optional

# About what a few thousand contacts take. The state file is rewritten whole
# on every save, so one upload must not be able to bloat it.
MAX_BYTES = 200_000
MAX_ROWS = 500
# One account's whole pipeline, counting what is already there.
MAX_LEADS = 5_000

STATUSES = ("new", "contacted", "replied", "won", "lost")
STAGES = ("new", "contacted", "replied", "won")

# Header names, lower-cased. The first group is what the CRM's own download
# writes; the rest are what people call these columns in their own sheets.
_COLUMNS = {
    "name": ("name", "lead", "lead name", "full name", "business",
             "business name", "company", "company name", "organisation",
             "organization", "customer", "client"),
    "first": ("first name", "firstname", "given name"),
    "last": ("last name", "lastname", "surname", "family name"),
    "contact": ("contact",),
    "email": ("email", "e-mail", "email address", "e-mail address", "mail"),
    "phone": ("phone", "phone number", "mobile", "mobile number", "telephone",
              "tel", "cell", "whatsapp"),
    "note": ("note", "notes", "comment", "comments"),
    "source": ("source",),
    "status": ("status",),
    "added": ("added", "created", "created at", "date added"),
    "message": ("first message",),
}


class Refused(ValueError):
    """The file can't be imported, with the reason to show the person."""


def restore(cell: str) -> str:
    """Undo what the download did to a cell that starts like a formula.

    The download puts an apostrophe in front of a cell starting with = + - @
    (or a tab or carriage return), so a spreadsheet shows it as text. Read
    back, that apostrophe is not part of the lead's name or number.
    """
    if len(cell) > 1 and cell[0] == "'" and cell[1] in "=+-@\t\r":
        return cell[1:]
    return cell


def _clean(cell) -> str:
    return " ".join(restore(str(cell or "")).split())


def key(name: str, contact: str) -> tuple:
    """What makes two leads the same one: the name and the contact, as stored,
    whatever the capitals and spacing."""
    return (" ".join((name or "").split()).casefold()[:80],
            " ".join((contact or "").split()).casefold()[:200])


_EMAIL = re.compile(r"[^\s/,;|<>()]+@[^\s/,;|<>()]+")


def ways(contact: str) -> frozenset:
    """Each way of reaching someone that a contact cell holds: the e-mail
    addresses as written, and the phone numbers as their digits, so
    "+44 20 7946 0001" and "+442079460001" are one number."""
    text = (contact or "").casefold()
    found = {m.rstrip(".") for m in _EMAIL.findall(text)}
    for piece in re.split(r"[/,;|]", _EMAIL.sub(" ", text)):
        digits = re.sub(r"\D", "", piece)
        if len(digits) >= 6:
            found.add(digits)
    return frozenset(found)


class _Known:
    """The leads seen so far, asked "is this one of them?"."""

    def __init__(self) -> None:
        self._exact: set = set()
        self._ways: dict = {}

    def add(self, name: str, contact: str) -> None:
        k = key(name, contact)
        self._exact.add(k)
        self._ways.setdefault(k[0], set()).update(ways(contact))

    def has(self, name: str, contact: str) -> bool:
        k = key(name, contact)
        return k in self._exact or bool(ways(contact) & self._ways.get(k[0], set()))


def _delimiter(text: str) -> str:
    """Comma, semicolon or tab: whichever the header row uses most. Excel
    writes semicolons wherever the comma is the decimal mark."""
    first = next((ln for ln in text.splitlines() if ln.strip()), "")
    return max((",", ";", "\t"), key=lambda d: first.count(d))


def _added(cell: str, now: datetime) -> str:
    """The lead's own date when the file carries one that reads as a date and
    isn't in the future; otherwise now. A spreadsheet that reformatted the
    column gets today's date rather than a guess at what it meant."""
    try:
        when = datetime.fromisoformat(cell.strip().replace("Z", "+00:00"))
        if when.tzinfo is None:
            when = when.replace(tzinfo=timezone.utc)
        if when <= now:
            return when.isoformat()
    except (ValueError, AttributeError):
        pass
    return now.isoformat()


def read(text: str, existing: Iterable[dict], now: Optional[datetime] = None) -> dict:
    """Turn a file's text into the rows that would be added, and say what
    happens to every other row. Raises Refused with a reason for a file that
    can't be imported at all.
    """
    now = now or datetime.now(timezone.utc)
    text = (text or "").lstrip("\ufeff")
    if len(text.encode("utf-8", "ignore")) > MAX_BYTES:
        raise Refused(
            f"That file is too big. The most Titan reads in one go is "
            f"{MAX_BYTES // 1000} KB, about {MAX_ROWS} leads. Split it into "
            f"smaller files.")
    if not text.strip():
        raise Refused("That file is empty.")
    if "\x00" in text:
        raise Refused("That is not a text file. Save the sheet as CSV first.")

    try:
        table = [row for row in csv.reader(io.StringIO(text, newline=""),
                                           delimiter=_delimiter(text))
                 if any((c or "").strip() for c in row)]
    except csv.Error:
        raise Refused("That file could not be read as a spreadsheet. Save it "
                      "as CSV and try again.")
    if not table:
        raise Refused("That file is empty.")

    header = [" ".join((h or "").replace("\ufeff", "").split()) for h in table[0]]
    where: dict = {}
    for i, title in enumerate(header):
        for field, names in _COLUMNS.items():
            if title.casefold() in names and field not in where:
                where[field] = i
    if "name" not in where and "first" not in where and "last" not in where:
        shown = ", ".join(h for h in header if h)[:160] or "none"
        raise Refused(
            "The first row has to name the columns, and one of them has to be "
            f"Name. This file's first row reads: {shown}.")

    body = table[1:]
    if len(body) > MAX_ROWS:
        raise Refused(
            f"That file has {len(body)} rows. The most in one file is "
            f"{MAX_ROWS}. Split it into smaller files.")

    def cell(row: list, field: str) -> str:
        i = where.get(field)
        return _clean(row[i]) if i is not None and i < len(row) else ""

    def message(row: list) -> str:
        i = where.get("message")
        return restore(str(row[i] or "")).strip() if i is not None and i < len(row) else ""

    have = [dict(lead) for lead in existing]
    seen, in_file = _Known(), _Known()
    for lead in have:
        seen.add(lead.get("name", ""), lead.get("contact", ""))
    rows, present, repeated, nameless = [], 0, 0, 0
    for row in body:
        name = cell(row, "name") or " ".join(
            p for p in (cell(row, "first"), cell(row, "last")) if p)
        if not name:
            nameless += 1
            continue
        contact = cell(row, "contact") or " / ".join(
            p for p in (cell(row, "email"), cell(row, "phone")) if p)
        if seen.has(name, contact):
            present += 1
            continue
        if in_file.has(name, contact):
            repeated += 1
            continue
        in_file.add(name, contact)
        status = cell(row, "status").lower()
        rows.append({
            "name": name[:80],
            "contact": contact[:200],
            "note": cell(row, "note")[:300],
            "source": (cell(row, "source") or "import").lower()[:30],
            "status": status if status in STATUSES else "new",
            "created_at": _added(cell(row, "added"), now),
            # The drafted message keeps its own line breaks.
            "message": message(row)[:4000],
        })

    if len(have) + len(rows) > MAX_LEADS:
        room = max(0, MAX_LEADS - len(have))
        raise Refused(
            f"A pipeline holds up to {MAX_LEADS} leads and yours has "
            f"{len(have)}, so there is room for {room} more. This file would "
            f"add {len(rows)}.")

    used = sorted(set(where.values()))
    return {
        "rows": rows,
        "total_rows": len(body),
        "new": len(rows),
        "already_present": present,
        "repeated_in_file": repeated,
        "no_name": nameless,
        "columns_read": [header[i] for i in used],
        "columns_ignored": [h for i, h in enumerate(header) if h and i not in used],
    }


def stage_reached(status: str) -> int:
    """How far a lead with this status is known to have got. A lost lead's
    file says nothing about how far it got first, so it counts at the start."""
    return STAGES.index(status) if status in STAGES else 0
