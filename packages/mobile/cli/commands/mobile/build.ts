/**
 * @file `light mobile:build`: sync the page, then build the Android debug APK
 * with Gradle, or the iOS simulator app with XcodeGen and Xcode.
 */

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { defineCommand } from "@lightstart/cli";
import { iosDir } from "../../../node/ios-template.ts";
import { androidDir } from "../../../node/template.ts";
import { iosToolingProblem } from "./ios-tools.ts";

/** Where the debug APK lands in the Android shell. */
export const apkPath = (project: string): string => join(androidDir(project), "app", "build", "outputs", "apk", "debug", "app-debug.apk");

/** Where a simulator build's .app lands in the iOS shell. */
export const iosAppPath = (project: string): string | null => {
  const products = join(iosDir(project), "build", "Build", "Products", "Debug-iphonesimulator");
  if (!existsSync(products)) return null;
  const app = readdirSync(products).find((entry) => entry.endsWith(".app"));
  return app === undefined ? null : join(products, app);
};

export default defineCommand({
  description: "Sync the app and build the Android debug APK or the iOS simulator app",
  usage: "light mobile:build [--platform android|ios]",
  args: {
    platform: { default: "android", choices: ["android", "ios"], description: "Target platform" },
  },
  async run(ctx, args) {
    if (args.platform === "ios") {
      const problem = iosToolingProblem(process.platform);
      if (problem !== null) {
        ctx.log.error(problem);
        return 1;
      }
      const synced = await ctx.cli.runCommand("mobile:sync", ["--platform", "ios"]);
      if (synced !== 0) return synced;
      const dir = iosDir(ctx.projectDir);
      if (spawnSync("xcodegen", ["generate", "--quiet"], { cwd: dir, stdio: "inherit" }).status !== 0) {
        ctx.log.error("xcodegen generate failed");
        return 1;
      }
      const project = readdirSync(dir).find((entry) => entry.endsWith(".xcodeproj"));
      if (project === undefined) {
        ctx.log.error("xcodegen wrote no .xcodeproj");
        return 1;
      }
      const built = spawnSync(
        "xcodebuild",
        ["-project", project, "-scheme", "App", "-configuration", "Debug", "-sdk", "iphonesimulator", "-derivedDataPath", "build", "-quiet", "build"],
        { cwd: dir, stdio: "inherit" },
      );
      if ((built.status ?? 1) !== 0) {
        ctx.log.error("xcodebuild failed");
        return built.status ?? 1;
      }
      const app = iosAppPath(ctx.projectDir);
      if (app === null) {
        ctx.log.error("xcodebuild wrote no .app under mobile/ios/build/Build/Products/Debug-iphonesimulator");
        return 1;
      }
      ctx.log.log(`App ${app}`);
      return 0;
    }
    const code = await ctx.cli.runCommand("mobile:sync");
    if (code !== 0) return code;
    const dir = androidDir(ctx.projectDir);
    const gradlew = join(dir, process.platform === "win32" ? "gradlew.bat" : "gradlew");
    if (!existsSync(gradlew)) {
      ctx.log.error(`No ${gradlew}; run 'light mobile:init' first`);
      return 1;
    }
    const run = spawnSync(gradlew, ["assembleDebug", "--offline"], { cwd: dir, stdio: "inherit" });
    const status = run.status ?? 1;
    if (status === 0) ctx.log.log(`APK ${apkPath(ctx.projectDir)}`);
    return status;
  },
});
