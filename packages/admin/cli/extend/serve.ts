/**
 * @file `light serve` extended by the admin: generate the admin app into
 * `.light/admin`, serve its page and its own files under `/admin`, and mount
 * the guarded dev file API under `/__admin`, its token made once per server
 * start and the folders read from the project's `src/admin`.
 */

import { join } from "node:path";
import { defineExtension } from "@lightstart/cli";
import type {} from "@lightstart/dev";
import { adminAppSource, generateAdmin } from "../../node/app.ts";
import { adminFoldersOf, adminTitleOf, adminToolsOf, readAdmin } from "../../node/config.ts";
import { createAdminApp, newAdminToken } from "../../node/serve.ts";

export default defineExtension("serve", {
  async setup(ctx, _args, api) {
    const config = await readAdmin(ctx.projectDir);
    const source = adminAppSource();
    await generateAdmin(ctx.projectDir);
    api.shell("/admin", join(source, "index.html"));
    api.root("/admin/assets", source);
    api.watch(source, "admin-app");
    api.handle(
      createAdminApp({
        projectDir: ctx.projectDir,
        folders: adminFoldersOf(config),
        title: adminTitleOf(config),
        tools: adminToolsOf(config),
        token: newAdminToken(),
      }),
    );
  },
});
