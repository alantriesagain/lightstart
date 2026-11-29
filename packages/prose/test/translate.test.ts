// node-only
/** @file One record or locale tree into another language, with the linter as reviewer. */

import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { contextFromFiles } from "@lightstart/light/check/test-utils.js";
import { collectRecords } from "../project.js";
import base from "../styles/base/index.js";
import { flattenLocale, nestLocale, parseAnswer, serializeLocale, takeFields, translateLocaleTree, translateRecord, translateRows } from "../translate/translate.js";

const pkgJson = { name: "fixture", light: { i18n: { locales: ["en", "es"], defaultLocale: "en" } } };
const schemas = { place: { $localized: ["name", "summary", "pros"] } };
const files: Record<string, string> = {
  "content/place/bip.md": '---\nname: Bar Bip Bip\nslug: bip\nsummary: One narrow room and a roda most nights.\npros: [cheap beer, real choro]\nupdatedAt: "2026-02-01"\n---\n',
};
const record = () => collectRecords(contextFromFiles(files, { pkgJson }), { schemas })[0];
const fields = ["name", "summary", "pros"];

eq("parseAnswer takes the object out of fences and prose", JSON.stringify(parseAnswer("Here:\n```json\n{\"a\": 1}\n```\nthanks")), '{"a":1}');
eq("parseAnswer reads a JSON string with braces", JSON.stringify(parseAnswer('{"a": "{b}"}')), '{"a":"{b}"}');
eq("parseAnswer answers null on noise", String(parseAnswer("no json here")), "null");

const current = record();
if (current === undefined) throw new Error("the fixture record must exist");
eq(
  "takeFields keeps the declared fields in the source's shape",
  JSON.stringify(takeFields({ name: "Bar Bip Bip", summary: "Una sala.", pros: ["cerveza barata", "choro de verdad"], slug: "hack", lat: 1 }, current, fields)),
  JSON.stringify({ name: "Bar Bip Bip", summary: "Una sala.", pros: ["cerveza barata", "choro de verdad"] }),
);
eq("takeFields refuses a list of another length and a non-string", JSON.stringify(takeFields({ pros: ["solo uno"], summary: 3 }, current, fields)), "{}");

let cleanSystem = "";
let cleanPrompt = "";
const clean = await translateRecord({
  record: current,
  fields,
  locale: "es",
  brief: "BRIEF",
  references: [],
  rules: base.rules,
  complete: async ({ system, prompt }) => {
    cleanSystem = system;
    cleanPrompt = prompt;
    return JSON.stringify({ name: "Bar Bip Bip", summary: "Una sala angosta y una roda casi todas las noches.", pros: ["cerveza barata", "choro de verdad"] });
  },
});
eq("a clean answer lands first time", String(clean.attempts), "1");
eq("a clean answer has no findings", String(clean.findings.length), "0");
eq("the summary is the answer's", String(clean.values.summary), "Una sala angosta y una roda casi todas las noches.");
ok("the brief is the system message", /^BRIEF\n/.test(cleanSystem));
ok("the prompt names the record and languages", /Translate this place \(bip\) from en to es/.test(cleanPrompt));

let retryCalls = 0;
let retryPrompt = "";
const retried = await translateRecord({
  record: current,
  fields,
  locale: "es",
  brief: "BRIEF",
  references: [],
  rules: base.rules,
  complete: async ({ prompt }) => {
    retryCalls++;
    if (retryCalls === 2) retryPrompt = prompt;
    return JSON.stringify({ name: "Bar Bip Bip", summary: "Un lugar imperdible con una roda casi todas las noches.", pros: ["cerveza barata", "choro de verdad"] });
  },
});
eq("a failing answer is retried once", String(retryCalls), "2");
eq("the retry counts its attempts", String(retried.attempts), "2");
ok("the retry names the findings", /fails the house style:\n- summary: .*[Mm]arketing|imperdible/.test(retryPrompt));
ok("a still-failing answer keeps its findings", retried.findings.length >= 1);

let sourceCalls = 0;
await translateRecord({
  record: current,
  fields,
  locale: "es",
  brief: "B",
  references: [],
  rules: base.rules,
  complete: async () => {
    sourceCalls++;
    return JSON.stringify({ name: "Bar Bip Bip", summary: sourceCalls === 1 ? "One narrow room and a roda most nights." : "Una sala angosta y una roda casi todas las noches.", pros: ["cerveza barata", "choro de verdad"] });
  },
});
eq("a field sent back in the source language is asked again", String(sourceCalls), "2");

const source = { locale: "en", nav: { map: "Map", nights: { one: "{count} night", other: "{count} nights" } }, ok: "OK" };
const target = { ok: "OK" };
let treeCalls = 0;
const tree = await translateLocaleTree({
  source,
  target,
  locale: "es",
  brief: "B",
  complete: async ({ prompt }) => {
    treeCalls++;
    if (treeCalls === 1) return JSON.stringify({ "nav.map": "Mapa", "nav.nights": { one: "{n} noche", other: "{count} noches" } });
    ok("the retry names the key with the lost placeholder", /nav\.nights/.test(prompt));
    return JSON.stringify({ "nav.nights": { one: "{count} noche", other: "{count} noches" } });
  },
});
eq("a locale tree is translated only where it is missing", JSON.stringify(tree.missing), JSON.stringify(["nav.map", "nav.nights"]));
eq("a locale tree rejects nothing after the retry", JSON.stringify(tree.rejected), "[]");
eq("a locale tree keeps its shape", JSON.stringify(tree.tree), JSON.stringify({ locale: "es", nav: { map: "Mapa", nights: { one: "{count} noche", other: "{count} noches" } }, ok: "OK" }));
eq("a locale tree serializes as a module", serializeLocale(tree.tree), 'export default {\n  locale: "es",\n  nav: {\n    map: "Mapa",\n    nights: { one: "{count} noche", other: "{count} noches" },\n  },\n  ok: "OK",\n};\n');
eq("flatten then nest is the same tree", JSON.stringify(nestLocale(flattenLocale(source))), JSON.stringify(source));

const dir = await mkdtemp(path.join(tmpdir(), "prose-rows-"));
try {
  await mkdir(path.join(dir, "content/place"), { recursive: true });
  const one = record();
  if (one === undefined) throw new Error("the fixture record must exist");
  const rows = [
    { model: "place", slug: "bip", file: one.file, target: "content/place/bip.es.md", status: "missing" as const, sourceUpdatedAt: "2026-02-01", fields },
    { model: "place", slug: "bip", file: one.file, target: "content/place/bip2.es.md", status: "missing" as const, sourceUpdatedAt: "2026-02-01", fields },
  ];
  let calls = 0;
  const results = await translateRows({
    projectDir: dir,
    rows,
    byFile: new Map([[one.file, one]]),
    records: [one],
    locale: "es",
    rules: base.rules,
    concurrency: 1,
    complete: async () => {
      calls++;
      if (calls === 1) throw new TypeError("terminated");
      return JSON.stringify({ name: "Bar Bip Bip", summary: "Una sala angosta y una roda casi todas las noches.", pros: ["cerveza barata", "choro de verdad"] });
    },
  });
  eq("a provider that dies fails that record and the run goes on", results.map((r) => `${String(r.written)}:${r.error ?? ""}`).join("|"), "false:terminated|true:");
  ok("the next row is written", /summary: Una sala angosta/.test(await readFile(path.join(dir, "content/place/bip2.es.md"), "utf8")));
} finally {
  await rm(dir, { recursive: true, force: true });
}
done();
