import assert from "node:assert/strict";
import test from "node:test";
import { appliesOn, runRuleOn } from "../test-utils.js";
import rule from "./rules-are-pure.js";

const bad = 'import fs from "node:fs";\nexport const f = () => document;\n';

test("reports runtime imports, re-exports, dynamic import and import.meta", async () => {
  const findings = await runRuleOn(rule, {
    "rules/a.ts": [
      'import fs from "node:fs";',
      'import * as ns from "pkg";',
      'import "pkg2";',
      'import { thing } from "../shared/thing.js";',
      'export { x } from "node:path";',
      'export * from "./ok.js";',
      'export const load = () => import("node:os");',
      "export const meta = import.meta.url;",
    ].join("\n"),
    "rules/ok.js": "export const x = 1;",
  });
  assert.equal(findings.length, 7);
  assert.ok(findings.some((f) => /node:fs/.test(f.message)));
  assert.ok(findings.some((f) => /pkg2/.test(f.message)));
  assert.ok(findings.some((f) => /shared\/thing\.js/.test(f.message)));
  assert.ok(findings.some((f) => /re-exports "node:path"/.test(f.message)));
  assert.ok(findings.some((f) => /`import\(\)` loads/.test(f.message)));
  assert.ok(findings.some((f) => /`import\.meta`/.test(f.message)));
});

test("allows type-only imports, relative imports inside the folder and @lightstart/prove", async () => {
  const findings = await runRuleOn(rule, {
    "rules/a.ts": [
      'import { helper } from "./helper.js";',
      'import type { Thing } from "node:fs";',
      'import { type A, type B } from "pkg";',
      'export type { X } from "other";',
      'export { type Y } from "other";',
      'export * from "./deep/helper.js";',
      'export { helper as h } from "../rules/helper.js";',
      'import prove from "@lightstart/prove";',
      "export const f = (x) => helper(x);",
    ].join("\n"),
  });
  assert.deepEqual(findings, []);
});

test("reports a relative import that leaves the rules folder", async () => {
  const findings = await runRuleOn(rule, {
    "rules/a.ts": 'import x from "../outside.js";\nexport const f = () => x;\n',
  });
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /\.\.\/outside\.js/);
});

test("reports impure globals and stays silent on the allowlist", async () => {
  const impure = await runRuleOn(rule, {
    "rules/a.ts": [
      "export const f = () => {",
      '  const a = fetch("/x");',
      "  const b = document.body;",
      "  const c = process.env;",
      "  const d = console.log;",
      "  const e = Date.now();",
      "  const g = Intl.DateTimeFormat();",
      "  setTimeout(() => 1, 1);",
      "  globalThis.value;",
      "  Promise.resolve(1);",
      '  eval("1");',
      '  Function("return 1")();',
      "  crypto.randomUUID();",
      "  performance.now();",
      "  return [a, b, c, d, e, g];",
      "};",
    ].join("\n"),
  });
  assert.equal(impure.length, 13);
  assert.ok(impure.some((f) => /`document` is outside what a rule may use/.test(f.message)));

  const pure = await runRuleOn(rule, {
    "rules/a.ts": [
      "export const f = (xs) => {",
      "  const map = new Map();",
      "  const set = new Set(xs);",
      "  const sizes = new WeakMap([[xs, xs.length]]);",
      "  const bytes = new Uint8Array(4);",
      "  const list = Array.from(xs);",
      '  const n = Number.parseInt("2", 10) + Math.max(1, NaN);',
      '  return JSON.stringify([map, set, sizes.get(xs), bytes, list, n, undefined, Infinity, isFinite(1), parseInt("1", 10), parseFloat("1"), structuredClone({}), encodeURIComponent("a"), decodeURI("a")]);',
      "};",
    ].join("\n"),
  });
  assert.deepEqual(pure, []);
});

test("scopes parameters, locals, destructuring, var, catch, loops, arguments and hoisted functions", async () => {
  const findings = await runRuleOn(rule, {
    "rules/a.ts": [
      "export const a = (document) => document.title;",
      "export const b = () => { const document = 1; return document; };",
      "export const c = () => document.title;",
      "export const d = ({ fetch, timeout: later = 1 }, [process]) => [fetch, later, process];",
      "export function e() { if (true) { var total = 1; } return total; }",
      "export const f = () => helper();",
      "function helper() { return 1; }",
      "export function g(xs) { const inner = () => xs.length + helper(); return inner(); }",
      "export function h() { try { return 1; } catch (error) { return error; } }",
      "export function i() { let sum = 0; for (let n = 0; n < 3; n++) sum += n; for (const x of [1]) sum += x; return sum + arguments.length; }",
    ].join("\n"),
  });
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /`document`/);
});

test("ignores type positions and property names, but reports shorthand and typeof", async () => {
  const findings = await runRuleOn(rule, {
    "rules/a.ts": [
      "type T = { document: string };",
      "interface I { fetch(x: Date): void }",
      "export function f(x: document): document { return x; }",
      "export const y = {} as document;",
      "export const z = {} satisfies { document: number };",
      "export class C implements document {}",
      "export const read = (obj) => obj.document;",
      "export const obj = { document: 1, fetch: 2 };",
      "export const call = (fn) => fn<document>();",
      "export const shorthand = (x) => ({ document: x, fetch: x });",
      "export const notShorthand = (x) => ({ document });",
      "export const typeOf = () => typeof document;",
    ].join("\n"),
  });
  assert.equal(findings.length, 2);
  assert.ok(findings.every((f) => /`document` is outside/.test(f.message)));
});

test("reports Math.random, computed access and destructuring, not other Math methods", async () => {
  const findings = await runRuleOn(rule, {
    "rules/a.ts": [
      "export const a = () => Math.random();",
      'export const b = () => Math["random"]();',
      "export const c = () => { const { random } = Math; return random(); };",
      "export const d = () => Math.max(1, 2);",
    ].join("\n"),
  });
  assert.equal(findings.length, 3);
  assert.ok(findings.every((f) => /`Math\.random`/.test(f.message)));
});

test("reports Math under another name, which could hide random, and takes the functions picked from it", async () => {
  const findings = await runRuleOn(rule, {
    "rules/a.ts": "const M = Math;\nexport const a = () => M.random();\nconst { floor, max: most } = Math;\nexport const b = (n) => most(floor(n), 0);\n",
  });
  assert.deepEqual(findings.map((f) => f.line), [1]);
});

test("a declaration without a value does not hide the global it names", async () => {
  const findings = await runRuleOn(rule, { "rules/a.ts": "declare const process: { pid: number };\nexport const f = () => process.pid;\n" });
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /`process` is outside/);
});

test("a name declared in one block, case or function hides nothing outside of it", async () => {
  const findings = await runRuleOn(rule, {
    "rules/a.ts": [
      'export const a = () => { { const fetch = 1; fetch; } return fetch("/x"); };',
      "export const b = (k) => { switch (k) { case 1: { const process = 2; return process; } default: return process; } };",
      "export const c = function fetch(n) { return n ? fetch(n - 1) : 0; };",
      "export const d = () => { try { return 1; } catch (failure) { return failure; } };",
      "export const e = () => failure;",
      "export const g = (now = Date.now()) => now;",
      "export class H extends HTMLElement { at = Date.now(); }",
    ].join("\n"),
  });
  assert.deepEqual(findings.map((f) => f.line), [1, 2, 5, 6, 7, 7]);
});

test("reports locale methods, not other string methods or property reads", async () => {
  const findings = await runRuleOn(rule, {
    "rules/a.ts": [
      "export const f = (s, d) => [",
      '  s.localeCompare("a"),',
      "  s.toLocaleString(),",
      "  s.toLocaleUpperCase(),",
      "  s.toLocaleLowerCase(),",
      "  d.toLocaleDateString(),",
      "  d.toLocaleTimeString(),",
      "  s.toUpperCase(),",
      "  s.localeCompare === 1 ? s : d,",
      "];",
    ].join("\n"),
  });
  assert.equal(findings.length, 6);
  assert.ok(findings.some((f) => /`toLocaleDateString`/.test(f.message)));
  assert.ok(findings.every((f) => /language or time zone/.test(f.message)));
});

test("reports module-level let and var, not const or local variables", async () => {
  const findings = await runRuleOn(rule, {
    "rules/a.ts": [
      "let counter = 0;",
      "var cache = new Map();",
      "const table = [1, 2];",
      "export const f = (x) => { let local = x; return local + counter + cache.size + table.length; };",
    ].join("\n"),
  });
  assert.equal(findings.length, 2);
  assert.ok(findings.some((f) => /`counter` keeps a value between calls/.test(f.message)));
  assert.ok(findings.some((f) => /`cache` keeps a value between calls/.test(f.message)));
});

test("reports async functions and methods, await and for await", async () => {
  const sync = await runRuleOn(rule, {
    "rules/a.ts": "export const f = (p) => p;\nexport function g(xs) { for (const x of xs) return x; return 0; }\n",
  });
  assert.deepEqual(sync, []);

  const awaited = await runRuleOn(rule, {
    "rules/a.ts": "export async function f(p) { return await p; }\n",
  });
  assert.equal(awaited.length, 2);
  assert.ok(awaited.some((f) => /`async`/.test(f.message)));
  assert.ok(awaited.some((f) => /`await`/.test(f.message)));

  const method = await runRuleOn(rule, {
    "rules/a.ts": "export const o = { async m() { return 1; } };\n",
  });
  assert.equal(method.length, 1);
  assert.match(method[0].message, /`async`/);

  const streamed = await runRuleOn(rule, {
    "rules/a.ts": "export async function f(xs) { for await (const x of xs) return x; return 0; }\n",
  });
  assert.equal(streamed.length, 2);
  assert.ok(streamed.some((f) => /`await`/.test(f.message)));
});

test("covers rules folders at a package root, src/rules and a nested package through its package.json", async () => {
  const findings = await runRuleOn(rule, {
    "rules/a.ts": bad,
    "src/rules/a.ts": bad,
    "rules/b.mts": bad,
    "rules/c.mjs": bad,
    "packages/api/package.json": "{}",
    "packages/api/rules/deep/a.ts": bad,
    "packages/api/src/rules/a.ts": bad,
  });
  assert.equal(findings.length, 12);
  assert.ok(findings.some((f) => /`document`/.test(f.message)));
});

test("does not cover check/rules or eslint/rules", async () => {
  const findings = await runRuleOn(rule, {
    "check/rules/x.js": bad,
    "packages/light/check/rules/x.js": bad,
    "eslint/rules/x.js": bad,
  });
  assert.deepEqual(findings, []);
});

test("skips proof, test and declaration files", async () => {
  const findings = await runRuleOn(rule, {
    "rules/a.proof.ts": bad,
    "rules/a.test.js": bad,
    "rules/a.d.ts": "declare const x: document;\n",
  });
  assert.deepEqual(findings, []);
});

test("skips files under light.check.ignore prefixes", async () => {
  const pkgJson = { name: "fixture", light: { check: { ignore: ["rules/skip/"] } } };
  const findings = await runRuleOn(
    rule,
    {
      "rules/skip/a.ts": bad,
      "rules/keep/a.ts": "export const f = (x) => x;\n",
    },
    { pkgJson },
  );
  assert.deepEqual(findings, []);
});

test("applies only where a rules folder file is covered", () => {
  assert.equal(appliesOn(rule, { "views/app.js": "export default {};" }), "config-gated");
  assert.equal(appliesOn(rule, { "check/rules/x.js": "export const a = 1;" }), "config-gated");
  assert.equal(appliesOn(rule, { "rules/a.ts": "export const a = 1;" }), null);
  assert.equal(appliesOn(rule, { "src/rules/a.ts": "export const a = 1;" }), null);
  assert.equal(appliesOn(rule, { "packages/api/package.json": "{}", "packages/api/rules/a.ts": "export const a = 1;" }), null);
});
