# Boeddha: a pet for your Android home screen

Boeddha lives in a home-screen widget and reacts to your day:

| Mood | When |
|---|---|
| Sleepy | Between your bedtime and wake time |
| Loved | For an hour after you tap the widget |
| Zoomies | You reached your step goal |
| Bored | More than 4 hours of screen time |
| Restless | Under 2,000 steps after 14:00 |
| Content | Any other time |

The rules are checked from top to bottom and the first match wins. They live in
`app/src/main/java/app/boeddha/pet/mood/MoodEngine.kt` and are covered by unit tests.

## Install it on your phone

You need an Android phone with Android 8 or newer.

1. Get `app-debug.apk`: download it from the latest run on the repository's
   **Actions** tab (artifact **boeddha-apk**, which arrives as a zip) or build it yourself, as described below.
2. Open the APK on your phone. Android asks you to allow installing apps from
   that source (your browser or file manager); allow it and install.
3. Open **Boeddha**:
   - Tap **Connect** next to Steps and allow Health Connect to share steps.
   - Optionally tap **Allow** next to Screen time, find Boeddha under
     **Usage access** and switch it on.
   - Set the name, step goal, bedtime and wake time.
4. Tap **Add Boeddha to the home screen**, or long-press the home screen,
   choose **Widgets** and drag Boeddha out. It can be resized from 2×2 to 4×2 and larger.

Tap the widget to pet Boeddha. Tap the name to open the app.

## How it works

- **Widget:** Jetpack Glance. A small layout shows Boeddha and the mood;
  a wide one adds the name, message, a step bar and screen time (pink past 4 hours).
- **Steps:** Health Connect, today's total only. On Android 15 and newer the app
  also asks to read in the background, so the widget stays current while the app is closed.
  Without that, steps update whenever you open the app.
- **Screen time:** Android's usage stats, from app open and close events.
- **Updates:** WorkManager refreshes the widget about every 30 minutes, the
  practical limit for widgets. Opening the app or tapping the widget refreshes straight away.
- **Privacy:** everything stays on the phone. The app has no internet permission.

## Build it yourself

Open the `android` folder in Android Studio and press Run, or from a terminal
with JDK 17+ and the Android SDK installed:

```bash
cd android
./gradlew test assembleDebug
```

The APK is written to `app/build/outputs/apk/debug/app-debug.apk`.

`app/debug.keystore` is Android's standard debug key, shared so that builds from
any machine install over each other. Publishing to the Play Store would need a
separate, private release key.

## Artwork

The six mood drawings in `app/src/main/res/drawable-nodpi/` were exported from the
interactive mock-up in `pet-widget/plan.html`. To change Boeddha's look, edit the
drawing there and export the PNGs again.
