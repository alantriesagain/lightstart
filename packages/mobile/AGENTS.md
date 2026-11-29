# Working on @lightstart/mobile

What the package is and how to use it: [README.md](README.md). This file is what a change to it has to keep.

## Layout

| Where | What |
|---|---|
| `index.ts` | `defineMobile`, `MobileConfig`, `MobileAddonsConfig`, `MobilePermission`, `ResolvedMobile`, `MobileVersion`, `MobileOrientation`, `MobileShareTarget`, `MobileResultTarget`, and the page API's types re-exported |
| `page.ts` | `mobile`, `MobileApi`, `MobileReady`, the share out types, `MobileShared`, `MobileReminder`, `MobileCaptureOptions`, `MobileResultRequest`, `MobileResultApi`: the request protocol, capabilities, events, `shared()`, reminders, results and the web fallbacks |
| `node/config.ts` | `mobilePathOf`, `appPathOf`, `readMobile`, `appIdentityOf`, `resolveMobile`: read `src/mobile` and `src/app` without their views, and validate the share targets, result target, camera app, resources folder, permissions, deep links and add-on opt-out |
| `node/addons.ts` | `discoverAddons`, `mergeAddonUses`, `MobileAddon`, `MobileAddonPermission`, `MobileAddonFeature`, `MobileAddonService`, `AddonUses`, `AddonDiscovery`: find packages that declare `light.android`, validate them, sort them, apply `addons.disable` and merge their manifest lines |
| `node/addon-fixture.ts` | `addonFixture`, `AddonFixture`, `FixtureRun`: a temp copy of an add-on package's fixture app with its declared `@lightstart` packages linked as the caller resolves them, and the CLI run in it |
| `node/template.ts` | `androidDir`, `assetsDir`, `sdkDirOf`, `targetSdkOf`, `resourceFilesOf`, `writeResources`, `writeAndroid`, `rewriteAndroid`, `writeAddons`, `writeLocalProperties`: the template and the config-derived files, including the share, result and deep-link intent filters, icon, merged permissions, reminder receiver, camera query and add-on sources, `Addons.kt`, manifest lines and Gradle dependencies |
| `node/ios-template.ts` | `iosDir`, `iosAssetsDir`, `iosResourceFilesOf`, `writeIosResources`, `writeIos`, `rewriteIos`: the XcodeGen `project.yml`, Info.plist keys, share extension, Swift packages, associated domains and add-on Swift sources |
| `templates/android/` | The Gradle project: `MainActivity.kt`, `ResultActivity.kt`, `Bridge.kt`, `MobileAddon.kt`, `Reminders.kt`, `Notifications.kt`, the manifest, resources and the cached wrapper |
| `templates/ios/` | The XcodeGen project: `project.yml`, the Swift sources (`ShellWebView.swift`, `Bridge.swift`, `BridgeAddon.swift`, `Addons.swift`, `DeepLinks.swift`), `ShareExtension/` and `Assets.xcassets` |
| `cli/commands/mobile/init.ts` | `light mobile:init` |
| `cli/commands/mobile/sync.ts` | `light mobile:sync` |
| `cli/commands/mobile/build.ts` | `light mobile:build`, `apkPath`, `iosAppPath` |
| `cli/commands/mobile/run.ts` | `light mobile:run` |
| `cli/commands/mobile/ios-tools.ts` | `iosToolingProblem`, `commandOnPath`, `simulatorsOf`, `pickSimulator`: the macOS/Xcode check and simulator choice |
| `test/` | Plain node-only scripts on `@lightstart/test/assert.ts`; `test/fixtures/app` is the fixture, with `@fixture/echo-addon`, `@fixture/gradle-addon` and `@fixture/bad-addon` under its `node_modules` |

## Rules the sources keep

- `src/mobile.ts` or `src/mobile.js`, exactly one (both is an error naming both), default-exports `defineMobile({ appId, ... })`. A config without an app id is a clear error.
- Defaults: `name` is the app's `title` then `name`; `version` is `{ name: "0.1.0", code: 1 }`; `orientation` is `"any"`; `minSdk` is `26`. `resolveMobile` refuses values Android cannot use.
- The app id is both `namespace` and `applicationId`. The shell's own Kotlin classes stay in `dev.lightstart.mobile`, and the manifest names the activity fully qualified. No framework name appears in code or resources.
- `targetSdk` is the newest platform under `ANDROID_HOME/platforms`, else the newest build tools, else 36. `minSdk` comes from the config.
- `mobile/android/` is derived from `src/mobile`, the template and the add-ons; a project keeps it out of git and out of `light check`/eslint with `light.check.ignore`. `mobile:init` writes the whole tree and refuses an existing folder without `--force`. `mobile:sync` with no shell runs `init` first, then `light build`, copies `.deployed/current` under `assets/www`, and rewrites only the config-derived files, so a project's own edits survive.
- `resources` is a project-relative folder copied over `app/src/main/res/` on init and sync, the app's files winning. Its top level holds only Android resource folder names (a qualifier suffix allowed), no file sits at its root, and no path (a symlink included) leaves it. A tracked list in `mobile/android/.mobile-resources.json` is cleared before each copy, so a file the app removed leaves the shell. When an app supplies `mipmap*/ic_launcher`, the manifest icon points at `@mipmap/ic_launcher`; `mipmap*/ic_launcher_round.xml` adds `android:roundIcon`.
- `permissions` takes the same shape as an add-on's (`name` or `{ name, maxSdkVersion?, usesPermissionFlags? }`). The manifest writes one `<uses-permission>` per name, merging the config's, the add-ons' and the template's defaults (`INTERNET`, `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`).
- `deepLinks` is a list of full `https://host/path` prefixes, validated for https, host and no credentials. Each writes an `<intent-filter android:autoVerify="true">` with `VIEW`, `DEFAULT`, `BROWSABLE`, host and path prefix on the main activity. `BuildConfig.DEEP_LINKS` carries them, `$ready` lists `link`, and `MainActivity` emits a `link` event with the URL on a cold start (after `$ready`) and in `onNewIntent`.
- The WebView is served from `assets/www` over `https://appassets.androidplatform.net/` with `WebViewAssetLoader`, resolving `path/index.html`, `path.html`, `404.html` and `index.html`. The app base is stripped before the asset lookup and prefixed on the first load.
- The bridge is `WebViewCompat.addWebMessageListener` restricted to the shell origin, not `addJavascriptInterface`; it is the only channel, and the document-start script only marks presence.
- The protocol is a request `[id, method, args]` and a reply `{ id, ok, value | error }`, out of order allowed; events are `{ event, payload }`. `$ready` answers `{ platform: "android", capabilities: [...] }` with only what the shell has.
- `share` writes files under the cache, exposes them through a `FileProvider`, uses `ACTION_SEND` or `ACTION_SEND_MULTIPLE`, goes straight to `app` when it is installed, and answers `{ shared: true }`. The page falls back to `navigator.share` outside the shell.
- `shareTarget` accepts one `{ path, types? }` or a list; `types` defaults to `["text/plain"]`. The manifest gets an `ACTION_SEND` filter per type and `ACTION_SEND_MULTIPLE` for files; `BuildConfig.SHARE_TARGETS` carries `path|type,type;…`. A share opens `<path>?text=&title=` and, for files, `file=/__mobile/shared/<name>&type=&name=` repeated per file; a running shell also emits the `share` event. The shell serves `/__mobile/shared/` and `/__mobile/capture/` from its cache through the asset loader.
- `cameraApp` reaches `BuildConfig.CAMERA_APP` and a manifest `<queries>` package. `mobile.capture` fires `ACTION_IMAGE_CAPTURE` or `ACTION_VIDEO_CAPTURE` with a `FileProvider` output, at `app`, then `cameraApp`, then the chooser, and answers `{ url, type, name }` or `null`; the web opens a `capture` file input and answers a blob URL.
- `resultTarget` is `{ capture?, pick?, types? }`, at least one path starting with `/`; `types` defaults to `["image/*", "video/*"]` and may hold only `image/*`, `video/*` or specific image/video MIME types. The manifest gets a second exported activity, `ResultActivity` (a `MainActivity` subclass with `forResult`, standard launch mode so it runs in the caller's task and can `setResult`), with `IMAGE_CAPTURE`/`VIDEO_CAPTURE` when `capture` is set and an image/video type is allowed, and `GET_CONTENT` (with OPENABLE) plus `PICK` over each type when `pick` is set. `BuildConfig.RESULT_CAPTURE` and `RESULT_PICK` carry the paths. A request opens `<path>?request=capture|pick&type=<mime>`; `Bridge` answers `result.request` (`{ kind, type, output, from }` or null, `from` the calling app's label, visible to us because it started us), `result.answer` (`[{ data, type, name }]`, base64 bytes written to the caller's `EXTRA_OUTPUT` or a `FileProvider` file, then `RESULT_OK`) and `result.cancel` (`RESULT_CANCELED`). Back with no answer cancels.
- An add-on is a project dependency (not devDependency) whose `package.json` carries `light.android` with `sources` (default `android`), `entry` (a Kotlin class name), `permissions`, `features`, `services` and `dependencies`. Discovery sorts by package name and validates each field with an error naming the package and field. `addons.disable` names packages to leave out; a name that matches no discovered add-on is a warning. Its sources use `package dev.lightstart.mobile.addons` and import `dev.lightstart.mobile.*`.
- A permission is a name or `{ name, maxSdkVersion?, usesPermissionFlags? }`; `usesPermissionFlags` is a `|`-separated list of `[A-Za-z]+` flag names, written as `android:usesPermissionFlags`. `mergeAddonUses` keeps one entry per name and its flags, and refuses two add-ons that declare one permission with different flags or `maxSdkVersion`, naming both.
- A service is `{ name, foregroundServiceType?, exported? }`; `name` is a bare Kotlin class name in the add-on's sources and the manifest writes it as `dev.lightstart.mobile.addons.<name>`. `foregroundServiceType` is a `|`-separated set of Android's types (`camera`, `connectedDevice`, `dataSync`, `location`, `mediaPlayback`, `mediaProjection`, `microphone`, `phoneCall`, `remoteMessaging`, `shortService`, `specialUse`, `systemExempted`, `health`); `exported` defaults to false. Two add-ons declaring one service name is an error naming both.
- `mobile:init` and `mobile:sync` copy each add-on's `.kt` files to `app/src/main/java/dev/lightstart/mobile/addons/`, write `Addons.kt`, merge its permissions, features and services into the manifest and its coordinates into `app/build.gradle`, and log the add-ons found. Sync clears the add-on folder first, so removing a dependency removes its files and lines.
- `MobileAddon.handle` runs before the bridge's own `when`; the first add-on returning true owns the call and answers through `respond`/`fail` as `{ id, ok, value | error }`. Its `families` join `$ready`'s capabilities. `MainActivity` holds the WebView in a root `FrameLayout`, calls `onCreate`/`onDestroy` on each add-on, and offers `ensurePermissions` (its own request code), `emit` (the bridge's event, from any thread), `setWebViewTransparent` and `nativeFiles` (served at `/__mobile/native/<name>` with byte ranges).
- Reminders are a JSON list in `SharedPreferences`, one exact-or-inexact `AlarmManager` alarm each, a `ReminderReceiver` posting on the `reminders` channel and re-arming after `BOOT_COMPLETED`; the first `set` asks for `POST_NOTIFICATIONS` on API 33+. The page's `mobile.reminders` answers `{ supported: false }` outside the shell.
- `mobile.shared()` reads `text`, `title` and repeated `file`/`type`/`name` from the current URL on both the shell and the web; it answers `null` when none is present.
- TypeScript with erasable syntax only; no `any`. Kotlin in the template. Comments are a JSDoc module header and JSDoc on exported symbols in TypeScript, and short KDoc headers in Kotlin.
- The Gradle wrapper's distribution, AGP and Kotlin versions are the ones the offline cache can build, and the template resolves the coroutines JVM artifact explicitly because the multiplatform metadata is not cached; tests never go online. A build test that lacks an artifact skips itself and names it.
- Tests are plain node-only scripts; the fixture carries `node_modules` symlinks and its `.gitignore` keeps `node_modules/`.

## The iOS shell

- `--platform android|ios` is on `mobile:init`, `mobile:sync`, `mobile:build` and `mobile:run`; the default is Android. `mobile/ios/` is derived from `src/mobile`, the template and the add-ons exactly as `mobile/android/` is, and a project keeps it out of git and out of `light check`/eslint.
- The iOS page contract is Android's: `window.__lightMobile = { present: true }` at document start, a `lightMobile` message channel, requests `[id, method, args]`, replies `{ id, ok, value | error }`, events `{ event, payload }`, and `$ready` answering `{ platform: "ios", capabilities }`. Capability names and message shapes match Android.
- `appId` is the bundle id and the URL scheme (lower-cased); `name` is the display name and `PRODUCT_NAME`; `version.name`/`version.code` are `MARKETING_VERSION`/`CURRENT_PROJECT_VERSION`; `orientation` maps onto `UISupportedInterfaceOrientations` for iPhone and iPad.
- `shareTarget` generates a Share Extension target with bundle id `<appId>.share`, only when configured; its first `path` is the page a share opens. `deepLinks` become associated domains (`applinks:<host>`) and a `link` event with the full `https://` URL.
- `ios.resources` is a project-relative folder copied over `mobile/ios/`, the app's files winning, tracked in `mobile/ios/.mobile-ios-resources.json` so a removed file leaves the shell. `ios.usage` and `ios.info` are Info.plist string keys; a key the template sets, or one two owners declare, is an error.
- The scheme handler serves `www` from `app://localhost` with `path/index.html`, `path.html`, `404.html` and `index.html` fallbacks, strips the app's base and serves `/__mobile/capture/` from the cache.
- `mobile:build --platform ios` and `mobile:run --platform ios` refuse before building unless the machine is macOS with `xcodegen` and `xcodebuild` on the PATH. The Swift is not compiled on Linux; tests cover generation, rewriting and the refusal.
- An add-on declares its Swift side under `light.ios`: `sources` (default `ios`), `entry` (a `BridgeAddon` class), `packages` (`{ url, from | exact, products }` Swift packages) and `info` (Info.plist keys). Its `.swift` files are copied to `mobile/ios/Sources/Addons/` and the generated `Sources/Addons.swift` registers `Entry()`. The protocol is `BridgeAddon` with `families`, `onCreate(webView:)` and `handle(_ method, _ args, respond, fail)` returning whether it owns the call. Discovery is per platform: an Android-only add-on is left out of iOS and an iOS-only one out of Android.

## Contracts others depend on

| Contract | Who relies on it |
|---|---|
| `defineMobile`, `MobileConfig` and its fields (`appId`, `name`, `version`, `orientation`, `minSdk`, `shareTarget`, `resultTarget`, `cameraApp`, `resources`, `permissions`, `deepLinks`, `addons`) | a project's `src/mobile.ts` (or `.js`) |
| `readMobile`, `appIdentityOf`, `resolveMobile` | every `mobile:*` command |
| `discoverAddons`, `mergeAddonUses` and the `light.android` declaration (`sources`, `entry`, `permissions`, `features`, `services`, `dependencies`) | init, sync and a package shipping Kotlin |
| `light.ios` (`sources`, `entry`, `packages`, `info`), `MobileAddonIos`, `BridgeAddon` and `Sources/Addons.swift` | init, sync and a package shipping Swift |
| `writeAndroid`, `rewriteAndroid`, `writeAddons`, `resourceFilesOf`, `writeResources`, `targetSdkOf`, `writeLocalProperties` | init and sync |
| `writeIos`, `rewriteIos`, `iosResourceFilesOf`, `writeIosResources`, `iosDir`, `iosAssetsDir` | init, sync, build and run |
| `iosToolingProblem` and the `--platform` flag | build, run and the tests |
| `MobileAddon`, `Addons.kt` and the `/__mobile/native/` path | a package's Kotlin sources and the page |
| The request protocol and `$ready`'s capability list (`share`, `shareTarget`, `result`, `capture`, `reminders`, `link`, then each add-on's `families`) | `page.ts` and `Bridge.kt` |
| The `link` event (`mobile.on("link", fn)`) carrying an opened `https://` URL | an app's page and `MainActivity.kt` |
| `mobile.present`, `mobile.ready`, `mobile.can`, `mobile.request`, `mobile.on`, `mobile.share`, `mobile.shared`, `mobile.reminders`, `mobile.capture`, `mobile.result` | an app's page |
| `mobile/android/app/src/main/assets/www` | sync, build and the shell |
| `mobile/ios/www` | iOS sync, build and the shell |

## Gates

From the repository root:

```bash
light check --all
light typecheck @lightstart/mobile
light test @lightstart/mobile
npx eslint packages/mobile
```
