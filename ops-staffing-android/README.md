# OPS Staffing: Android widgets for a Fabric semantic model

An Android app with two home-screen widgets. Both show live numbers from a Microsoft Fabric / Power BI semantic model (by default, **OPS Staffing Model**).

| Widget | What it shows |
|---|---|
| **OPS Staffing KPIs** | Up to 4 values. Each one is a measure or a DAX expression, e.g. `[Open Roles]` |
| **OPS Staffing table** | The first rows of any DAX query, e.g. open roles by client |

## How it works

```
Widget (Jetpack Glance) ──reads──▶ cached snapshot (DataStore)
                                        ▲
WorkManager, every 15 min to 4 h ──────┘ writes
   │
   ├─ MSAL: gets a token silently for the signed-in user (delegated, Dataset.Read.All)
   └─ Power BI REST API
        GET  /v1.0/myorg/groups/{workspaceId}/datasets                       (finds the model by name)
        POST /v1.0/myorg/groups/{workspaceId}/datasets/{modelId}/executeQueries   (runs the DAX)
```

* Queries run **as the signed-in user**, so their permissions and any row-level security apply.
* Every KPI comes back in one query: `EVALUATE ROW("k0", [Measure A], "k1", [Measure B], …)`. If that query fails, the app runs each KPI on its own so one bad expression doesn't blank the rest.
* The app can list the model's measures with `INFO.VIEW.MEASURES()`, and you tap one to add it as a KPI.
* The widgets read from a local cache. They draw straight away and keep showing the last numbers when the phone is offline.

## One-time setup

### 1. Register an app in Entra ID
In the Azure portal, go to **Microsoft Entra ID → App registrations → New registration**.

1. **Name:** e.g. `OPS Staffing Android`. **Supported account types:** *Accounts in this organizational directory only*.
2. **Authentication → Add a platform → Android.**
   * Package name: `com.ginqo.opsstaffing`
   * Signature hash: the app shows this on its first screen under *Account*. You can also compute it from your debug key:
     ```bash
     keytool -exportcert -alias androiddebugkey -keystore ~/.android/debug.keystore -storepass android \
       | openssl sha1 -binary | openssl base64
     ```
     Each signing key has its own hash. Add another Android entry for your release key later.
3. **API permissions → Add a permission → Power BI Service → Delegated → `Dataset.Read.All`.** Grant admin consent if your tenant requires it.
4. Copy the **Application (client) ID** and the **Directory (tenant) ID**, or use your tenant's domain instead of the tenant ID.

### 2. Check Fabric / Power BI settings
* **Tenant setting** (Fabric admin portal → Tenant settings → Integration settings): turn on **Semantic Model Execute Queries REST API** (older tenants may still call it *Dataset Execute Queries REST API*).
* **Permissions:** each user needs **Build** permission on *OPS Staffing Model*. To look the model up by name (or with *Browse models*), they also need a role in the workspace (Viewer or higher). With only a direct Build share, enter the model's ID in the app instead. It's the GUID after `/datasets/` or `/semanticmodels/` in the model's URL.
* **Workspace ID:** the GUID after `/groups/` in the workspace URL, `https://app.fabric.microsoft.com/groups/<workspace-id>/...`.

### 3. Install the app
**Option A: a ready-made APK.** Download `app-debug.apk` to your phone and open it. Android asks you to allow installs from that source the first time.
You enter the client ID, tenant and workspace in the app, so the same APK works for anyone.

**Option B: build it yourself.** Optionally copy `local.properties.example` to `local.properties` and fill in your IDs, so they're pre-filled in the app (`local.properties` is git-ignored, so your IDs stay out of the repository). Open this folder in Android Studio and run the `app` configuration, or use the command line:
```bash
./gradlew assembleDebug
adb install app/build/outputs/apk/debug/app-debug.apk
```
Needs JDK 17 or newer and Android SDK platform 37.2. Android Studio installs the SDK platform for you.

> Each APK is signed with a key, and Entra ID knows the app by that key's signature hash. If you install a build signed with a different key (for example after building it yourself), register that build's signature hash as well. The app shows the hash on its first screen.

## Using the app
The app has five tabs at the bottom, in the same navy style as the widgets:

| Tab | What's on it |
| --- | --- |
| **Overview** | Your KPIs, large: the first one in a big card, the others in tiles, each with its 8-week trend line, then the table. WTD/MTD/QTD/YTD buttons switch the period on this screen only (each widget keeps its own choice). Pull down, or tap ⟳, to refresh. Numbers older than the refresh interval reload when you open the app. |
| **Connect** | Account (app registration and sign-in) and the semantic model. |
| **Data** | Scope, as-of date and periods. |
| **Widgets** | The KPIs (with their number format) and the table query. |
| **Refresh** | How often the widgets update, and the result of the last refresh. |

Settings changes reload the numbers straight away, so the Overview stays current even when no widget is on the home screen.

### Number formats
Each KPI has a **Format** menu under its name on the Widgets tab:

| Format | 15,977.4 / 1,214,300 / 0.042 shows as |
| --- | --- |
| As in the model | The measure's own format string (the default) |
| Whole number | 15,977 |
| 1 decimal / 2 decimals | 15,977.4 / 15,977.40 |
| Percent / Percent, 1 decimal | 4% / 4.2% (for a ratio such as 0.042) |
| Short: K, M, B | 1.21M, 246.1K: up to two decimals |

With any format other than *As in the model*, the app asks the model for the plain number (an outer `FORMAT(...)` is left out) and formats it in your phone's language. If the model still returns text, for example a measure that formats its own result, the text is shown as it is.

### First-time setup
1. **Account:** enter the **Application (client) ID** and **tenant** from step 1, then tap *Save app registration*.
2. **Sign in with Microsoft.** Use the account that can open the workspace in Fabric.
3. **Semantic model:** enter the workspace ID, then tap **Save & connect**. The app looks up *OPS Staffing Model* by name. *Browse models* lists every model in the workspace, or you can paste the model ID.
4. **Load measures from model**, then tap the measures you want as KPIs. A measure's format string from the model (such as `0.0%`) is applied automatically. You can also type an expression, for example
   `FORMAT([Utilisation], "0.0%")` or `CALCULATE([Headcount], 'Employee'[Status] = "Bench")`.
5. **Table widget:** enter a DAX query, tap *Test query*, then *Save*. Example:
   ```dax
   EVALUATE
   TOPN(8,
       SUMMARIZECOLUMNS('Client'[Client Name], "Open roles", [Open Roles]),
       [Open roles], DESC)
   ORDER BY [Open roles] DESC
   ```
   Keep the query small: the widget shows the first *Max rows* rows and up to 6 columns.
6. **Scope** (optional): like the web app's scope (e.g. *EMS Operations*). Tap *Find columns*, pick the scope column, tick the values to keep, then tap *Save scope*.
   If the values don't load, type the value exactly as the web app shows it (e.g. `EMS Operations`) and tap *Add*.
   Every KPI is then calculated as `CALCULATE(<KPI>, TREATAS({"EMS Operations"}, 'Scope'[Name]))`, and the KPI widget's title shows the scope.
   The table query isn't filtered automatically: add the same `TREATAS(...)` to it if needed.
   To compare with the web app, *Show DAX sent to the model* (under the KPI list) shows the exact query.
7. **As-of date** (optional): the date the model should treat as "today".
   * **Rolling:** today minus *N* months (default 7), moved back to the same weekday as today. For example, on Monday Dec 21, 2026 it uses **Monday May 18, 2026**. It moves forward every day, and the app shows the date it will use.
   * **Fixed date:** always the same day.
   * To pass the date to the model, either:
     * pick a **date column** (*Find date columns in model*). Every KPI is then calculated as
       `CALCULATE(<KPI>, TREATAS({DATE(2026, 5, 18)}, 'Reference Date'[Date]))`, or
     * type **`@AsOfDate`** in a KPI expression or the table query, e.g.
       `CALCULATE([Headcount], 'Date'[Date] <= @AsOfDate)`. When the as-of date is off, `@AsOfDate` becomes `TODAY()`.
   * The widgets show the date they were calculated for ("As of Mon, May 18, 2026").
   * If your measures use `TODAY()` internally, neither option can change that. The model needs to read the date from a column or parameter instead.
8. **Periods (WTD · MTD · QTD · YTD)** (optional): pick the date column of your date table, e.g. `'Date'[Date]`.
   The KPI widget then shows **WTD · MTD · QTD · YTD** buttons. Tap one to switch, instantly and offline, because every period is fetched in the same query.
   * Each period runs from its first day to the as-of date (or today when the as-of date is off). The year runs January–December, and weeks start on Monday (or Sunday).
     On May 18, 2026: WTD May 18–18, MTD May 1–18, QTD Apr 1–May 18, YTD Jan 1–May 18.
   * Each KPI becomes `CALCULATE(<KPI>, 'Date'[Date] >= <start> && 'Date'[Date] < <day after end>)`, inside the as-of date filter. This also covers the whole last day on a date-and-time column.
   * Use the date table's date column here, not the as-of (reference date) column. The app warns if they're the same.
   * Use plain measures (e.g. a SUM). A measure that already calculates its own YTD ignores the range.
   * Turn periods off for a single KPI (e.g. headcount, a point-in-time value) with its switch in the KPI list. KPIs that use `@AsOfDate` start with periods off, because they set their own date window.
   * On a widget only one row high, the header shows the period. Tap it to cycle WTD → MTD → QTD → YTD.
   * Each widget remembers its own period. *New widgets start on* sets the period a new widget starts with.
   * **Trend lines** (switch at the bottom of the card, on by default): a small line under each KPI value showing its last 8 complete weeks
     (the current, unfinished week is left out). They come from a second query with one value per week. If that query fails, the KPIs still show, just without lines.
9. Long-press the home screen, choose **Widgets → OPS Staffing**, and place either widget.
10. The ↻ button on a widget refreshes it straight away. Tapping a widget opens the app. The time next to ↻ is when that widget's data was last fetched.

   The widgets are a navy card: the app name and the scope at the top, the period buttons, the KPI values (each KPI has its own colour, also used for its trend line), and at the bottom the period's dates, the update time and ↻.
   The layout adapts to the widget's size: on smaller widgets the trend lines go first, then the bottom row, then the period buttons (the header then shows *YTD ▸*, tap to switch).

## Troubleshooting
| Message | Fix |
|---|---|
| *Sign in* button is greyed out | Enter and save the client ID and tenant first |
| *Your session expired* | Tap *Sign in again* |
| Sign-in fails with *redirect URI mismatch* | Register the exact redirect URI the app shows (package name + signature hash) |
| `AADSTS65001` / consent required | Grant admin consent for `Dataset.Read.All` |
| HTTP 401 | Sign out and back in. Check the API permission. When looking the model up by name, check you have a workspace role, or paste the model ID |
| HTTP 403 | Turn on the *Execute Queries REST API* tenant setting. Make sure you have Build permission on the model |
| *No semantic model named …* | Check the workspace ID, or pick the model with *Browse models* |
| *Couldn't list measures* | Type measure names by hand, e.g. `[Open Roles]` |
| Widget shows old data | Android delays background work to save battery. Tap ↻ |

## Limits
* Android runs periodic background work **at most every 15 minutes**.
* Power BI allows about **120 queries per minute per user**, and 100k rows or 1M values per query.
* Signing out, or a session that can no longer be renewed, deletes the cached widget data from the device. The data is also excluded from backups and device transfers.
* Background refreshes run only while at least one of the widgets is on your home screen.

## Project layout
```
app/src/main/java/com/ginqo/opsstaffing/
  auth/AuthManager.kt        MSAL single-account wrapper, with runtime config and signature hash
  data/PowerBiClient.kt      REST calls (list models, executeQueries)
  data/QueryResults.kt       Response and error parsing, value formatting
  data/Dax.kt                DAX for the KPIs and the model explorer
  data/Repository.kt         DataStore: settings and widget snapshot
  work/Refresher.kt          One refresh: token → model ID → queries → snapshot → widgets
  work/RefreshWorker.kt      WorkManager scheduling (periodic and refresh-now)
  widget/KpiWidget.kt        KPI widget (Glance) and its size-dependent layout
  widget/Sparkline.kt        Draws a trend line into a bitmap (widgets can't draw shapes)
  widget/TableWidget.kt      Table widget (Glance)
  data/KpiFormat.kt          Number formats for KPIs (whole, decimals, percent, K/M/B)
  ui/OverviewScreen.kt       The Overview tab: KPIs, trend lines and table
  ui/MainScreen.kt           Bottom tabs and the settings cards (Compose)
  ui/Theme.kt                The navy colour scheme shared with the widgets
```
