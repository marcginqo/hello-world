# Burnaby transit site finder

A static web map that groups neighbouring lots near rapid transit in Burnaby, BC into sites that can hold the height the city plans, and shows the buildings in 3D. It is separate from the other two apps in this repository.

**It is a first look, not zoning advice, an appraisal or a City of Burnaby product.**

## Run it

```
npm start                 # http://localhost:8080
npm test                  # calculation and data checks
node tests/smoke.cjs      # browser check, needs Playwright
```

## Rebuild the data

```
pip install -r pipeline/requirements.txt
python pipeline/download.py    # city map layers
python pipeline/build.py       # lots, buildings and map context
node pipeline/assemble.mjs     # group lots into sites
python pipeline/outline.py     # merged site outlines
node pipeline/check.mjs        # compare with real applications
```

`build.py` and `check.mjs` read the rezoning applications from `../growth-renewal-planner/web/data`.

## Method

| Part | How |
|---|---|
| Area | Lots touching 800 m around SkyTrain stations or 400 m around the Kootenay Loop bus exchange, from the city's map layer |
| Height | Storeys in the Burnaby 2050 plan, using the higher of the base and overlay designation |
| What fits | Zoning Bylaw 2026: 3 m yards, floors up to 1,400 m² (storeys 7 to 12) and 900 m² (13 and up), 15 m or 25 m between buildings, half of that from a lower neighbour's lot line or the middle of a lane |
| Sites | Neighbours with the same planned height are added until the full height fits, up to 14 lots |
| Homes | Floor area × 85% ÷ average home size |

## Assumptions to review

- Lower floors cover 50% of the site, for 4 storeys under towers and 6 storeys otherwise.
- Average home 65 m². Sites over 1 hectare give up 25% for streets and parks. All three can be changed in the app.
- Lanes are taken as 6 m wide. Neighbours are treated as lower buildings.
- Towers and slabs are simple rectangles (30 × 30 m, 36 × 25 m, 22 m deep slabs).
- One floor is set aside for commercial space where the plan asks for it.
- An old zoning code with an "s" or "r" suffix, such as RM5s, is read as an approved high-density rezoning.
- A building counts as rental when it is zoned for rental, or has five or more unit records and no strata titles.
- Titles and assessed values come from the table behind the city's public property map, which is not in the open data catalogue. Only the building share of value, rounded to 5%, is kept.

## Checks

`check.mjs` compares estimates with 29 real applications. See the result in the app under "How this works". The 20 largest suggestions were also compared with the city's 2026 aerial photo: 19 were low buildings, parking or empty land and one was under construction.
