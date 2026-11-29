// node-only
/**
 * @file A project whose dependencies include the admin: its own app generates
 * without the admin or its tools, the admin app generates from this package's
 * `app/` into `.light/admin`, and a release leaves a `devOnly` tool out.
 */

import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { generate } from "@lightstart/app/node/generate.ts";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { generateAdmin } from "../node/app.ts";
import { createAdminProject } from "./fixture.ts";

const main = async (): Promise<void> => {
  const project = createAdminProject();
  try {
    const site = await generate(project);
    ok("the project's own app generates", site !== null);
    if (site === null) return done();
    const siteManifest = readFileSync(site.manifest, "utf8");
    ok("the site does not import the admin app's package", !siteManifest.includes("@lightstart/admin"));
    ok("the site does not import the tool declaring light.admin", !siteManifest.includes("@example/tool"));
    ok("the site does not import the project's own admin tool", !siteManifest.includes("src/admin"));

    const admin = await generateAdmin(project);
    ok("the admin app generates", admin !== null);
    if (admin === null) return done();
    eq("it writes into .light/admin", admin.dir, join(project, ".light", "admin"));
    ok("it writes the admin manifest and entry", existsSync(join(admin.dir, "app.ts")) && existsSync(join(admin.dir, "main.ts")));
    const manifest = readFileSync(admin.manifest, "utf8");
    ok("the manifest imports this package's app", manifest.includes("/app/app.ts"));
    ok("the manifest imports this package's routes", manifest.includes("/app/routes.ts"));
    ok("the manifest imports this package's shell view", manifest.includes("/app/views/admin-shell.ts"));
    ok("the tool declaring light.admin is an admin extension", manifest.includes('"@example/tool/extension.ts"'));
    ok("a project's own tool in src/admin is an admin extension", manifest.includes('"../../src/admin/project-tool.ts"'));
    ok("a project tool's server module is not an admin extension", !manifest.includes("project-tool.server.ts"));
    ok("a dev-only admin extension is imported with dev", manifest.includes('"@example/tool-dev/extension.ts"'));
    ok("the site's own app was left untouched", readFileSync(site.manifest, "utf8") === siteManifest);

    const release = await generateAdmin(project, { dev: false });
    ok("a release keeps the normal tool", release !== null && readFileSync(release.manifest, "utf8").includes('"@example/tool/extension.ts"'));
    ok("a release leaves the dev-only tool out", release !== null && !readFileSync(release.manifest, "utf8").includes("@example/tool-dev"));
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
  done();
};

await main();
