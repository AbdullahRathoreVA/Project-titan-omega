"""Live news headlines from Google News RSS (no API key needed).

Used by Growth Studio's "Latest news" to ground market analysis in today's
headlines. Returns [] on any error so the dashboard keeps working.

Google News is published in editions: one country, one language. A search
only sees the papers of the edition it is sent to, so a bakery in Lyon
asked through the American edition gets American papers. `edition_for`
picks the edition of the business's own country. Every edition below was
asked on 26 Dec 2026 and answered in the language written beside it; one
that Google does not publish (Urdu for Pakistan, English for the Emirates)
is not listed, because Google answers those from another edition without
saying so.
"""

from __future__ import annotations

import os
import re
import ssl
from typing import List, NamedTuple, Optional
from urllib.parse import quote
from xml.etree import ElementTree


class Edition(NamedTuple):
    hl: str          # interface language, e.g. "fr"
    gl: str          # country, e.g. "FR"
    ceid: str        # edition id, e.g. "FR:fr"
    language: str    # the language its headlines are written in, e.g. "fr"
    label: str       # what the screen calls it, e.g. "France, in French"


DEFAULT = Edition("en-US", "US", "US:en", "en", "United States, in English")

_EDITIONS = {
    "US": DEFAULT,
    "GB": Edition("en-GB", "GB", "GB:en", "en", "United Kingdom, in English"),
    "IE": Edition("en-IE", "IE", "IE:en", "en", "Ireland, in English"),
    "CA": Edition("en-CA", "CA", "CA:en", "en", "Canada, in English"),
    "AU": Edition("en-AU", "AU", "AU:en", "en", "Australia, in English"),
    "PK": Edition("en-PK", "PK", "PK:en", "en", "Pakistan, in English"),
    "IN": Edition("en-IN", "IN", "IN:en", "en", "India, in English"),
    "DE": Edition("de", "DE", "DE:de", "de", "Germany, in German"),
    "AT": Edition("de", "AT", "AT:de", "de", "Austria, in German"),
    "CH": Edition("de", "CH", "CH:de", "de", "Switzerland, in German"),
    "FR": Edition("fr", "FR", "FR:fr", "fr", "France, in French"),
    "IT": Edition("it", "IT", "IT:it", "it", "Italy, in Italian"),
    "ES": Edition("es", "ES", "ES:es", "es", "Spain, in Spanish"),
    "MX": Edition("es-419", "MX", "MX:es-419", "es", "Mexico, in Spanish"),
    "NL": Edition("nl", "NL", "NL:nl", "nl", "Netherlands, in Dutch"),
    "BR": Edition("pt-BR", "BR", "BR:pt-419", "pt", "Brazil, in Portuguese"),
    "PT": Edition("pt-PT", "PT", "PT:pt-150", "pt", "Portugal, in Portuguese"),
    "TR": Edition("tr", "TR", "TR:tr", "tr", "Turkey, in Turkish"),
    "RU": Edition("ru", "RU", "RU:ru", "ru", "Russia, in Russian"),
    "JP": Edition("ja", "JP", "JP:ja", "ja", "Japan, in Japanese"),
    "CN": Edition("zh-CN", "CN", "CN:zh-Hans", "zh", "China, in Chinese"),
    "TW": Edition("zh-TW", "TW", "TW:zh-Hant", "zh", "Taiwan, in Chinese"),
    "HK": Edition("zh-HK", "HK", "HK:zh-Hant", "zh", "Hong Kong, in Chinese"),
    "EG": Edition("ar", "EG", "EG:ar", "ar", "Egypt, in Arabic"),
    "AE": Edition("ar", "AE", "AE:ar", "ar", "United Arab Emirates, in Arabic"),
    "SA": Edition("ar", "SA", "SA:ar", "ar", "Saudi Arabia, in Arabic"),
}
# India is read in two languages. English is the default; a trade typed in
# Devanagari is asked through the Hindi edition.
_HINDI = Edition("hi", "IN", "IN:hi", "hi", "India, in Hindi")
_DEVANAGARI = re.compile(r"[\u0900-\u097f]")

# The record holds a country name as a person typed or picked it.
_COUNTRIES = {
    "united states": "US", "united states of america": "US", "usa": "US",
    "us": "US", "america": "US",
    "united kingdom": "GB", "uk": "GB", "gb": "GB", "great britain": "GB",
    "britain": "GB", "england": "GB", "scotland": "GB", "wales": "GB",
    "northern ireland": "GB",
    "ireland": "IE", "canada": "CA", "australia": "AU",
    "pakistan": "PK", "india": "IN",
    "germany": "DE", "deutschland": "DE",
    "austria": "AT", "österreich": "AT", "oesterreich": "AT",
    "switzerland": "CH", "schweiz": "CH", "suisse": "CH", "svizzera": "CH",
    "france": "FR",
    "italy": "IT", "italia": "IT",
    "spain": "ES", "españa": "ES", "espana": "ES",
    "mexico": "MX", "méxico": "MX",
    "netherlands": "NL", "the netherlands": "NL", "nederland": "NL",
    "holland": "NL",
    "brazil": "BR", "brasil": "BR", "portugal": "PT",
    "turkey": "TR", "türkiye": "TR", "turkiye": "TR",
    "russia": "RU", "japan": "JP", "china": "CN", "taiwan": "TW",
    "hong kong": "HK",
    "egypt": "EG", "united arab emirates": "AE", "uae": "AE",
    "saudi arabia": "SA", "ksa": "SA",
}


def edition_for(country: str, text: str = "") -> Edition:
    """The Google News edition for a business in `country`.

    `text` is what will be searched for. A country nobody has an edition
    for here, or no country at all, gets the edition every search used
    before: the United States, in English.
    """
    key = " ".join((country or "").split()).casefold()
    code = _COUNTRIES.get(key) or (key.upper() if key.upper() in _EDITIONS else "")
    if code == "IN" and _DEVANAGARI.search(text or ""):
        return _HINDI
    return _EDITIONS.get(code, DEFAULT)


def _verify():
    bundle = os.getenv("TITAN_CA_BUNDLE") or "/root/.ccr/ca-bundle.crt"
    if os.path.exists(bundle):
        return ssl.create_default_context(cafile=bundle)
    return True


def feed_url(query: str, edition: Optional[Edition] = None) -> str:
    """The search address for `query` in one edition."""
    e = edition or DEFAULT
    return ("https://news.google.com/rss/search?q=" + quote(query)
            + f"&hl={e.hl}&gl={e.gl}&ceid={e.ceid}")


def fetch_headlines(query: str, limit: int = 8,
                    edition: Optional[Edition] = None) -> List[dict]:
    """Return up to ``limit`` recent headlines for ``query``. Never raises.

    Without an edition the search goes where it always went, so the callers
    that aren't about one business's country are unchanged.
    """
    try:
        import httpx

        url = feed_url(query, edition)
        with httpx.Client(
            timeout=10.0, verify=_verify(), trust_env=True, follow_redirects=True
        ) as client:
            resp = client.get(url)
        if resp.status_code != 200:
            return []
        root = ElementTree.fromstring(resp.content)
        out: List[dict] = []
        for item in root.iter("item"):
            title = (item.findtext("title") or "").strip()
            link = (item.findtext("link") or "").strip()
            pub = (item.findtext("pubDate") or "").strip()
            if title:
                out.append({"title": title, "link": link, "published": pub})
            if len(out) >= limit:
                break
        return out
    except Exception:
        return []
