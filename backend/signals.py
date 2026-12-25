import calendar, json, os, re
from pathlib import Path
from datetime import date, timedelta
from decimal import Decimal
import requests
from dotenv import load_dotenv
from dateutil.relativedelta import relativedelta
from word2number import w2n
from jsonschema import Draft202012Validator, ValidationError

ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT.parent / ".env")
schema = json.loads((ROOT / "schema.json").read_text())
validate = Draft202012Validator(schema).validate
models = dict(
    gemini=os.getenv("GEMINI_MODEL", "gemini-3.5-flash"),
    qwen=os.getenv("QWEN_MODEL", "qwen/qwen3.8-27b"),
    deepseek=os.getenv("DEEPSEEK_MODEL", "deepseek-chat"),
)
hindi = dict(ek=1, do=2, teen=3, paanch=5, das=10, pandrah=15, pachaas=50)
words = "|".join(list(w2n.american_number_system)[:28] + ["hundred", "point", *hindi])
num = rf"(?:\d[\d,]*(?:\.\d+)?|(?:{words})(?:[ -](?:{words}))*)"
units = dict(
    lakh=100000,
    lac=100000,
    crore=10000000,
    cr=10000000,
    thousand=1000,
    k=1000,
    million=1000000,
    hazar=1000,
    hazaar=1000,
    rupee=1,
    rs=1,
)
# "a crore" and "half a crore" are amounts; "quarter of a crore" and "a crore and a half" are left for review.
article = r"(?:half an?|(?<!of )(?<!half )an?)(?=\s+(?:lakh|lac|crore)s?\b(?!\s+and\s+(?:a\s+)?(?:half|quarter)))"
money = re.compile(
    rf"(?<!\w)(?:₹\s*|rs\.?\s*|inr\s*)?({num}|{article})\s*({'|'.join(units)})s?\b|(?:₹|rs\.?|inr)\s*({num})\b|\b(\d{{1,3}}(?:,\d{{2,3}})+|\d{{5,}})\b",
    re.I,
)


def number(s):
    s = s.lower().replace(",", "")
    if s[0].isdigit():
        return Decimal(s)
    if s in ("a", "an", "half a", "half an"):
        return Decimal("0.5" if s.startswith("half") else 1)
    return (
        Decimal(hindi[s])
        if s in hindi
        else Decimal(str(w2n.word_to_num(s.replace("-", " "))))
    )


def amounts(s):
    found = []
    end = 0
    for m in money.finditer(s):
        v, u, c, d = m.groups()
        try:
            scale = units.get((u or "").lower(), 1)
            value = int(round(number(v or c or d) * scale))
            text = m[0].strip()
            if found and 1 < scale < found[-1][2] and not s[end : m.start()].strip():
                previous, label, _ = found.pop()
                value += previous
                text = label + " " + text
            found.append((value, text, scale))
            end = m.end()
        except (ArithmeticError, ValueError):
            pass
    return found


def when(s, day):
    try:
        return parse_date(s, day)
    except (ValueError, OverflowError, ArithmeticError):
        return None


def parse_date(s, day):
    s = s.lower()
    if re.search(r"\b(today|tonight|this evening|aaj|sending it now)\b", s):
        return day.isoformat()
    iso = re.search(r"\b20\d\d-\d\d(?:-\d\d)?\b", s)
    if iso:
        date.fromisoformat(iso[0] + ("-01" if len(iso[0]) == 7 else ""))
        return iso[0]
    if re.search(r"\byesterday\b", s):
        return (day - timedelta(1)).isoformat()
    if "tomorrow" in s:
        return (day + timedelta(1)).isoformat()
    if "this week" in s:
        return (day + timedelta((4 - day.weekday()) % 7)).isoformat()
    for i, w in enumerate(calendar.day_name):
        if re.search(r"\blast " + w.lower() + r"\b", s):
            return (day - timedelta((day.weekday() - i) % 7 or 7)).isoformat()
        if re.search(r"\b" + w.lower() + r"\b", s):
            return (day + timedelta((i - day.weekday()) % 7 or 7)).isoformat()
    m = re.search(
        rf"\b(?:(in|after|within|last|next|this) )?({num}|a|an)?\s*(day|week|month|year)s?\b( from now| ago| later| of moving)?",
        s,
    )
    if m and (m[1] or m[4]):
        n = int(number(m[2])) if m[2] and m[2] not in ("a", "an") else 1
        if m[1] == "last" or m[4] == " ago":
            n = -n
        t = day + relativedelta(**{m[3] + "s": n})
        return t.isoformat()[
            : dict(year=4, month=7, week=7 if n < 0 else 10, day=10)[m[3]]
        ]
    y = re.search(r"\b20\d\d\b", s)
    for i, name in enumerate(calendar.month_name[1:], 1):
        m = re.search(
            r"\b(?:(\d{1,2}|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)(?:st|nd|rd|th)? (?:of )?)?"
            + name.lower()
            + r"\b(?: (\d{1,2})\b)?",
            s,
        )
        if m and not (
            name == "May"
            and not m[1]
            and not m[2]
            and re.match(
                r" (?:be|need|want|have|I|i|we|take|decide|change|go|not)\b",
                s[m.end() :],
            )
        ):
            d = m[1] or m[2]
            if d and not d.isdigit():
                d = (
                    "first second third fourth fifth sixth seventh eighth ninth tenth".split().index(
                        d
                    )
                    + 1
                )
            yr = (
                int(y[0])
                if y
                else day.year + int((i, int(d or 31)) < (day.month, day.day))
            )
            return date(yr, i, int(d or 1)).isoformat()[: 10 if d else 7]
    return y[0] if y else None


def check_call(c):
    date.fromisoformat(c["date"])
    for k in ("call_id", "investor_id"):
        if not re.fullmatch(r"[\w-]{1,100}", c[k]):
            raise ValueError("Invalid ID")
    if not c["investor_name"].strip() or not c["turns"]:
        raise ValueError("Missing name or conversation")
    seen = set()
    for t in c["turns"]:
        if (
            type(t["turn"]) != int
            or t["turn"] in seen
            or not t["text"].strip()
            or not isinstance(t["speaker"], str)
        ):
            raise ValueError("Invalid or duplicate turn")
        seen.add(t["turn"])


def verify(c, result):
    validate(result)
    if result["call_id"] != c["call_id"]:
        raise ValueError("Call mismatch")
    turns = {t["turn"]: t["text"] for t in c["turns"]}
    for s in result["signals"]:
        e = s["evidence"]
        if (
            type(e["turn"]) != int
            or not e["quote"].strip()
            or e["quote"] not in turns.get(e["turn"], "")
        ):
            raise ValueError(f"The quote must match turn {e['turn']} word for word")
        if s["type"] == "follow_up" and s["subject"] not in (
            "investor",
            "counsellor",
            "unknown",
        ):
            raise ValueError("Unclear task owner")
        if not s["summary"].strip() or not s["subject"].strip():
            raise ValueError("Missing summary")
        if s["timeframe"] is not None:
            date.fromisoformat((s["timeframe"] + "-01-01")[:10])
        if s["amount_inr"] is not None and (
            type(s["amount_inr"]) != int or s["amount_inr"] < 0
        ):
            raise ValueError("Invalid rupees")
        if re.search(
            r"(?i)\b(recommend\w*|guarantee\w*|assured|buy .*fund|invest in .*fund|risk.free return|will earn|will return|sure shot|fixed return|should invest|best fund|riskless|definitely get|promise.*return|will give you)\b",
            s["summary"],
        ):
            raise ValueError("Summary contains investment advice or assurance")
    return result
