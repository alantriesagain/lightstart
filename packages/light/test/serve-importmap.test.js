/**
 * @file The test page's importmap maps the dependencies of the light packages
 * a project declares, under each package's own URL, as `light serve` does, so a
 * browser test of an app reaches what a tool imports.
 */

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import { importmapFor } from "./serve.js";

const write = (/** @type {string} */ file, /** @type {unknown} */ value) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value));
};
const manifest = (/** @type {string} */ name, /** @type {Record<string, unknown>} */ extra = {}) => ({ name, version: "0.0.0", type: "module", exports: { ".": "./index.js" }, ...extra });

test("a light package's own dependencies are mapped under its URL", () => {
  const outside = mkdtempSync(path.join(tmpdir(), "light-testmap-outside-"));
  const root = mkdtempSync(path.join(tmpdir(), "light-testmap-"));
  try {
    write(path.join(outside, "tool/package.json"), manifest("tool", { light: { admin: "./admin.js" }, dependencies: { editor: "0.0.0", shared: "0.0.0" } }));
    write(path.join(outside, "editor/package.json"), manifest("editor", { light: { tags: "tags.json" }, dependencies: { deep: "0.0.0" } }));
    write(path.join(outside, "editor/node_modules/deep/package.json"), manifest("deep"));
    write(path.join(outside, "tool/node_modules/shared/package.json"), manifest("shared", { exports: { ".": "./tool-copy.js" } }));
    mkdirSync(path.join(outside, "tool/node_modules"), { recursive: true });
    symlinkSync(path.join(outside, "editor"), path.join(outside, "tool/node_modules/editor"));
    write(path.join(root, "node_modules/plain/package.json"), manifest("plain", { dependencies: { hidden: "0.0.0" } }));
    write(path.join(root, "node_modules/plain/node_modules/hidden/package.json"), manifest("hidden"));
    write(path.join(root, "node_modules/shared/package.json"), manifest("shared"));
    symlinkSync(path.join(outside, "tool"), path.join(root, "node_modules/tool"));
    write(path.join(root, "package.json"), { name: "app", version: "0.0.0", type: "module", dependencies: { shared: "0.0.0", plain: "0.0.0" }, devDependencies: { tool: "link:../tool" } });

    const { imports } = importmapFor(root);
    assert.equal(imports["tool"], "/node_modules/tool/index.js");
    assert.equal(imports["editor"], "/node_modules/tool/node_modules/editor/index.js");
    assert.equal(imports["deep"], "/node_modules/tool/node_modules/editor/node_modules/deep/index.js");
    assert.equal(imports["shared"], "/node_modules/shared/index.js", "the project's own entry wins");
    assert.equal(imports["hidden"], undefined, "a plain package's dependency is not followed");
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test("exports are read as light serve reads them", () => {
  const root = mkdtempSync(path.join(tmpdir(), "light-testmap-exports-"));
  try {
    const dependencies = { three: "0.0.0", lib: "0.0.0", ordered: "0.0.0", bare: "0.0.0", text: "0.0.0" };
    write(path.join(root, "package.json"), { name: "app", version: "0.0.0", type: "module", dependencies });
    write(path.join(root, "node_modules/three/package.json"), manifest("three", { exports: { ".": { import: "./build/three.module.js", require: "./build/three.cjs" }, "./addons": "./jsm/Addons.js", "./addons/*": "./jsm/*", "./features/*": "./src/*.js" } }));
    write(path.join(root, "node_modules/lib/package.json"), manifest("lib", { exports: { "./*": "./src/*" } }));
    write(path.join(root, "node_modules/ordered/package.json"), manifest("ordered", { exports: { ".": { node: "./node.js", import: "./x.mjs", default: "./x.cjs" } } }));
    write(path.join(root, "node_modules/bare/package.json"), manifest("bare", { exports: { import: "./bare.mjs", require: "./bare.cjs" } }));
    write(path.join(root, "node_modules/text/package.json"), manifest("text", { exports: "./text.js", main: "./old.cjs" }));

    const { imports } = importmapFor(root);
    assert.equal(imports["three"], "/node_modules/three/build/three.module.js");
    assert.equal(imports["three/addons"], "/node_modules/three/jsm/Addons.js");
    assert.equal(imports["three/addons/"], "/node_modules/three/jsm/");
    assert.equal(imports["three/features/"], undefined, "an importmap cannot write what follows a star");
    assert.equal(imports["lib/"], "/node_modules/lib/src/");
    assert.equal(imports["ordered"], "/node_modules/ordered/x.mjs");
    assert.equal(imports["bare"], "/node_modules/bare/bare.mjs");
    assert.equal(imports["text"], "/node_modules/text/text.js");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
