"""Join water, pipes, buildings and addresses into the files the web app reads."""
import json
import pickle
import re
from pathlib import Path

import numpy as np
import pandas as pd
import shapely
from pyproj import Transformer
from rasterio.features import shapes
from rasterio.transform import from_origin
from scipy import ndimage as nd
from scipy.spatial import cKDTree

import pipes as storm
from terrain import CELL, RAW, SHAPE, T, X0, Y1, burn, rasterize, read

OUT = Path(__file__).resolve().parent.parent / "web" / "data"
LONLAT = Transformer.from_crs(26910, 4326, always_xy=True)
RISES = [.5, 1, 1.5, 2, 2.5, 3]           # creek rise, metres
LEVELS = [2, 2.5, 3, 3.5, 4, 4.5, 5]      # river level, metres
MIN_BUILDING = 50                         # square metres, leaves out sheds
WALL_SHARE = .1                           # part of the wall line a hollow must touch
DITCH_RATE = 10                           # mm/h carried off where only a ditch serves a hollow


def coords(xy, digits=5):
    lng, lat = LONLAT.transform(xy[:, 0], xy[:, 1])
    out = []
    for p in zip(np.round(lng, digits).tolist(), np.round(lat, digits).tolist()):
        if not out or out[-1] != list(p):
            out.append(list(p))
    return out


def polygons(mask, step, tolerance, min_area=0):
    """Outline a 2 m mask, sampled every `step` cells, as lists of rings."""
    small = mask[::step, ::step].astype("uint8")
    grid = from_origin(X0, Y1, CELL * step, CELL * step)
    out = []
    for g, v in shapes(small, small.astype(bool), 8, grid):
        p = shapely.geometry.shape(g)
        if p.area < min_area:
            continue
        p = p.simplify(tolerance)
        for q in getattr(p, "geoms", [p]):
            if q.geom_type == "Polygon" and not q.is_empty:
                rings = [q.exterior] + [r for r in q.interiors if shapely.Polygon(r).area > max(min_area, 200)]
                out.append([coords(np.array(r.coords)) for r in rings])
    return out


def write(name, rows):
    path = OUT / name
    if isinstance(rows, list):
        text = "[\n" + ",\n".join(json.dumps(r, separators=(",", ":"), allow_nan=False) for r in rows) + "\n]\n"
    else:
        text = json.dumps(rows, separators=(",", ":"), allow_nan=False)
    path.write_text(text, encoding="utf-8")
    print(f"{name}: {len(rows)} rows, {path.stat().st_size / 1e6:.1f} MB")


def num(v, digits=2):
    return None if v is None or not np.isfinite(v) else round(float(v), digits)


def tidy(text):
    text = re.sub(r"(\d)(St|Nd|Rd|Th)\b", lambda m: m[1] + m[2].lower(), str(text).title())
    return re.sub(r"\bXg\b", "Crossing", re.sub(r"\bMc([a-z])", lambda m: "Mc" + m[1].upper(), text))


def low_edge(ids, values, count, q=10):
    """Per building, a low percentile of a grid around its walls."""
    ok = np.isfinite(values)
    s = pd.Series(values[ok]).groupby(ids[ok]).quantile(q / 100)
    return s.reindex(range(1, count + 1)).to_numpy()


def main():
    grid = np.load(RAW / "terrain.npz")
    z, hollow, depth, hand, reach, lakes = (grid[k] for k in ("z", "hollow", "depth", "hand", "reach", "lakes"))
    table = pickle.load(open(RAW / "hollows.pkl", "rb"))
    city = read("bnd").union_all()

    st = read("street")
    st["name"] = [tidy(f"{a or ''} {b or ''}".strip()) for a, b in zip(st.STREETNAME, st.STREETTYPE.fillna(""))]
    st = st[st.name != ""].reset_index(drop=True)
    tree = shapely.STRtree(st.geometry.values)

    def place(x, y):
        """Nearest street and the next nearest one with another name."""
        p = shapely.Point(x, y)
        near = tree.query(p.buffer(250))
        names = list(dict.fromkeys(st.name[near[np.argsort(shapely.distance(st.geometry.values[near], p))]]))
        return " near ".join(names[:2]) or "Unnamed place"

    # Buildings: the lowest ground within 2 m of the walls
    b = read("bldg")
    b = b[b.area >= MIN_BUILDING].reset_index(drop=True)
    ring = rasterize(((g, i + 1) for i, g in enumerate(b.geometry.buffer(3))), SHAPE, transform=T, dtype="int32")
    ring[burn(b.geometry)] = 0
    at = np.flatnonzero(ring)
    ids = ring.ravel()[at]
    pick = lambda g: g.ravel()[at]
    b["ground"] = low_edge(ids, pick(z), len(b))
    b["hand"] = low_edge(ids, pick(hand), len(b))
    b["reach"] = low_edge(ids, pick(reach), len(b))
    wet = pd.DataFrame({"b": ids, "h": pick(hollow), "d": pick(depth)})
    wet = wet[wet.h > 0].groupby(["b", "h"]).d.agg(["max", "size"]).reset_index()
    around = np.bincount(ids, minlength=len(b) + 1)
    wet = wet[wet["size"] >= np.maximum(3, WALL_SHARE * around[wet.b])].sort_values("max").drop_duplicates("b", keep="last").set_index("b")
    b["hollow"] = wet.h.reindex(range(1, len(b) + 1)).fillna(0).astype(int).to_numpy()
    b["d"] = wet["max"].reindex(range(1, len(b) + 1)).to_numpy()

    # Pipes
    s = storm.load()
    trunk = s[~s["lead"] & (s["len"] > 2)]
    points, own = [], []
    for i, g in zip(trunk.index, trunk.geometry):
        p = shapely.get_coordinates(shapely.line_interpolate_point(g, np.arange(0, g.length + 1, 10)))
        points.append(p)
        own.append(np.full(len(p), i))
    ptree, own = cKDTree(np.vstack(points)), np.concatenate(own)
    dtree = shapely.STRtree(read("ditch").geometry.values)
    keep_pipe = trunk[trunk.cap.notna() & (trunk.drains > 0)]
    pipe_at = {i: k for k, i in enumerate(keep_pipe.index)}

    # Runoff coefficient under each hollow's catchment, taken at the hollow
    xy, c = storm.land_samples()
    ctree = cKDTree(xy)

    counts = np.bincount(b.hollow, minlength=len(table) + 1)
    rows = []
    boxes = nd.find_objects(hollow)
    for t, box in zip(table, boxes):
        d, j = ptree.query([t["x"], t["y"]])
        rate = None
        if d <= 60:
            pipe = s.loc[own[j]]
            if np.isfinite(pipe.cap) and pipe.drains > 0:
                rate = min(360 * pipe.cap / pipe.drains, 80)
        if rate is None:
            p = shapely.Point(t["x"], t["y"])
            rate = 20 if d <= 60 else DITCH_RATE if len(dtree.query(p, predicate="dwithin", distance=60)) else 0
        k = ctree.query_ball_point([t["x"], t["y"]], 60)
        coef = float(c[k].mean()) if k else .55
        r0, c0 = box[0].start, box[1].start
        m = np.pad(hollow[box] == t["id"], 1).astype("uint8")
        poly = shapely.union_all([shapely.geometry.shape(g) for g, v in shapes(
            m, m.astype(bool), 8, from_origin(X0 + (c0 - 1) * CELL, Y1 - (r0 - 1) * CELL, CELL, CELL))]).simplify(1.5)
        rings = [[coords(np.array(q.exterior.coords), 6)] for q in getattr(poly, "geoms", [poly]) if q.area > 20]
        lng, lat = LONLAT.transform(t["x"], t["y"])
        rows.append([place(t["x"], t["y"]), round(lng, 5), round(lat, 5), round(t["area"]), round(t["depth"], 2),
                     [round(v) for v in t["volumes"]], round(t["catchment"]), round(coef, 2), round(rate),
                     t["down"] - 1, int(counts[t["id"]]), rings])
    write("hollows.json", rows)

    # Addresses
    p = read("parcels")
    p = p[(p.AIR_SPACE != "Y") & (p.area > 50)].reset_index(drop=True)
    mid = b.geometry.representative_point()
    bi, pi = p.sindex.query(mid, predicate="within")
    b["parcel"] = pd.Series(pi, index=bi).groupby(level=0).first().reindex(range(len(b)))
    b["address"] = [tidy(p.ADDRESS[int(k)]) if k == k and isinstance(p.ADDRESS[int(k)], str) else "" for k in b.parcel]
    creek = read("creek")
    creek = creek[creek.WATERWAYNAME.notna()].reset_index(drop=True)
    ci = shapely.STRtree(creek.geometry.values)
    at_risk = b[(b.hollow > 0) | (b.hand <= max(RISES)) | (b.ground <= max(LEVELS))]
    short = lambda v: re.sub(r"\s*(Trib|Pond|#| T\d).*", "", str(v)).strip()
    known = {short(v) for v in creek.WATERWAYNAME}

    def name(g):
        n = short(creek.WATERWAYNAME[ci.nearest(g)])
        n = "Jerry Rogers Creek" if n.startswith("JR") else n  # JR read as initials, one JR branch joins that creek
        return f"{n} Creek" if f"{n} Creek" in known else n
    rows, index = [], {}
    for i, r in zip(at_risk.index, at_risk.itertuples()):
        index[i] = len(rows)
        g = r.geometry if r.geometry.geom_type == "Polygon" else max(r.geometry.geoms, key=lambda q: q.area)
        offset = None if r.hollow == 0 else round(table[r.hollow - 1]["depth"] - r.d, 2)
        near = r.hand <= max(RISES)
        south = r.ground <= max(LEVELS) and g.centroid.y < Y1 - SHAPE[0] * CELL * .6
        c0 = g.centroid
        rows.append([r.address, r.hollow - 1, offset, num(r.hand) if near else None, name(g) if near else "",
                     num(r.ground) if south else None, num(r.reach) if south else None,
                     place(c0.x, c0.y).split(" near ")[0] if south else "",
                     coords(np.array(g.simplify(.6).exterior.coords), 6)])
    write("buildings.json", rows)

    geo = read("geo")
    peat = burn(geo[geo.TYPE == "Peat"].geometry)
    c0 = p.geometry.representative_point()
    ix = np.clip(((c0.x - X0) / CELL).astype(int), 0, SHAPE[1] - 1), np.clip(((Y1 - c0.y) / CELL).astype(int), 0, SHAPE[0] - 1)
    dist, j = ptree.query(np.c_[c0.x, c0.y])
    lng, lat = LONLAT.transform(c0.x.to_numpy(), c0.y.to_numpy())
    held = {}
    for i, k in zip(at_risk.index, at_risk.parcel):
        if k == k:
            held.setdefault(int(k), []).append(index[i])
    lots = []
    for i, a in enumerate(p.ADDRESS):
        if isinstance(a, str) and a[:1].isdigit():
            lots.append([tidy(a), round(lng[i], 5), round(lat[i], 5), num(z[ix[1][i], ix[0][i]], 1),
                         int(peat[ix[1][i], ix[0][i]]), pipe_at.get(own[j[i]], -1) if dist[i] <= 60 else -1,
                         held.get(i, [])])
    write("lots.json", sorted(lots, key=lambda r: r[0]))

    rows = []
    for r in keep_pipe.itertuples():
        m = r.geometry.interpolate(.5, normalized=True)
        rows.append([place(m.x, m.y).split(" near ")[0], round(r.diam), int(r.year) if r.year == r.year else None,
                     round(r.len), round(r.cap, 4), round(r.ca, 3), round(r.tc, 1), round(r.drains, 2),
                     coords(np.array(r.geometry.simplify(1).coords))])
    write("pipes.json", rows)

    # Water extents. Holes under 200 m2 are dropped to keep the files small.
    inside = burn([city])
    south = np.arange(SHAPE[0])[:, None] > SHAPE[0] * .6
    write("creeks.json", [[r, polygons(hand <= r, 2, 3, 150)] for r in RISES])
    write("river.json", [[v, polygons(inside & (reach <= v), 2, 3, 150), polygons(inside & south & (z <= v), 2, 3, 150)] for v in LEVELS])

    line = lambda g, tol: [coords(np.array(q.coords)) for q in g.simplify(tol).explode() if len(q.coords) > 1]
    ring = lambda g, tol: [coords(np.array(q.exterior.coords)) for q in g.simplify(tol).explode() if q.geom_type == "Polygon" and q.area > 500]
    fraser = read("river").geometry.intersection(city.buffer(1500)).explode()
    fraser = fraser[fraser.area > 100000]
    areas = read("cpa") if (RAW / "cpa.geojson").exists() else None
    stn = read("stn")
    label = next(k for k in stn.columns if stn[k].astype(str).str.contains("Metrotown", case=False).any())
    box = (X0, Y1 - SHAPE[0] * CELL, X0 + SHAPE[1] * CELL, Y1)
    write("context.json", {
        "city": ring(read("bnd").geometry, 2), "streets": line(st.geometry, 2), "parks": ring(read("parks").geometry, 4),
        "lakes": [r[0] for r in polygons(lakes, 1, 2, 5000)], "river": ring(fraser[~fraser.is_empty], 4),
        "creeks": line(creek.geometry, 2), "ditches": line(read("ditch").geometry, 2),
        "peat": ring(geo[geo.TYPE == "Peat"].geometry, 4),
        "stations": [[str(n), *coords(np.array(g.representative_point().coords))[0]] for n, g in zip(stn[label], stn.geometry)],
        "relief": [[round(v, 6) for v in LONLAT.transform(x, y)] for x, y in ((box[0], box[3]), (box[2], box[3]), (box[2], box[1]), (box[0], box[1]))]})

    # Shaded relief: black with varying transparency, so it works on light and dark ground
    from PIL import Image
    g = nd.uniform_filter(np.nan_to_num(z), 3)[::4, ::4]
    gy, gx = np.gradient(g, CELL * 4)
    light = (1 + 2.5 * (.7 * gy - .7 * gx) / np.sqrt(2)) / np.sqrt(1 + 6 * (gx**2 + gy**2))
    alpha = np.clip((1 - light) * 170, 0, 150)
    alpha[~burn([city])[::4, ::4]] = 0
    Image.fromarray(np.dstack([np.zeros_like(alpha)] * 3 + [alpha]).astype("uint8")).quantize(64).save(OUT / "relief.png", optimize=True)

    write("meta.json", {"built": str(pd.Timestamp.now().date()), "buildings": len(b), "lots": len(lots), "hollows": len(table),
                        "pipeKm": round(keep_pipe["len"].sum() / 1000), "allPipeKm": round(trunk["len"].sum() / 1000)})


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    main()
