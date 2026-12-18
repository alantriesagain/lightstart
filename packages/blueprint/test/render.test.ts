// node-only
/**
 * @file Planning map view renders: sizes and output paths read from the built SVGs, with `only`
 * and `theme` selecting the source files. Launches no browser.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { planRenders } from "../render.ts";

const root = mkdtempSync(join(tmpdir(), "light-blueprint-render-"));
try {
  mkdirSync(join(root, "blueprints", "site", "svg"), { recursive: true });
  writeFileSync(
    join(root, "blueprints", "site", "svg", "map.light.svg"),
    '<svg xmlns="http://www.w3.org/2000/svg" class="bp" width="420" height="280" viewBox="0 0 420 280"></svg>',
  );
  writeFileSync(
    join(root, "blueprints", "site", "svg", "map.dark.svg"),
    '<svg xmlns="http://www.w3.org/2000/svg" class="bp" width="500" height="300" viewBox="0 0 500 300"></svg>',
  );
  writeFileSync(
    join(root, "blueprints", "site", "svg", "map.s.light.svg"),
    '<svg xmlns="http://www.w3.org/2000/svg" class="bp" width="320" height="240" viewBox="0 0 320 240"><svg width="14" height="14"></svg></svg>',
  );

  const ids = ["map", "map.s"];
  const light = planRenders(root, ids, [], "light");
  eq(
    "planRenders answers each view's id, source, PNG path and size",
    JSON.stringify(light.map((item) => ({ id: item.id, source: item.source, path: item.path, width: item.width, height: item.height }))),
    JSON.stringify([
      {
        id: "map",
        source: join(root, "blueprints", "site", "svg", "map.light.svg"),
        path: join(root, "blueprints", "renders", "map.png"),
        width: 420,
        height: 280,
      },
      {
        id: "map.s",
        source: join(root, "blueprints", "site", "svg", "map.s.light.svg"),
        path: join(root, "blueprints", "renders", "map.s.png"),
        width: 320,
        height: 240,
      },
    ]),
  );

  const only = planRenders(root, ids, ["map.s"], "light");
  eq("planRenders honours only", JSON.stringify(only.map((item) => item.id)), JSON.stringify(["map.s"]));

  const dark = planRenders(root, ids, ["map"], "dark");
  eq("planRenders honours the theme", JSON.stringify(dark.map((item) => [item.source, item.width, item.height])), JSON.stringify([[join(root, "blueprints", "site", "svg", "map.dark.svg"), 500, 300]]));
  ok("a view with no matching SVG fails", (() => {
    try {
      planRenders(root, ids, [], "dark");
      return false;
    } catch {
      return true;
    }
  })());
} finally {
  rmSync(root, { recursive: true, force: true });
}

done();
