/**
 * @file `serve:after`: when the project has a blueprint, build it and serve its explorer beside
 * `light serve` on the next free port from 5190, rebuilding as `blueprints/` changes; closed at
 * shutdown. An ephemeral server is left alone, and a blueprint with errors is reported, not served.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { CommandContext, HookTeardown } from "@lightstart/cli";
import type { ServeAfterPayload } from "@lightstart/dev";
import { buildBlueprint } from "../../build.ts";
import { serveBlueprint } from "../../serve.ts";

export default (async (ctx: CommandContext, { projectDir, ephemeral, origins }: ServeAfterPayload): Promise<HookTeardown | void> => {
  if (ephemeral) return;
  const dir = join(projectDir, "blueprints");
  if (!existsSync(join(dir, "blueprint.ts")) && !existsSync(join(dir, "blueprint.js"))) return;
  const built = await buildBlueprint(projectDir);
  if (!built.ok) {
    ctx.log.warn(`[blueprint] the blueprint has errors; run light blueprint:check`);
    return;
  }
  const server = await serveBlueprint(projectDir, {
    port: 5190,
    host: origins.lan ? "0.0.0.0" : "127.0.0.1",
    onBuild: (result) => {
      if (!result.ok) ctx.log.warn("[blueprint] the blueprint has errors; the explorer keeps the last good build");
    },
  });
  ctx.log.log(`Blueprint explorer: ${server.url}`);
  return () => server.close();
}) satisfies (ctx: CommandContext, payload: ServeAfterPayload) => Promise<HookTeardown | void>;
