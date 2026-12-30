# Burnaby transit site finder

A static web map that groups neighbouring lots near rapid transit in Burnaby, BC into sites that can hold the height the city plans, and shows the buildings in 3D with a rough cost, value and break-even price. It is separate from the other two apps in this repository.

**It is a first look, not zoning advice, an appraisal or a City of Burnaby product.**

It has two views. The **City view** shows how many lots can reach their planned height, by station, and regroups them when a spacing rule changes. It shows no prices or assessed values. The **Site view** lists sites with cost and value. The switch only changes what is shown: `web/data/lots.json` holds assessed totals either way.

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
node pipeline/rules.mjs        # regroup all lots under 48 rule settings, several minutes
node pipeline/check.mjs        # compare with real applications
python pipeline/share_search.py  # give the other two apps the same address search
```

`build.py` and `check.mjs` read the rezoning applications from `../growth-renewal-planner/web/data`.

## Method

| Part | How |
|---|---|
| Area | Lots touching 800 m around SkyTrain stations or 400 m around the Kootenay Loop bus exchange, from the city's map layer |
| Height | Storeys in the Burnaby 2050 plan, using the higher of the base and overlay designation |
| What fits | Zoning Bylaw 2026: 3 m yards, floors up to 1,400 m² (storeys 7 to 12) and 900 m² (13 and up), 15 m or 25 m between buildings, half of that from a lower neighbour's lot line or the middle of a lane |
| Sites | Neighbours with the same planned height are added until the full height fits, up to 14 lots |
| Rule tests | Towers 15 to 30 m apart, 7 to 12 storeys 9 to 18 m apart, 2 to 4 m from lot lines, with or without smaller buildings (`web/city.js`) |
| Homes | Floor area × 85% ÷ average home size |
| Money | Sales less construction, parking, charges, other costs, profit and land. Rates and sources are in `web/money.js` and in the app under "How this works" |
| Search | Every civic address in the city, from the lot layer and the property table (`web/search.js`) |

## Assumptions to review

- Lower floors cover 50% of the site, for 4 storeys under towers and 6 storeys otherwise.
- Average home 65 m². Sites over 1 hectare give up 25% for streets and parks. All three can be changed in the app.
- Lanes are taken as 6 m wide. Neighbours are treated as lower buildings.
- Towers and slabs are simple rectangles (30 × 30 m, 36 × 25 m, 22 m deep slabs).
- Smaller buildings (25 × 25 m, 28 × 20 m, 24 × 18 m, 18 × 18 m) are only tried when that is switched on in the City view. The bylaw allows them, so the number of lots that work alone depends on this choice.
- One floor is set aside for commercial space where the plan asks for it.
- An old zoning code with an "s" or "r" suffix, such as RM5s, is read as an approved high-density rezoning.
- A building counts as rental when it is zoned for rental, or has five or more unit records and no strata titles.
- All homes are condos sold at one price, $1,150 per sq ft, near 2026 asking prices. Results are very sensitive to it.
- Half a parking stall per home, 30% on top of construction for design, loans and selling, 13% profit, and below-market homes worth 40% of a sold home.
- Land costs today's assessed value plus 20%. Unit records repeat the value of the whole lot, so only titles are added up.
- Sewer charges use the Fraser area rate, the higher of the two in Burnaby.
- A condo building counts as finished when its homes have separate titles issued since about 2010. A rental building counts as most likely finished with 30 or more unit addresses and a building value of $5 million or more, unless the height on record is that of an older low building. The city publishes no list of finished buildings.
- Titles and assessed values come from the table behind the city's public property map, which is not in the open data catalogue. Each lot keeps its total, rounded to $10,000, and the building share, rounded to 5%.

## Checks

`check.mjs` compares estimates with 29 real applications. See the result in the app under "How this works". The 20 largest suggestions were also compared with the city's 2026 aerial photo: 19 were low buildings, parking or empty land and one was under construction.
