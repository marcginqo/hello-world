# Next Race: F1 widgets for Android

Three home-screen widgets and an app with four tabs (Next race, Results, Standings, News):

- **Next Race**: the next Grand Prix with every session in your phone's time zone, a countdown,
  and a reminder before the sessions you choose.
- **F1 results & news**: the podium of the last Grand Prix with driver photos, and the latest
  headlines from formula1.com.
- **F1 standings**: the drivers' or teams' championship; tap the corner button to switch.

Tapping a widget opens the matching tab in the app. The app has the full classification,
both championships and the news with summaries.

## Next Race widget sizes

| Size | Shows |
|---|---|
| 2×2 | Round, race name, next session and countdown |
| 4×2 | Adds the location, weekend dates and session time |
| 4×3 and taller | Adds the whole weekend: practice, sprint, qualifying and race |

The next session is in red, finished ones are dimmed, and a session that's running shows "Live now".
Sessions whose time isn't announced yet show "time TBC". Tap the widget to open the app.

## Results & news and standings widgets

| Size | Results & news | Standings |
|---|---|---|
| 2×2 | The winner | Top drivers or teams by code |
| 4×2 | The podium: photo, gap and team colour | Top 3 with photos |
| 4×3 | Adds 3 headlines | Top 5 drivers or top 6 teams |
| 4×4 and taller | Adds 5 headlines | Top 10 |

Tap a headline to read it in your browser.

Teams appear as their colour (approximately their 2026 livery) instead of a logo:
team logos are trademarks, and the only copies on Wikipedia are kept there under fair use,
which doesn't extend to an app.

## Reminders

In the app, switch reminders on, choose how long before (5, 15 or 30 minutes, or 1 hour)
and which sessions: practice, sprint and sprint qualifying, qualifying, race. Qualifying,
sprint and race are on by default.

- Android 13+ asks for permission to show notifications.
- For reminders to the minute, allow **Alarms & reminders** for Next Race (the app links
  to the setting). Without it, Android may deliver them up to about 10 minutes late.
- Reminders are set for the coming three weeks and renewed automatically, also after
  a restart or an update.

## Where the data comes from

The calendar comes from the free [Jolpica F1 API](https://github.com/jolpica/jolpica-f1)
(`api.jolpi.ca`), the community successor of the Ergast API. The app downloads this season's
and next season's calendars at most every 12 hours and keeps a copy on the phone, so the
widget also works offline. The countdown is redrawn every 30 minutes and whenever a reminder fires.

Between seasons, Jolpica can lag behind the official announcement. For that gap the app has a
built-in 2027 calendar (`app/src/main/assets/fallback-2027.json`): all 24 rounds, 10 sprint
weekends and 120 sessions with their start times, taken from formula1.com's 2027 race pages on
18 December 2026 and checked against Wikipedia's 2027 season page. Times are stored in UTC, so the
Las Vegas race (Saturday 20:00 local) is on Sunday's date in the file. The widget counts down to each
session and reminders work from it. As soon as Jolpica has the 2027 season, its data replaces the
fallback, so any later timetable changes come through.

Results and standings also come from Jolpica: the last race of the current season (or of the
previous season, until the new one starts) and the standings of that same season. They're checked
at most every 3 hours. News comes from the formula1.com RSS feed (`formula1.com/en/latest/all.xml`),
checked at most every hour. The app shows the headline and summary and opens the article in your browser.

Driver photos are the lead image of each driver's English Wikipedia article, used only when that
image is a freely licensed file on Wikimedia Commons. Each photo is downloaded once, cropped to a
circle and kept on the phone; drivers without a usable photo are shown as a team-coloured disc
with their code. **Photo credits** in the app links each photo to its Commons page, which names
the photographer and the licence.

Next Race is an unofficial fan app with no connection to Formula 1. It uses the internet only for
the downloads above, and has no account or tracking.

## Install

1. Download `app-debug.apk` from the latest **Next Race app** run on the repository's
   **Actions** tab (artifact **next-race-apk**), or build it yourself, as described below.
2. Open it on your phone and allow installing from that source.
3. Open **Next Race**, allow notifications, and tap **Add the widget to the home screen**.

## Build it yourself

```bash
cd next-race
./gradlew test assembleDebug
```

The APK is written to `app/build/outputs/apk/debug/app-debug.apk`. The calendar logic
(parsing, picking the next race and session, reminder times, countdowns) is covered by
unit tests in `app/src/test`. They run on a test calendar in the API's format.
