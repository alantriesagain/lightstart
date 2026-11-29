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
import { discoverToolServers, loadToolServer, toolServerErrorApp } from "../../node/tools.ts";
import type { LoadedToolServer } from "../../node/tools.ts";

export default defineExtension("serve", {
  async setup(ctx, _args, api) {
    const config = await readAdmin(ctx.projectDir);
    const folders = adminFoldersOf(config);
    const tools = adminToolsOf(config);
    const source = adminAppSource();
    const toolServers: LoadedToolServer[] = [];
    for (const entry of discoverToolServers(ctx.projectDir)) {
      try {
        toolServers.push({ name: entry.name, app: await loadToolServer({ projectDir: ctx.projectDir, folders, name: entry.name, path: entry.path, config: tools[entry.name] ?? {} }) });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        ctx.log.error(`The admin tool "${entry.name}" server failed to load: ${message}`);
        toolServers.push({ name: entry.name, app: toolServerErrorApp(message) });
      }
    }
    await generateAdmin(ctx.projectDir);
    api.shell("/admin", join(source, "index.html"));
    api.root("/admin/assets", source);
    api.watch(source, "admin-app");
    api.handle(
      createAdminApp({
        projectDir: ctx.projectDir,
        folders,
        title: adminTitleOf(config),
        tools,
        token: newAdminToken(),
        toolServers,
      }),
    );
  },
});
