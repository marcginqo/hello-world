"""Storm pipes: the area each one drains, its travel time and its full-pipe capacity.

Follows section 5.7 of Burnaby's Engineering Design Criteria Manual (July 2026).
"""
import numpy as np
import pandas as pd
import shapely
from scipy.spatial import cKDTree

from terrain import read

STEP, REACH = 20, 60  # sampling grid and furthest distance from land to its pipe, metres
INLET = 8  # minutes, table 5-8
# Table 5-6, keyed by words in the 2050 plan designation
RUNOFF = [("agric", .25), ("park", .25), ("open", .25), ("conserv", .25), ("employment", .8), ("industr", .8),
          ("commercial", .7), ("high-rise", .65), ("institution", .7), ("low-rise", .7), ("mid-rise", .7),
          ("townhouse", .7), ("up to 6", .65), ("small", .55)]


def runoff(name):
    text = str(name).lower()
    return next((v for k, v in RUNOFF if k in text), .55)


def land_samples():
    """Points every STEP metres across the city with a runoff coefficient. Roads take the default."""
    city = read("bnd").union_all()
    x0, y0, x1, y1 = city.bounds
    gx, gy = np.meshgrid(np.arange(x0, x1, STEP), np.arange(y0, y1, STEP))
    pts = shapely.points(gx.ravel(), gy.ravel())
    shapely.prepare(city)
    pts = pts[shapely.contains(city, pts)]
    c = np.full(len(pts), .65)
    ocp = read("ocp")
    col = next(k for k in ocp.columns if ocp[k].astype(str).str.contains("High-rise", case=False).any())
    p, z = ocp.sindex.query(pts, predicate="within")
    c[p] = ocp[col].map(runoff).values[z]
    parks = read("parks")
    p, _ = parks.sindex.query(pts, predicate="within")
    c[p] = .25
    return shapely.get_coordinates(pts), c


def clean():
    s = read("storm")
    s = s[s.SERVSTAT.isna() | (s.SERVSTAT == "I")].reset_index(drop=True)
    d = pd.to_numeric(s.PIPEDIAM, errors="coerce")
    s["diam"] = d.where((d >= 200) & (d <= 4000))
    s["len"] = s.length
    drop = (s.UPSELEV - s.DWNELEV) / s.len.clip(lower=1)
    slope = drop.where((drop > 0.0005) & (drop < .5) & (s.len > 5))
    slope = slope.fillna((s.SLOPE_PCT / 100).where(s.SLOPE_PCT.between(.05, 50)))
    s["slope"] = slope
    n = np.where(s.PIPETYPE == "CMP", .024, .013)
    dm = s.diam / 1000
    s["cap"] = np.pi / 4 * dm**2 * (dm / 4) ** (2 / 3) * np.sqrt(slope) / n  # m3/s, flowing full
    s["speed"] = (s.cap / (np.pi / 4 * dm**2)).clip(.3, 6).fillna(1)
    year = pd.to_datetime(s.INSTDATE, unit="ms", errors="coerce").dt.year
    s["year"] = year.where(year > 1905)
    s["lead"] = (d < 200) | (s.UNITTYPE == "CBLEAD")  # catch basin leads
    return s


def link(s):
    """Index of the next pipe downstream. Where flow can split, follow the larger pipe."""
    best = {}
    for i, (u, d) in enumerate(zip(s.UNITID, s.diam.fillna(0))):
        if isinstance(u, str) and (u not in best or d > best[u][1]):
            best[u] = (i, d)
    return np.array([best.get(v, (-1,))[0] if isinstance(v, str) and best.get(v, (-1,))[0] != i else -1
                     for i, v in enumerate(s.UNITID2)])


def order_of(down):
    left = np.bincount(down[down >= 0], minlength=len(down))
    queue, out = list(np.flatnonzero(left == 0)), []
    while queue:
        i = queue.pop()
        out.append(i)
        if down[i] >= 0:
            left[down[i]] -= 1
            if left[down[i]] == 0:
                queue.append(down[i])
    return out  # pipes in a loop are left out


def load():
    s = clean()
    down = link(s)
    xy, c = land_samples()
    pts, own = [], []
    for i in np.flatnonzero(~s.lead):
        g = s.geometry.iloc[i]
        p = shapely.get_coordinates(shapely.line_interpolate_point(g, np.arange(0, g.length + 1, 10)))
        pts.append(p)
        own.append(np.full(len(p), i))
    dist, j = cKDTree(np.vstack(pts)).query(xy, distance_upper_bound=REACH)
    ok = np.isfinite(dist)
    pipe = np.concatenate(own)[j[ok]]
    ha = STEP**2 / 1e4
    area = np.bincount(pipe, minlength=len(s)) * ha
    ca = np.bincount(pipe, c[ok], minlength=len(s)) * ha
    time = np.full(len(s), float(INLET))
    order = order_of(down)
    for i in order:
        time[i] += s.len.iloc[i] / s.speed.iloc[i] / 60
        k = down[i]
        if k >= 0:
            area[k] += area[i]
            ca[k] += ca[i]
            time[k] = max(time[k], time[i])
    s["drains"], s["ca"], s["tc"], s["down"] = area, ca, time, down
    loop = np.ones(len(s), bool)
    loop[order] = False
    s.loc[loop, "cap"] = np.nan
    print(f"pipes: {len(s)}, linked downstream {np.mean(down >= 0):.0%}, land within reach {ok.mean():.0%}, in loops {loop.sum()}")
    return s
