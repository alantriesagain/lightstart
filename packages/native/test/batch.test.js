/* eslint-disable light/no-non-jsdoc-comments */
// node-only
// light test's batches (src/batch.js): which tests share a program, the program a batch runs, and
// a fixture app's tests run batched: passing files in one program, a failing or throwing one
// reported alone as it would be without batching, the environment put back between files, and
// --batch 1 running every file alone.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { Batch, MARK, assertFor, batchProgram, batchable, batchesOf, passedInBatch, pruneOutputs, writeBatch } from "../src/batch.js";
import { TestFile } from "../src/commands/test.js";
import { findProject } from "../src/project.js";

const repo = resolve(import.meta.dirname, "..", "..", "..");
const fixtures = resolve(import.meta.dirname, "fixtures");

/**
 * A passing test: one check, then done().
 * @param {string} name
 */
const passing = (name) => 'import { done, ok } from "@lightstart/light/native/assert.ts";\nconst main = async (): Promise<void> => {\n  await Promise.resolve();\n  ok("' + name + '", true);\n  done();\n};\nmain().catch((err: unknown) => {\n  console.log("FAIL " + String(err));\n  process.exit(1);\n});\n';

/**
 * A copy of the fixture app whose test/ holds `tests` (name to source), with light's assert reachable
 * as @lightstart/light, @lightstart/native's test runner and the repository's node types.
 * @param {Record<string, string>} tests
 * @returns {string}
 */
const makeApp = (tests) => {
  const app = mkdtempSync(join(tmpdir(), "native-batch-app-"));
  cpSync(join(fixtures, "app"), app, { recursive: true });
  rmSync(join(app, "test"), { recursive: true, force: true });
  mkdirSync(join(app, "test"));
  for (const [name, source] of Object.entries(tests)) writeFileSync(join(app, "test", name), source);
  mkdirSync(join(app, "node_modules", "@types"), { recursive: true });
  symlinkSync(join(repo, "node_modules", "@types", "node"), join(app, "node_modules", "@types", "node"), "dir");
  mkdirSync(join(app, "node_modules", "@lightstart"), { recursive: true });
  // light's assert for the tests, and @lightstart/native, whose cli/extend/test.ts is light test's native runner.
  symlinkSync(join(repo, "packages", "light"), join(app, "node_modules", "@lightstart", "light"), "dir");
  symlinkSync(join(repo, "packages", "native"), join(app, "node_modules", "@lightstart", "native"), "dir");
  return app;
};

/**
 * `light test` with `args` in `app`, as a user runs it: its exit code and what it printed.
 * @param {string} app
 * @param {string[]} args
 * @returns {{ code: number, out: string }}
 */
const lightTest = (app, args) => {
  const r = spawnSync(process.execPath, [join(repo, "packages", "light", "bin", "light.js"), "test", ...args], { cwd: app, encoding: "utf8" });
  return { code: r.status ?? 1, out: r.stdout + r.stderr };
};

test("batchable: a test/*.test.ts run both ways that calls done(); not a node-only one, a native-only one or one without done()", () => {
  const app = makeApp({
    "a.test.ts": passing("a"),
    "plain.test.ts": 'console.log("no tally");\n',
    "walks.test.ts": "// node-only\n" + passing("walks"),
    "shim.test.ts": "// ffi: ./ffi.json\n// native-only\n" + passing("shim"),
  });
  assert.equal(batchable(join(app, "test", "a.test.ts")), true);
  assert.equal(batchable(join(app, "test", "plain.test.ts")), false);
  assert.equal(batchable(join(app, "test", "walks.test.ts")), false);
  assert.equal(batchable(join(app, "test", "shim.test.ts")), false);
});

test("assertFor finds the assert module the member's tests reach, by its real path", () => {
  const app = makeApp({ "a.test.ts": passing("a") });
  assert.equal(assertFor(app), join(repo, "packages", "light", "native", "assert.ts"));
  assert.equal(assertFor(mkdtempSync(join(tmpdir(), "native-batch-none-"))), null);
});

test("batchesOf: a member's batchable tests with the same manifest together, at most `size`, the rest alone", () => {
  const app = makeApp({ "a.test.ts": passing("a"), "b.test.ts": passing("b"), "c.test.ts": passing("c"), "d.test.ts": passing("d"), "e.test.ts": passing("e"), "plain.test.ts": 'console.log("x");\n' });
  const member = findProject(app);
  const tests = readdirSync(join(app, "test"))
    .sort()
    .map((f) => new TestFile(member, join(app, "test", f)));
  /** @param {import("../src/batch.js").Batch[]} batches */
  const shape = (batches) => batches.map((b) => b.tests.map((t) => t.path.slice(t.path.lastIndexOf("/") + 1, -".test.ts".length)).join("+")).join(" ");
  assert.equal(shape(batchesOf(tests, 8, () => null)), "a+b+c+d+e plain");
  assert.equal(shape(batchesOf(tests, 2, () => null)), "a+b c+d e plain");
  assert.equal(shape(batchesOf(tests, 1, () => null)), "a b c d e plain");
  // A different manifest is a different program.
  assert.equal(shape(batchesOf(tests, 8, (t) => (t.path.endsWith("/c.test.ts") ? "/m.json" : null))), "a+b+d+e c plain");
});

test("batchProgram arms, imports and waits for each file in turn, then puts the environment back", () => {
  const text = batchProgram("/x/assert.ts", ["/t/a.test.ts", "/t/b.test.ts"], 0);
  assert.match(text, /^\/\/ Written by light test: 2 tests in one program/);
  assert.match(text, /import \{ arm \} from "\/x\/assert\.ts";/);
  const a = text.indexOf('const finished0 = arm();\nawait import("/t/a.test.ts");\nawait finished0;\nrestore();');
  const b = text.indexOf('const finished1 = arm();\nawait import("/t/b.test.ts");\nawait finished1;\nrestore();');
  assert.ok(a > 0 && b > a, text);
  // With a time, each test's done() is waited for at most that long.
  const timed = batchProgram("/x/assert.ts", ["/t/a.test.ts"], 5000);
  assert.ok(timed.includes('if (!(await within(import("/t/a.test.ts").then(() => finished0), 5000))) {\n  console.log(' + JSON.stringify(MARK + "timed out") + ");\n  process.exit(1);\n}"), timed);
});

test("passedInBatch: a test passed in a failed batch when its done() came, its own output passed, and native printed the same", () => {
  const m = (/** @type {number | string} */ i) => MARK + String(i) + "\n";
  const node = m(0) + "ok a\nPASS 1/1\n" + m(1) + "FAIL b\nFAIL 0/1\n" + m(2) + "ok c\nPASS 1/1\n" + m(3) + "ok d\n";
  assert.deepEqual(passedInBatch(4, node, null, false), [true, false, true, false]);
  // Natively c printed something else, and d never reached its done() in either run.
  const native = m(0) + "ok a\nPASS 1/1\n" + m(1) + "FAIL b\nFAIL 0/1\n" + m(2) + "ok c, natively\nPASS 1/1\n" + m(3) + "ok d\n";
  assert.deepEqual(passedInBatch(4, node, native, true), [true, false, false, false]);
  // The last test needs the end marker; a native run that was expected and did not happen passes nothing.
  assert.deepEqual(passedInBatch(1, m(0) + "ok a\nPASS 1/1\n" + m("end"), null, false), [true]);
  assert.deepEqual(passedInBatch(1, m(0) + "ok a\nPASS 1/1\n" + m("end"), null, true), [false]);
});

test("light test --node-only runs passing files as one program, each with its own tally", async () => {
  const app = makeApp({ "a.test.ts": passing("a"), "b.test.ts": passing("b"), "c.test.ts": passing("c") });
  const { code, out } = lightTest(app, ["--node-only", "--jobs", "1"]);
  assert.equal(code, 0, out);
  assert.match(out, /PASS app-[^/]*\/test\/a\.test\.ts|PASS [^\n]*\/test\/a\.test\.ts/);
  assert.match(out, /3 tests in \d+ s, 1 at a time, node only, 1 program\n/);
});

test("a failing file and a throwing one in a batch: the batch runs again file by file, each reported alone", async () => {
  const failing = 'import { done, eq } from "@lightstart/light/native/assert.ts";\nconst main = async (): Promise<void> => {\n  eq("one and one", String(1 + 1), "3");\n  done();\n};\nmain().catch(() => process.exit(1));\n';
  const throwing = 'import { done } from "@lightstart/light/native/assert.ts";\nconst main = async (): Promise<void> => {\n  await Promise.resolve();\n  throw new Error("boom");\n  done();\n};\nmain().catch((err: unknown) => {\n  console.log("FAIL " + (err instanceof Error ? err.message : String(err)));\n  process.exit(1);\n});\n';
  const app = makeApp({ "a.test.ts": passing("a"), "b.test.ts": failing, "c.test.ts": throwing, "d.test.ts": passing("d") });
  const { code, out } = lightTest(app, ["--node-only", "--jobs", "1"]);
  assert.equal(code, 1);
  assert.match(out, /PASS [^\n]*\/test\/a\.test\.ts \(node only\)/);
  assert.match(out, /FAIL [^\n]*\/test\/b\.test\.ts \(node=1\)\n--- node\nFAIL one and one\n  expected: "3"\n  actual:   "2"\nFAIL 0\/1\n/);
  assert.match(out, /FAIL [^\n]*\/test\/c\.test\.ts \(node=1\)\n--- node\nFAIL boom\n/);
  assert.match(out, /PASS [^\n]*\/test\/d\.test\.ts \(node only\)/);
  // a passed in the batch; b failed, c exited, d never ran: those three run again alone.
  assert.match(out, /4 tests in \d+ s, 1 at a time, node only, 1 program \(3 tests run again alone, from 1 batch\)\n/);
});

test("the environment a file changed is put back before the next one", async () => {
  const sets = 'import { done, ok } from "@lightstart/light/native/assert.ts";\nprocess.env["LIGHT_BATCH_LEFT"] = "1";\nprocess.env["HOME"] = "/elsewhere";\nok("set", true);\ndone();\n';
  const reads = 'import { done, ok } from "@lightstart/light/native/assert.ts";\nok("nothing left from the file before", process.env["LIGHT_BATCH_LEFT"] === undefined && process.env["HOME"] !== "/elsewhere");\ndone();\n';
  const app = makeApp({ "a.test.ts": sets, "b.test.ts": reads });
  const { code, out } = lightTest(app, ["--node-only", "--jobs", "1"]);
  assert.equal(code, 0, out);
  assert.match(out, /2 tests in \d+ s, 1 at a time, node only, 1 program\n/);
});

test("a file that never ends: killed past --timeout, reported as timed out, the batch's other files passing alone", async () => {
  const hangs = 'import { done, ok } from "@lightstart/light/native/assert.ts";\nok("started", true);\nsetInterval(() => {}, 1000);\nawait new Promise<void>(() => {});\ndone();\n';
  const app = makeApp({ "a.test.ts": passing("a"), "b.test.ts": hangs, "c.test.ts": passing("c") });
  const { code, out } = lightTest(app, ["--node-only", "--jobs", "1", "--timeout", "2000"]);
  assert.equal(code, 1, out);
  assert.match(out, /PASS [^\n]*\/test\/a\.test\.ts \(node only\)/);
  assert.match(out, /FAIL [^\n]*\/test\/b\.test\.ts \(node=1, timed out after 2 s\)\n--- node\nok started\n/);
  assert.match(out, /PASS [^\n]*\/test\/c\.test\.ts \(node only\)/);
  // b is reported from the batch, timed out there; only c, which never started, runs again.
  assert.match(out, /3 tests in \d+ s, 1 at a time, node only, 1 program \(1 test run again alone, from 1 batch\)\n/);
});

test("--batch 1 runs every file alone, as before batching", async () => {
  const app = makeApp({ "a.test.ts": passing("a"), "b.test.ts": passing("b") });
  const { code, out } = lightTest(app, ["--node-only", "--jobs", "1", "--batch", "1"]);
  assert.equal(code, 0, out);
  assert.match(out, /2 tests in \d+ s, 1 at a time, node only\n/);
});

test("a batch that ran out of time under node is not built natively; its finished tests run again alone, both ways", async () => {
  const hangs = 'import { done, ok } from "@lightstart/light/native/assert.ts";\nok("started", true);\nsetInterval(() => {}, 1000);\nawait new Promise<void>(() => {});\ndone();\n';
  const app = makeApp({ "a.test.ts": passing("a"), "b.test.ts": hangs });
  const { code, out } = lightTest(app, ["--jobs", "1", "--timeout", "3000"]);
  assert.equal(code, 1, out);
  // Under node b ran out of its time in the batch, so the batch was not built natively, and a, which passed only under node, runs again alone.
  assert.match(out, /PASS [^\n]*\/test\/a\.test\.ts\n/);
  assert.match(out, /FAIL [^\n]*\/test\/b\.test\.ts \(node=1, timed out after 3 s\)\n--- node\nok started\n/);
  assert.match(out, /2 tests in \d+ s, 1 at a time, dev builds, 1 program \(1 test run again alone, from 1 batch\)\n/);
});

test("natively a batch builds one program, its output the same as under node", async () => {
  const app = makeApp({ "a.test.ts": passing("a"), "b.test.ts": passing("b") });
  const { code, out } = lightTest(app, ["--jobs", "1"]);
  assert.equal(code, 0, out);
  assert.match(out, /PASS [^\n]*\/test\/a\.test\.ts\n/);
  assert.match(out, /2 tests in \d+ s, 1 at a time, dev builds, 1 program\n/);
});

/**
 * Write a file with its mtime set to `ms`.
 * @param {string} path
 * @param {number} ms
 */
const writeAged = (path, ms) => {
  writeFileSync(path, "x");
  const date = new Date(ms);
  utimesSync(path, date, date);
};

test("pruneOutputs: stale programs and outputs go, recent ones stay, old .ll and temporary files go, other things stay", () => {
  const member = mkdtempSync(join(tmpdir(), "native-prune-"));
  const lightTest = join(member, ".scriptc", "light-test");
  const lightOut = join(lightTest, ".scriptc");
  mkdirSync(lightOut, { recursive: true });
  const now = Date.now();
  const oldThreeDays = now - 4 * 24 * 60 * 60 * 1000;
  const oldHour = now - 2 * 60 * 60 * 1000;
  const oldDay = now - 2 * 24 * 60 * 60 * 1000;
  const recent = now - 1000;
  const recentHour = now - 10 * 60 * 1000;
  const stale = "aaaaaaaaaaaaaaaa";
  writeAged(join(lightTest, stale + ".ts"), oldThreeDays);
  writeAged(join(lightOut, stale), oldThreeDays);
  writeAged(join(lightOut, stale + ".ll"), oldThreeDays);
  const kept = "bbbbbbbbbbbbbbbb";
  writeAged(join(lightTest, kept + ".ts"), recent);
  writeAged(join(lightOut, kept), recent);
  writeAged(join(lightOut, kept + ".ll"), recent);
  // An orphaned old output has no program beside it.
  writeAged(join(lightOut, "cccccccccccccccc"), oldThreeDays);
  writeAged(join(lightOut, "cccccccccccccccc.ll"), oldThreeDays);
  const orphanRecent = "9999999999999999";
  writeAged(join(lightOut, orphanRecent), recent);
  // A program's old .ll goes while its executable stays; a recent .ll stays.
  const withOldLl = "dddddddddddddddd";
  writeAged(join(lightTest, withOldLl + ".ts"), recent);
  writeAged(join(lightOut, withOldLl), recent);
  writeAged(join(lightOut, withOldLl + ".ll"), oldHour);
  const withNewLl = "eeeeeeeeeeeeeeee";
  writeAged(join(lightTest, withNewLl + ".ts"), recent);
  writeAged(join(lightOut, withNewLl), recent);
  writeAged(join(lightOut, withNewLl + ".ll"), recentHour);
  // Killed compilers' temporary files.
  for (const prefix of [".scriptc-frontend-", ".scriptc-llvm-", ".scriptc-native-input-"]) {
    writeAged(join(lightOut, prefix + "old"), oldDay);
    writeAged(join(lightOut, prefix + "new"), recent);
  }
  // Another name, a folder and symbolic links stay.
  writeAged(join(lightTest, "notes.txt"), oldThreeDays);
  const folder = join(lightTest, "ffffffffffffffff.ts");
  mkdirSync(folder);
  utimesSync(folder, new Date(oldThreeDays), new Date(oldThreeDays));
  const tempFolder = join(lightOut, ".scriptc-llvm-folder");
  mkdirSync(tempFolder);
  utimesSync(tempFolder, new Date(oldDay), new Date(oldDay));
  const target = join(member, "target.ts");
  writeAged(target, oldThreeDays);
  const linkedProgram = join(lightTest, "1111111111111111.ts");
  symlinkSync(target, linkedProgram);
  const linkedOutput = join(lightOut, "2222222222222222");
  symlinkSync(target, linkedOutput);
  // A test file's own .scriptc holds old .ll and temporary leftovers.
  const testDir = join(member, "test");
  mkdirSync(join(testDir, ".scriptc"), { recursive: true });
  writeAged(join(testDir, ".scriptc", "a.test.ll"), oldHour);
  writeAged(join(testDir, ".scriptc", "a.test"), recent);
  writeAged(join(testDir, ".scriptc", "b.test.ll"), recentHour);
  writeAged(join(testDir, ".scriptc", ".scriptc-llvm-old"), oldDay);
  // A linked .scriptc folder is not followed.
  const external = mkdtempSync(join(tmpdir(), "native-prune-linked-"));
  writeAged(join(external, "c.test.ll"), oldHour);
  writeAged(join(external, ".scriptc-frontend-old"), oldDay);
  const linkedDir = join(member, "linked");
  mkdirSync(linkedDir);
  symlinkSync(external, join(linkedDir, ".scriptc"), "dir");

  pruneOutputs(member, [testDir, linkedDir], now);

  assert.equal(existsSync(join(lightTest, stale + ".ts")), false);
  assert.equal(existsSync(join(lightOut, stale)), false);
  assert.equal(existsSync(join(lightOut, stale + ".ll")), false);
  assert.equal(existsSync(join(lightTest, kept + ".ts")), true);
  assert.equal(existsSync(join(lightOut, kept)), true);
  assert.equal(existsSync(join(lightOut, kept + ".ll")), true);
  assert.equal(existsSync(join(lightOut, "cccccccccccccccc")), false);
  assert.equal(existsSync(join(lightOut, "cccccccccccccccc.ll")), false);
  assert.equal(existsSync(join(lightOut, orphanRecent)), true);
  assert.equal(existsSync(join(lightTest, withOldLl + ".ts")), true);
  assert.equal(existsSync(join(lightOut, withOldLl)), true);
  assert.equal(existsSync(join(lightOut, withOldLl + ".ll")), false);
  assert.equal(existsSync(join(lightOut, withNewLl + ".ll")), true);
  for (const prefix of [".scriptc-frontend-", ".scriptc-llvm-", ".scriptc-native-input-"]) {
    assert.equal(existsSync(join(lightOut, prefix + "old")), false);
    assert.equal(existsSync(join(lightOut, prefix + "new")), true);
  }
  assert.equal(existsSync(join(lightTest, "notes.txt")), true);
  assert.equal(existsSync(folder), true);
  assert.equal(existsSync(tempFolder), true);
  assert.equal(existsSync(linkedProgram), true);
  assert.equal(existsSync(linkedOutput), true);
  assert.equal(existsSync(join(testDir, ".scriptc", "a.test.ll")), false);
  assert.equal(existsSync(join(testDir, ".scriptc", "a.test")), true);
  assert.equal(existsSync(join(testDir, ".scriptc", "b.test.ll")), true);
  assert.equal(existsSync(join(testDir, ".scriptc", ".scriptc-llvm-old")), false);
  assert.equal(existsSync(join(external, "c.test.ll")), true);
  assert.equal(existsSync(join(external, ".scriptc-frontend-old")), true);
});

test("pruneOutputs: a missing folder does not throw", () => {
  const member = mkdtempSync(join(tmpdir(), "native-prune-missing-"));
  assert.doesNotThrow(() => pruneOutputs(join(member, "absent"), [join(member, "absent", "test")]));
});

test("writeBatch refreshes the mtime of an unchanged program", () => {
  const app = makeApp({ "a.test.ts": passing("a") });
  const member = findProject(app);
  const file = new TestFile(member, join(app, "test", "a.test.ts"));
  const batch = new Batch([file], null);
  const program = writeBatch(batch, "/x/assert.ts", 0);
  const past = new Date(Date.now() - 60_000);
  utimesSync(program, past, past);
  const before = statSync(program).mtimeMs;
  const again = writeBatch(batch, "/x/assert.ts", 0);
  assert.equal(again, program);
  assert.ok(statSync(program).mtimeMs > before);
});
