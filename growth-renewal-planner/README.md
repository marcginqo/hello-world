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
python3 pipeline/rezonings.py  # rezoning report into pipeline/rezonings.csv; review the diff
python3 pipeline/build.py      # writes web/data/, about 30 seconds
npm test
```

## Layout

| Path | Purpose |
|---|---|
| `pipeline/download.py` | Fetches 14 layers from the city's ArcGIS server |
| `pipeline/rezonings.py` | Reads the city's rezoning report (PDF). Holds the hand corrections |
| `pipeline/addresses.py` | Matches report addresses to lots |
| `web/search.js`, `web/data/addresses.json` | Address search, written by `../transit-site-finder/pipeline/share_search.py`. Run it after `build.py`, because it points addresses at this app's lots |
| `pipeline/build.py` | Joins, network links, pipe overlaps |
| `web/model.js` | Growth, capacity, scoring, projects and costs |
| `web/app.js` | Interface and map |

## Assumptions to review

All of these are assumptions, not city figures. Weights, cut-offs, densities and costs can be changed in the app. The rest are constants in `web/model.js` and `pipeline/build.py`.

| Assumption | Value |
|---|---|
| Floor area ratio by plan designation | 0.7 (up to 4 units) to 7.5 (40+ storeys) |
| Growth | 56% by 2050, arriving in equal yearly steps |
| Rezoning applications | Take up to 80% of each year's growth. The rest is shared by unused floor area |
| Wait for final adoption | 1 year after third reading, 2 after second, 4 before that |
| Final adoption to move-in | 4 years, at most 500 homes a year per application |
| People per home | 2.1, less the people already on a fully redeveloped site |
| Stalled applications | Left out after five years without progress, unless adopted |
| Growth trigger | 30 added people per hectare within 100 m sets the "needed by" year |
| Existing floor area | Footprint times height, 3 m per storey |
| Material concern | 1.0 asbestos cement to 0.1 plastic |
| Sewage | 300 L per person per day, Harmon peaking |
| Groundwater and rain inflow | 0.13 L/s per hectare |
| Non-residential flow | 3 L per m² of floor per day |
| Unit costs | Placeholders, set in the Costs tab |

## Rezoning applications

Source: the city's [Major Development Projects report](https://www.burnaby.ca/sites/default/files/acquiadam/2024-08/Major-Development-Projects.pdf), updated to November 24, 2026. It lists 140 applications. 78 can be used, 54 have no home count, 6 look replaced by a newer application and 2 give no usable address. The corrections and the reason for each are at the top of `pipeline/rezonings.py`. One needs a check by someone who knows the sites: 14-26 and 20-03 share a site at 7679 and 7701 18th Street. 14-26 is left out by default because it has stalled.

22-32 and 25-02 at 7000 Lougheed Highway are separate homes, so both are counted: phase 1A (buildings A and G) and phase 1B (buildings F and J).

At 6800 Lougheed Highway, 25-10 (phase 1A) replaces 23-06. 23-14 is phase 1B and is counted with its 2024 home count, which may change under the 2026 master plan update (25-18).

Phase 1 of the Willingdon Lands (22-29) is placed on the site's remaining small lots, which is a guess.

## Known limits

- Growth on a large site is placed at the middle of each lot, so pipes near its edge can be missed.
- Some homes in adopted applications may already be built and lived in. The report does not say.

- About 12% of lots have no usable service line record, so they use the nearest main.
- Where a sewer can split, traces follow the larger pipe.
- Traces stop where the city's data stops. Regional trunk sewers are not included.
- There is no capacity estimate for pumped mains or anything downstream of a combined sewer.

## Data licence

Contains information licensed under the [Open Government Licence – Burnaby](https://data.burnaby.ca/pages/open-government-licence). This is not a City of Burnaby product. The map uses [MapLibre GL JS](https://maplibre.org/) 5.24.1, included in `web/vendor/`.
