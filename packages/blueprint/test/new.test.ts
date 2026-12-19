// node-only
/**
 * @file Blueprint templates: every template copies into an empty project and loads clean, and an
 * existing blueprint is only replaced with force.
 */
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { loadBlueprint } from "../load.ts";
import { copyTemplate, templateNames } from "../new.ts";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../..");

eq("templateNames lists the shipped templates", JSON.stringify(templateNames()), JSON.stringify(["blank", "light-app", "workspace"]));

const roots: string[] = [];
const project = (): string => {
  const root = mkdtempSync(join(tmpdir(), "light-blueprint-new-"));
  roots.push(root);
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "tmp-project", type: "module" }));
  symlinkSync(join(repoRoot, "node_modules"), join(root, "node_modules"), "dir");
  return root;
};

try {
  for (const name of templateNames()) {
    const root = project();
    copyTemplate(root, name);
    const loaded = await loadBlueprint(root);
    ok(`the ${name} template loads a blueprint`, loaded.blueprint !== undefined);
    eq(`the ${name} template has no error findings`, JSON.stringify(loaded.findings.filter((finding) => finding.severity === "error")), "[]");
    eq(
      `the ${name} template has no missing-summary, crowded or unknown-ref warnings`,
      JSON.stringify(loaded.findings.filter((finding) => ["missing-summary", "crowded", "unknown-ref"].includes(finding.rule))),
      "[]",
    );
    eq(`the ${name} template has no findings`, JSON.stringify(loaded.findings), "[]");
  }

  const root = project();
  copyTemplate(root, "blank");
  let refused = "";
  try {
    copyTemplate(root, "blank");
  } catch (error) {
    refused = error instanceof Error ? error.message : String(error);
  }
  ok("copyTemplate refuses an existing blueprint without force", refused.includes("already exists") && refused.includes("--force"));

  const blueprintPath = join(root, "blueprints", "blueprint.ts");
  writeFileSync(blueprintPath, "// edited\n");
  copyTemplate(root, "blank", { force: true });
  ok("copyTemplate with force replaces the blueprint", readFileSync(blueprintPath, "utf8").includes("defineBlueprint"));
} finally {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
}

done();
