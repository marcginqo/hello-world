"""Water on the ground surface, from the 2 m LiDAR elevation grid.

Writes raw/terrain.npz (grids) and raw/hollows.pkl (hollow table):
  hollows   places rain runs into and cannot leave except by spilling or through a drain
  hand      height of each cell above the creek or lake it drains to
  river     lowest Fraser level that reaches each cell overland, dikes and roads included
"""
import pickle
import time
from pathlib import Path

import geopandas as gpd
import numba as nb
import numpy as np
import shapely
from rasterio.features import rasterize
from rasterio.transform import from_origin
from scipy import ndimage as nd

RAW = Path(__file__).resolve().parent.parent / "raw"
X0, Y1, CELL = 494900, 5460700, 2
SHAPE = (6800, 6800)
T = from_origin(X0, Y1, CELL, CELL)
CRS = 26910
MIN_DEPTH, MIN_AREA = 0.15, 100  # metres, square metres
NBR = np.array([(-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)])


def read(name):
    g = gpd.read_file(RAW / f"{name}.geojson").set_crs(CRS, allow_override=True)
    return g[g.geometry.notna() & ~g.geometry.is_empty].reset_index(drop=True)


def burn(geoms, touched=False):
    geoms = list(geoms)
    if not geoms:
        return np.zeros(SHAPE, bool)
    return rasterize(geoms, SHAPE, transform=T, all_touched=touched, dtype="uint8").astype(bool)


@nb.njit(cache=True)
def flood(z, seed, nbr):
    """Priority flood from seed cells. Returns filled level and the cell each one drains to."""
    h, w = z.shape
    n = h * w
    level = np.full(n, np.inf, np.float32)
    to = np.full(n, -1, np.int32)
    done = np.zeros(n, np.uint8)
    order = np.empty(n, np.int32)
    # 1 cm buckets: far faster than a heap, and finer than the LiDAR
    low = np.inf
    high = -np.inf
    for i in range(n):
        v = z.flat[i]
        if v == v:
            low = min(low, v)
            high = max(high, v)
    m = int((high - low) * 100) + 2
    head = np.full(m, -1, np.int32)
    nxt = np.full(n, -1, np.int32)
    for i in range(n):
        if seed.flat[i] and z.flat[i] == z.flat[i]:
            b = int((z.flat[i] - low) * 100)
            level[i] = z.flat[i]
            nxt[i] = head[b]
            head[b] = i
    k = 0
    for b in range(m):
        while head[b] >= 0:
            i = head[b]
            head[b] = nxt[i]
            if done[i]:
                continue
            done[i] = 1
            order[k] = i
            k += 1
            r, c = i // w, i % w
            for q in range(8):
                rr, cc = r + nbr[q, 0], c + nbr[q, 1]
                if rr < 0 or cc < 0 or rr >= h or cc >= w:
                    continue
                j = rr * w + cc
                v = z.flat[j]
                if done[j] or v != v or level[j] < np.inf:
                    continue
                level[j] = max(v, level[i])
                to[j] = i
                bb = max(b, int((level[j] - low) * 100))
                nxt[j] = head[bb]
                head[bb] = j
    return level.reshape(h, w), to, order[:k]


@nb.njit(cache=True)
def label_down(order, to, own):
    """Give each cell the id of the first hollow on its way down, 0 if none."""
    out = own.copy()
    for i in order:
        if out[i] == 0 and to[i] >= 0:
            out[i] = out[to[i]]
    return out


@nb.njit(cache=True)
def drop_to(order, to, stop, z):
    """Height above the first stop cell downstream."""
    base = np.full(z.size, np.nan, np.float32)
    for i in order:
        base[i] = z.flat[i] if stop.flat[i] else (base[to[i]] if to[i] >= 0 else np.nan)
    return base


def carve(z, lines):
    """Lower the ground along creeks and ditches so roads over culverts do not act as dams."""
    out = z.copy()
    for line in lines:
        d = np.arange(0, line.length + 1, 1.0)
        p = shapely.get_coordinates(shapely.line_interpolate_point(line, d))
        c = ((p[:, 0] - X0) / CELL).astype(int)
        r = ((Y1 - p[:, 1]) / CELL).astype(int)
        ok = (c > 0) & (r > 0) & (c < SHAPE[1] - 1) & (r < SHAPE[0] - 1)
        r, c = r[ok], c[ok]
        if len(r) < 2:
            continue
        v = z[r, c]
        if not np.isfinite(v).all():
            continue
        if v[:3].mean() < v[-3:].mean():
            r, c, v = r[::-1], c[::-1], v[::-1]
        v = np.minimum.accumulate(v)
        np.minimum.at(out, (r, c), v)
        np.minimum.at(out, (r, np.minimum(c + 1, SHAPE[1] - 1)), v)  # close diagonal gaps
    return out


def find_lakes(z):
    """Lakes over 2 ha. The city's lakes layer has none in Burnaby, but LiDAR shows open water as flat ground."""
    g = np.nan_to_num(z, nan=-99)
    flat = (nd.maximum_filter(g, 5) - nd.minimum_filter(g, 5) < .05) & (g > 5)
    flat = nd.binary_closing(flat, np.ones((3, 3)), iterations=4)
    lab, n = nd.label(flat)
    big = np.bincount(lab.ravel()) * CELL**2 > 20000
    big[0] = False
    return nd.binary_dilation(big[lab], np.ones((5, 5)))


def main():
    t = time.time()
    say = lambda *a: print(f"{time.time() - t:5.0f}s", *a, flush=True)
    city = read("bnd").union_all()
    z = np.load(RAW / "dem.npy")
    near = burn([city.buffer(400)])
    z[~near] = np.nan
    creeks = read("creek").geometry.explode()
    ditches = read("ditch").geometry.explode()
    river_poly = burn(read("river").geometry)
    tanks = burn(read("petro").geometry.buffer(20))
    z = nd.median_filter(np.nan_to_num(z, nan=-99), 3)
    z[z < -50] = np.nan
    lakes = find_lakes(z)
    cut = carve(z, creeks)
    cut = carve(cut, ditches)
    say("ground ready")

    # Rain: seeds are the edge of the study area and open water
    edge = near & ~nd.binary_erosion(near)
    north = np.arange(SHAPE[0])[:, None] < SHAPE[0] * .2
    sea = nd.binary_opening(north & near & (z < 0.8), np.ones((5, 5)))  # Burrard Inlet
    water = lakes | river_poly | sea
    seed = (edge | water | (nd.binary_dilation(np.isnan(cut)) & near)) & np.isfinite(cut)
    level, to, order = flood(cut, seed, NBR)
    depth = np.where(np.isfinite(level), level - cut, 0)
    say("filled")
    inside = burn([city])
    lab, n = nd.label(depth > MIN_DEPTH, np.ones((3, 3)))
    ix = np.arange(1, n + 1)
    size = np.bincount(lab.ravel(), minlength=n + 1)[1:] * CELL**2
    # Hollows on a creek or lake are its flood plain, handled by "height above creeks".
    # Tank farms have containment walls on purpose.
    skip = nd.maximum(burn(creeks, True) | lakes | sea | tanks, lab, ix) > 0
    keep = (size >= MIN_AREA) & (nd.maximum(inside, lab, ix) > 0) & ~skip
    new = np.zeros(n + 1, np.int32)
    new[1:][keep] = np.arange(1, keep.sum() + 1)
    lab = new[lab]
    n = keep.sum()
    say(n, "hollows")
    catch = label_down(order, to, lab.ravel().astype(np.int32))
    area = np.bincount(catch, minlength=n + 1)[1:] * CELL**2
    # next hollow downstream: leave the hollow along the flow path and see where it goes
    down = np.zeros(n + 1, np.int32)
    flat = lab.ravel()
    rows = np.flatnonzero(flat)
    rows = rows[to[rows] >= 0]
    leave = rows[flat[to[rows]] != flat[rows]]
    down[flat[leave]] = catch[to[leave]]
    table = []
    boxes = nd.find_objects(lab)
    for i, box in enumerate(boxes, 1):
        m = lab[box] == i
        d = depth[box][m]
        top = float(d.max())
        steps = np.linspace(0, top, 11)
        vol = [float(np.maximum(d - (top - s), 0).sum() * CELL**2) for s in steps]
        q = np.flatnonzero(m.ravel())[d.argmax()]
        r, c = np.unravel_index(q, m.shape)
        table.append({"id": i, "area": float(m.sum() * CELL**2), "depth": top, "volumes": vol,
                      "spill": float(level[box][m].max()), "catchment": float(area[i - 1]), "down": int(down[i]),
                      "x": X0 + (box[1].start + c + .5) * CELL, "y": Y1 - (box[0].start + r + .5) * CELL})
    say("hollow table")

    # Creeks: height above the creek or lake each cell drains to
    stop = (burn(creeks, True) | lakes) & np.isfinite(cut)
    base = drop_to(order, to, stop, cut).reshape(SHAPE)
    hand = np.where(inside, np.maximum(z - base, 0), np.nan).astype("f4")
    hand[sea] = np.nan
    say("height above creeks")

    # River: level that reaches each cell from the Fraser over the real, uncarved ground
    fraser = river_poly & (np.arange(SHAPE[0])[:, None] > SHAPE[0] * .6)
    reach, _, _ = flood(z, fraser & np.isfinite(z), NBR)
    reach = np.where(inside & np.isfinite(reach), reach, np.nan).astype("f4")
    say("river reach")
    np.savez(RAW / "terrain.npz", z=z.astype("f4"), hollow=lab, depth=depth.astype("f4"), hand=hand, reach=reach, lakes=lakes)
    pickle.dump(table, open(RAW / "hollows.pkl", "wb"))
    say("saved")


if __name__ == "__main__":
    main()
