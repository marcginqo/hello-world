# Next Meeting — Android home screen widget

A home screen widget that shows your **next meeting**, **what you need to know** before it, and a big **Join** button.

```
┌───────────────────────────────────────┐
│ ● NEXT MEETING              in 12:04  │
│ Q1 roadmap review                     │
│ Today · 10:30 – 11:15                 │
│                                       │
│ •  You haven't RSVP'd yet             │
│ •  With Priya, Sam, Lena +4           │
│ •  Finalize launch dates for the app  │
│ •  2 linked docs in the invite        │
│ •  Straight into "1:1 with Sam" 11:15 │
│                                       │
│ ┌───────────────────────────────────┐ │
│ │            Join Meet              │ │
│ └───────────────────────────────────┘ │
└───────────────────────────────────────┘
```

## What it shows

| | |
|---|---|
| **Header** | "Next meeting" or "Happening now", in the event's calendar color, with a live countdown in the last hour |
| **Title + time** | "Today · 10:30 – 11:15", "Tomorrow · …", or "Ends 11:15 · started 10:30" |
| **Need to know** | RSVP still pending / tentative · you're the organizer · who's coming (organizer first, declines counted) · physical room · the first agenda lines from the invite (call boilerplate stripped) · linked docs · back-to-back warning |
| **Join button** | Detects Google Meet, Zoom, Teams, Webex, Whereby, GoTo, Chime and Jitsi links in the location or description; opens the matching app if installed. Falls back to "Open in calendar". |

Tapping the card opens the event in your calendar app. The widget resizes: small shows title + Join, medium adds two notes, tall shows everything. On Android 12+ it follows your wallpaper colors and dark mode.

## How it works

- Reads the calendars already synced to the phone through Android's `CalendarContract` (Google, Outlook/Exchange, Samsung…). No accounts, no network, nothing leaves the device. Only permission: `READ_CALENDAR`.
- Skips all-day events, cancelled events, events you declined, and hidden calendars. A running meeting stays on screen until it ends, unless the next one starts within 5 minutes.
- Updates itself when the calendar changes (content-trigger job), at the moments the display changes (countdown start, meeting start/end), every 10 minutes otherwise, and on time-zone / clock changes.

## Build & install

Requires the Android SDK (Android Studio, or `ANDROID_HOME` set).

```sh
cd NextMeetingWidget
./gradlew assembleDebug          # → app/build/outputs/apk/debug/app-debug.apk
./gradlew installDebug           # with a phone connected over USB/ADB
./gradlew testDebugUnitTest      # logic tests (link detection, notes, time labels)
```

Then open **Next Meeting** once, tap **Allow calendar access**, and add the widget from your home screen's widget picker.

## Code map

| File | Role |
|---|---|
| `CalendarRepository.kt` | Queries upcoming instances + attendees from the calendar provider |
| `MeetingBrief.kt` | Builds the "what you need to know" notes and time labels (pure Kotlin, unit-tested) |
| `JoinLinks.kt` | Finds the video-call link and other linked docs (pure Kotlin, unit-tested) |
| `NextMeetingWidget.kt` | Widget provider: renders RemoteViews per size, schedules refreshes |
| `CalendarChangeJob.kt` | Refreshes the widget when calendar data changes |
| `SetupActivity.kt` | Launcher screen that requests calendar permission |
