// node-only
/**
 * @file The README picture: a `<picture>` block with and without an explorer link, replacing or
 * appending between markers, and writing relative board paths into a README in a subfolder.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { placeBlock, README_END, README_START, readmeBlock, writeReadme } from "../readme.ts";

const base = { title: "Bookshop", light: "out/map.light.svg", dark: "out/map.dark.svg" };

const plain = readmeBlock({ ...base, view: "map" });
ok("readmeBlock wraps the picture in the markers", plain.startsWith(README_START) && plain.endsWith(README_END));
ok("readmeBlock shows the dark and light boards with the title", plain.includes('media="(prefers-color-scheme: dark)"') && plain.includes("out/map.dark.svg") && plain.includes("out/map.light.svg") && plain.includes('alt="Bookshop"'));
ok("readmeBlock without a url has no link", !plain.includes("<a "));

const linkFor = (view: string, url = "https://example.test/bp"): string => {
  const block = readmeBlock({ ...base, view, title: "Bookshop", url });
  const match = /<a href="([^"]+)">/.exec(block);
  return match?.[1] ?? "";
};
eq("readmeBlock links the map to its explorer view", linkFor("map"), "https://example.test/bp/#/map");
eq("readmeBlock links a map level", linkFor("map.orders"), "https://example.test/bp/#/map/orders");
eq("readmeBlock links a flow", linkFor("flow.placeOrder"), "https://example.test/bp/#/flows/placeOrder");
eq("readmeBlock links a lifecycle", linkFor("machine.order"), "https://example.test/bp/#/lifecycles/order");
eq("readmeBlock links a data view", linkFor("data.g"), "https://example.test/bp/#/data/g");
eq("readmeBlock normalizes a trailing slash in the url", linkFor("map", "https://example.test/bp/"), "https://example.test/bp/#/map");

const replacement = readmeBlock({ ...base, view: "map.orders" });
const withBlock = `# Project\n\n${README_START}\nold picture\n${README_END}\n\nfooter\n`;
const replaced = placeBlock(withBlock, replacement);
ok("placeBlock replaces the block between its markers", replaced.startsWith("# Project\n\n") && replaced.endsWith("\n\nfooter\n") && replaced.includes(replacement) && !replaced.includes("old picture"));
eq("placeBlock appends the block when the README has none", placeBlock("# Project\n", replacement), `# Project\n\n${replacement}\n`);

const write = (root: string, rel: string, text: string): void => {
  const path = join(root, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

const root = mkdtempSync(join(tmpdir(), "light-blueprint-readme-"));
try {
  write(root, "blueprints/site/svg/map.light.svg", "<svg/>\n");
  write(root, "blueprints/site/svg/map.dark.svg", "<svg/>\n");
  mkdirSync(join(root, "docs"), { recursive: true });
  const first = writeReadme(root, { file: "docs/README.md", view: "map", title: "Map", url: "https://example.test/bp" });
  eq("writeReadme answers the README path and that it changed", JSON.stringify(first), JSON.stringify({ file: "docs/README.md", changed: true }));
  const text = readFileSync(join(root, "docs", "README.md"), "utf8");
  ok("writeReadme writes paths relative to a README in a subfolder", text.includes("../blueprints/site/svg/map.light.svg") && text.includes("../blueprints/site/svg/map.dark.svg"));
  ok("writeReadme links the published explorer", text.includes('<a href="https://example.test/bp/#/map">'));
  const second = writeReadme(root, { file: "docs/README.md", view: "map", title: "Map", url: "https://example.test/bp" });
  eq("writeReadme reports unchanged on a second run", JSON.stringify(second), JSON.stringify({ file: "docs/README.md", changed: false }));

  rmSync(join(root, "blueprints/site/svg/map.light.svg"));
  let message = "";
  try {
    writeReadme(root, { file: "docs/README.md", view: "map", title: "Map" });
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  ok("writeReadme throws without a built board", message.includes("no board") && !existsSync(join(root, "blueprints/site/svg/map.light.svg")));
} finally {
  rmSync(root, { recursive: true, force: true });
}

done();
