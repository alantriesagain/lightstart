// node-only
/**
 * @file The built explorer site: the icon subset a blueprint names and the files `writeExplorer`
 * writes (page, stylesheet, bundled script and icons).
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { UI_ICONS } from "../explorer/icons.ts";
import { mergeParts } from "../merge.ts";
import { EXPLORER_FILES, siteIcons, writeExplorer } from "../site.ts";
import { KIND_ICONS } from "../svg.ts";
import type { PartInput } from "../types.ts";

const part: PartInput = {
  nodes: {
    ship: { kind: "system", summary: "A ship", icon: "rocket" },
    odd: { kind: "component", summary: "An odd icon", icon: "not-a-lucide-icon-name" },
  },
};
const { blueprint } = mergeParts({ title: "Site" }, [{ origin: { file: "part.ts" }, part }], {});

const icons = siteIcons(blueprint);
for (const name of Object.values(KIND_ICONS)) ok(`the kind icon ${name} is in the subset`, name in icons);
for (const name of UI_ICONS) ok(`the explorer icon ${name} is in the subset`, name in icons);
ok("a node's icon is in the subset", "rocket" in icons);
ok("an unknown icon name is left out", !("not-a-lucide-icon-name" in icons));
ok("every icon body is non-empty", Object.values(icons).every((body) => body.length > 0));

const root = mkdtempSync(join(tmpdir(), "light-blueprint-site-"));
try {
  const written = await writeExplorer(root, blueprint);
  eq("writeExplorer answers EXPLORER_FILES", JSON.stringify(written), JSON.stringify(EXPLORER_FILES));
  for (const file of EXPLORER_FILES) ok(`${file} is written`, existsSync(join(root, file)));
  const script = readFileSync(join(root, "explorer.js"), "utf8");
  ok("explorer.js is non-empty", statSync(join(root, "explorer.js")).size > 0 && script.length > 0);
  ok("explorer.js contains no closing script tag", !script.includes("</script>"));
  const page = readFileSync(join(root, "index.html"), "utf8");
  ok("index.html loads the stylesheet and bundled script", page.includes("explorer.css") && page.includes("explorer.js"));
  const stored = JSON.parse(readFileSync(join(root, "icons.json"), "utf8")) as Record<string, string>;
  eq("icons.json holds the same subset", JSON.stringify(Object.keys(stored).sort()), JSON.stringify(Object.keys(icons).sort()));
} finally {
  rmSync(root, { recursive: true, force: true });
}

done();
