/**
 * @file The `light` forwarder runs the CLI with `light new` registered when @lightstart/create is
 * installed, even from a folder outside any project.
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import test from "node:test";

const here = path.dirname(fileURLToPath(import.meta.url));
const forwarder = path.resolve(here, "../bin/light.js");

test("light new lists the kinds outside a project", (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), "light-bin-new-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, [forwarder, "new"], { cwd, encoding: "utf8" });
  const output = `${result.stdout}${result.stderr}`;
  assert.equal(result.status, 0, output);
  assert.match(output, /web\s/);
  assert.doesNotMatch(output, /Unknown command/);
});
