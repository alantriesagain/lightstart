/**
 * @file `light mobile:run`: build, install on the one attached Android device
 * or an iOS simulator, and start the app.
 */

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { defineCommand, type CommandContext } from "@lightstart/cli";
import { readMobile } from "../../../node/config.ts";
import { iosDir } from "../../../node/ios-template.ts";
import { apkPath, iosAppPath } from "./build.ts";
import { iosToolingProblem, pickSimulator, simulatorsOf } from "./ios-tools.ts";
import { sdkDirOf } from "../../../node/template.ts";

const adbOf = (env: NodeJS.ProcessEnv): string => {
  const sdk = sdkDirOf(env);
  return sdk === null ? "adb" : join(sdk, "platform-tools", "adb");
};

const attached = (adb: string): string | null => {
  const run = spawnSync(adb, ["devices"], { encoding: "utf8" });
  if (run.status !== 0) return null;
  for (const line of run.stdout.split("\n")) {
    const [serial, state] = line.trim().split(/\s+/);
    if (serial !== undefined && state === "device") return serial;
  }
  return null;
};

const runIos = async (ctx: CommandContext, appId: string, simulator?: string): Promise<number> => {
  const problem = iosToolingProblem(process.platform);
  if (problem !== null) {
    ctx.log.error(problem);
    return 1;
  }
  const code = await ctx.cli.runCommand("mobile:build", ["--platform", "ios"]);
  if (code !== 0) return code;
  const app = iosAppPath(ctx.projectDir);
  if (app === null) {
    ctx.log.error(`No .app under ${join(iosDir(ctx.projectDir), "build", "Build", "Products", "Debug-iphonesimulator")}`);
    return 1;
  }
  const listed = spawnSync("xcrun", ["simctl", "list", "devices", "available", "-j"], { encoding: "utf8" });
  const sim = listed.status === 0 ? pickSimulator(simulatorsOf(listed.stdout), simulator) : null;
  if (sim === null) {
    ctx.log.error(simulator === undefined ? "No iPhone simulator installed; add an iOS runtime in Xcode" : `No available simulator named ${simulator}`);
    return 1;
  }
  if (sim.state !== "Booted" && spawnSync("xcrun", ["simctl", "boot", sim.udid], { stdio: "inherit" }).status !== 0) {
    ctx.log.error(`Could not boot ${sim.name}`);
    return 1;
  }
  if (spawnSync("xcrun", ["simctl", "install", sim.udid, app], { stdio: "inherit" }).status !== 0) {
    ctx.log.error("simctl install failed");
    return 1;
  }
  ctx.log.log(`Installed ${appId} on ${sim.name}`);
  return spawnSync("xcrun", ["simctl", "launch", "--terminate-running-process", sim.udid, appId], { stdio: "inherit" }).status ?? 0;
};

export default defineCommand({
  description: "Build, install and start the app on an attached device or simulator",
  usage: "light mobile:run [--platform android|ios] [--simulator <name|udid>]",
  args: {
    platform: { default: "android", choices: ["android", "ios"], description: "Target platform" },
    simulator: { description: "iOS simulator name or udid (default: a booted iPhone, else the newest)" },
  },
  async run(ctx, args) {
    const config = await readMobile(ctx.projectDir);
    if (config === null) {
      ctx.log.error("No src/mobile.ts or src/mobile.js; run 'light mobile:init' first");
      return 1;
    }
    if (args.platform === "ios") return runIos(ctx, config.appId, args.simulator);
    const code = await ctx.cli.runCommand("mobile:build");
    if (code !== 0) return code;
    const apk = apkPath(ctx.projectDir);
    if (!existsSync(apk)) {
      ctx.log.error(`No APK at ${apk}`);
      return 1;
    }
    const adb = adbOf(ctx.env);
    const serial = attached(adb);
    if (serial === null) {
      ctx.log.error("No device attached; connect one with adb or start an emulator");
      return 1;
    }
    ctx.log.log(`Installing on ${serial}`);
    const install = spawnSync(adb, ["-s", serial, "install", "-r", apk], { stdio: "inherit" });
    if ((install.status ?? 1) !== 0) return install.status ?? 1;
    const start = spawnSync(adb, ["-s", serial, "shell", "am", "start", "-n", `${config.appId}/dev.lightstart.mobile.MainActivity`], { stdio: "inherit" });
    return start.status ?? 0;
  },
});
