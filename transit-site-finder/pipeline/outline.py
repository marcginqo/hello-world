"""Add one merged outline to each suggested site. Runs after assemble.mjs."""
import json

import shapely
from pyproj import Transformer

from build import OUT, RAW, rings, write

TO_UTM = Transformer.from_crs(4326, 26910, always_xy=True)
lots = json.loads((OUT / "lots.json").read_text())


def polygon(ring):
    return shapely.Polygon(list(zip(*TO_UTM.transform(*zip(*ring)))))


rows = []
for ids, *rest in json.loads((RAW / "sites.json").read_text()):
    whole = shapely.union_all([polygon(r).buffer(.5, join_style="mitre") for i in ids for r in lots[i][1]]).buffer(-.5, join_style="mitre")
    rows.append([ids, rings(whole, .2), *rest])
write("sites.json", rows)
