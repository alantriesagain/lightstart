// node-only
/** @file How a project's styles, vocab and levels become the rules a lint runs. */

import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { lint } from "../engine.js";
import { loadStyles } from "../styles/index.js";

const dir = await mkdtemp(path.join(tmpdir(), "prose-styles-"));
try {
  await mkdir(path.join(dir, "prose"));
  await writeFile(path.join(dir, "prose", "mine.js"), 'export default [{ id: "mine/gimbal", extends: "existence", level: "error", tokens: ["gimbal"], message: "%s" }];\n');
  const plain = await loadStyles({ projectDir: dir });
  ok("base is the default style", plain.style.rules.some((r) => r.id === "base/em-dash"));
  const both = await loadStyles({ projectDir: dir, config: { styles: ["base", "mine", "ghost"] } });
  ok("a project module adds its rules", both.style.rules.some((r) => r.id === "mine/gimbal"));
  ok("a missing style warns", /ghost/.test(both.warnings[0] ?? ""));
  const { style } = await loadStyles({ projectDir: dir, config: { vocab: { reject: ["vibecoded"], accept: ["iconic"] }, levels: { "base/soft-tell": "off", "base/hedge": "warning" } } });
  const hits = lint("An iconic, vibecoded, very basically fine room.", { rules: style.rules });
  eq("vocab.reject bans, vocab.accept silences, levels override", hits.map((h) => `${h.ruleId}:${h.level}`).join("|"), "vocab/reject:error|base/hedge:warning");
} finally {
  await rm(dir, { recursive: true, force: true });
}
done();
