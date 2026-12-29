/**
 * @file `light lint`: the project's own config, light's recommended config when it has none, TypeScript
 * linted or reported as left out, and `--fix`.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import { lintProject } from "../cli/lint.js";

const quiet = { error: () => undefined };

test("lint fails a project whose config rejects a line, and --fix rewrites it", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "light-lint-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "lint-fixture", type: "module" }));
  writeFileSync(join(dir, "eslint.config.js"), 'export default [{ rules: { semi: ["error", "always"] } }];\n');
  const file = join(dir, "source.js");
  writeFileSync(file, "const value = 1\n");
  assert.equal(await lintProject(dir, { log: quiet }), 1);
  assert.equal(await lintProject(dir, { fix: true, log: quiet }), 0);
  assert.equal(readFileSync(file, "utf8"), "const value = 1;\n");
});

test("lint uses light's recommended config when the project has none", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "light-lint-default-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "lint-default", type: "module" }));
  writeFileSync(join(dir, "source.js"), "var value = 1;\n");
  assert.equal(await lintProject(dir, { log: quiet }), 1);
});

test("lint reads TypeScript when the project has no config", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "light-lint-ts-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "lint-ts", type: "module" }));
  const file = join(dir, "source.ts");
  writeFileSync(file, 'import type { Stats } from "node:fs";\n\nexport const sizeOf = (stats: Stats): number => stats.size;\n');
  assert.equal(await lintProject(dir, { log: quiet }), 0);
  writeFileSync(file, "var value: number = 1;\nexport const doubled = (value satisfies number) * 2;\n");
  assert.equal(await lintProject(dir, { log: quiet }), 1);
});

test("lint says when a project's config leaves its TypeScript out", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "light-lint-left-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  /** @type {string[]} */
  const warnings = [];
  const log = { error: () => undefined, warn: (/** @type {string} */ message) => warnings.push(message) };
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "lint-left", type: "module" }));
  writeFileSync(join(dir, "eslint.config.js"), 'export default [{ ignores: ["generated/**"] }, { rules: { semi: "error" } }];\n');
  mkdirSync(join(dir, "generated"));
  writeFileSync(join(dir, "generated", "types.ts"), "export type A = string;\n");
  writeFileSync(join(dir, "ambient.d.ts"), "declare const x: string;\n");
  assert.equal(await lintProject(dir, { log }), 0);
  assert.deepEqual(warnings, [], "ignored and declaration files are not the config's concern");
  writeFileSync(join(dir, "source.ts"), "export const a: string = \"a\";\n");
  assert.equal(await lintProject(dir, { log }), 0);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0] ?? "", /^1 TypeScript file was not linted/);
});
