// node-only
/** @file The markdown documents a project names, read as the words a reader sees. */

import { done, eq, ok } from "@lightstart/test/assert.ts";
import { contextFromFiles } from "@lightstart/light/check/test-utils.js";
import { collectDocSegments, lintProject } from "../project.js";
import base from "../styles/base/index.js";

const pkgJson = { name: "fixture", light: { i18n: { locales: ["en"], defaultLocale: "en" } } };
const files: Record<string, string> = {
  "README.md": "# example\n\nThings to do in the city — with friends.\n\n```bash\nnpm test — the whole suite\n```\n\nRun `a — b` to check.\n",
  "design/mobile/README.md": "# The canvas\n\nPublish it after a build.\n",
  "design/admin/README.md": "Not just a board but a whole studio.\n",
};
const ctx = contextFromFiles(files, { pkgJson });

const one = collectDocSegments(ctx, { config: { docs: ["README.md"] } });
eq("a doc with nothing missing", one.missing.join("|"), "");
eq("a doc is one segment", String(one.segments.length), "1");
eq("a doc is a doc in the default language", `${one.segments[0]?.model}:${one.segments[0]?.lang}`, "doc:en");
ok("code blocks and spans are not prose", !/npm test|a — b/.test(one.segments[0]?.text ?? ""));
ok("the words a reader sees stay", /Things to do in the city — with friends\./.test(one.segments[0]?.text ?? ""));

const dashRun = lintProject(ctx, { rules: base.rules, docs: one.segments, docRules: base.rules });
const dashes = dashRun.findings.filter((f) => f.ruleId === "base/em-dash");
eq("one em dash in a doc is one error", String(dashes.length), "1");
eq("a doc's error points at the dash", String(dashes[0]?.offset), String(files["README.md"]?.indexOf("—")));

const globbed = collectDocSegments(ctx, { config: { docs: ["design/**/README.md", "README.md", "NOPE.md", "*.md"] } });
eq("a glob under a directory matches its files", globbed.segments.map((s) => s.file).join("|"), "design/admin/README.md|design/mobile/README.md|README.md");
eq("a missing entry is reported, not fatal", globbed.missing.join("|"), "NOPE.md|*.md");
const found = lintProject(ctx, { rules: base.rules, docs: globbed.segments, docRules: [] });
eq("a doc is linted with docRules, not the content style", String(found.findings.filter((f) => f.model === "doc").length), "0");
const styled = lintProject(ctx, { rules: base.rules, docs: globbed.segments, docRules: base.rules });
ok("the base style flags a doc's contrast framing", styled.findings.some((f) => f.file === "design/admin/README.md" && f.ruleId === "base/contrast-framing"));
done();
