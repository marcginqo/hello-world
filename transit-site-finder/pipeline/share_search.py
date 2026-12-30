"""Give the other two apps the same address search. Run after build.py here, or after either app rebuilds its own data.

Each app gets a copy of web/search.js and its own web/data/addresses.json, which points every city address at that app's lot.
"""
import json
import shutil
from pathlib import Path

import numpy as np
import shapely

ROOT = Path(__file__).resolve().parents[2]
HERE = ROOT / "transit-site-finder"
# Lot file, and where each row keeps its longitude and latitude
APPS = {"growth-renewal-planner": ("parcels.json", 8, 9), "flood-risk-explorer": ("lots.json", 1, 2)}
METRES = np.array([72_900, 111_200])  # per degree in Burnaby
SAME = 2  # metres. Addresses and lots use the same point, so a match is within rounding


def key(address):
    """'4801 Kingsway' and '6450 Telford Avenue' or 'Telford Av': the number and the name without its type."""
    number, *name = address.lower().split()
    name = [w for w in name if w not in ("n", "s", "e", "w")]
    return number, " ".join(name[:-1] or name)


def main():
    streets = json.loads((HERE / "web/data/addresses.json").read_text())
    at = np.array([row[2:] for _, rows in streets for row in rows])
    names = [f"{row[0]} {name}" for name, rows in streets for row in rows]
    for app, (file, x, y) in APPS.items():
        lots = json.loads((ROOT / app / "web/data" / file).read_text())
        spot = np.array([[r[x], r[y]] for r in lots])
        same = {}
        for i, r in enumerate(lots):
            if r[0]:
                same.setdefault(key(r[0]), []).append(i)
        (_, lot), distance = shapely.STRtree(shapely.points(spot * METRES)).query_nearest(shapely.points(at * METRES), return_distance=True, all_matches=False)
        # Homes stacked above malls and towers have no lot of their own. Use a lot with the same address close by, or none at all:
        # the nearest lot can be across the street, on another pipe.
        for i in np.flatnonzero(distance > SAME):
            near = [k for k in same.get(key(names[i]), []) if np.hypot(*((spot[k] - at[i]) * METRES)) < 250]
            lot[i] = near[0] if near else -1
        print(f"{app}: {len(at)} addresses, {(lot < 0).sum()} with no lot")
        ids = iter(lot.tolist())
        rows = [[name, [[row[0], k] if (k := next(ids)) >= 0 else [row[0], -1, *row[2:]] for row in numbers]] for name, numbers in streets]
        text = "[\n" + ",\n".join(json.dumps(r, separators=(",", ":")) for r in rows) + "\n]\n"
        (ROOT / app / "web/data/addresses.json").write_text(text, encoding="utf-8")
        shutil.copyfile(HERE / "web/search.js", ROOT / app / "web/search.js")


if __name__ == "__main__":
    main()
