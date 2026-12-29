"""Download the City of Burnaby open data layers the planner needs into ./raw."""
import json
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

BASE = "https://gis.burnaby.ca/arcgis/rest/services/OpenData"
RAW = Path(__file__).resolve().parent.parent / "raw"
LAYERS = {
    "san": "OpenData2/MapServer/10",
    "comb": "OpenData2/MapServer/14",
    "svc": "OpenData2/MapServer/11",
    "csvc": "OpenData2/MapServer/15",
    "water": "OpenData2/MapServer/6",
    "parcels": "OpenData4/MapServer/7",
    "bldg": "OpenData4/MapServer/18",
    "ocp": "OpenData1/MapServer/11",
    "cpa": "OpenData1/MapServer/10",
    "parks": "OpenData1/MapServer/6",
    "street": "OpenData5/MapServer/8",
    "stn": "OpenData5/MapServer/10",
    "lakes": "OpenData3/MapServer/8",
    "bnd": "OpenData3/MapServer/12",
}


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

    def page(offset):
        return get(f"{url}/query", where="1=1", outFields="*", outSR=26910, f="geojson",
                   orderByFields="OBJECTID", geometryPrecision=2,
                   resultOffset=offset, resultRecordCount=size)["features"]

    with ThreadPoolExecutor(3) as pool:
        features = [f for p in pool.map(page, range(0, total, size)) for f in p]
    if len(features) != total:
        raise RuntimeError(f"{name}: expected {total} records, got {len(features)}")
    crs = {"type": "name", "properties": {"name": "EPSG:26910"}}
    (RAW / f"{name}.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "crs": crs, "features": features}))
    print(f"{name}: {total} records", flush=True)


if __name__ == "__main__":
    RAW.mkdir(exist_ok=True)
    for layer in sys.argv[1:] or LAYERS:
        download(layer)
