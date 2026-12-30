"""Join planned heights, titles, buildings and constraints to every lot near rapid transit."""
import json
import re
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely
from pyproj import Transformer

ROOT = Path(__file__).resolve().parent.parent
RAW, OUT = ROOT / "raw", ROOT / "web" / "data"
LONLAT = Transformer.from_crs(26910, 4326, always_xy=True)
# Centres of the city's transit-oriented circles. The map layer has no names, so they are matched by position.
STATIONS = {
    "Royal Oak": (500844, 5451919), "Metrotown": (499724, 5452553), "Patterson": (499095, 5452988),
    "Joyce–Collingwood": (497686, 5453959), "Rupert": (497610, 5456444), "Gilmore": (499018, 5456910),
    "Brentwood Town Centre": (499880, 5457068), "Kootenay Loop (bus)": (498090, 5458726), "22nd Street": (503720, 5449696),
    "Edmonds": (502973, 5451030), "Lougheed Town Centre": (507506, 5455091), "Production Way–University": (505953, 5455630),
    "Lake City Way": (504437, 5455762), "Sperling–Burnaby Lake": (502631, 5456266), "Burquitlam": (508014, 5456523),
    "Holdom": (501301, 5456885),
}
TYPES = {"AV": "AVENUE", "AVE": "AVENUE", "ST": "STREET", "DR": "DRIVE", "CR": "CRESCENT", "CRES": "CRESCENT", "CT": "COURT", "CRT": "COURT", "PL": "PLACE", "WY": "WAY", "HY": "HIGHWAY", "HWY": "HIGHWAY",
         "RD": "ROAD", "BV": "BOULEVARD", "BLVD": "BOULEVARD", "CIR": "CIRCLE", "TERR": "TERRACE", "PKY": "PARKWAY", "CROSS": "CROSSING", "XG": "CROSSING", "PROM": "PROMENADE",
         "CL": "CLOSE", "PY": "PARKWAY", "TE": "TERRACE", "CI": "CIRCLE", "LN": "LANE", "GT": "GATE", "MS": "MEWS", "PR": "PROMENADE", "INL": "INLET", "CRK": "CREEK", "PK": "PARK", "RI": "RIVER"}
HEIGHTS = {"40+": 40, "30": 30, "20": 20, "12": 12, "8": 8}
BUILT = .5        # existing height over this share of the planned height counts as already built up
NEW_TITLE = "028"  # title numbers run in order. From about here on they date from after the city's high-density codes began
RENTAL_HOMES = 5  # the bylaw's replacement rules start at five purpose-built rental homes


def read(name):
    g = gpd.read_file(RAW / f"{name}.geojson").to_crs(26910)
    g = g[g.geometry.notna()].reset_index(drop=True)
    return g.set_geometry(g.make_valid())


def coords(xy, digits=6):
    lng, lat = LONLAT.transform(xy[:, 0], xy[:, 1])
    return [list(p) for p in zip(np.round(lng, digits).tolist(), np.round(lat, digits).tolist())]


def rings(g, tol, digits=6, least=0):
    out = []
    for p in getattr(g.simplify(tol), "geoms", [g.simplify(tol)]):
        if p.geom_type == "Polygon" and p.area > least:
            out.append(coords(np.array(p.exterior.coords), digits))
    return out


def lines(g, tol, digits=5):
    return [coords(np.array(q.coords), digits) for q in g.simplify(tol).explode() if q.geom_type == "LineString" and len(q.coords) > 1]


def tidy(text):
    text = re.sub(r"(\d)(St|Nd|Rd|Th)\b", lambda m: m[1] + m[2].lower(), str(text).title())
    return re.sub(r"\bXg\b", "Crossing", re.sub(r"\bMc([a-z])", lambda m: "Mc" + m[1].upper(), text))


def storeys(name):
    m = re.search(r"- (\d+\+?) Storeys", str(name))
    return HEIGHTS.get(m[1], 0) if m else 0


def write(name, rows):
    text = "[\n" + ",\n".join(json.dumps(r, separators=(",", ":"), allow_nan=False) for r in rows) + "\n]\n" if isinstance(rows, list) \
        else json.dumps(rows, separators=(",", ":"), allow_nan=False)
    (OUT / name).write_text(text, encoding="utf-8")
    print(f"{name}: {len(rows)} rows, {len(text) / 1e6:.1f} MB")


def overlap(lots, other):
    """Share of each lot covered by another layer."""
    i, j = other.sindex.query(lots.geometry, predicate="intersects")
    part = shapely.area(shapely.intersection(lots.geometry.values[i], other.geometry.values[j]))
    return np.minimum(1, np.bincount(i, part, minlength=len(lots)) / lots.area.values)


def inside(points, other, columns):
    j = gpd.sjoin(gpd.GeoDataFrame(geometry=points), other[[*columns, "geometry"]], predicate="within")
    return j[~j.index.duplicated()].reindex(points.index)[columns]


def addresses(titles, planned):
    """Every civic address in the city, by street, with the number of its planned lot (or -1) and a point."""
    q = read("parcels")
    q["at"] = q.representative_point()
    spot = q.drop_duplicates("GIS_ID").set_index("GIS_ID")["at"]
    text = pd.concat([pd.DataFrame({"id": q.GIS_ID, "a": q.ADDRESS}), pd.DataFrame({"id": titles.BPD_GIS_ID, "a": titles.ADDR_FULL})]).dropna()
    # "1201 6450 TELFORD AVE" is unit 1201. "7201 11TH AVE" has no unit.
    m = text.a.str.strip().str.replace(r"\s+", " ", regex=True).str.extract(r"^(?:\S+ )??(\d+)[A-Z]? ((?:\d+(?:ST|ND|RD|TH) |[A-Z]).*)$")
    text["n"], text["street"] = m[0], m[1]
    text = text[text.n.notna() & text.id.isin(spot.index)]
    def full(s):
        w = s.split()
        k = -2 if w[-1] in ("N", "S", "E", "W") and len(w) > 2 else -1
        if len(w) > 1:
            w[k] = TYPES.get(w[k], w[k])
        return tidy(" ".join(w))
    text["street"] = text.street.map({s: full(s) for s in text.street.unique()})
    text["n"] = text.n.astype(int)
    text = text[(text.n > 0) & ~text.street.str.contains(r"\b\d{3,}\b")].drop_duplicates(["street", "n"])
    points = gpd.GeoDataFrame(geometry=gpd.GeoSeries(text.id.map(spot).values, crs=26910))
    lot = gpd.sjoin(points, gpd.GeoDataFrame(geometry=planned.geometry.values, crs=26910), predicate="within")
    text["lot"] = lot[~lot.index.duplicated()].index_right.reindex(range(len(text))).fillna(-1).astype(int).values
    text["at"] = coords(shapely.get_coordinates(points.geometry.values), 5)
    write("addresses.json", [[s, [[int(n), int(k), *at] for n, k, at in zip(g.n, g.lot, g["at"])]] for s, g in text.sort_values(["street", "n"]).groupby("street")])


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    names = list(STATIONS)
    centres = shapely.points(np.array(list(STATIONS.values()), float))
    zone_area = read("toa").union_all()
    p = read("parcels")
    p = p[(p.AIR_SPACE != "Y") & (p.area > 40) & p.intersects(zone_area)].reset_index(drop=True)
    p = p[~p.geometry.duplicated()].reset_index(drop=True)
    mid = p.representative_point()
    dist = np.stack([shapely.distance(p.geometry.values, c) for c in centres], 1)
    bus = np.array(["bus" in n for n in names])
    # The province places a lot that touches two rings in the inner one.
    reach = np.where(bus, 400, 800)
    dist_in = np.where(dist <= reach, dist, np.inf)
    p["station"], p["metres"] = dist_in.argmin(1), dist_in.min(1)
    p = p[np.isfinite(p.metres)]
    keep = p.index
    p, mid = p.reset_index(drop=True), mid[keep].reset_index(drop=True)

    plan = inside(mid, read("ocp"), ["LUDESC1", "LUDESC2", "SSA"])
    base, over = plan.LUDESC1.map(storeys), plan.LUDESC2.map(storeys)
    p["storeys"] = np.maximum(base, over)
    first = plan.LUDESC1.fillna("").str
    p["shops"] = first.contains("Commercial").astype(int)
    p["zone"] = inside(mid, read("zone"), ["ZONECODE"]).ZONECODE.fillna("").str.strip()

    t = pd.DataFrame(json.loads((RAW / "titles.json").read_text())).drop_duplicates("OBJECTID")
    t = t.rename(columns={"PTS_GROSS_LAND_VALUE_CURRENT": "land", "PTS_GROSS_IMPR_VALUE_CURRENT": "impr"})
    # Unit records repeat the value of the whole lot, so each title counts once
    t["pid"] = t.PTS_LTO_PID.fillna(t.OBJECTID.astype(str))
    once = t[t.LEGAL_TYPE != "ALIAS"].drop_duplicates(["BPD_GIS_ID", "pid"])
    kind = t.groupby("BPD_GIS_ID").LEGAL_TYPE.value_counts().unstack(fill_value=0)
    money = once.groupby("BPD_GIS_ID")[["land", "impr"]].sum()
    get = lambda s: p.GIS_ID.map(s).fillna(0)
    p["strata"] = get(kind.STRATA).astype(int)
    p["alias"] = get(kind.ALIAS).astype(int)
    # The property table keeps the pre-2026 code. "s" and "r" suffixes mark a high-density rezoning already approved.
    dense = t[t.PER_ZONING.fillna("").str.contains(r"CD.*RM\d[sr]")].BPD_GIS_ID
    p["dense"] = p.GIS_ID.isin(set(dense))
    # A condo building gets its separate titles once it is built. A rental building never does, so it is judged
    # by unit addresses and building value, unless the height on record is still that of a low older building.
    newest = once[once.LEGAL_TYPE == "STRATA"].groupby("BPD_GIS_ID").pid.max()
    p["titled"] = (p.strata > 2) & (p.GIS_ID.map(newest).fillna("") >= NEW_TITLE)
    p["impr"] = get(money.impr)
    total = get(money.land) + get(money.impr)
    p["value"] = total
    p["worth"] = np.where(total > 0, get(money.impr) / total.replace(0, np.nan), np.nan)

    b = read("bldg")
    b = b[b.area > 25].reset_index(drop=True)
    b["a"] = b.area
    # Large roofs: the lower reading averages podium and tower, so take the higher one.
    h, h18 = b.HEIGHT.where(b.HEIGHT > 0), b.HEIGHT_2018.where(b.HEIGHT_2018 > 0)
    b["h"] = np.where(b.a > 400, np.fmax(h, h18), h.fillna(h18))
    bp = gpd.sjoin(gpd.GeoDataFrame(b[["h", "a", "BUILDING_USE"]], geometry=b.representative_point()), p[["geometry"]], predicate="within")
    bp["floor"] = bp.a * np.maximum(1, np.round(bp.h.fillna(3) / 3.2))
    g = bp.groupby("index_right")
    p["tall"] = g.h.max().reindex(p.index)
    p["floor"] = g.floor.sum().reindex(p.index).fillna(0)
    p["unknown"] = bp[(bp.a > 300) & bp.h.isna()].groupby("index_right").size().reindex(p.index).fillna(0) > 0
    home = bp[bp.BUILDING_USE.fillna("Residential").str.contains("esidential")].groupby("index_right").floor.sum().reindex(p.index).fillna(0)
    rental = (p.strata == 0) & (p.zone.str.endswith("r") | ((home > 450) & (p.alias >= RENTAL_HOMES)))
    p["rental"] = rental.astype(int)
    p["homes"] = np.where(p.strata > 0, p.strata, np.where(rental, np.maximum(p.alias, np.round(home / 85)), (home > 0).astype(int))).astype(int)

    p["stream"] = overlap(p, read("stream"))
    p["park"] = overlap(p, read("parks")) + overlap(p, read("newpark"))
    her = read("heritage")
    her = set(her.LTO_PID[her.STATUS == "PROTECTED"].dropna())
    apps = json.loads((ROOT.parent / "growth-renewal-planner/web/data/applications.json").read_text())
    older = json.loads((ROOT.parent / "growth-renewal-planner/web/data/parcels.json").read_text())
    to_utm = Transformer.from_crs(4326, 26910, always_xy=True)
    active = {}
    for a in apps:
        for lot in a[-1]:
            q = shapely.Point(*to_utm.transform(*older[lot][-2:]))
            for i in p.sindex.query(q, predicate="within"):
                active[int(i)] = a
    public = p.zone.isin(["P1", "P1a", "P2"]) | first.contains("Institutional|Parks") | p.ADDRESS.isna() | (p.ADDRESS.astype(str).str[:1].str.isdigit() != True)

    def status(i, r):
        if r.titled and (i in active or r.dense):
            return "finished"
        if i in active:
            return "application"
        if r.LTO_PID in her:
            return "heritage"
        if public[i]:
            return "public"
        if r.park > .5:
            return "park"
        if r.unknown or (r.tall == r.tall and r.tall / 3 >= BUILT * r.storeys):
            return "built"
        if r.dense:
            return "likely" if r.alias >= 30 and r.impr >= 5e6 and not r.tall < 15 else "approved"
        return ""

    planned = p[p.storeys > 0]
    order = {i: k for k, i in enumerate(planned.index)}
    # Neighbours share at least 6 m of boundary. Lots across a lane or street do not touch.
    geoms = planned.geometry.values
    a, c = shapely.STRtree(geoms).query(geoms, predicate="dwithin", distance=.6)
    a, c = a[a < c], c[a < c]
    shared = shapely.length(shapely.intersection(shapely.boundary(geoms[a]), shapely.buffer(geoms[c], .7)))
    near = [[] for _ in geoms]
    for i, j, s in zip(a, c, shared):
        if s >= 6:
            near[i].append([int(j), round(float(s))])
            near[j].append([int(i), round(float(s))])
    rows = []
    for i, r in zip(planned.index, planned.itertuples()):
        outline = rings(r.geometry, .15)
        k = order[i]
        rows.append([tidy(r.ADDRESS) if isinstance(r.ADDRESS, str) else "", outline, int(r.storeys), r.shops, r.zone, int(r.station), round(r.metres),
                     round(r.geometry.area), r.strata, r.rental, r.homes, None if r.worth != r.worth else round(r.worth * 20) * 5,
                     None if r.tall != r.tall else round(r.tall), round(r.floor), round(r.stream, 2), status(i, r),
                     active[i][0] if i in active else "", near[k], round(r.value / 1e4) or None])
    write("lots.json", rows)
    addresses(t, planned)
    # Other lots within 30 m matter for tower spacing, whatever their plan says.
    rest = p[(p.storeys == 0) & (p.distance(shapely.union_all(planned.geometry.values)) < 30)]
    write("others.json", [rings(g, .3) for g in rest.geometry])

    area = zone_area.buffer(500)
    clip = lambda n: (lambda g: g[g.intersects(area)])(read(n))
    st = clip("street")
    use = clip("bldg")
    use = use[(use.area > 60) & use.intersects(zone_area.buffer(60))]
    write("buildings.json", [[None if v != v else round(float(v)), r] for g, v in zip(use.geometry, np.fmax(use.HEIGHT.where(use.HEIGHT > 0), use.HEIGHT_2018.where((use.HEIGHT_2018 > 0) & (use.area > 400)))) for r in rings(g, .6)])
    name = [tidy(f"{x or ''} {y or ''}".strip()) for x, y in zip(st.STREETNAME.fillna(""), st.STREETTYPE.fillna(""))]
    label = {}
    for n, g in zip(name, st.geometry):
        if n:
            label.setdefault(n, []).append(g)
    toa = read("toa")
    write("context.json", {
        "city": [r for g in read("bnd").geometry for r in rings(g, 2, 5)],
        "parks": [r for g in clip("parks").geometry for r in rings(g, 3, 5, 500)],
        "streets": lines(st.geometry, 1.5), "rail": lines(clip("rail").geometry, 2),
        "rings": [[int(d), rings(g, 3, 5)] for d, g in zip(toa["distance"], toa.geometry)],
        "names": [[n, coords(np.array(shapely.line_interpolate_point(max(gs, key=lambda q: q.length), .5, normalized=True).coords), 5)[0]] for n, gs in label.items()],
        "stations": [[n, *coords(np.array([xy], float), 5)[0]] for n, xy in STATIONS.items()]})
    print(pd.Series([r[15] for r in rows]).value_counts().to_string())
    print(pd.Series([r[2] for r in rows]).value_counts().to_string())
    print("rental", p.rental[planned.index].sum(), "strata", (planned.strata > 1).sum(), "apps", len({v[0] for v in active.values()}))


if __name__ == "__main__":
    main()
