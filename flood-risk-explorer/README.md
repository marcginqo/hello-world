# Burnaby flood explorer

A static web map that shows where heavy rain, rising creeks or the Fraser River could reach buildings in Burnaby, BC. It is separate from the growth and renewal planner in this repository.

**It is a screening tool, not a City of Burnaby product and not a flood map for permits, insurance or emergencies.**

## Run it

```
npm start                 # http://localhost:8080
npm test                  # calculation and data checks
node tests/smoke.cjs      # browser check, needs Playwright
```

## Rebuild the data

```
pip install -r pipeline/requirements.txt
python pipeline/download.py   # city layers and LiDAR heights
python pipeline/terrain.py    # hollows, height above creeks, river reach
python pipeline/build.py      # files in web/data
python ../transit-site-finder/pipeline/share_search.py   # address search, pointed at this app's lots
```

`pipeline/pipes.py` links storm mains downstream and estimates capacity. `build.py` calls it.

## Method

| Part | How |
|---|---|
| Ground | National 1 m LiDAR model averaged to 2 m, with creeks and ditches cut through roads |
| Rain | Each hollow fills with rain from its catchment minus nearby pipe capacity. Overflow goes to the next hollow. The worst duration from 5 minutes to 24 hours is used |
| Pipes | Rational method over Manning full-pipe capacity, with runoff values from the city's design manual |
| Creeks | Height above the creek or lake that the ground drains to |
| River | Ground below the level, or only ground the water can reach over dikes and roads |
| Buildings | Outlines of 50 m² or more with at least 10 cm of water at the lowest wall. For rain, the hollow must touch a tenth of the wall line |

## Assumptions to review

- Rainfall uses GHD's 2025 zone 5 for Metro Vancouver, chosen by comparing averages with local gauges because the zone map was not found.
- Climate increases for 24-hour rain (moderate scenario) are applied to every duration.
- "Drains working" is a user setting, 50% at the start. It is not a measurement.
- Where the nearest pipe has no estimate, drains take 20 mm/h. Where there is only a ditch, 10 mm/h.
- Combined-sewer areas have no pipe estimate.
- The ground survey may predate the dike section finished in 2021. It shows a way in near Glenlyon Creek at about 2.8 m.
- Creek branches named "JR" are counted under Jerry Rogers Creek.

## Checks against real flooding

Weak so far. Gilmore Avenue by Still Creek flooded in 2017 and is within 60 m of water at a 0.5 m creek rise, but so are 19% of street points sampled across the city. Still Creek Drive, partly closed in 2020, is not reached until 2 m at the point tested. The city does not publish flood reports, so crew records would be the best next test.

## Sources

City of Burnaby open data and Engineering Design Criteria Manual (July 2026), Natural Resources Canada High Resolution Digital Elevation Model, GHD 2025 rainfall curves through [OpenIDF](https://github.com/parsamivehchi/openidf).
