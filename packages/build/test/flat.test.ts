// node-only
/**
 * @file A flat build: the files land directly in the output folder, its previous contents are
 * replaced, no `builds/` or `current` is made, and the root or a parent of it is refused.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "../build.ts";
import { done, eq, ok } from "@lightstart/test/assert.ts";

const fixture = fileURLToPath(new URL("./fixtures/app", import.meta.url));

const refuses = async (label: string, options: Parameters<typeof build>[0]): Promise<void> => {
  let message = "";
  try {
    await build(options);
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  ok(`${label} is refused`, message.includes("--flat cannot write"));
};

const main = async (): Promise<void> => {
  const container = mkdtempSync(join(tmpdir(), "light-build-flat-container-"));
  const project = join(container, "app");
  const out = join(project, "site");
  try {
    cpSync(fixture, project, { recursive: true });
    writeFileSync(join(project, "marker.txt"), "keep me");

    mkdirSync(out);
    writeFileSync(join(out, "stale.txt"), "old");
    const report = await build({ root: project, outDir: out, flat: true, minify: false });
    eq("the report's folder is the output folder", report.dir, out);
    ok("the page is written at the folder's top", existsSync(join(out, "index.html")));
    ok("a stale file from a previous flat build is gone", !existsSync(join(out, "stale.txt")));
    ok("no builds/ folder is made", !existsSync(join(out, "builds")));
    ok("no current link is made", !existsSync(join(out, "current")));
    ok("the outputs are under the folder's top", report.files.every((file) => !file.path.startsWith("builds/")));
    ok("the page is the report's page", readFileSync(join(out, "index.html"), "utf8").includes("Build fixture"));

    const sibling = join(container, "sibling");
    const outside = await build({ root: project, outDir: sibling, flat: true, minify: false });
    eq("an absolute folder beside the app is accepted", outside.dir, sibling);
    ok("its page is written at its top", existsSync(join(sibling, "index.html")));

    await refuses("the app root", { root: project, outDir: project, flat: true, minify: false });
    ok("a refused root leaves its files alone", readFileSync(join(project, "marker.txt"), "utf8") === "keep me" && existsSync(join(project, "index.html")));

    await refuses("a parent of the app root", { root: project, outDir: container, flat: true, minify: false });
    ok("a refused parent leaves its files alone", existsSync(join(project, "marker.txt")) && existsSync(join(project, "index.html")));
  } finally {
    rmSync(container, { recursive: true, force: true });
  }
  done();
};

await main();
