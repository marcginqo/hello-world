# hello-world
This is my first repository

I'm a Qlik Solutions Developer in Vancouver, Canada.

## Transit live

A React map of buses, SkyTrain, West Coast Express and SeaBus across Metro Vancouver and the Fraser Valley.

| On the map | Source | Positions |
|---|---|---|
| Metro Vancouver buses | TransLink GTFS-Realtime V3 (needs a free key) | Live GPS |
| Fraser Valley buses | BC Transit GTFS-Realtime (no key) | Live GPS |
| SkyTrain, West Coast Express, SeaBus | TransLink timetable | Estimated |

No public live feed for the trains was found, so they are placed along the track by the timetable. Delays and disruptions don't show.

Tap a stop on a selected route, or any train station, for the next two arrivals of each route. Tracked buses count in their current delay; other times come from the timetable.

The app can be added to a phone's home screen. A service worker (`src/sw.js`) keeps a copy of the app itself, so it opens at once while a sleeping server wakes up; live data is never stored.

**Rain radar** shows Environment Canada's radar pictures of the past hour, one every 6 minutes. The server fetches each picture once, only while someone has the radar open.

The map opens on the user's location if the browser allows it; **Open on** in the list changes that to Vancouver. The position stays in the browser.

**Near me** lists the closest stops, skipping those that offer nothing a closer one doesn't. The browser sends the server a position rounded to about 100 metres and sorts the stops itself. Favourite stops are kept in the browser.

Buses report their position every so often. Between reports they move along their route at timetable pace, and each new report corrects them. A bus stops moving four minutes after its last report, and one that is off its route stays where it reported.

The map opens as a 3D city. **Light**, at the top of the list, sets it to day, night, or to follow the sun in Vancouver (the default). Zoomed in, buses and trains are 3D models; further out they become glowing capsules, then dots (hollow rings are timetable estimates). The switch at the top of the list changes this to flat pictures or plain dots.

**Ride along** follows a moving vehicle near the middle of the map.

Tap any vehicle for a card with its delay and next stop. From there you can ride along, list all **Stops** with expected times, or show the whole **Route**. Stops on the map are marked too, with the next one highlighted.

While riding, the cameras are Behind, Cab, Drone and Above. The speed shown is estimated from the route and timetable. **Fly** hands you the camera: the joystick moves and turns, the arrows on the right change height, and dragging the view looks around. Keyboard: arrow keys or WASD, Page Up and Page Down (or E and Q), Esc to land.

Trains are drawn at street level, also where the real line is in a tunnel or on a viaduct.

Road closures, incidents and major delays on highways come from DriveBC. Closures and lane restrictions on Vancouver's streets come from the layer behind the city's Road Ahead map (roadahead.vancouver.ca); streets in other cities are not included. Weather and official weather warnings come from Environment and Climate Change Canada.

### Run it

Needs Node 22.9 or newer.

```bash
npm install
cp .env.example .env   # then put your TransLink key in .env
npm run dev            # http://localhost:5173
```

Without a key everything works except TransLink buses. Get one at https://www.translink.ca/developer. The key stays on the server; `.env` is git-ignored.

For production, `npm run build` then `npm start` serves the app and API together on port 8787. The build also downloads both timetables and stores them ready to use in `data/cache`, so the server has them within seconds of starting.

### Put it online with Render

`render.yaml` holds the setup, so this works from a phone browser:

1. Sign in at https://dashboard.render.com with GitHub and give it access to this repository.
2. Choose **New**, then **Blueprint**, and pick this repository and the branch that has the app.
3. Enter your TransLink key when asked for `TRANSLINK_API_KEY`, then deploy.

The free plan sleeps after 15 minutes without visitors, and the next visit takes about 20 seconds to load. The daily request count resets whenever the service restarts.

### How it works

- `server/` checks for newer timetables once its copy is a day old, polls the bus feeds and works out train positions. All viewers share one cached copy, and feeds are only polled while someone is watching.
- `src/` is the React and MapLibre front end. The basemap is OpenFreeMap data in a style of its own (`mapStyle.ts`); `models.ts` and `VehicleLayer.ts` draw the 3D vehicles, and `camera.ts` holds the ride cameras.
- `shared/` holds the API types and Pacific time handling. BC stayed on UTC-7 in November 2026, which older timezone data gets wrong.

A TransLink key allows 1,000 requests a day. The server asks for bus positions every 100 seconds (`TRANSLINK_POLL_SECONDS`) and for service alerts every 15 minutes, 960 a day in all, and stops at 980.

### Checks

```bash
npm test
npm run typecheck
```
