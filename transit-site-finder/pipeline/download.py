"""Download the City of Burnaby map layers into ./raw as GeoJSON (UTM zone 10, metres)."""
import json
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

BASE = "https://gis.burnaby.ca/arcgis/rest/services"
RAW = Path(__file__).resolve().parent.parent / "raw"
PLAN = "BurnabyMap/BBY_PUBLIC_TOC/MapServer"
LAYERS = {
    "toa": f"{PLAN}/139", "zone": f"{PLAN}/42", "ocp": f"{PLAN}/45", "stream": f"{PLAN}/145",
    "special": f"{PLAN}/146", "heritage": f"{PLAN}/41", "newpark": f"{PLAN}/144",
    "parcels": "OpenData/OpenData4/MapServer/7", "bldg": "OpenData/OpenData4/MapServer/18",
    "parks": "OpenData/OpenData1/MapServer/6", "street": "OpenData/OpenData5/MapServer/8",
    "stn": "OpenData/OpenData5/MapServer/10", "rail": "OpenData/OpenData5/MapServer/11",
    "bnd": "OpenData/OpenData3/MapServer/12",
    "titles": "BurnabyMap/BBY_PUBLIC_TBL/MapServer/1",
}
# The property table has one row per title. Only what the pipeline needs is downloaded.
FIELDS = {"titles": "OBJECTID,BPD_GIS_ID,LEGAL_TYPE,PTS_LTO_PID,ADDR_FULL,PER_ZONING,PTS_GROSS_LAND_VALUE_CURRENT,PTS_GROSS_IMPR_VALUE_CURRENT"}


def get(url, **params):
    error = None
    for attempt in range(4):
        try:
            with urllib.request.urlopen(f"{url}?{urllib.parse.urlencode(params)}", timeout=60) as r:
                body = json.load(r)
            if "error" in body:
                raise RuntimeError(body["error"])
            return body
        except Exception as e:  # network errors and ArcGIS error bodies are both worth a retry
            error = e
            time.sleep(1 + attempt)
    raise RuntimeError(f"{url}: {error}")


def download(name):
    url = f"{BASE}/{LAYERS[name]}"
    total = get(f"{url}/query", where="1=1", returnCountOnly="true", f="json")["count"]
    size = min(get(url, f="json").get("maxRecordCount", 1000), 2000)
    table = name in FIELDS
    shape = {"returnGeometry": "false", "f": "json"} if table else {"outSR": 26910, "geometryPrecision": 2, "f": "geojson"}

    def page(offset):
        return get(f"{url}/query", where="1=1", outFields=FIELDS.get(name, "*"), orderByFields="OBJECTID",
                   resultOffset=offset, resultRecordCount=size, **shape)["features"]

    with ThreadPoolExecutor(4) as pool:
        features = [f for p in pool.map(page, range(0, total, size)) for f in p]
    if len(features) != total:
        raise RuntimeError(f"{name}: expected {total} records, got {len(features)}")
    if table:
        body = [f["attributes"] for f in features]
    else:
        body = {"type": "FeatureCollection", "crs": {"type": "name", "properties": {"name": "EPSG:26910"}}, "features": features}
    (RAW / f"{name}.{'json' if table else 'geojson'}").write_text(json.dumps(body))
    print(f"{name}: {total} records", flush=True)


if __name__ == "__main__":
    RAW.mkdir(exist_ok=True)
    for layer in sys.argv[1:] or LAYERS:
        download(layer)
