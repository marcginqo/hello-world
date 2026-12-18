# Next Race: an F1 widget for Android

A home-screen widget showing the next Grand Prix: the round, circuit and weekend
dates, every session in your phone's time zone, and a countdown to the next one.
The app also sends a reminder before the sessions you choose.

## Widget sizes

| Size | Shows |
|---|---|
| 2×2 | Round, race name, next session and countdown |
| 4×2 | Adds the location, weekend dates and session time |
| 4×3 and taller | Adds the whole weekend: practice, sprint, qualifying and race |

The next session is in red, finished ones are dimmed, and a session that's running shows "Live now".
Sessions whose time isn't announced yet show "time TBC". Tap the widget to open the app.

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

Next Race is an unofficial fan app. It needs internet access only to download the calendar,
and has no account or tracking.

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
