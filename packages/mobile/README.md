# @lightstart/mobile

A light app as an Android or iOS app: one WebView serving the built page from
the shell's assets, a small Kotlin or Swift bridge, and the `light mobile:*`
commands. A project opts in with `src/mobile.ts` or `src/mobile.js`
default-exporting `defineMobile`. The page talks to either shell through the
same `@lightstart/mobile/page` API.

```js
// src/mobile.js
import { defineMobile } from "@lightstart/mobile";

export default defineMobile({
  appId: "com.example.budget",
  name: "Budget",
  version: { name: "1.0.0", code: 1 },
  orientation: "portrait",
  minSdk: 26,
  shareTarget: { path: "/capture", types: ["image/*", "video/*", "text/plain"] },
  cameraApp: "com.example.camera",
});
```

Both `src/mobile.ts` and `src/mobile.js` is an error naming both, as an app has
one `src/app` module.

## defineMobile

| Field | Default | What |
|---|---|---|
| `appId` | required | The Android application id and iOS bundle id, such as `com.example.app`; also the Gradle namespace |
| `name` | the app's `title`, then its `name` | The launcher label |
| `version` | `{ name: "0.1.0", code: 1 }` | `name` is `versionName`, `code` is `versionCode` |
| `orientation` | `"any"` | `"portrait"`, `"landscape"` or `"any"`; held at run time |
| `minSdk` | `26` | The app's minimum Android API |
| `shareTarget` | none | `{ path, types? }` or a list of them, what another app may share into the shell; `types` defaults to `["text/plain"]` |
| `resultTarget` | none | `{ capture?, pick?, types? }`, what another app may start this one for a photo, a clip or a file; at least one path, `types` defaults to `["image/*", "video/*"]` |
| `cameraApp` | none | An app id the page's `mobile.capture` asks first, and the manifest queries |
| `resources` | none | A project-relative folder of Android resources copied over the shell's `app/src/main/res/`, the app's files winning |
| `permissions` | none | Android permission names, or `{ name, maxSdkVersion?, usesPermissionFlags? }`, merged with the template's and the add-ons' without duplicates; iOS uses `ios.usage` instead |
| `deepLinks` | none | `https://host/path` prefixes that open the app, delivered to the page as a `link` event |
| `addons` | none | `{ disable: ["@scope/package"] }`, the discoverable add-ons to leave out |
| `ios` | none | `{ resources?, usage?, info? }`, the iOS shell's own resources, usage descriptions and Info.plist keys |

The app's deploy base (`defineApp({ url })`'s path, or `base`) is read at init
and sync time, so a build rooted at `/budget` still resolves inside the shell.

## Commands

`mobile/android/` and `mobile/ios/` are generated: `src/mobile.js` (or `.ts`),
the template and the add-ons produce them. Keep them out of git, and out of
`light check` and eslint with `light.check.ignore` in `package.json`:

```json
{
  "light": { "check": { "ignore": ["mobile/android", "mobile/ios"] } }
}
```

`light mobile:init` writes `mobile/android/` from the template with the config
applied. It refuses an existing folder without `--force`.

`light mobile:sync` runs `light build`, copies `.deployed/current` into
`mobile/android/app/src/main/assets/www`, and rewrites the config-derived files
(`settings.gradle`, `app/build.gradle`, `AndroidManifest.xml`, `strings.xml`).
It also resyncs the add-ons: their Kotlin files and `Addons.kt` are rewritten
and files an add-on no longer provides are removed, and it copies the app's
resources over the shell again. It runs the build rather than reading the last
one so the APK never carries a stale page. With no `mobile/android/` it runs
`mobile:init` first, so a fresh clone builds; `mobile:build` does the same
through sync.

`light mobile:build` runs `mobile:sync`, then `./gradlew assembleDebug
--offline`, and prints the APK path
(`mobile/android/app/build/outputs/apk/debug/app-debug.apk`).

`light mobile:run` runs `mobile:build`, installs on the one device `adb
devices` lists and starts the activity. With no device it says so.

Every command takes `--platform android|ios` and defaults to Android.
`--platform ios` writes `mobile/ios/` instead of `mobile/android/`, and
`mobile:sync --platform ios` copies the build into `mobile/ios/www`.
`mobile:build --platform ios` and `mobile:run --platform ios` need macOS with
Xcode's `xcodebuild` and `xcodegen`; anywhere else they stop before building
and name what is missing.

The template ships the Gradle wrapper; its distribution is Gradle 8.11.1, the
one the offline cache holds. The shell builds with AGP 8.9.3 and Kotlin 2.1.20,
`minSdk` from the config and `targetSdk` the newest platform installed under
`ANDROID_HOME`.

## The shell

`MainActivity.kt` is one WebView with JavaScript and DOM storage on. The page
is served from the APK's `assets/www` under `https://appassets.androidplatform.net/`
through `WebViewAssetLoader`; a missing path falls back to `path/index.html`,
`path.html`, `404.html` and `index.html`, so client-side routes and prerendered
pages both resolve. External links open the system browser, and Back walks the
page's history before leaving the app.

`Bridge.kt` installs `window.__lightMobile = { present: true }` at document
start and a `lightMobile` message channel. It uses
`WebViewCompat.addWebMessageListener` rather than `addJavascriptInterface`:
the listener is restricted to the shell's own origin, while a JavaScript
interface is injected into every page and is the discouraged bridge.

### The protocol

The page posts one JSON value per request:

```json
[1, "share", [{ "text": "Hello", "title": "Budget" }]]
```

The shell replies through the channel, in any order:

```json
{ "id": 1, "ok": true, "value": { "shared": true } }
{ "id": 2, "ok": false, "error": "no method camera" }
```

Events travel the other way as `{ "event": "name", "payload": … }`. `$ready`
answers `{ "platform": "android", "capabilities": ["share", "capture",
"reminders", "shareTarget", "link"] }`; only a capability the shell actually
has is listed, so `mobile.can` stays honest. `share` is sharing out,
`shareTarget` is receiving a share and appears only with a configured
`shareTarget`, `link` appears only with a configured `deepLinks`; `capture` and
`reminders` are always there. An add-on's `families` are added to the list, so
`mobile.can("<family>")` answers true when the shell compiled it in.

## The iOS shell

`light mobile:init --platform ios` writes `mobile/ios/` from `templates/ios`
(gitignored, like `mobile/android/`): an XcodeGen `project.yml`, the Swift
sources, `Assets.xcassets`, the share extension and an empty `www/`. The same
config fields map onto iOS:

| Config | iOS |
|---|---|
| `appId` | The bundle id, and the app's URL scheme (lower-cased) |
| `name` | `CFBundleDisplayName` and `PRODUCT_NAME` |
| `version.name` / `version.code` | `MARKETING_VERSION` / `CURRENT_PROJECT_VERSION` |
| `orientation` | `UISupportedInterfaceOrientations`, on iPhone and iPad |
| `shareTarget` | A Share Extension target, bundle id `<appId>.share`, for text and links; its first `path` is where a share opens |
| `deepLinks` | Associated domains (`applinks:<host>`) and a `link` event carrying the full `https://` URL |
| `ios.resources` | A project-relative folder copied over `mobile/ios/`, the app's files winning (an asset catalog, an app icon, extra sources) |
| `ios.usage` | Usage-description strings, keyed by Info.plist key (`NSCameraUsageDescription`) |
| `ios.info` | Extra Info.plist string keys |

`mobile:sync --platform ios` runs `light build`, copies `.deployed/current`
into `mobile/ios/www`, and rewrites `project.yml`, `Sources/Addons.swift`, the
share extension and the app's resources. The scheme handler serves `www` from
`app://localhost`, falling back to `path/index.html`, `path.html`, `404.html`
and `index.html`, and strips the app's deploy base the way the Android asset
loader does. `/__mobile/capture/` is served from the shell's cache, which is
where `mobile.capture` writes the shot.

The page contract is Android's: `window.__lightMobile = { present: true }` at
document start, a `lightMobile` message channel, requests `[id, method, args]`,
replies `{ id, ok, value | error }`, events `{ event, payload }`, and `$ready`
answering `{ platform: "ios", capabilities }`. The iOS shell lists `share`,
`capture`, and `shareTarget` and `link` when configured. Reminders, answering
another app's capture or pick, haptics, the OTA updater, the background sync
poller, the native fetch bridge and the auth web session are not in the iOS
shell.

The Swift toolchain only exists on macOS, so this Linux checkout tests
generation and the pure pieces. The Swift sources and the Xcode build are not
compiled here; a Mac runs `xcodegen generate` and `xcodebuild` (through
`mobile:build --platform ios`) to prove them.

## Add-ons

A dependency may ship Kotlin the shell compiles in. It declares the add-on in
its `package.json` under `light.android`:

```json
{
  "name": "@example/location-addon",
  "light": {
    "android": {
      "sources": "android",
      "entry": "LocationAddon",
      "permissions": [
        "android.permission.ACCESS_FINE_LOCATION",
        { "name": "android.permission.READ_PHONE_STATE", "maxSdkVersion": 32 },
        { "name": "android.permission.BLUETOOTH_SCAN", "usesPermissionFlags": "neverForLocation" }
      ],
      "features": [{ "name": "android.hardware.location.gps", "required": false }],
      "services": [{ "name": "LocationService", "foregroundServiceType": "connectedDevice", "exported": false }],
      "dependencies": ["com.example:location:1.2.3"]
    }
  }
}
```

| Field | What |
|---|---|
| `sources` | A folder relative to the package holding its `.kt` files; defaults to `android` |
| `entry` | The Kotlin class implementing `MobileAddon`, with a no-arg constructor |
| `permissions` | Permission names, or `{ name, maxSdkVersion?, usesPermissionFlags? }`, written into the manifest |
| `features` | `{ name, required? }`, written as `<uses-feature>` |
| `services` | `{ name, foregroundServiceType?, exported? }`, written as `<service>` |
| `services[].actions` | Intent actions the service answers, written as one `<intent-filter>` inside its `<service>` (`com.google.firebase.MESSAGING_EVENT`) |
| `dependencies` | Gradle coordinates, each written as `implementation '…'` |

`usesPermissionFlags` is a `|`-separated list of Android flag names, such as
`neverForLocation`, written as `android:usesPermissionFlags` on the
`<uses-permission>`. Add-ons that declare one permission must agree on its
flags and `maxSdkVersion`; discover reports both packages when they do not, and
keeps the flags when the declarations are equal.

An add-on may also ship a Swift side beside its Kotlin side, under
`light.ios`:

```json
{
  "name": "@example/location-addon",
  "light": {
    "ios": {
      "sources": "ios",
      "entry": "LocationAddon",
      "packages": [{ "url": "https://github.com/example/location.git", "from": "1.2.3", "products": ["LocationKit"] }],
      "info": { "LocationApiKey": "the-key" }
    }
  }
}
```

| Field | What |
|---|---|
| `sources` | A folder relative to the package holding its `.swift` files; defaults to `ios` |
| `entry` | The Swift class implementing `BridgeAddon`, made with a no-arg constructor in the generated `Addons.swift` |
| `packages` | `{ url, from \| exact, products }`, a Swift package and the products to link; two add-ons may name one URL at one version |
| `info` | Info.plist string keys the add-on reads; a key the shell or `ios.info` sets, or one two add-ons declare, is an error |

The Swift sources are copied into `mobile/ios/Sources/Addons/` on init and
sync, and `Addons.swift` registers each entry. The protocol is:

```swift
protocol BridgeAddon {
    var families: [String] { get }
    func onCreate(webView: WKWebView)
    func handle(_ method: String, _ args: [Any], respond: @escaping (Any) -> Void, fail: @escaping (String) -> Void) -> Bool
    func didRegisterForRemoteNotifications(deviceToken: Data)
    func didFailToRegisterForRemoteNotifications(_ error: Error)
    func willPresent(_ notification: UNNotification) -> Bool
    func didReceive(_ response: UNNotificationResponse) -> Bool
}
```

Every member but `handle` has a default. The shell's app delegate forwards
the remote-notification registration and the notification center's delivery
to every add-on, so a push add-on calls
`UIApplication.shared.registerForRemoteNotifications()` and receives the device
token in `didRegisterForRemoteNotifications`. `willPresent` answers true to
take a foreground notification and show no banner; `didReceive` answers true
when the add-on handled a tap, and otherwise a notification whose `userInfo`
carries a `url` opens it as a deep link (the `link` event).

`handle` receives the request's method and arguments, owns the call by
returning true, and answers through `respond(value)` or `fail(message)`. Its
`families` join `$ready`'s capabilities, so `mobile.can("<family>")` and
`mobile.request("<family>.call")` work exactly as on Android. An add-on that
declares only `light.android` is not part of the iOS shell, and one that
declares only `light.ios` is not part of the Android one.

A service's `name` is a bare Kotlin class name in the add-on's sources; the
manifest writes it as `dev.lightstart.mobile.addons.<name>`. Its
`foregroundServiceType` is a `|`-separated set of Android's types (`camera`,
`connectedDevice`, `dataSync`, `location`, `mediaPlayback`, `mediaProjection`,
`microphone`, `phoneCall`, `remoteMessaging`, `shortService`, `specialUse`,
`systemExempted`, `health`) and `exported` defaults to `false`. Two add-ons
that declare one service name are an error naming both.

`mobile:init` and `mobile:sync` read the project's `dependencies` (not
`devDependencies`), keep the packages that declare `light.android`, sort them by
package name, and copy their `.kt` files into
`app/src/main/java/dev/lightstart/mobile/addons/`. They write `Addons.kt`, add
the permissions, features, services and Gradle dependencies, and log the add-ons
they found. `sync` also removes the files and lines of an add-on whose
dependency is gone, so an existing shell follows the project.

The add-on's Kotlin files use `package dev.lightstart.mobile.addons` and import
`dev.lightstart.mobile.*`. The interface the shell compiles against is:

```kotlin
interface MobileAddon {
  val families: List<String>
  fun onCreate(activity: MainActivity, root: FrameLayout, webView: WebView) {}
  fun handle(method: String, args: JSONArray, respond: (Any?) -> Unit, fail: (String) -> Unit): Boolean
  fun onDestroy() {}
}
```

`handle` receives the request's method and `args` (`JSONArray`), and owns the
call by returning `true`; it answers through `respond(value)` or
`fail(message)`, which the bridge sends as the usual `{ id, ok, value | error }`.
The first add-on that returns `true` owns the call, so its method names must not
collide with the shell's. `onCreate` runs after the WebView is set up and
`onDestroy` with the activity.

`MainActivity` gives an add-on four helpers:

- `ensurePermissions(permissions, then)` asks for the permissions that are
  missing and calls `then(allGranted)`. A second request before the first
  answers calls the first `then(false)`.
- `emit(event, payload)` sends `{ event, payload }` to the page, which
  `mobile.on(event, fn)` receives; it may be called from any thread.
- `setWebViewTransparent(owner, on)` makes the page transparent while any owner
  wants to draw behind it.
- `nativeFiles` is a folder under `cacheDir`; a file written there is served at
  `/__mobile/native/<name>` with byte ranges, so a player or a map can ask for
  part of a large asset.

The page needs no new API: `mobile.can("location")` follows its `families` and
`mobile.request("location.where")` reaches its `handle`, and `mobile.on`
receives what it passes to `activity.emit`. A fire-and-forget call is not added;
a request replies.

A project opts an add-on out with `defineMobile({ addons: { disable:
["@example/location-addon"] } })`. A name there that matches no discovered
add-on is a warning, not an error.

## Resources, permissions and deep links

An app can ship its own Android resources, ask for permissions its page needs
and declare a deep link:

```js
// src/mobile.js
export default defineMobile({
  appId: "com.example.budget",
  resources: "mobile/res",
  permissions: [
    "android.permission.ACCESS_COARSE_LOCATION",
    "android.permission.VIBRATE",
    { name: "android.permission.BLUETOOTH_SCAN", usesPermissionFlags: "neverForLocation" },
  ],
  deepLinks: ["https://budget.example.com/auth/callback"],
});
```

`resources` is a project-relative folder whose files are copied over the
shell's `app/src/main/res/` by `mobile:init` and on every `mobile:sync`, the
app's own files winning. Its top level holds only Android resource folder names
(`drawable*`, `mipmap*`, `values*`, `xml`, `raw`, `font`, and the other `res/`
folders), no file sits at its root, and no path leaves the folder. A folder
that breaks one of those rules is refused with the problem named. When the app
supplies `mipmap*/ic_launcher`, the manifest's `android:icon` points at
`@mipmap/ic_launcher`, and `android:roundIcon` points at
`@mipmap/ic_launcher_round` when that file is there too. A file the app removes
from its folder is removed from the shell on the next sync.

An adaptive launcher icon is ordinary resources:

```text
mobile/res/
  drawable/ic_launcher_background.xml
  drawable/ic_launcher_foreground.xml
  mipmap-anydpi-v26/ic_launcher.xml
  mipmap-anydpi-v26/ic_launcher_round.xml
  values/colors.xml
```

`permissions` takes the same shape as an add-on's: a name, or
`{ name, maxSdkVersion?, usesPermissionFlags? }`. The list is merged with the
template's own permissions and the add-ons' keeping one `<uses-permission>` per
name. `maxSdkVersion` is written as `android:maxSdkVersion`, and
`usesPermissionFlags` is a `|`-separated list of flag names written as
`android:usesPermissionFlags`.

`deepLinks` is a list of full `https://host/path` prefixes; a `http` link, one
with no host, or one carrying a user name is refused. Each becomes an
`<intent-filter android:autoVerify="true">` with `VIEW`, `DEFAULT` and
`BROWSABLE` and its host and path prefix on the main activity.

The page receives an opened link as a `link` event, on a cold start and while
the app is already running:

```js
import { mobile } from "@lightstart/mobile/page";

mobile.on("link", (url) => {
  // url is the full https:// address that opened the app
});
```

`mobile.can("link")` is true when the shell was built with `deepLinks`.

## String resources

`defineMobile({ strings: { name: "value" } })` writes each beside `app_name` in `res/values/strings.xml`, escaped, for an add-on that reads its settings from resources (a location add-on's API key). Names are lower-case resource names, and `app_name` is the shell's own. `mobile:sync` rewrites them with the rest of the config-derived files.

## The page API

```js
import { mobile } from "@lightstart/mobile/page";
```

| Member | What |
|---|---|
| `mobile.present` | `true` only inside the shell |
| `mobile.ready` | A promise of `{ platform, capabilities }` inside the shell, `null` outside; await it before `can` |
| `mobile.can(name)` | Whether the shell listed the capability |
| `mobile.request(method, args)` | Send one request; rejects outside the shell |
| `mobile.on(event, fn)` | Listen for a shell event (`share`, `link`, an add-on's); answers the unsubscribe |
| `mobile.share(options)` | Share through the shell, or through `navigator.share` on the web |
| `mobile.shared()` | The share the current URL carries, or `null`; works on the web too |
| `mobile.reminders` | `set(list)`, `get()` and `clear()` daily reminders |
| `mobile.capture(options)` | Ask another app for a photo or a clip, or open a file input on the web |
| `mobile.result` | `request()`, `answer(file)` and `cancel()` for another app's capture or pick request |

### share

`mobile.share({ text?, title?, url?, files?, app? })` opens the system share
sheet. `files` are `{ name, type, data }` with `data` base64; they are written
under the app cache and offered through a `FileProvider`
(`${applicationId}.files`) with `ACTION_SEND` or `ACTION_SEND_MULTIPLE`. When
`app` names an installed package the intent goes straight to it, and the sheet
opens when it is not installed. It answers `{ shared: true }`.

Outside the shell the same call uses `navigator.share`, turning each file into
a `File`.

### Receiving a share

`shareTarget` makes the app a target of another app's share sheet. Each entry
is `{ path, types? }` and `types` defaults to `["text/plain"]`; an object and a
list of them are both accepted. `mobile:init` and `mobile:sync` add one
`ACTION_SEND` intent filter per type, and `ACTION_SEND_MULTIPLE` as well for
everything but text, plus `SHARE_TARGETS` in `BuildConfig`.

A text share opens `<path>?text=<text>&title=<title>`, both URL-encoded and
either empty when the sender left it out. A file share copies the file (or
files) under the app's cache and adds `file=<url>&type=<mime>&name=<display
name>` for each, where `<url>` is `/__mobile/shared/<name>` and readable with
`fetch` from the page. `mobile.shared()` reads it back:

```js
import { mobile } from "@lightstart/mobile/page";

const incoming = mobile.shared();
// { text?, title?, files?: [{ url, type, name }] } or null
```

On a cold start the share is the first page; while the app runs the shell
navigates the page to the same path and query and emits a `share` event with
the same fields (`mobile.on("share", fn)`). Use the event when the page should
not leave where it is. A PWA with a GET `share_target` lands on the same query
shape, so one `mobile.shared()` serves both.

### Opening from a deep link

A `deepLinks` entry makes an `https://` address open the app. The shell emits a
`link` event with the full URL, both on a cold start and when the app is already
running, so the page can read a sign-in callback:

```js
mobile.on("link", (url) => {
  const callback = new URL(String(url));
  if (callback.pathname === "/auth/callback") signIn(callback);
});
```

The page still starts at its home URL; the event carries the link. The filter
is verified (`android:autoVerify="true"`) against the host's
`/.well-known/assetlinks.json`.

### Reminders

```js
await mobile.reminders.set([
  { id: "morning", hour: 7, minute: 30, title: "Time to lift", body: "One session.", path: "/" },
]);
const { reminders } = await mobile.reminders.get();
await mobile.reminders.clear();
```

The shell keeps the list in its preferences and arms one `AlarmManager` alarm
per reminder: exact when the system permits it and inexact otherwise. A firing
posts a notification on the `reminders` channel, re-arms the next day, and
opens `path` (default `/`) when tapped. `BOOT_COMPLETED` and a package update
arm every alarm again. On Android 13+ the first `set` asks for
`POST_NOTIFICATIONS`. Each call answers `{ supported: true }`, or `{ supported:
false }` on the web, where `mobile.get()` also answers `reminders: []` and
`mobile.can("reminders")` is false.

### Capture

`mobile.capture({ kind?: "image" | "video", app?: string })` asks another app
for a picture or a clip. It fires `ACTION_IMAGE_CAPTURE` or
`ACTION_VIDEO_CAPTURE` with an output URI of this app's, straight at `app` when
it is installed, else at `cameraApp` when configured and installed, else at the
chooser. It answers `{ url, type, name }` with the shot served under
`/__mobile/capture/`, or `null` when cancelled. On the web it opens
`<input type="file" accept="image/*" capture>` (or `video/*`) and answers a
blob URL in the same shape.

### Answering another app

`resultTarget` makes the app a camera or file source another app can start for
a result, the way it starts the system camera or a file picker:

```js
// src/mobile.js
export default defineMobile({
  appId: "com.example.budget",
  resultTarget: {
    capture: "/camera",
    pick: "/pick",
    types: ["image/*", "image/jpeg", "video/*"],
  },
});
```

`capture` and `pick` are app paths starting with `/`, and at least one is
required. `types` defaults to `["image/*", "video/*"]` and may hold only
`image/*`, `video/*` or specific image and video MIME types. `mobile:init` and
`mobile:sync` add a second activity, `ResultActivity`, with an `IMAGE_CAPTURE`
filter when an image type is allowed and a `VIDEO_CAPTURE` filter when a video
type is, and a `GET_CONTENT` and `PICK` filter over each type for `pick`.
`RESULT_CAPTURE` and `RESULT_PICK` in `BuildConfig` carry the paths, as
`SHARE_TARGETS` does.

A request opens `<capture>?request=capture&type=image%2F*` (or `video%2F*`),
or `<pick>?request=pick&type=<the MIME the caller wants>`. A page reads what
was asked and answers:

```js
import { mobile } from "@lightstart/mobile/page";

const request = await mobile.result.request();
// { kind: "capture" | "pick", type, output, from } or null
if (request !== null) {
  const shot = await takeTheShot(request.type);
  await mobile.result.answer(shot); // a Blob, or a URL it can fetch
  // or: await mobile.result.cancel();
}
```

`answer(file)` takes a `Blob`, or a string URL the page can fetch (a `data:`,
`blob:` or same-origin URL); the page reads the bytes and sends them base64.
The shell writes them to the caller's `EXTRA_OUTPUT` when the request carried
one (`request.output`), otherwise to a file offered through the `FileProvider`
with a read grant, then finishes with `RESULT_OK`. `cancel()` finishes with
`RESULT_CANCELED`, as Back does when the page has nothing to hand back. Both
reject outside the shell; `request()` answers `null` there.

The desktop page client is not reused: it binds `window.__desktop`, has no
request id and knows no capabilities. This package mirrors the shared shape
(signal-free request/reply, events, listeners) over the Android and iOS channels.

## Pass 2 and later

Pass 1 is the package, the shell, the bridge, the commands and sharing out.
Pass 2 adds receiving a share (`shareTarget`), daily reminders, asking another
app for a capture (`cameraApp`) and answering another app's capture or pick
request (`resultTarget`). Pass 3 adds the app's own resources and launcher icon,
page permissions and deep links. Pass 4 adds the iOS shell; later work can add
iOS reminders and result answers, camera control, device access, kiosk mode,
OTA updates, signing and release bundles.

## Tests

The package's tests are plain node-only scripts on `@lightstart/test/assert.ts`.
The Gradle test runs offline and skips itself, naming the artifact, when the
cache cannot build. The iOS test generates and rewrites the XcodeGen project
over the fixture and checks the off-macOS refusal; it does not compile Swift.

A package that ships an add-on tests it against a fixture app with
`addonFixture(fixture, import.meta.url, prefix)` from
`@lightstart/mobile/node/addon-fixture.ts`. It copies the fixture to a temp
folder, links each `@lightstart` package the fixture declares as the calling
package resolves it, and answers `{ project, run(args), remove() }`, `run`
being the `light` CLI resolved the same way. The package lists the fixture's
`@lightstart` dependencies, `@lightstart/cli` among them, as its own dev
dependencies, so its tests run in any workspace.

From the repository root:

```bash
light check --all
light typecheck @lightstart/mobile
light test @lightstart/mobile
npx eslint packages/mobile
```
