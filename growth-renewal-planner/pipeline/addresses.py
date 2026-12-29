"""Match the free-text addresses in the rezoning report to city lots."""
import re

TYPES = {"AVENUE": "AV", "AVE": "AV", "AV": "AV", "STREET": "ST", "ST": "ST", "ROAD": "RD", "RD": "RD", "DRIVE": "DR",
         "DR": "DR", "BOULEVARD": "BV", "PLACE": "PL", "WAY": "WY", "HIGHWAY": "HY", "HWY": "HY", "HY": "HY", "WY": "WY", "PL": "PL", "PR": "PR", "BV": "BV", "PROMENADE": "PR"}
ORDINALS = {"SIXTH": "6TH", "TENTH": "10TH", "ELEVENTH": "11TH", "EIGHTEENTH": "18TH"}
TYPE = "|".join(sorted(TYPES, key=len, reverse=True))


def street_key(name):
    """Street name in one form. Numbered streets keep their type: 18th St is not 18th Av."""
    words = [ORDINALS.get(w, w) for w in re.sub(r"[^A-Z0-9 ]", " ", name.upper()).split()]
    kind = ""
    while len(words) > 1 and words[-1] in TYPES:
        kind = TYPES[words.pop()]
    if words and words[0][0].isdigit():
        words.append(kind)
    return " ".join(words)


def split_addresses(text):
    """'4120/60/70 Lougheed Highway and 4161 Dawson St' -> [(numbers, ranges, street), ...]"""
    text = re.sub(r"\b(ptn|portions?|of|the|level \d|lots?)\b\.?|&", " ", text, flags=re.I)
    text = re.sub(r"(\d) (?=\d\b)", r"\1", text)  # a number broken over two lines
    pattern = rf"((?:\d{{2,5}}(?!\s*(?:th|st|nd|rd)\b)[\s,/.;-]*(?:and\s+)?)+)((?:\d+(?:th|st|nd|rd)|[A-Za-z]+)(?:\s+[A-Za-z]+)*?)(?:(\s+(?:{TYPE})\b)|(?=\s*[;,.]|\s+and\b|$))"
    for numbers, street, kind in re.findall(pattern, text, flags=re.I):
        singles, ranges, base = [], [], ""
        for a, b in re.findall(r"(\d{2,5})(?:\s*-\s*(\d{4,5}))?", numbers):
            a = base[: len(base) - len(a)] + a if len(a) < len(base) else a
            base = a
            ranges.append((int(a), int(b))) if b else singles.append(int(a))
        yield singles, ranges, street_key(street + kind)


def address_book(addresses):
    book = {}
    for i, text in enumerate(addresses):
        m = re.match(r"(\d+) (.+)", text) if isinstance(text, str) else None
        if m:
            book.setdefault(street_key(m[2]), []).append((int(m[1]), i))
    return book


def match_lots(text, book):
    """Lots for an address string. `book` maps street -> [(number, lot index)].

    Lots are renumbered when a site is assembled, so if no exact number is left the
    nearest number on the same side of the street, up to 60 away, stands in.
    """
    exact, near = set(), set()
    for singles, ranges, street in split_addresses(text):
        lots = book.get(street, [])
        for n in singles:
            hit = {i for m, i in lots if m == n}
            exact |= hit
            side = [(abs(m - n), i) for m, i in lots if m % 2 == n % 2 and abs(m - n) <= 60]
            if not hit and side:
                near.add(min(side)[1])
        for a, b in ranges:
            exact |= {i for m, i in lots if a <= m <= b and m % 2 == a % 2}
    return (sorted(exact), "exact") if exact else (sorted(near), "near") if near else ([], "")
