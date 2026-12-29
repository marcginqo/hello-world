# Growth and renewal planner

A map-based screening tool for Burnaby, BC. It ranks streets where an old sewer main, an old water main and planned growth overlap, so both pipes could be replaced in one dig before development arrives.

**This is not an engineering assessment.** The open data has no pipe breaks, inspections, flow measurements or costs. A high score means "look here first".

## Run it

```sh
npm start        # serves web/ at http://localhost:8080
npm test         # calculation tests, including checks on the real data
node tests/smoke.cjs [screenshot folder]   # browser test, needs Playwright
```

`web/` is a static site. Any web host can serve it as is, with no server code, keys or map tiles.

## Refresh the data

```sh
pip install -r pipeline/requirements.txt
python3 pipeline/download.py   # city layers into raw/ (not committed)
python3 pipeline/build.py      # writes web/data/, about 30 seconds
npm test
```

## Layout

| Path | Purpose |
|---|---|
| `pipeline/download.py` | Fetches 14 layers from the city's ArcGIS server |
| `pipeline/build.py` | Joins, network links, pipe overlaps |
| `web/model.js` | Growth, capacity, scoring, projects and costs |
| `web/app.js` | Interface and map |

## Assumptions to review

All of these are assumptions, not city figures. Weights, cut-offs, densities and costs can be changed in the app. The rest are constants in `web/model.js` and `pipeline/build.py`.

| Assumption | Value |
|---|---|
| Floor area ratio by plan designation | 0.7 (up to 4 units) to 7.5 (40+ storeys) |
| Growth | 56% by 2050, arriving in a straight line, shared by unused floor area |
| Growth trigger | 30 added people per hectare within 100 m sets the "needed by" year |
| Existing floor area | Footprint times height, 3 m per storey |
| Material concern | 1.0 asbestos cement to 0.1 plastic |
| Sewage | 300 L per person per day, Harmon peaking |
| Groundwater and rain inflow | 0.13 L/s per hectare |
| Non-residential flow | 3 L per m² of floor per day |
| Unit costs | Placeholders, set in the Costs tab |

## Known limits

- About 12% of lots have no usable service line record, so they use the nearest main.
- Where a sewer can split, traces follow the larger pipe.
- Traces stop where the city's data stops. Regional trunk sewers are not included.
- There is no capacity estimate for pumped mains or anything downstream of a combined sewer.

## Data licence

Contains information licensed under the [Open Government Licence – Burnaby](https://data.burnaby.ca/pages/open-government-licence). This is not a City of Burnaby product. The map uses [MapLibre GL JS](https://maplibre.org/) 5.24.1, included in `web/vendor/`.
