// node-only
/** @file The walk over content records, the corpus rules, the score and the stats. */

import { done, eq, ok } from "@lightstart/test/assert.ts";
import { contextFromFiles } from "@lightstart/light/check/test-utils.js";
import { anchorKinds } from "../corpus.js";
import { collectRecords, lintProject, lintRecordData } from "../project.js";
import { parseMarkdownFile, serializeJsonRecord } from "../parse/model.js";
import { rank } from "../score.js";
import { computeStats } from "../stats.js";
import base from "../styles/base/index.js";
import type { Finding, Rule } from "../types.ts";

const pkgJson = { name: "fixture", light: { i18n: { locales: ["en", "pt-BR"], defaultLocale: "en" }, content: { localized: { notification: ["title", "body"] } } } };
const schemas = {
  place: { $localized: ["name", "summary", "description", "pros"], $prose: ["summary", "description", "pros"] },
  event: { $localized: ["name", "excerpt", "body"] },
};

const files: Record<string, string> = {
  "content/place/bip.md": '---\nname: Bar Bip Bip\nslug: bip\nneighborhood: Copacabana\nsummary: Tiny Copacabana bar where the roda sits among the tables.\ndescription: |\n  One narrow room a block from the beach. Cash only, no amplification.\n  Go early on Tuesday.\npros: ["Free entry", "An iconic frame"]\n---\n',
  "content/place/vuvu.md": "---\nname: Vuvu\nslug: vuvu\nneighborhood: Botafogo\nsummary: Bar in Botafogo with forró nights.\ndescription: Small room — a live band and a dance floor.\n---\n",
  "content/place/inferno.md": "---\nname: Praia do Inferno\nslug: inferno\nneighborhood: Grumari\ncity: Rio de Janeiro\ncategory: beach\nsummary: Beach in Grumari, Rio de Janeiro.\n---\n",
  "content/place/bip.pt-BR.md": "---\nlocale: pt-BR\nsummary: Tiny Copacabana bar where the roda sits among the tables.\ndescription: Uma sala estreita a uma quadra da praia. Só dinheiro.\n---\n",
  "content/event/samba.md": "---\nname: Samba\nslug: samba\nexcerpt: Monday samba at the top of the steps at 8pm. Go early, cash only.\n---\n\nWe meet at the **top** of the steps. Not just a roda but a way of life!\n",
  "content/event/_index.json": "[]",
};

const rules: Rule[] = [
  ...base.rules,
  { id: "fx/stub-record", extends: "template", level: "error", requires: ["description"], patterns: ["^\\w+ in {{neighborhood}}, {{city}}\\.$"], where: { models: ["place"], fields: ["summary"] }, message: "Stub." },
  { id: "fx/thin-summary", extends: "template", level: "warning", patterns: ["^\\w+ in \\w+ with \\S+ nights\\.$"], where: { models: ["place"], fields: ["summary"] }, message: "Thin: %s" },
  { id: "fx/description-length", extends: "length", level: "warning", min: 12, max: 90, where: { models: ["place"], fields: ["description"] }, message: "%s words" },
  { id: "fx/specificity", extends: "specificity", level: "warning", min: 8, where: { models: ["place"], fields: ["summary", "description"] }, message: "Nothing anchors this." },
  { id: "fx/repetition-across", extends: "repetition-across", level: "warning", min: 2, families: ["\\b(?:go|come|arrive) early\\b"], exempt: ["a block"], message: "\"%s\" appears in %n other %ms." },
  { id: "fx/creator", extends: "existence", tokens: ["frame"], where: [{ fields: ["pros"], level: "error" }], message: "%s" },
];

const ctx = contextFromFiles(files, { pkgJson });
const at = (f: Finding) => (files[f.file] ?? "").slice(f.offset, f.end);

const records = collectRecords(ctx, { schemas });
eq("records list canonical files and translation files", records.map((r) => `${r.file}:${r.lang}`).join("|"), "content/event/samba.md:en|content/place/bip.md:en|content/place/bip.pt-BR.md:pt-BR|content/place/inferno.md:en|content/place/vuvu.md:en");
const bip = records.find((r) => r.slug === "bip" && r.lang === "en");
eq("$prose names the fields", Object.keys(bip?.fields ?? {}).join("|"), "summary|description|pros");
eq("a block value keeps its lines", bip?.fields.description ?? "", "One narrow room a block from the beach. Cash only, no amplification.\nGo early on Tuesday.");
eq("a flow list becomes item segments", (bip?.segments ?? []).filter((s) => s.field === "pros").map((s) => s.text).join("|"), "Free entry|An iconic frame");
const samba = records.find((r) => r.model === "event");
eq("$localized minus name plus body", Object.keys(samba?.fields ?? {}).join("|"), "excerpt|body");
ok("a markdown body is flattened", /^We meet at the top of the steps\./.test(samba?.fields.body ?? ""));

const all = lintProject(ctx, { rules, schemas }).findings;
const dash = all.find((f) => f.ruleId === "base/em-dash");
ok("a finding points at the em dash", dash !== undefined && at(dash) === "—" && dash.file === "content/place/vuvu.md");
const iconic = all.find((f) => f.ruleId === "base/marketing-tell");
ok("a list item is linted in place", iconic !== undefined && at(iconic) === "iconic" && iconic.field === "pros");
const frame = all.find((f) => f.ruleId === "fx/creator");
ok("a field clause makes an error", frame !== undefined && frame.level === "error" && at(frame) === "frame");
const contrast = all.find((f) => f.ruleId === "base/contrast-framing");
ok("a body finding points at its words", contrast !== undefined && contrast.file === "content/event/samba.md" && at(contrast) === "Not just a roda but");
const bang = all.find((f) => f.ruleId === "base/exclamation");
ok("an exclamation mark is found", bang !== undefined && at(bang) === "!");
eq("nothing soft in bip", String(all.find((f) => f.ruleId === "base/soft-tell" && f.file === "content/place/bip.md")), "undefined");

const ids = (file: string) => all.filter((f) => f.file === file).map((f) => f.ruleId).sort().join("|");
eq("the stub record is a template match", ids("content/place/inferno.md"), "fx/stub-record");
eq("a stub is an error", all.find((f) => f.ruleId === "fx/stub-record")?.level ?? "", "error");
ok("a thin summary is reported", ids("content/place/vuvu.md").includes("fx/thin-summary"));
ok("a short description is under its band", ids("content/place/vuvu.md").includes("fx/description-length"));
ok("a record with no anchor is reported", ids("content/place/vuvu.md").includes("fx/specificity"));
ok("a record with an anchor is not", !ids("content/place/bip.md").includes("fx/specificity"));
eq("a family counts per model", String(all.filter((f) => f.ruleId === "fx/repetition-across" && /early/i.test(f.match ?? "")).length), "0");
const untranslated = all.find((f) => f.ruleId === "base/untranslated");
ok("an untranslated field is named", untranslated !== undefined && untranslated.file === "content/place/bip.pt-BR.md" && untranslated.field === "summary");
eq("the untranslated offset is the source text", at(untranslated as Finding), "Tiny Copacabana bar where the roda sits among the tables.");
const pending = lintProject(ctx, { rules, schemas, config: { pending: ["inferno"] } }).findings.find((f) => f.ruleId === "fx/stub-record");
eq("pending lowers an error to a warning", pending?.level ?? "", "warning");
ok("pending says so in the message", /pending/.test(pending?.message ?? ""));

const skipping = rules.map((r) => (r.id === "fx/stub-record" ? { ...r, skip: { category: ["district"] } } : r));
const withDistrict = contextFromFiles({
  ...files,
  "content/place/lapa.md": "---\nname: Lapa\nslug: lapa\ncategory: district\n---\n",
  "content/place/lapa.pt-BR.md": "---\nlocale: pt-BR\nname: Lapa\n---\n",
}, { pkgJson });
const stubFiles = lintProject(withDistrict, { rules: skipping, schemas }).findings.filter((f) => f.ruleId === "fx/stub-record").map((f) => f.file).join("|");
eq("skip leaves out the records it names", stubFiles, "content/place/inferno.md");
const unskipped = lintProject(withDistrict, { rules, schemas }).findings.filter((f) => f.ruleId === "fx/stub-record").map((f) => f.file);
ok("without skip a district is a stub", unskipped.includes("content/place/lapa.md"));
eq("lintRecordData applies skip too", JSON.stringify(lintRecordData({ model: "place", data: { slug: "lapa", name: "Lapa", category: "district" }, fields: ["summary", "description"], rules: skipping })), "[]");

eq("an unanchored sentence has no kinds", anchorKinds("Small room with a live band and a dance floor.", "en").join("|"), "");
eq("a time and a price anchor", anchorKinds("Open-air rodas on the steps on Monday and Friday evenings, no cover.", "en").join("|"), "time|price");
eq("a direction and a proper noun anchor", anchorKinds("Vuvu is a bar. Behind Praça São Salvador.", "en", { ignore: ["Vuvu"] }).join("|"), "direction|proper");
eq("Portuguese anchors keep their forms", anchorKinds("Uma sala a uma quadra da praia, só dinheiro, às 19h.", "pt-BR").join("|"), "number|time|price|direction");

const ranked = rank(records.filter((r) => r.model === "place" && r.lang === "en"), all, rules);
eq("the score ranks stub, thin, good", ranked.map((r) => r.slug).join("|"), "inferno|vuvu|bip");
ok("a stub scores above 60", (ranked[0]?.score ?? 0) > 60);
ok("a thin record sits between", (ranked[1]?.score ?? 0) > 35 && (ranked[1]?.score ?? 0) <= 60);
ok("a good record scores low", (ranked[2]?.score ?? 0) <= 35);
const stats = computeStats(records);
const bipStats = stats.records.find((r) => r.slug === "bip" && r.lang === "en");
eq("sentences count a summary, three description sentences and two bullets", String(bipStats?.sentences), "5");
eq("the opener is the first word of the main field", bipStats?.opener ?? "", "One");
const places = stats.models.find((m) => m.model === "place" && m.lang === "en");
eq("a model counts its records", String(places?.records), "3");
ok("a repeated word is counted", (places?.words ?? []).some(([w]) => w === "room"));

const asJson: Record<string, string> = {};
for (const [name, text] of Object.entries(files)) {
  if (!name.startsWith("content/") || !name.endsWith(".md")) {
    asJson[name] = text;
    continue;
  }
  const { body, ...data } = parseMarkdownFile(text);
  asJson[name.replace(/\.md$/, ".json")] = serializeJsonRecord(body ? { ...data, body } : data);
}
const jsonCtx = contextFromFiles(asJson, { pkgJson });
eq("a JSON tree lists the same records", collectRecords(jsonCtx, { schemas }).map((r) => `${r.file}:${r.lang}`).join("|"), records.map((r) => `${r.file.replace(/\.md$/, ".json")}:${r.lang}`).join("|"));
const key = (f: Finding) => `${f.ruleId}|${f.slug}|${f.lang}|${f.field}|${f.match}`;
const jsonFindings = lintProject(jsonCtx, { rules, schemas }).findings;
ok("a JSON tree finds more than five things", jsonFindings.length > 5);
eq("a JSON tree finds the same things", jsonFindings.map(key).sort().join("\n"), all.map(key).sort().join("\n"));
const exact = new Set(all.filter((f) => f.field !== "body" && (files[f.file] ?? "").slice(f.offset, f.end) === f.match).map(key));
ok("some markdown findings are exact", exact.size > 3);
let jsonExact = true;
for (const f of jsonFindings.filter((x) => exact.has(key(x)))) if (JSON.parse(`"${(asJson[f.file] ?? "").slice(f.offset, f.end)}"`) !== f.match) jsonExact = false;
ok("a JSON string finding maps through its escapes", jsonExact);
const jsonContrast = jsonFindings.find((f) => f.ruleId === "base/contrast-framing");
ok("a JSON body finding lands on its words", jsonContrast !== undefined && jsonContrast.file === "content/event/samba.json" && (asJson[jsonContrast.file] ?? "").slice(jsonContrast.offset, jsonContrast.offset + 3) === "Not");
done();
