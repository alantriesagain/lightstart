// node-only
/**
 * @file The app's own Android resources, permissions and deep links: their
 * config validation, the files that reach the shell on init and sync, the
 * launcher icon the app supplies, the merged permissions and the deep-link
 * filter, and a sync that initialises a missing shell first.
 */

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { done, eq, eqn, ok } from "@lightstart/test/assert.ts";
import { resolveMobile } from "../node/config.ts";
import { resourceFilesOf } from "../node/template.ts";

const fixture = fileURLToPath(new URL("./fixtures/app", import.meta.url));
const cli = fileURLToPath(new URL("../../cli/bin/light.js", import.meta.url));

const copy = (): string => {
  const project = mkdtempSync(join(tmpdir(), "light-mobile-resources-"));
  cpSync(fixture, project, {
    recursive: true,
    filter: (path) => path === fixture || (!path.includes("node_modules") && !path.includes("/.light") && !path.includes("/.deployed")),
  });
  symlinkSync(join(fixture, "node_modules"), join(project, "node_modules"), "dir");
  return project;
};

const run = (project: string, args: string[]): { status: number; output: string } => {
  const result = spawnSync(process.execPath, ["--no-warnings", cli, ...args], {
    cwd: project,
    env: { ...process.env, LIGHT_PROJECT_DIR: project, NO_COLOR: "1" },
    encoding: "utf8",
    timeout: 600_000,
    maxBuffer: 32 * 1024 * 1024,
  });
  return { status: result.status ?? 1, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
};

const text = (project: string, path: string): string => readFileSync(join(project, "mobile", "android", path), "utf8");

const messageOf = (fn: () => void): string => {
  try {
    fn();
    return "";
  } catch (error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }
};

const occurrences = (text: string, value: string): number => text.split(value).length - 1;

const main = (): void => {
  const identity = { name: "app", base: "" };

  const defaults = resolveMobile({ appId: "com.example.app" }, identity);
  ok("resources default to none", defaults.resources === undefined);
  ok("permissions default to none", defaults.permissions === undefined);
  ok("deepLinks default to none", defaults.deepLinks === undefined);
  eq("a project-relative resources folder is kept", resolveMobile({ appId: "com.example.app", resources: "mobile/res/" }, identity).resources ?? "", "mobile/res");
  eq(
    "a string permission is kept",
    resolveMobile({ appId: "com.example.app", permissions: ["android.permission.VIBRATE"] }, identity).permissions?.map((permission) => permission.name).join(",") ?? "",
    "android.permission.VIBRATE",
  );
  const flagged = resolveMobile(
    { appId: "com.example.app", permissions: [{ name: "android.permission.BLUETOOTH_SCAN", usesPermissionFlags: "neverForLocation", maxSdkVersion: 32 }] },
    identity,
  );
  eq("a permission keeps its flags", flagged.permissions?.[0]?.usesPermissionFlags ?? "", "neverForLocation");
  eqn("a permission keeps its maxSdkVersion", flagged.permissions?.[0]?.maxSdkVersion ?? 0, 32);
  eq("an https deep link is kept", resolveMobile({ appId: "com.example.app", deepLinks: ["https://app.example.com/auth/callback"] }, identity).deepLinks?.join(",") ?? "", "https://app.example.com/auth/callback");

  const resourceError = (value: unknown): string => messageOf(() => {
    resolveMobile({ appId: "com.example.app", resources: value as string }, identity);
  });
  ok("an empty resources folder is refused", resourceError("").includes("resources"));
  ok("an absolute resources folder is refused", resourceError("/mobile/res").includes("resources"));
  ok("a resources folder leaving the project is refused", resourceError("../res").includes("resources"));

  const permissionError = (value: unknown): string => messageOf(() => {
    resolveMobile({ appId: "com.example.app", permissions: value as never }, identity);
  });
  ok("an empty permissions list is refused", permissionError([]).includes("permissions"));
  ok("a permission that is not a string or object is refused", permissionError([3]).includes("permissions[0]"));
  ok("a permission with a bad maxSdkVersion is refused", permissionError([{ name: "android.permission.VIBRATE", maxSdkVersion: 0 }]).includes("maxSdkVersion"));
  ok("a permission with bad flags is refused", permissionError([{ name: "android.permission.VIBRATE", usesPermissionFlags: "never_location" }]).includes("usesPermissionFlags"));

  const linkError = (value: unknown): string => messageOf(() => {
    resolveMobile({ appId: "com.example.app", deepLinks: value as string[] }, identity);
  });
  ok("an empty deepLinks list is refused", linkError([]).includes("deepLinks"));
  ok("a deep link that is not a URL is refused", linkError(["not a url"]).includes("deepLinks[0]"));
  ok("a deep link that is not https is refused", linkError(["http://app.example.com/callback"]).includes("https"));
  ok("a deep link with no host is refused", linkError(["https:///callback"]).includes("host"));

  const escaped = mkdtempSync(join(tmpdir(), "light-mobile-resources-escape-"));
  try {
    const outside = join(escaped, "outside.xml");
    writeFileSync(outside, "<resources />\n");
    mkdirSync(join(escaped, "res", "drawable"), { recursive: true });
    symlinkSync(outside, join(escaped, "res", "drawable", "escape.xml"));
    const message = messageOf(() => resourceFilesOf(escaped, "res"));
    ok("a resource file that escapes the folder is refused", message.includes("escapes"));
  } finally {
    rmSync(escaped, { recursive: true, force: true });
  }

  const badFolder = mkdtempSync(join(tmpdir(), "light-mobile-resources-folder-"));
  try {
    mkdirSync(join(badFolder, "res", "notandroid"), { recursive: true });
    ok("a folder Android does not use is refused", messageOf(() => resourceFilesOf(badFolder, "res")).includes("not an Android resource folder"));
    writeFileSync(join(badFolder, "res", "loose.xml"), "<resources />\n");
    ok("a file at the resources root is refused", messageOf(() => resourceFilesOf(badFolder, "res")).includes("at its root"));
  } finally {
    rmSync(badFolder, { recursive: true, force: true });
  }

  const project = copy();
  try {
    const init = run(project, ["mobile:init"]);
    eqn("mobile:init with resources exits 0", init.status, 0);
    if (init.status !== 0) console.log(init.output);

    const res = join(project, "mobile", "android", "app", "src", "main", "res");
    ok("the app's drawable lands", existsSync(join(res, "drawable", "ic_launcher_foreground.xml")));
    ok("the app's adaptive icon lands", existsSync(join(res, "mipmap-anydpi-v26", "ic_launcher.xml")));
    ok("the app's colors land", existsSync(join(res, "values", "colors.xml")));

    const manifest = text(project, "app/src/main/AndroidManifest.xml");
    ok("the launcher icon points at the app's mipmap", manifest.includes('android:icon="@mipmap/ic_launcher"'));
    ok("the round icon points at the app's mipmap", manifest.includes('android:roundIcon="@mipmap/ic_launcher_round"'));
    ok("the template's drawable icon is not used", !manifest.includes('android:icon="@drawable/ic_launcher"'));
    ok("the app's coarse location permission is written", manifest.includes('android:name="android.permission.ACCESS_COARSE_LOCATION"'));
    ok("the app's vibrate permission is written", manifest.includes('android:name="android.permission.VIBRATE"'));
    eqn("the app's and the add-on's shared permission appears once", occurrences(manifest, 'android:name="android.permission.RECORD_AUDIO"'), 1);
    ok("the template permission survives the merge", manifest.includes('android:name="android.permission.INTERNET"') && manifest.includes('android:name="android.permission.POST_NOTIFICATIONS"'));
    ok("the deep link filter verifies the host", manifest.includes('android:autoVerify="true"'));
    ok("the deep link filter has VIEW, DEFAULT and BROWSABLE", manifest.includes("android.intent.action.VIEW") && manifest.includes("android.intent.category.DEFAULT") && manifest.includes("android.intent.category.BROWSABLE"));
    ok("the deep link filter carries the host and path prefix", manifest.includes('android:host="app.example.com"') && manifest.includes('android:pathPrefix="/auth/callback"'));
    const gradle = text(project, "app/build.gradle");
    ok("the deep links reach build.gradle", gradle.includes("DEEP_LINKS") && gradle.includes("https://app.example.com/auth/callback"));

    rmSync(join(project, "mobile", "res", "values", "colors.xml"));
    const synced = run(project, ["mobile:sync"]);
    eqn("mobile:sync after removing a resource exits 0", synced.status, 0);
    if (synced.status !== 0) console.log(synced.output);
    ok("a resource the app removed leaves the shell", !existsSync(join(res, "values", "colors.xml")));
    ok("a resource the app kept stays in the shell", existsSync(join(res, "mipmap-anydpi-v26", "ic_launcher.xml")));
  } finally {
    rmSync(project, { recursive: true, force: true });
  }

  const fresh = copy();
  try {
    const synced = run(fresh, ["mobile:sync"]);
    eqn("a sync without mobile/android exits 0", synced.status, 0);
    if (synced.status !== 0) console.log(synced.output);
    ok("a sync without mobile/android initialises it", existsSync(join(fresh, "mobile", "android", "app", "src", "main", "res", "mipmap-anydpi-v26", "ic_launcher.xml")));
  } finally {
    rmSync(fresh, { recursive: true, force: true });
  }

  const escapingConfig = copy();
  try {
    writeFileSync(join(escapingConfig, "src", "mobile.js"), `import { defineMobile } from "@lightstart/mobile";\n\nexport default defineMobile({ appId: "com.example.app", resources: "../res" });\n`);
    const init = run(escapingConfig, ["mobile:init"]);
    ok("an escaping resources config fails init", init.status !== 0);
    ok("an escaping resources config names resources", init.output.includes("resources"));
  } finally {
    rmSync(escapingConfig, { recursive: true, force: true });
  }
  done();
};

main();
