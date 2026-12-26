"""Headlines about people being hurt, in the twelve languages Titan writes in.

A subscriber can draft a post from a news headline. A model asked for a
caption writes one: given a fatal accident at a bakery it produced a
cheerful invitation to stop by. So the headline is checked here, in code,
before any AI call, and a headline about death, injury, violence or disaster
gets no draft.

The first list was English only, and a bakery in Lahore, Madrid or Berlin
reads its trade news in its own language. This covers the same twelve
languages as the content factory (`engines/repurpose.LANGUAGES`); a test
fails when a language is added there and not here.

It is a word list, not understanding. It refuses a harmless headline now
and then (a "price war"), which costs a click; the other mistake costs a
business its name. Words that mean something ordinary in trade news are
left out or fenced, each with the headline that showed why:

  * a headline's language isn't known, so every list runs on every
    headline, and a word has to be safe in all twelve: German "die" and
    "war", English "tote" and "brand", French "sel", Turkish "seller";
  * Arabic "سيولة" (liquidity) starts with "سيول" (floods), "مصابيح" (lamps)
    with "مصاب" (injured), and "محادثات" (talks) contains "حادث" (accident);
  * Hindi "अमृत" contains "मृत" (dead), Urdu "تلاش" (search) contains "لاش"
    (corpse), Japanese "殺到" (a rush of orders) and Chinese "秒杀" (a flash
    sale) are written with the character for killing.

The first lists were written from a dictionary. Once the news watch read
each country's own papers they were run on real headlines, searched for
trouble on purpose, and let a fire through in most languages: papers write
"arde la panadería", "prend feu", "сгорела", "लगी आग", "6死3伤", none of
which is the dictionary's word for a fire. Those are in now, each beside
the headline it came from. It is still a word list and it will still miss.
"""

from __future__ import annotations

import re
import unicodedata

# Arabic vowel marks, the stretching stroke, zero-width characters and the
# dot a capital Turkish I leaves behind when lower-cased. None of them
# changes what a word is.
_NOISE = re.compile("[\u064b-\u065f\u0670\u0640\u200b-\u200f\u2060\ufeff\u0307]")

# One spelling for letters that Arabic and Urdu keyboards type differently,
# and for the Turkish dotless i (a headline in capitals loses the difference).
# The two letters h are kept apart on purpose: Arabic "هجوم" is an attack and
# Urdu "ہجوم" is a crowd of shoppers.
_SAME = str.maketrans({
    "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا",
    "ي": "ی", "ى": "ی", "ك": "ک",
    "ı": "i",
})


def _fold(text: str) -> str:
    """The same word always spelled the same way: one Unicode form, no
    capitals, no vowel marks."""
    text = unicodedata.normalize("NFKC", text or "").casefold()
    return _NOISE.sub("", text).translate(_SAME)


# Where a word starts and ends, per script. `\b` is wrong for Hindi (a vowel
# sign is not a "word character", so it sees a boundary inside every word)
# and for Arabic, which writes "and", "the", "in" and "for" onto the front of
# the next word.
_LATIN = (r"(?<!\w)", r"(?!\w)")
_DEVANAGARI = (r"(?<![\u0900-\u097f])", r"(?![\u0900-\u097f])")
_URDU = (r"(?<![\u0600-\u06ff])", r"(?![\u0600-\u06ff])")
_ARABIC = (r"(?<![\u0600-\u06ff])(?:[\u0648\u0641])?"
           r"(?:\u0644\u0644|\u0627\u0644|[\u0628\u0644\u06a9](?:\u0627\u0644)?)?",
           r"(?![\u0600-\u06ff])")
_ANYWHERE = ("", "")       # Chinese and Japanese put no spaces between words


def _words(script: tuple, *terms: str) -> re.Pattern:
    """One pattern from a list of words. A word ending in `*` may carry an
    ending (plural, case, tense); without it the word has to end there. A
    space matches any run of spaces."""
    lead, trail = script
    parts = []
    for term in terms:
        open_ended = term.endswith("*")
        body = r"\s+".join(re.escape(w) for w in _fold(term.rstrip("*")).split())
        parts.append(body if open_ended or script is _ANYWHERE else body + trail)
    return re.compile(lead + "(?:" + "|".join(parts) + ")")


def _raw(pattern: str) -> re.Pattern:
    """A hand-written pattern, with its letters spelled the way `_fold`
    spells the headline. Written in lower case."""
    return re.compile(unicodedata.normalize("NFKC", pattern).translate(_SAME))


_PATTERNS: dict = {
    # The original list, with its fences: "explo" also began "explore" and
    # the French "exploitation" (operating profit); "rape" began "rapeseed";
    # a "die" is also a tool (die casting); a "shoot" is also a photo shoot;
    # "bomba" is a heat pump in Spanish and a fuel pump in Portuguese, and
    # Bombay is a city with a bakery named after it.
    "en": [re.compile(
        r"\b(kill(s|ed|ing)?|died|dead|deaths?|fatal\w*|injur\w*|wound\w*|"
        r"explo[ds]\w*|blast|fires?|crash\w*|(?<!photo )(?<!photo-)(?<!video )shoot\w*|"
        r"shot|murder\w*|attack\w*|"
        r"stabb\w*|rape(?!seed)\w*|abus\w*|suicide|flood\w*|earthquake|traged\w*|"
        r"victims?|funeral|"
        r"bomb(?!ay\b)(?!as?\s+de\s+(?:calor|agua|água|gasolina|combust\w+|vac[ií]o|vácuo|insulina)\b)\w*|"
        r"terror\w*|kidnap\w*|drown\w*|outbreak|poison\w*|"
        # From the papers themselves: a bakery "targeted by arson", shops
        # "gutted", a "riot", a "blaze" (a blazer is a jacket).
        r"arson\w*|gutted|riots?|rioting|blazes?|collisions?|militants?|"
        r"hospitali[sz]ed|unconscious)\b")],
    "es": [_words(
        _LATIN, "muert*", "muere", "mueren", "murió", "murieron", "fallec*",
        "mató", "mataron", "asesin*", "herido", "heridos", "herida", "heridas",
        "incendio*", "tiroteo*", "balacera*", "apuñal*", "violada", "violado",
        "inundaci*", "terremoto*", "sismo", "víctima*", "secuestr*", "ahogad*",
        "envenen*", "brote de", "epidemia*", "accidente*", "guerra*",
        "atentado*", "masacre*", "mortal", "mortales", "ataque*",
        # How the Spanish papers say a bakery burned: "arde la panadería",
        # "se incendió el techo", "tres intoxicados por humo".
        "arde", "ardió", "ardiendo", "incendi*", "intoxicad*"),
        # "a fuego lento" is how a stew is cooked.
        _raw(r"(?<!\w)(?<!a )(?<!al )fuego(?!\w)(?!\s+lento)")],
    "pt": [
        _words(
            _LATIN, "morto", "mortos", "morta", "mortas", "morreu", "morrem",
            "morreram", "falec*", "ferido", "feridos", "ferida", "feridas",
            "incêndio*", "tiroteio*", "homicíd*", "homicid*", "esfaque*",
            "estupr*", "enchente*", "inundaç*", "inundac*", "tragédia*",
            "vítima*", "velório*", "sequestr*", "afogad*", "acidente*",
            "massacre*", "surto de", "em chamas"),
        # "fogo em câmara fria de padaria". Fogo de Chão is a steakhouse and
        # meat is grilled "no fogo".
        _raw(r"(?<!\w)(?<!no )(?<!ao )fogo(?!\w)"
             r"(?!\s+(?:de\s+ch[aã]o|brando|baixo|alto|lento))"),
        # The same spelling as the French, so the same fence: "morte-saison".
        _raw(r"(?<!\w)mortes?(?![\w-])"),
    ],
    "fr": [
        _words(
            _LATIN, "mort", "morts", "meurt", "meurent", "décès", "décéd*",
            "tué", "tuée", "tués", "tuées", "tuent", "blessé*", "incendie*",
            "fusillade*", "meurtre*", "assassin*", "attentat*", "poignard*",
            "viol", "viols", "inondation*", "séisme*", "tremblement de terre",
            "tragédie*", "victime*", "obsèques", "funérailles", "guerre*",
            "enlèvement*", "noyade*", "noyé*", "empoisonn*", "épidémie*",
            "mortel*", "agression*",
            # "Feu dans une boulangerie", "une boulangerie prend feu". Not
            # the bare word: bread is baked "au feu de bois".
            "prend feu", "prennent feu", "pris feu", "prendre feu", "en feu",
            "feu dans", "le feu prend", "par un feu", "coup de feu",
            "coups de feu", "incendié*", "en cendres", "évacué*", "secouru*",
            "brûlure*", "percute", "percuté*"),
        # Customers "gravement brûlés"; a "crème brûlée" is a dessert.
        _raw(r"(?<!cr[eè]me )(?<!\w)br[uû]l[eé](?:e|s|es)?(?!\w)"),
        # "morte-saison" is the off season, which shops write about.
        _raw(r"(?<!\w)mortes?(?![\w-])"),
    ],
    "de": [_words(
        _LATIN, "getötet*", "tödlich*", "todes*", "stirbt", "starb", "starben",
        "gestorben*", "verstorben*", "verletzt*", "schwerverletzt*",
        "großbrand*", "brände*", "brandstiftung*", "feuer", "unfall", "unfalls",
        "unfälle*", "verkehrsunfall*", "absturz*", "abgestürzt*", "schießerei*",
        "schüsse*", "erschossen*", "mord", "morde", "mordfall*", "ermordet*",
        "mörder*", "anschlag", "anschläge*", "terroranschlag*", "angriff*",
        "messerattacke*", "messerangriff*", "erstochen*", "vergewaltig*",
        "missbrauch*", "suizid*", "selbstmord*", "hochwasser*",
        "überschwemmung*", "erdbeben*", "tragödie*", "opfer", "todesopfer*",
        "beerdigung*", "beisetzung*", "trauerfeier*", "krieg", "kriege",
        "krieges", "kriegs*", "entführ*", "ertrunken*", "ertrank*",
        "ertrinken*", "vergift*", "seuche*", "amok*", "leiche", "leichen",
        "flammen", "brandanschlag*", "verbrennung*",
        # A car through the shop front: "rast in Restaurant", "kracht mit
        # Golf GTI in Restaurant-Fassade", a guest "im künstlichen Koma".
        "rast in", "raste in", "kracht in", "kracht mit", "krachte in",
        "koma", "verfolgungsjagd*"),
        # A fire is named by what burned: Kellerbrand, Zimmerbrand,
        # Dachstuhlbrand. An English "rebrand" is too short to match and a
        # "firebrand" is fenced.
        _raw(r"(?<!\w)(?!fire)\w{4,}brand(?:es|s)?(?!\w)")],
    "tr": [_words(
        _LATIN, "öldü*", "ölü", "ölüm*", "ölen", "hayatını kaybet*",
        "can verdi", "can kaybı", "yaralı*", "yaralan*", "patlama*",
        "yangın*", "kazası*", "kazada", "saldırı*", "cinayet*", "intihar*",
        "deprem*", "sel felaket*", "sel baskın*", "selde", "savaş*", "terör*",
        "tecavüz*", "kaçırıldı", "fidye", "boğul*", "zehirlen*", "cenaze*",
        "şehit*", "facia*", "katliam*",
        # "korkunç kaza", "alevlere teslim oldu", "fırını kurşunlayanlar".
        # Only the whole word "kaza": "kazandı" is "won" and "kazanç" profit.
        "kaza", "kazalar*", "kazaya", "kazayı", "alevler*", "alev aldı",
        "kurşunla*", "çarpış*", "takla at*")],
    "ru": [
        _words(
            _LATIN, "погиб*", "гибел*", "смерт*", "умер", "умерла", "умерли",
            "убит*", "убий*", "ранен*", "пожар*", "дтп", "катастроф*",
            "крушени*", "стрельб*", "теракт*", "террор*", "нападени*",
            "жертв*", "наводнени*", "землетрясени*", "похорон*", "война",
            "войны", "войне", "войну", "войной", "бомб*", "самоубий*",
            "изнасилован*", "похищен*", "утону*", "отравлен*", "трагеди*",
            # "сгорела пекарня", "пекарня загорелась", "есть пострадавший".
            # Not "загорел*": "загорелые" are people with a tan.
            "сгорел*", "загорелась", "загорелся", "загорелось", "загорелись",
            "горел", "горела", "горело", "горели", "горит", "возгорани*",
            "пострада*", "мертв*", "мёртв*", "из огня", "в огне"),
        # "взрывной рост" is explosive growth; a "взрыв" is an explosion.
        _raw(r"(?<!\w)взрыв(?!н)\w*"),
    ],
    "hi": [_words(
        _DEVANAGARI, "मौत*", "मृत्यु*", "मृत", "मृतक*", "मारे गए", "मारा गया",
        "मारी गई", "हत्या*", "आत्महत्या*", "घायल*", "विस्फोट*", "धमाके में",
        "बम धमाक*", "ब्लास्ट*", "आग लग*", "आग से", "आगजनी*", "भीषण आग",
        "हादस*", "दुर्घटना*", "गोलीबारी*", "गोली मार*", "हमला*", "हमले*",
        "हमलों*", "बलात्कार*", "दुष्कर्म*", "रेप", "बाढ़*", "भूकंप*", "त्रासदी*",
        "पीड़ित*", "अंतिम संस्कार", "युद्ध*", "बम", "आतंक*", "अपहरण*",
        "डूबने से", "डूबकर", "जहर*", "ज़हर*", "शव", "शवों", "निधन*", "लाश*",
        "महामारी*", "नरसंहार*", "शहीद*", "जान गंवा*",
        # The papers put the verb first: "बेकरी में लगी आग", "दुकान में आग".
        "लगी आग", "में आग", "आग का", "भड़की आग", "आग भड़क*", "अग्निकांड*",
        "झुलस*", "जलकर", "राख", "बेहोश*")],
    "ur": [
        _words(
            _URDU, "ہلاک*", "جاں بحق", "جان بحق", "جاںبحق", "موت", "اموات",
            "زخمی*", "آتشزدگی*", "آتش زدگی", "آگ لگ*", "حادثہ", "حادثے",
            "حادثات", "فائرنگ*", "قتل*", "مقتول*", "حملہ", "حملے", "حملوں",
            "ریپ", "عصمت دری", "خودکش*", "سیلاب*", "زلزلہ", "زلزلے", "سانحہ",
            "سانحے", "جنازہ", "جنازے", "تدفین*", "بم", "بمباری*", "گولہ باری",
            "دہشت*", "اغوا", "ڈوبنے سے", "ڈوب کر", "زہریل*", "زہر خور*",
            "لاش", "لاشیں", "لاشوں", "شہید*", "انتقال کر", "وفات", "چل بسے",
            "چل بسا", "چل بسی", "گولی مار*", "وبا", "وبائی*"),
        # "دھماکے دار" and "دھماکہ خیز" are what a sale is called.
        # "جنگ" (war) is left out: it is also the name of the country's
        # largest newspaper, which Google News writes at the end of every
        # one of its headlines.
        _raw(r"(?<![\u0600-\u06ff])دھماک(?!ے\s*دار|ہ\s*خیز)"),
    ],
    "ar": [_words(
        _ARABIC, "مقتل*", "قتلى", "قتيل*", "قتل", "يقتل", "تقتل", "قتلوا",
        "وفاة", "وفاه", "وفيات", "مصرع*", "حتفه", "حتفهم", "جرحى", "جريح*",
        "مصاب", "مصابا", "مصابة", "مصابين", "مصابون", "إصابة", "إصابات",
        "أصيب*", "انفجار*", "تفجير*", "حريق*", "حرائق*", "حادث*", "حوادث*",
        "اصطدام*", "تحطم طائرة", "تحطم الطائرة", "تحطم مروحية", "إطلاق نار",
        "إطلاق النار", "بالرصاص", "هجوم*", "هجمات*", "عملية طعن", "اغتصاب*",
        "انتحار*", "فيضان*", "سيول", "زلزال*", "مأساة", "مأساوي*", "ضحايا*",
        "ضحية*", "جنازة", "تشييع*", "حرب", "حروب", "قنبلة", "قنابل*",
        "إرهاب*", "اختطاف*", "غرق", "غرقا", "غريق*", "تسمم*", "وباء",
        "تفشي*", "موت", "جثة", "جثث", "جثمان*", "شهيد*", "شهداء*",
        "استشهاد*", "مجزرة", "مذبحة", "دهس*",
        # "إضرام النيران داخل مخبز", "حالات اختناق", "متوفياً داخل منزله".
        # "توفي" ends there: "توفير" is supplying bread.
        "نيران", "إضرام*", "اختناق*", "حروق", "متوفى", "متوفيا", "متوفية",
        "توفي", "توفيت")],
    "zh": [
        _words(
            _ANYWHERE, "死亡", "身亡", "遇难", "遇難", "丧生", "喪生", "遇害",
            "罹难", "罹難", "致死", "死者", "受伤", "受傷", "伤亡", "傷亡",
            "重伤", "火灾", "火災", "起火", "洪灾", "洪災", "枪击", "槍擊",
            "袭击", "襲擊", "谋杀", "謀殺", "杀害", "凶杀", "兇殺", "枪杀",
            "槍殺", "自杀", "恐袭", "恐襲", "恐怖分子", "车祸", "車禍", "坠毁",
            "墜毀", "坠机", "墜機", "绑架", "綁架", "溺水", "溺亡", "战争",
            "戰爭", "葬礼", "葬禮", "炸弹", "炸彈", "遗体", "遺體", "尸体",
            "屍體", "强奸", "強姦", "性侵", "瘟疫", "惨案", "慘案", "屠杀",
            "屠殺", "砍伤", "砍傷", "刺伤", "刺傷", "遇刺", "空难", "空難",
            "矿难", "礦難", "交通事故", "地震", "洪水",
            # "餐厅爆燃致17死3伤", "老板被烧伤", "6人命丧火海". Not "大火"
            # or "爆火": that is how a shop that went viral is described.
            "烧伤", "燒傷", "火海", "失火", "火警", "爆燃", "撞亡", "坍塌",
            "命丧", "命喪", "纵火", "縱火", "杀人", "烧毁", "燒毀", "住院"),
        # "6死3伤": the count is written straight onto the word.
        _raw(r"[0-9一二三四五六七八九十两兩]\s*人?[死伤傷]"),
        # "爆炸性增长" is explosive growth and "中毒性" is how a snack is
        # praised; a "爆炸" is an explosion and "中毒" a poisoning.
        _raw(r"爆炸(?![性式])|中毒(?!性)"),
    ],
    "ja": [
        _words(
            _ANYWHERE, "死亡", "死去", "死者", "死傷", "急死", "事故死", "水死",
            "焼死", "殺害", "殺傷", "刺殺", "射殺", "負傷", "重傷",
            "軽傷", "重体", "けが人", "怪我人", "爆破", "火災", "火事", "地震",
            "津波", "洪水", "銃撃", "発砲", "襲撃", "通り魔", "自殺", "墜落",
            "衝突事故", "誘拐", "溺れ", "食中毒", "戦争", "葬儀", "爆弾", "遺体",
            "犠牲者", "被害者", "暴行", "強姦", "虐待", "訃報"),
        # "爆発的" is how a best-seller sells and "殺人的" how a busy week is
        # described; "テロワール" is wine, "テロップ" a caption, "ステロイド"
        # a medicine.
        _raw(r"爆発(?!的)|殺人(?!的)|(?<!ス)テロ(?!ワール|ップ)"),
    ],
}

# Words that are only about people being hurt in one language, and ordinary
# in another: English "die", "dies" and "war" are the German for "the",
# "this" and "was"; German "tot", "tote", "Tod" and "Brand" are an English
# child, a bag, a name and what a marketer calls a label.
_ENGLISH_ONLY = re.compile(
    r"\b(?:die(?![\s-]*(?:cast\w*|cut\w*|makers?)\b)|dies|war)\b")
_GERMAN_ONLY = re.compile(
    r"(?<!\w)(?:tot|tote|toter|toten|tod|"
    # A fire, unless it is the English word German marketing borrowed.
    r"(?<!employer )(?<!personal )brand(?![\s-]*(?:manag\w+|marketing|awareness|"
    r"safety|identity|story|stories|strateg\w+|experience|ambassador\w*|"
    r"building|purpose|relaunch|design|content|value|equity|new|eins|book|"
    r"voice|love)\b))(?!\w)")

_GERMAN_WORDS = re.compile(
    r"(?<!\w)(?:der|das|und|ist|sind|mit|für|ein|eine|einen|einem|einer|"
    r"dem|zum|zur|im|auf|nicht|sich|bei|wird|nach|über|aus|"
    r"auch|wie|neue|neuer|neues|neuen)(?!\w)|[äöü]")
# A German noun is written with a capital, and so is the article that opens a
# sentence: "Die Preise steigen", "kauft die Firma".
_GERMAN_SHAPE = re.compile(r"^\s*Die\s|\b(?:die|der|das)\s+[A-ZÄÖÜ][a-zäöüß]")


def _reads_german(headline: str, folded: str) -> bool:
    return bool(_GERMAN_WORDS.search(folded) or _GERMAN_SHAPE.search(headline))


def languages() -> tuple:
    """The languages the check covers."""
    return tuple(_PATTERNS)


def hits(headline: str, language: str = "") -> set:
    """Which languages' lists this headline trips. Empty for ordinary news.

    `language` is the language of the edition the headline came from, when
    the caller knows it. Only German changes anything: "Brand in Eisbergen"
    has no other German word in it to be recognised by, and "Restaurants,
    die am Heiligen Abend offen haben" reads as an English "die" without it.
    """
    headline = headline or ""
    folded = _fold(headline)
    german = language == "de" or _reads_german(headline, folded)
    found = set()
    for code, patterns in _PATTERNS.items():
        if any(p.search(folded) for p in patterns):
            found.add(code)
    if german and _GERMAN_ONLY.search(folded):
        found.add("de")
    if not german and _ENGLISH_ONLY.search(folded):
        found.add("en")
    return found


def is_sensitive(headline: str, language: str = "") -> bool:
    """True for a headline about people being hurt, in any of the twelve."""
    return bool(hits(headline, language))
