"""Read the city's Major Development Projects report into pipeline/rezonings.csv.

The report is a PDF table with free-text unit counts, so check the CSV after each
refresh. Corrections go in the dictionaries below, never in the CSV itself.
"""
import csv
import re
import sys
import urllib.request
from pathlib import Path

URL = "https://www.burnaby.ca/sites/default/files/acquiadam/2024-08/Major-Development-Projects.pdf"
HERE = Path(__file__).resolve().parent
PDF, CSV = HERE.parent / "raw" / "major-projects.pdf", HERE / "rezonings.csv"
FIELDS = ["rez", "address", "description", "homes", "stage", "status", "date", "partial", "replaced_by", "site", "note"]

HOMES = {  # where the text cannot be summed
    "16-17": (43, "Report lists 43 units and then their breakdown"),
    "20-10": (121, "121 units; '1st responders' is not a count"),
}
REPLACED = {
    "21-36": ("25-12", "Same addresses; the newer application replaces it"),
    "18-49": ("25-23", "Same Dow Avenue lots; read as the newer proposal for the site"),
    "18-32": ("24-23", "The report says the newer application amends this one"),
    "16-54": ("26-07", "Same addresses; read as the newer proposal for the site"),
    "23-03": ("25-04", "Same address and applicant; read as the newer proposal"),
    "23-06": ("25-10", "Council report on 25-10 names 23-06 as the earlier phase 1A application, to be cancelled"),
}
SITES = {  # current lot addresses, where the report still uses an old one
    # Blocks read from the map on the city's public notice of 2025-01-23.
    "23-24": "3501, 3575 Willingdon Av; 3544 Raven Av; 4418 Wolf St",
    "24-13": "3333, 3423, 3599, 3344, 3482 Black Bear Av; 4309, 4383, 4344, 4312, 4380 Salmon St; 3455 Raven Wy; 3511 Raven Av; 4301, 4331 Kwasen Wy; 4408 Canada Wy",
    # Phase 1 is not on that map. These are the remaining small lots of the same subdivision.
    "22-29": "3633, 3683 Willingdon Av; 4428 Kwasen Wy",
    # Assembled lots registered under one new plan where the old numbers were.
    "20-35": "2302, 2310, 2330 Madison Av",
    "23-20": "3608, 3698 Bainbridge Av",
    "22-01": "7232 MacPherson Av",
    "21-16": "5330 Kingsway",
    "20-30": "4711 Hastings St",
    "26-07": "5186 Sidley St",
}
INFILL = {"25-03", "21-41", "20-09", "20-26"}  # existing buildings stay, wholly or partly


def count_homes(text):
    text = re.sub(r"\([^)]*\)", " ", text)
    text = re.sub(r"\bT\d\b|\bG\d\b|\bPH ?\w+|\d+-Storey|\d+ Storey|\d+%", "", text, flags=re.I)
    text = re.sub(r"\d[ -]*\+?[ -]*(bedroom|bdrm)", "", text, flags=re.I)  # "99 1-Bedroom" is 99 homes
    return sum(int(n.replace(",", "")) for n in re.findall(r"\d[\d,]*", text))


def stage_of(status):
    s = status.lower()
    for word, stage in (("final adoption", 4), ("third reading", 3), ("second reading", 2)):
        if word in s:
            return stage
    return 1


def read_rows():
    import pdfplumber
    with pdfplumber.open(PDF) as pdf:
        updated = re.search(r"Updated to (\w+ \d+, \d{4})", pdf.pages[0].extract_text())[1]
        for page in pdf.pages:
            for table in page.extract_tables():
                for cells in table:
                    c = [" ".join((x or "").split()) for x in cells]
                    number = re.search(r"rez ?#\s*(\d\d-\d+[AB]?)", c[3], re.I)
                    if not number:
                        continue
                    if len(c) != 10:
                        raise RuntimeError(f"unexpected table layout at {c[3]}")
                    date = re.search(r"(\d{4}) ?[.-](\d\d)[.-](\d\d)", c[9])
                    rez, homes, note = number[1], count_homes(c[7]) + count_homes(c[8]), ""
                    if rez in HOMES:
                        homes, note = HOMES[rez]
                    replaced, why = REPLACED.get(rez, ("", ""))
                    partial = rez in INFILL or bool(re.search(r"\b(ptn|portions?)\b", c[5], re.I))
                    yield updated, {
                        "rez": rez, "address": c[5], "description": c[6], "homes": homes or "",
                        "stage": stage_of(c[9]), "status": c[9], "date": "-".join(date.groups()) if date else "",
                        "partial": int(partial), "replaced_by": replaced, "site": SITES.get(rez, ""), "note": why or note}


def main():
    if "--offline" not in sys.argv:
        PDF.parent.mkdir(exist_ok=True)
        request = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0"})
        PDF.write_bytes(urllib.request.urlopen(request, timeout=60).read())
    latest, rows = {}, 0
    for updated, r in read_rows():
        rows += 1
        old = latest.get(r["rez"])
        if old is None or r["date"] > old["date"]:  # some applications are listed twice
            latest[r["rez"]] = r
    out = sorted(latest.values(), key=lambda r: r["rez"])
    with CSV.open("w", newline="", encoding="utf-8") as f:
        f.write(f"# Source: City of Burnaby, Major Development Projects, updated to {updated}\n")
        w = csv.DictWriter(f, FIELDS, lineterminator="\n")
        w.writeheader()
        w.writerows(out)
    counted = [r for r in out if r["homes"] and not r["replaced_by"]]
    print(f"{updated}: {rows} rows, {len(out)} applications, {len(counted)} with homes, {sum(r['homes'] for r in counted)} homes")


if __name__ == "__main__":
    main()
