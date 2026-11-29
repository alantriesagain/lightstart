// node-only
/**
 * @file The iOS shell: `mobile:init --platform ios` over the fixture, its
 * XcodeGen project, Info.plist keys, share extension, add-on Swift sources and
 * resources, the share extension's absence without a share target, the config
 * rewrite, add-on discovery by platform, and the refusal off macOS.
 */

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { done, eq, eqn, ok } from "@lightstart/test/assert.ts";
import { discoverAddons } from "../node/addons.ts";
import { iosToolingProblem } from "../cli/commands/mobile/ios-tools.ts";
import { appIdentityOf, readMobile, resolveMobile } from "../node/config.ts";
import { rewriteIos } from "../node/ios-template.ts";

const fixture = fileURLToPath(new URL("./fixtures/app", import.meta.url));
const cli = fileURLToPath(new URL("../../cli/bin/light.js", import.meta.url));

const copy = (): string => {
  const project = mkdtempSync(join(tmpdir(), "light-mobile-ios-"));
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

const text = (project: string, path: string): string => readFileSync(join(project, "mobile", "ios", path), "utf8");

const pause = async (): Promise<void> => await new Promise((resolve) => setTimeout(resolve, 5));

const noShareConfig = `import { defineMobile } from "@lightstart/mobile";

export default defineMobile({
  appId: "com.example.noshare",
  name: "No Share",
  version: { name: "2.0.0", code: 4 },
  orientation: "landscape",
  deepLinks: ["https://app.example.com/auth/callback"],
  ios: { usage: { NSMicrophoneUsageDescription: "Record a voice note." } },
});
`;

const main = async (): Promise<void> => {
  const project = copy();
  try {
    const init = run(project, ["mobile:init", "--platform", "ios"]);
    eqn("mobile:init --platform ios exits 0", init.status, 0);
    if (init.status !== 0) console.log(init.output);

    ok("the XcodeGen project is written", existsSync(join(project, "mobile", "ios", "project.yml")));
    ok("the Swift sources are written", existsSync(join(project, "mobile", "ios", "Sources", "ShellWebView.swift")));
    ok("the app delegate that forwards notifications to add-ons is written", text(project, "Sources/ShellAppDelegate.swift").includes("didRegisterForRemoteNotificationsWithDeviceToken"));
    ok("and the app adopts it", text(project, "Sources/ShellApp.swift").includes("@UIApplicationDelegateAdaptor(ShellAppDelegate.self)"));
    ok("the www folder exists", existsSync(join(project, "mobile", "ios", "www")));
    ok("the app icon is written", existsSync(join(project, "mobile", "ios", "Assets.xcassets", "AppIcon.appiconset", "AppIcon.png")));

    const yml = text(project, "project.yml");
    ok("the bundle id is the app id", yml.includes("PRODUCT_BUNDLE_IDENTIFIER: com.example.mobilefixture"));
    ok("the name is kept", yml.includes('name: "Mobile Fixture"'));
    ok("the version name is the marketing version", yml.includes('MARKETING_VERSION: "1.0.0"'));
    ok("the build number is the project version", yml.includes("CURRENT_PROJECT_VERSION: 1"));
    ok("portrait is the only phone orientation", yml.includes('UISupportedInterfaceOrientations: ["UIInterfaceOrientationPortrait"]'));
    ok("the app scheme is the lower-cased app id", yml.includes('CFBundleURLSchemes: ["com.example.mobilefixture"]'));
    ok("the base path is baked", yml.includes('LightBasePath: ""'));
    ok("the share path is baked", yml.includes('LightSharePath: "/capture"'));
    ok("the camera usage text is an Info.plist key", yml.includes('NSCameraUsageDescription: "Take a photo for the fixture."'));
    ok("the project's extra Info.plist key is written", yml.includes('FixtureBuildKey: "fixture"'));
    ok("the add-on's Info.plist key is written", yml.includes('EchoApiKey: "echo-key"'));
    ok("the deep link host is an associated domain", yml.includes("applinks:app.example.com"));
    ok("the share extension target is written", yml.includes("ShareExtension:") && yml.includes("PRODUCT_BUNDLE_IDENTIFIER: com.example.mobilefixture.share"));
    ok("the Swift package is linked", yml.includes("echo:") && yml.includes('url: "https://github.com/example/echo.git"') && yml.includes('from: "1.0.0"'));
    ok("the Swift package product is a target dependency", yml.includes("- package: echo") && yml.includes("product: EchoKit"));
    ok("the share extension is a target dependency", yml.includes("- target: ShareExtension"));
    ok("no template placeholders remain", !/__[A-Z_]+__/.test(yml));

    ok("the share extension controller is written", existsSync(join(project, "mobile", "ios", "ShareExtension", "ShareViewController.swift")));
    ok("the add-on's Swift source is copied", existsSync(join(project, "mobile", "ios", "Sources", "Addons", "EchoAddon.swift")));
    ok("Addons.swift registers the add-on", text(project, "Sources/Addons.swift").includes("EchoAddon()"));
    ok("the add-on's Swift source carries no placeholder", !/__[A-Z_]+__/.test(readFileSync(join(project, "mobile", "ios", "Sources", "Addons", "EchoAddon.swift"), "utf8")));
    ok("the app's iOS resources are copied over the scaffold", existsSync(join(project, "mobile", "ios", "Fixture.txt")));

    const second = run(project, ["mobile:init", "--platform", "ios"]);
    eqn("a second iOS init refuses", second.status, 1);
    ok("the refusal names --force", second.output.includes("--force"));

    const found = discoverAddons(project, {}, "ios");
    eq("iOS discovery finds only the add-on with an iOS block", found.addons.map((addon) => addon.package).join(","), "@fixture/echo-addon");
    eq("the iOS entry is kept", found.addons[0]?.ios?.entry ?? "", "EchoAddon");
    eq("the iOS Swift package is kept", found.addons[0]?.ios?.packages.map((pkg) => `${pkg.url}:${pkg.from ?? pkg.exact ?? ""}`).join(",") ?? "", "https://github.com/example/echo.git:1.0.0");
    eqn("the Android shell still finds the add-on", discoverAddons(project, {}, "android").addons.length, 1);

    writeFileSync(join(project, "src", "mobile.js"), noShareConfig);
    await pause();
    const config = await readMobile(project);
    ok("the changed config reads", config !== null);
    if (config !== null) {
      const identity = await appIdentityOf(project);
      const mobile = resolveMobile(config, identity);
      rewriteIos(project, mobile, discoverAddons(project, mobile.addons, "ios").addons);
    }
    const rewritten = text(project, "project.yml");
    ok("a rewrite changes the bundle id", rewritten.includes("PRODUCT_BUNDLE_IDENTIFIER: com.example.noshare"));
    ok("a rewrite changes the version", rewritten.includes('MARKETING_VERSION: "2.0.0"') && rewritten.includes("CURRENT_PROJECT_VERSION: 4"));
    ok("landscape orientations are written", rewritten.includes("UIInterfaceOrientationLandscapeLeft") && rewritten.includes("UIInterfaceOrientationLandscapeRight"));
    ok("a removed share target removes the extension target", !rewritten.includes("ShareExtension:"));
    ok("a removed share target removes its folder", !existsSync(join(project, "mobile", "ios", "ShareExtension")));
    ok("the new usage text is written", rewritten.includes('NSMicrophoneUsageDescription: "Record a voice note."'));
    ok("the old usage text leaves", !rewritten.includes("NSCameraUsageDescription"));
    ok("a removed project Info key leaves", !rewritten.includes("FixtureBuildKey"));
    ok("the add-on's Info key stays", rewritten.includes("EchoApiKey"));
    ok("the add-on stays registered", text(project, "Sources/Addons.swift").includes("EchoAddon()"));
  } finally {
    rmSync(project, { recursive: true, force: true });
  }

  const defaults = copy();
  try {
    const init = run(defaults, ["mobile:init"]);
    eqn("mobile:init without a platform exits 0", init.status, 0);
    ok("the default platform is Android", existsSync(join(defaults, "mobile", "android", "app", "build.gradle")));
    ok("the default platform writes no iOS shell", !existsSync(join(defaults, "mobile", "ios")));
  } finally {
    rmSync(defaults, { recursive: true, force: true });
  }

  const linux = iosToolingProblem("linux", () => true);
  ok("a non-macOS platform is refused even with every tool present", linux !== null && linux.includes("macOS"));
  const noXcodegen = iosToolingProblem("darwin", (command) => command !== "xcodegen");
  ok("macOS without xcodegen names xcodegen", noXcodegen !== null && noXcodegen.includes("xcodegen"));
  const noXcodebuild = iosToolingProblem("darwin", (command) => command !== "xcodebuild");
  ok("macOS without xcodebuild names xcodebuild", noXcodebuild !== null && noXcodebuild.includes("xcodebuild"));
  eq("a Mac with both tools has no problem", iosToolingProblem("darwin", () => true) ?? "", "");

  if (process.platform !== "darwin") {
    const refused = copy();
    try {
      const build = run(refused, ["mobile:build", "--platform", "ios"]);
      eqn("an iOS build off macOS exits 1", build.status, 1);
      ok("the refusal names macOS", build.output.includes("macOS"));
      ok("the refusal names xcodegen", build.output.includes("xcodegen"));
      ok("the refusal names xcodebuild", build.output.includes("xcodebuild"));
      const runIt = run(refused, ["mobile:run", "--platform", "ios"]);
      eqn("an iOS run off macOS exits 1", runIt.status, 1);
      ok("the run refusal names macOS", runIt.output.includes("macOS"));
    } finally {
      rmSync(refused, { recursive: true, force: true });
    }
  } else {
    console.log("SKIP the non-macOS refusal: this machine is macOS");
  }
  done();
};

await main();
