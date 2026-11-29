/**
 * @file `light mobile:sync`: build the app, copy the build into the shell's
 * assets, and rewrite the config-derived files so a changed `src/mobile`
 * reaches the project without a new init.
 */

import { cpSync, existsSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { defineCommand } from "@lightstart/cli";
import { discoverAddons } from "../../../node/addons.ts";
import { appIdentityOf, readMobile, resolveMobile } from "../../../node/config.ts";
import { iosAssetsDir, iosDir, rewriteIos } from "../../../node/ios-template.ts";
import { androidDir, assetsDir, rewriteAndroid, targetSdkOf, writeLocalProperties } from "../../../node/template.ts";

export default defineCommand({
  description: "Build the app and copy it into the Android or iOS shell",
  usage: "light mobile:sync [--platform android|ios]",
  args: {
    platform: { default: "android", choices: ["android", "ios"], description: "Target platform" },
  },
  async run(ctx, args) {
    const config = await readMobile(ctx.projectDir);
    if (config === null) {
      ctx.log.error("No src/mobile.ts or src/mobile.js; run 'light mobile:init' first");
      return 1;
    }
    const platform = args.platform === "ios" ? "ios" : "android";
    const shell = platform === "ios" ? iosDir(ctx.projectDir) : androidDir(ctx.projectDir);
    if (!existsSync(shell)) {
      const code = await ctx.cli.runCommand("mobile:init", ["--platform", platform]);
      if (code !== 0) return code;
    }
    const code = await ctx.cli.runCommand("build");
    if (code !== 0) return code;
    const current = join(ctx.projectDir, ".deployed", "current");
    if (!existsSync(current)) {
      ctx.log.error("No .deployed/current after the build");
      return 1;
    }
    const build = realpathSync(current);
    const target = platform === "ios" ? iosAssetsDir(ctx.projectDir) : assetsDir(ctx.projectDir);
    rmSync(target, { recursive: true, force: true });
    mkdirSync(target, { recursive: true });
    cpSync(build, target, { recursive: true });
    const identity = await appIdentityOf(ctx.projectDir);
    const mobile = resolveMobile(config, identity);
    const found = discoverAddons(ctx.projectDir, mobile.addons, platform);
    for (const warning of found.warnings) ctx.log.warn(warning);
    if (platform === "ios") rewriteIos(ctx.projectDir, mobile, found.addons);
    else {
      rewriteAndroid(ctx.projectDir, mobile, targetSdkOf(ctx.env), found.addons);
      writeLocalProperties(ctx.projectDir, ctx.env);
    }
    ctx.log.log(`Synced ${build} to ${target}`);
    if (found.addons.length > 0) ctx.log.log(`Add-ons: ${found.addons.map((addon) => addon.package).join(", ")}`);
    return 0;
  },
});
