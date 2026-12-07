/* eslint-disable light/no-non-jsdoc-comments */
// node-only
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { allMembers, hasMembers } from "../src/workspace.js";

test("only the packages key names members; another list in the file is no folder", () => {
  const root = mkdtempSync(join(tmpdir(), "native-workspace-"));
  writeFileSync(
    join(root, "pnpm-workspace.yaml"),
    ["packages:", "  - 'libs/one'", "  # a comment", "  - libs/two", "", "onlyBuiltDependencies:", "  - scriptc", "catalog:", "  - not-a-folder", ""].join("\n"),
  );
  for (const name of ["one", "two"]) {
    mkdirSync(join(root, "libs", name), { recursive: true });
    writeFileSync(join(root, "libs", name, "package.json"), JSON.stringify({ name: `@test/${name}` }));
  }
  assert.deepEqual(
    allMembers(root).map((member) => member.name),
    ["@test/one", "@test/two"],
  );
});

test("a pnpm-workspace.yaml with settings only names no members", () => {
  const root = mkdtempSync(join(tmpdir(), "native-settings-"));
  writeFileSync(join(root, "pnpm-workspace.yaml"), ["allowBuilds:", "  scriptc: true", "onlyBuiltDependencies:", "  - scriptc", ""].join("\n"));
  assert.equal(hasMembers(root), false);
  writeFileSync(join(root, "pnpm-workspace.yaml"), ["packages:", "  - 'libs/*'", ""].join("\n"));
  assert.equal(hasMembers(root), true);
});
