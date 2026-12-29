"""Turn the raw city layers into the compact files the web app loads.

Everything a user can change in the app is computed in the browser (web/model.js).
This step only does the slow, fixed work: joins, network topology and overlaps.
"""
import csv
import datetime
import json
import re
import warnings
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
from shapely.geometry import Point

from addresses import address_book, match_lots

warnings.filterwarnings("ignore", category=UserWarning)
ROOT = Path(__file__).resolve().parent.parent
RAW, OUT = ROOT / "raw", ROOT / "web" / "data"
OLD_WATER = ["CI", "CIC", "ACP", "ACC", "AC"]  # cast iron and asbestos cement
WATER_DISTANCES = [10, 15, 25]  # metres
NON_RES = ["Industrial", "Commercial", "Institutional and Public", "Public School",
           "Commercial-Industrial", "Commercial-Strata", "Commercial-Institutional", "Institutional"]
# OCP designation -> code used by the app. Order is lowest to highest density.
DESIGNATIONS = [
    ("Small-scale Multi-unit Housing - up to 4", "S4"),
    ("Small-scale Multi-unit Housing - up to 6", "S6"),
    ("Townhouse", "TH"),
    ("Low-Rise Apartment 1", "L1"),
    ("Low-Rise Apartment 2 - 6", "L2"),
    ("Low-Rise Apartment 2 - 8", "L3"),
    ("Mid-Rise Apartment 1", "M1"),
    ("Mid-Rise Apartment 2", "M2"),
    ("High-Rise Apartment 1", "H1"),
    ("High-Rise Apartment 2", "H2"),
]


def read(name):
    g = gpd.read_file(RAW / f"{name}.geojson").set_crs(26910, allow_override=True)
    return g[g.geometry.notna() & ~g.geometry.is_empty].reset_index(drop=True)


def polygons(name):
    g = read(name)
    g["geometry"] = g.geometry.make_valid()
    return g


def points(geoms, **cols):
    return gpd.GeoDataFrame(cols, geometry=geoms, crs=26910)


def first_match(left, right, columns):
    """Attributes of the first polygon in `right` containing each point in `left`."""
    j = gpd.sjoin(left, right[[*columns, "geometry"]], predicate="within")
    return j[~j.index.duplicated()].reindex(left.index)[columns]


def designation_rank(*descriptions):
    """Highest-density residential designation among the base and overlay uses, or -1."""
    best = -1
    for text in descriptions:
        for i, (prefix, _) in enumerate(DESIGNATIONS):
            if isinstance(text, str) and text.startswith(prefix):
                best = max(best, i)
    return best


def load_mains():
    m = pd.concat([read("san").assign(kind="S"), read("comb").assign(kind="C")], ignore_index=True)
    m = m[m.SERVSTAT == "I"].explode(index_parts=False)
    m = m[~m.index.duplicated()].reset_index(drop=True)
    m["year"] = pd.to_datetime(pd.to_numeric(m.INSTDATE), unit="ms").dt.year
    up, down = pd.to_numeric(m.UPSELEV), pd.to_numeric(m.DWNELEV)
    m["length"] = m.length
    from_inverts = ((up - down) / m.length).where((up > 0) & (down > 0) & (up > down) & (m.length > 5))
    recorded = pd.to_numeric(m.SLP)
    m["slope"] = from_inverts.fillna(recorded.where(recorded > 0)).clip(0.001, 0.3)
    return m


def link_downstream(m):
    """Index of the next main for each main. Where flow can split, follow the larger pipe."""
    starts = {}
    size = m.PIPEDIAM.fillna(0)
    for i, (node, dia) in enumerate(zip(m.UNITID, size)):
        if isinstance(node, str) and node.strip() and (node not in starts or dia > size[starts[node]]):
            starts[node] = i
    down = [starts.get(n, -1) if isinstance(n, str) else -1 for n in m.UNITID2]
    # Break any loop so that every trace ends.
    state = [0] * len(down)
    for i in range(len(down)):
        path, j = [], i
        while j >= 0 and state[j] == 0:
            state[j] = 1
            path.append(j)
            j = down[j]
        if j >= 0 and state[j] == 1:
            down[path[-1]] = -1
        for k in path:
            state[k] = 2
    return down


def connect_parcels(p, m):
    """Main serving each parcel: the city's service lines first, nearest main as a fallback."""
    v = pd.concat([read("svc"), read("csvc")], ignore_index=True)
    v = v[(v.SERVSTAT == "I") & (v.geom_type == "LineString")].reset_index(drop=True)
    ends = [points([Point(g.coords[k]) for g in v.geometry]) for k in (0, -1)]
    near = []
    for e in ends:
        j = gpd.sjoin_nearest(e, m[["geometry"]], max_distance=0.5, distance_col="d")
        near.append(j[~j.index.duplicated()].reindex(e.index))
    use_start = near[0].d.fillna(9) < near[1].d.fillna(9)
    main = near[0].index_right.where(use_start, near[1].index_right)
    far = points(np.where(use_start, ends[1].geometry, ends[0].geometry), m=main)[main.notna()]
    hit = gpd.sjoin_nearest(far, p[["geometry"]], max_distance=3)
    service = hit.groupby("index_right").m.agg(lambda x: x.value_counts().index[0])
    n = gpd.sjoin_nearest(points(p.representative_point()), m[["geometry"]], max_distance=120)
    nearest = n[~n.index.duplicated()].index_right
    out = service.reindex(p.index)
    return out.fillna(nearest).fillna(-1).astype(int), out.notna()


def load_parcels(m):
    p = polygons("parcels")
    p = p[(p.area > 50) & (p.AIR_SPACE != "Y")].reset_index(drop=True)
    inside = points(p.representative_point())
    lu = first_match(inside, polygons("ocp"), ["LUDESC1", "LUDESC2"])
    p["rank"] = [designation_rank(a, b) for a, b in zip(lu.LUDESC1, lu.LUDESC2)]
    p["lu"] = lu.LUDESC1.fillna("")

    b = polygons("bldg")
    height = b.HEIGHT.where(b.HEIGHT > 0, b.HEIGHT_2018).clip(lower=0).fillna(3)
    # Floor area from footprint and height; low sheds and carports count as zero.
    b["gfa"] = b.area * np.maximum(1, np.round(height / 3)) * (height >= 2.4)
    use = b.BUILDING_USE.fillna("")
    for col, mask in (("res", use.str.startswith("Residential")), ("nonres", use.isin(NON_RES))):
        c = b[mask]
        j = gpd.sjoin(points(c.representative_point(), gfa=c.gfa.values), p[["geometry"]], predicate="within")
        p[col] = j.groupby("index_right").gfa.sum().reindex(p.index).fillna(0)
    p["main"], p["by_service"] = connect_parcels(p, m)
    return p


def load_applications(p):
    """Active rezoning applications with a home count, matched to lots."""
    path = Path(__file__).resolve().parent / "rezonings.csv"
    with path.open(encoding="utf-8") as f:
        source = f.readline().removeprefix("# Source: ").strip()
        rows = list(csv.DictReader(f))
    book = address_book(p.ADDRESS)
    out, skipped = [], {"noCount": 0, "replaced": 0, "notLocated": 0}
    for r in rows:
        if r["replaced_by"]:
            skipped["replaced"] += 1
            continue
        if not r["homes"]:
            skipped["noCount"] += 1
            continue
        lots, how = match_lots(r["site"] or r["address"], book)
        if not lots:
            skipped["notLocated"] += 1
            print("not located:", r["rez"], r["address"])
            continue
        out.append([r["rez"], r["address"], r["description"], int(r["homes"]), int(r["stage"]), r["status"],
                    r["date"], int(r["partial"]), int(how == "exact"), lots])
    return out, {"source": source, "total": len(rows), "used": len(out), **skipped}


def tidy(text):
    """Title case that leaves 11th as 11th."""
    return re.sub(r"(\d)(St|Nd|Rd|Th)\b", lambda x: x[1] + x[2].lower(), text.title())


def write_rows(name, rows):
    """A JSON array with one record per line, so the files diff and stream sensibly."""
    body = ",\n".join(json.dumps(r, separators=(",", ":"), ensure_ascii=False, allow_nan=False) for r in rows)
    (OUT / name).write_text(f"[\n{body}\n]\n", encoding="utf-8")
    print(f"{name}: {(OUT / name).stat().st_size / 1e6:.1f} MB")


def line_coords(g):
    parts = g.geoms if hasattr(g, "geoms") else [g]
    return [[[round(x, 6), round(y, 6)] for x, y, *_ in part.coords] for part in parts]


def flatten_polygons(g):
    if hasattr(g, "geoms"):  # invalid lots can repair into nested collections
        return [q for part in g.geoms for q in flatten_polygons(part)]
    return [g] if g.geom_type == "Polygon" else []


def outer_ring(g):
    polys = flatten_polygons(g)
    if not polys:
        return []
    return line_coords(max(polys, key=lambda x: x.area).exterior)[0]


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    wgs = lambda g: gpd.GeoSeries(g, crs=26910).to_crs(4326)
    m = load_mains()
    down = link_downstream(m)

    w = read("water")
    old_water = w[(w.SERVSTAT == "I") & w.PIPETYPE.isin(OLD_WATER)]
    near = {d: m.geometry.intersection(old_water.buffer(d, quad_segs=4).union_all()).length / m.length for d in WATER_DISTANCES}

    cpa = polygons("cpa")
    mids = points(m.geometry.interpolate(0.5, normalized=True))
    m["cpa"] = first_match(mids, cpa, ["NAME"]).NAME.fillna("")
    streets = read("street")
    label = (streets.STREETNAME.str.title() + " " + streets.STREETTYPE.fillna("").str.title()).str.strip()
    streets["label"] = label.str.replace(r"(\d)(St|Nd|Rd|Th)\b", lambda x: x[1] + x[2].lower(), regex=True)
    s = gpd.sjoin_nearest(mids, streets[["label", "geometry"]], max_distance=80)
    m["street"] = s[~s.index.duplicated()].label.reindex(m.index).fillna("")

    lines = wgs(m.geometry)
    write_rows("mains.json", [
        [r.UNITID if isinstance(r.UNITID, str) else f"key {r.COMPKEY}", r.kind, int(r.UNITTYPE == "F"), r.PIPETYPE if isinstance(r.PIPETYPE, str) else "",
         None if pd.isna(r.PIPEDIAM) else int(r.PIPEDIAM), None if pd.isna(r.year) else int(r.year),
         None if pd.isna(r.slope) else round(r.slope, 5), round(r.length, 1), down[i], r.street, r.cpa,
         *[round(float(near[d][i]), 2) for d in WATER_DISTANCES], line_coords(lines[i])[0]]
        for i, r in enumerate(m.itertuples())])

    p = load_parcels(m)
    pts = wgs(p.representative_point())
    write_rows("parcels.json", [
        [tidy(r.ADDRESS) if isinstance(r.ADDRESS, str) else "", r.lu,
         DESIGNATIONS[r.rank][1] if r.rank >= 0 else "", round(r.geometry.area), round(r.res),
         round(r.nonres), r.main, int(r.by_service), round(pts[i].x, 6), round(pts[i].y, 6)]
        for i, r in enumerate(p.itertuples())])
    applications, about = load_applications(p)
    write_rows("applications.json", applications)
    write_rows("lots.json", [outer_ring(g) for g in wgs(p.geometry.simplify(0.4))])

    parks = polygons("parks")
    lakes = polygons("lakes")
    boundary = polygons("bnd")
    lakes = lakes[lakes.intersects(boundary.union_all())]
    context = [["boundary", "", outer_ring(g)] for g in wgs(boundary.geometry)]
    context += [["plan area", n, outer_ring(g)] for n, g in zip(cpa.NAME, wgs(cpa.geometry.simplify(2)))]
    context += [["park", n, outer_ring(g)] for n, g in zip(parks.NAME.fillna(""), wgs(parks.geometry.simplify(1)))]
    context += [["water", "", outer_ring(g)] for g in wgs(lakes.geometry.simplify(1))]
    context += [["street", n, c] for n, g in zip(streets.label, wgs(streets.geometry.simplify(0.5))) for c in line_coords(g)]
    context += [["old water main", t, c] for t, g in zip(old_water.PIPETYPE, wgs(old_water.geometry.simplify(0.3))) for c in line_coords(g)]
    context += [["station", n.replace(" STATION", "").title(), [round(g.x, 6), round(g.y, 6)]]
                for n, g in zip(read("stn").NAME, wgs(read("stn").geometry))]
    context += [["label", n, [round(g.x, 6), round(g.y, 6)]] for n, g in zip(cpa.NAME, wgs(cpa.representative_point()))]
    write_rows("context.json", context)

    meta = {"built": datetime.date.today().isoformat(), "mains": len(m), "parcels": len(p),
            "applications": about, "parcelsByService": int(p.by_service.sum()), "parcelsLinked": int((p.main >= 0).sum()),
            "oldWaterKm": round(float(old_water.length.sum()) / 1000, 1)}
    (OUT / "meta.json").write_text(json.dumps(meta, indent=1) + "\n")
    print(meta)


if __name__ == "__main__":
    main()
