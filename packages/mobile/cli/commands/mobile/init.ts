/**
 * @file `light mobile:init`: write `mobile/android` or `mobile/ios` from the
 * template with the app id, name, version, orientation and shell-specific
 * fields of `src/mobile`.
 */

import { existsSync, rmSync } from "node:fs";
import { defineCommand } from "@lightstart/cli";
import { discoverAddons } from "../../../node/addons.ts";
import { appIdentityOf, readMobile, resolveMobile } from "../../../node/config.ts";
import { iosDir, writeIos } from "../../../node/ios-template.ts";
import { androidDir, targetSdkOf, writeAndroid, writeLocalProperties } from "../../../node/template.ts";

export default defineCommand({
  description: "Scaffold the Android or iOS shell for the project",
  usage: "light mobile:init [--platform android|ios] [--force]",
  args: {
    platform: { default: "android", choices: ["android", "ios"], description: "Target platform" },
    force: { flag: true, description: "Overwrite an existing mobile/android or mobile/ios directory" },
  },
  async run(ctx, args) {
    const config = await readMobile(ctx.projectDir);
    if (config === null) {
      ctx.log.error("No src/mobile.ts or src/mobile.js; export defineMobile({ appId: \"com.example.app\" })");
      return 1;
    }
    const identity = await appIdentityOf(ctx.projectDir);
    const mobile = resolveMobile(config, identity);
    const platform = args.platform === "ios" ? "ios" : "android";
    const found = discoverAddons(ctx.projectDir, mobile.addons, platform);
    for (const warning of found.warnings) ctx.log.warn(warning);
    const target = platform === "ios" ? iosDir(ctx.projectDir) : androidDir(ctx.projectDir);
    if (existsSync(target) && !args.force) {
      ctx.log.error(`${target} already exists (use --force to overwrite)`);
      return 1;
    }
    if (existsSync(target)) rmSync(target, { recursive: true, force: true });
    if (platform === "ios") writeIos(ctx.projectDir, mobile, found.addons);
    else {
      writeAndroid(ctx.projectDir, mobile, targetSdkOf(ctx.env), found.addons);
      writeLocalProperties(ctx.projectDir, ctx.env);
    }
    ctx.log.log(`Wrote ${target} for ${mobile.appId}`);
    if (found.addons.length > 0) ctx.log.log(`Add-ons: ${found.addons.map((addon) => addon.package).join(", ")}`);
    return 0;
  },
});
