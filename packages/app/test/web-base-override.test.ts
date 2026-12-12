// node-only
/**
 * @file A build with `--base`: the flag overrides the app's own base in the page's URLs, the
 * generated manifest's runtime base and the static headers; without it the app's base stands.
 */

import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, createBuildExtension } from "@lightstart/build";
import { done, ok } from "@lightstart/test/assert.ts";
import appBuild from "../cli/extend/build.ts";
import { openBuilt } from "../web/test.ts";

const fixture = fileURLToPath(new URL("./fixtures/web-base", import.meta.url));

const copy = (): string => {
  const project = mkdtempSync(join(tmpdir(), "light-app-base-override-"));
  cpSync(fixture, project, {
    recursive: true,
    filter: (path) => !path.includes("node_modules") && !path.includes("/.light") && !path.includes("/.deployed"),
  });
  symlinkSync(join(fixture, "node_modules"), join(project, "node_modules"), "dir");
  return project;
};

const buildWith = async (project: string, base?: string): Promise<string> => {
  const api = createBuildExtension({ root: project, minify: false });
  await appBuild.setup(undefined as never, { base } as never, api);
  const report = await build({ root: project, minify: false }, api);
  return report.dir;
};

const main = async (): Promise<void> => {
  const overridden = copy();
  try {
    const dir = await buildWith(overridden, "/apps/x/");
    const html = readFileSync(join(dir, "index.html"), "utf8");
    const scripts = [...html.matchAll(/<script type="module" src="([^"]+)"><\/script>/g)].map((match) => match[1]!);
    ok("the bundle URL carries the overridden base", scripts.length === 1 && scripts[0]!.startsWith("/apps/x/"));
    ok("the bundle exists at the path without the base", existsSync(join(dir, scripts[0]!.slice("/apps/x/".length))));
    const styles = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((match) => match[1]!);
    ok("the stylesheet URL carries the overridden base", styles.length === 1 && styles[0]!.startsWith("/apps/x/"));

    const manifest = readFileSync(join(overridden, ".light", "app.js"), "utf8");
    ok("the generated manifest sets the overridden base", manifest.includes('app.base = "/apps/x";'));
    ok("the trailing slash is normalised away", !manifest.includes("/apps/x/"));

    const headers = readFileSync(join(dir, "_headers"), "utf8");
    ok("the static headers are under the overridden base", headers.includes("/apps/x/index.html") && headers.includes("/apps/x/404.html"));

    const page = await openBuilt(dir, "/apps/x/about", { base: "/apps/x" });
    try {
      ok("the build boots with the overridden base", page.errors.length === 0 && page.failed.length === 0);
      ok("the router matches the path under the overridden base", (await page.text()).includes("About") && (await page.path()) === "/apps/x/about");
    } finally {
      await page.close();
    }
  } finally {
    rmSync(overridden, { recursive: true, force: true });
  }

  const own = copy();
  try {
    const dir = await buildWith(own);
    const html = readFileSync(join(dir, "index.html"), "utf8");
    const scripts = [...html.matchAll(/<script type="module" src="([^"]+)"><\/script>/g)].map((match) => match[1]!);
    ok("without the flag the app's own base is used", scripts.length === 1 && scripts[0]!.startsWith("/budget/"));
    const manifest = readFileSync(join(own, ".light", "app.js"), "utf8");
    ok("and the manifest is not overridden", !manifest.includes("app.base = "));
    ok("the own base has no trailing slash in the page", scripts[0]!.startsWith("/budget/"));
  } finally {
    rmSync(own, { recursive: true, force: true });
  }
  done();
};

await main();
