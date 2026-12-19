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
* **Permissions:** each user needs **Build** permission on *OPS Staffing Model*, or the Contributor role or higher on the workspace.
* **Workspace ID:** the GUID after `/groups/` in the workspace URL, `https://app.fabric.microsoft.com/groups/<workspace-id>/...`.

### 3. Configure the build
```bash
cp local.properties.example local.properties
```
Then fill in `entra.clientId`, `entra.tenant` and `fabric.workspaceId`. `local.properties` is git-ignored, so your IDs stay out of the repository.

### 4. Build and run
Open this folder in Android Studio and run the `app` configuration. You can also build from the command line:
```bash
./gradlew assembleDebug
adb install app/build/outputs/apk/debug/app-debug.apk
```
Needs JDK 17 or newer and Android SDK platform 37.2. Android Studio installs the SDK platform for you.

## Using the app
1. **Sign in with Microsoft.** Use the account that can open the workspace in Fabric.
2. **Save & connect.** The app looks up *OPS Staffing Model* by name. *Browse models* lists every model in the workspace.
3. **Load measures from model**, then tap the measures you want as KPIs. You can also type an expression, for example
   `FORMAT([Utilisation], "0.0%")` or `CALCULATE([Headcount], 'Employee'[Status] = "Bench")`.
4. **Table widget:** enter a DAX query, tap *Test query*, then *Save*. Example:
   ```dax
   EVALUATE
   TOPN(8,
       SUMMARIZECOLUMNS('Client'[Client Name], "Open roles", [Open Roles]),
       [Open roles], DESC)
   ```
   Keep the query small: the widget shows the first *Max rows* rows.
5. Long-press the home screen, choose **Widgets → OPS Staffing**, and place either widget.
6. The ↻ button on a widget refreshes it straight away. Tapping a widget opens the app.

## Troubleshooting
| Message | Fix |
|---|---|
| *No Entra app registration is configured* | Set `entra.clientId` in `local.properties` and rebuild |
| Sign-in fails with *redirect URI mismatch* | Register the exact redirect URI the app shows (package name + signature hash) |
| `AADSTS65001` / consent required | Grant admin consent for `Dataset.Read.All` |
| HTTP 401 | Sign out and back in. Check the API permission |
| HTTP 403 | Turn on the *Execute Queries REST API* tenant setting. Make sure you have Build permission on the model |
| *No semantic model named …* | Check the workspace ID, or pick the model with *Browse models* |
| *Couldn't list measures* | Type measure names by hand, e.g. `[Open Roles]` |
| Widget shows old data | Android delays background work to save battery. Tap ↻ |

## Limits
* Android runs periodic background work **at most every 15 minutes**.
* Power BI allows about **120 queries per minute per user**, and 100k rows or 1M values per query.
* Signing out deletes the cached widget data from the device.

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
  widget/KpiWidget.kt        KPI widget (Glance)
  widget/TableWidget.kt      Table widget (Glance)
  ui/                        Settings screen (Compose)
```
