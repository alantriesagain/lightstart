// node-only
/** @file A locale's translation queue and the stubs written for it. */

import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { done, eq } from "@lightstart/test/assert.ts";
import { contextFromFiles } from "@lightstart/light/check/test-utils.js";
import { collectRecords } from "../project.js";
import { localizedFieldsOf, queue } from "../translate/queue.js";
import { writeStubs } from "../translate/stubs.js";
import { parseMarkdownFile, serializeJsonRecord } from "../parse/model.js";

const pkgJson = { name: "fixture", light: { i18n: { locales: ["en", "pt", "es"], defaultLocale: "en" }, content: { localized: { notification: ["title", "body"] } } } };
const schemas = { place: { $localized: ["name", "summary"] } };
const files: Record<string, string> = {
  "content/place/a.md": '---\nname: A\nslug: a\nsummary: Wide beach.\nupdatedAt: "2026-02-01"\n---\n',
  "content/place/b.md": '---\nname: B\nslug: b\nsummary: Small bar.\nupdatedAt: "2026-02-01"\n---\n',
  "content/place/c.md": '---\nname: C\nslug: c\nsummary: Old club.\nupdatedAt: "2026-03-01"\n---\n',
  "content/place/d.md": '---\nname: D\nslug: d\nsummary: New cafe.\nupdatedAt: "2026-02-01"\n---\n',
  "content/place/a.pt.md": '---\nlocale: pt\nsourceUpdatedAt: "2026-02-01"\nsummary: Praia larga.\n---\n',
  "content/place/b.pt.md": '---\nlocale: pt\nsourceUpdatedAt: "2026-02-01"\nsummary: Small bar.\n---\n',
  "content/place/c.pt.md": '---\nlocale: pt\nsourceUpdatedAt: "2026-01-01"\nsummary: Clube antigo.\n---\n',
  "content/notification/hi.md": "---\ntitle: Hi\n---\n\nHello there.\n",
};

const ctx = contextFromFiles(files, { pkgJson });
const records = collectRecords(ctx, { schemas });
const rows = queue(records, { locale: "pt", fieldsOf: localizedFieldsOf(ctx, schemas) });
eq("the queue tells translated, stub, stale and missing apart", rows.map((r) => `${r.slug}:${r.status}`).join("|"), "hi:missing|b:stub|d:missing|c:stale|a:translated");
eq("a directory with no model declares its fields", rows.find((r) => r.slug === "hi")?.fields.join("|") ?? "", "title|body");
eq("a missing translation names its target", rows.find((r) => r.slug === "d")?.target ?? "", "content/place/d.pt.md");
eq("an unknown locale is all missing", String(queue(records, { locale: "es", fieldsOf: localizedFieldsOf(ctx, schemas) }).every((r) => r.status === "missing")), "true");
eq("a model filters the queue", queue(records, { locale: "pt", model: "notification", fieldsOf: localizedFieldsOf(ctx, schemas) }).map((r) => r.slug).join("|"), "hi");

const dir = await mkdtemp(path.join(tmpdir(), "prose-stubs-"));
try {
  await mkdir(path.join(dir, "content/place"), { recursive: true });
  await mkdir(path.join(dir, "content/notification"), { recursive: true });
  const written = await writeStubs(dir, rows, new Map(records.map((r) => [r.file, r])), { locale: "pt" });
  eq("stubs are written for the missing and the stale", written.map((r) => r.slug).sort().join("|"), "c|d|hi");
  eq("a markdown stub has the record's stamp and fields", await readFile(path.join(dir, "content/place/d.pt.md"), "utf8"), "---\nlocale: pt\nsourceUpdatedAt: 2026-02-01\nname: D\nsummary: New cafe.\n---\n\n");
  const hi = await readFile(path.join(dir, "content/notification/hi.pt.md"), "utf8");
  eq("a body follows the frontmatter", /title: Hi\n---\n\nHello there\./.test(hi) ? "yes" : hi, "yes");

  const asJson: Record<string, string> = {};
  for (const [name, text] of Object.entries(files)) {
    if (!name.startsWith("content/")) {
      asJson[name] = text;
      continue;
    }
    const { body, ...data } = parseMarkdownFile(text);
    asJson[name.replace(/\.md$/, ".json")] = serializeJsonRecord(body ? { ...data, body } : data);
  }
  const jsonCtx = contextFromFiles(asJson, { pkgJson });
  const jsonRecords = collectRecords(jsonCtx, { schemas });
  const jsonRows = queue(jsonRecords, { locale: "pt", fieldsOf: localizedFieldsOf(jsonCtx, schemas) });
  eq("a JSON tree queues the same work", jsonRows.map((r) => `${r.slug}:${r.status}`).join("|"), "hi:missing|b:stub|d:missing|c:stale|a:translated");
  eq("a JSON stub names a JSON target", jsonRows.find((r) => r.slug === "d")?.target ?? "", "content/place/d.pt.json");
  const jsonDir = path.join(dir, "json");
  await mkdir(path.join(jsonDir, "content/place"), { recursive: true });
  await mkdir(path.join(jsonDir, "content/notification"), { recursive: true });
  await writeStubs(jsonDir, jsonRows, new Map(jsonRecords.map((r) => [r.file, r])), { locale: "pt" });
  eq("a JSON stub is a JSON record", await readFile(path.join(jsonDir, "content/place/d.pt.json"), "utf8"), `${JSON.stringify({ locale: "pt", sourceUpdatedAt: "2026-02-01", name: "D", summary: "New cafe." }, null, 2)}\n`);
} finally {
  await rm(dir, { recursive: true, force: true });
}
done();
