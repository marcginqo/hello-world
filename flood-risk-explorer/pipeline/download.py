"""Download the city map layers and the national LiDAR elevation grid into ./raw."""
import json
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

BASE = "https://gis.burnaby.ca/arcgis/rest/services"
RAW = Path(__file__).resolve().parent.parent / "raw"
LAYERS = {
    "storm": "OpenData/OpenData2/MapServer/18",
    "ditch": "OpenData/OpenData2/MapServer/21",
    "creek": "OpenData/OpenData3/MapServer/4",
    "river": "OpenData/OpenData3/MapServer/10",
    "parcels": "OpenData/OpenData4/MapServer/7",
    "bldg": "OpenData/OpenData4/MapServer/18",
    "bnd": "OpenData/OpenData3/MapServer/12",
    "ocp": "OpenData/OpenData1/MapServer/11",
    "parks": "OpenData/OpenData1/MapServer/6",
    "street": "OpenData/OpenData5/MapServer/8",
    "stn": "OpenData/OpenData5/MapServer/10",
    "geo": "Other/BBOT/MapServer/21",
    "petro": "Other/BBOT/MapServer/31",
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


def elevation():
    """Bare-ground elevation, 1 m national LiDAR mosaic averaged to a 2 m grid in the city's projection."""
    import numpy as np
    import rasterio
    from rasterio.transform import from_origin
    from rasterio.warp import Resampling, reproject, transform_bounds
    from rasterio.windows import from_bounds

    box, size = (494900, 5447100, 508500, 5460700), 6800
    url = "https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-mosaic-1m/2_3-mosaic-1m-dtm.tif"
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY="4"), rasterio.open("/vsicurl/" + url) as src:
        window = from_bounds(*transform_bounds(26910, src.crs, *box), src.transform).round_offsets().round_lengths()
        shape = (int(window.height / 2), int(window.width / 2))
        data = src.read(1, window=window, out_shape=shape, resampling=Resampling.average, masked=True)
        grid = src.window_transform(window) * rasterio.Affine.scale(window.width / shape[1], window.height / shape[0])
        out = np.full((size, size), np.nan, "f4")
        reproject(data.filled(np.nan).astype("f4"), out, src_transform=grid, src_crs=src.crs, src_nodata=np.nan,
                  dst_transform=from_origin(box[0], box[3], 2, 2), dst_crs=26910, dst_nodata=np.nan,
                  resampling=Resampling.bilinear)
    np.save(RAW / "dem.npy", out)
    print("dem: done")


if __name__ == "__main__":
    RAW.mkdir(exist_ok=True)
    for layer in sys.argv[1:] or [*LAYERS, "dem"]:
        elevation() if layer == "dem" else download(layer)
