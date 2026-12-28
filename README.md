# hello-world
This is my first repository

I'm a Qlik Solutions Developer in Vancouver, Canada.

## Transit live

A React map of buses, SkyTrain and West Coast Express across Metro Vancouver and the Fraser Valley.

| On the map | Source | Positions |
|---|---|---|
| Metro Vancouver buses | TransLink GTFS-Realtime V3 (needs a free key) | Live GPS, solid dots |
| Fraser Valley buses | BC Transit GTFS-Realtime (no key) | Live GPS, solid dots |
| SkyTrain, West Coast Express | TransLink timetable | Estimated, hollow rings |

No public live feed for the trains was found, so they are placed along the track by the timetable. Delays and disruptions don't show.

### Run it

Needs Node 22.9 or newer.

```bash
npm install
cp .env.example .env   # then put your TransLink key in .env
npm run dev            # http://localhost:5173
```

Without a key everything works except TransLink buses. Get one at https://www.translink.ca/developer. The key stays on the server; `.env` is git-ignored.

For production, `npm run build` then `npm start` serves the app and API together on port 8787.

### How it works

- `server/` downloads both timetables daily, polls the bus feeds and works out train positions. All viewers share one cached copy, and feeds are only polled while someone is watching.
- `src/` is the React and MapLibre front end. The basemap is OpenFreeMap.
- `shared/` holds the API types and Pacific time handling. BC stayed on UTC-7 in November 2026, which older timezone data gets wrong.

A TransLink key allows 1,000 requests a day. The server polls every 90 seconds (`TRANSLINK_POLL_SECONDS`) and stops at 980 a day.

### Checks

```bash
npm test
npm run typecheck
```
