// node-only
/**
 * @file Shared canvas styles: repeated inline styles move to one CSS file beside the boards,
 * unique styles stay inline, links load through preview and render, stale files are removed, and
 * rebuilding keeps them working.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { buildCanvas } from "../canvas.ts";
import { dedupeCanvas } from "../dedupe.ts";
import type { CanvasIndex } from "../types.ts";

const temp = (): string => mkdtempSync(join(tmpdir(), "light-design-dedupe-"));
const indexOf = (boards: Record<string, { x: number; y: number; w: number; h: number }>): string =>
  `${JSON.stringify({ title: "Demo", boards, notes: {} } satisfies CanvasIndex, null, 2)}\n`;

const root = temp();
try {
  const dir = join(root, "design", "demo");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "canvas.json"),
    indexOf({
      "Home.dc.html": { x: 0, y: 0, w: 390, h: 844 },
      "Detail.dc.html": { x: 510, y: 0, w: 390, h: 844 },
    }),
  );
  const tokens = '.ground { background: url("../assets/wall.png"); color: #fff; }\n';
  const components = ".button { border-radius: 8px; }\n";
  const own = ".home { padding: 12px; }\n";
  writeFileSync(
    join(dir, "Home.dc.html"),
    `<!doctype html><style>\n${tokens}</style><style media="print">${components}</style><style>${own}</style><p>Home</p>`,
  );
  writeFileSync(
    join(dir, "Detail.dc.html"),
    `<!doctype html><style media="print">${components}</style><style>\n${tokens}</style><p>Detail</p>`,
  );
  writeFileSync(join(dir, "light-design-0000000000000000.css"), ".stale {}\n");

  const first = dedupeCanvas(dir);
  eq("every board is read", String(first.boards), "2");
  eq("both boards are rewritten", String(first.rewritten), "2");
  eq("each shared stylesheet is one file", String(first.styles), "2");
  ok("the stale generated stylesheet is removed", !existsSync(join(dir, "light-design-0000000000000000.css")));

  const generated = (name: string): string => {
    const match = /<link rel="stylesheet" href="(light-design-[0-9a-f]{16}\.css)"/.exec(readFileSync(join(dir, name), "utf8"));
    return match?.[1] ?? "";
  };
  const homeTokens = generated("Home.dc.html");
  ok("a shared style becomes a link beside the board", homeTokens.startsWith("light-design-"));
  eq("the shared CSS is written once with its content", readFileSync(join(dir, homeTokens), "utf8"), `\n${tokens}`);
  const home = readFileSync(join(dir, "Home.dc.html"), "utf8");
  const detail = readFileSync(join(dir, "Detail.dc.html"), "utf8");
  ok("the repeated token block is no longer inline", !home.includes(".ground {") && !detail.includes(".ground {"));
  ok("a unique style stays inline", home.includes("<style>.home { padding: 12px; }\n</style>"));
  ok("the link keeps a media attribute", home.includes('<link rel="stylesheet" href="' + generated("Detail.dc.html") + '" media="print">'));
  ok("link order follows the original style order", home.indexOf(homeTokens) < home.indexOf(generated("Detail.dc.html")));
  ok("the other board keeps the reverse order", detail.indexOf(generated("Detail.dc.html")) < detail.indexOf(generated("Home.dc.html")));

  const second = dedupeCanvas(dir);
  eq("a second pass rewrites nothing", String(second.rewritten), "0");
  eq("a second pass keeps the shared stylesheet referenced", String(second.styles), "2");
  ok("the deduped stylesheet survives a second pass", existsSync(join(dir, homeTokens)));
} finally {
  rmSync(root, { recursive: true, force: true });
}

const stagedRoot = temp();
try {
  const dir = join(stagedRoot, "design", "admin");
  const staged = join(dir, "canvas", "project");
  mkdirSync(staged, { recursive: true });
  writeFileSync(join(staged, "canvas.json"), indexOf({ "Home.dc.html": { x: 0, y: 0, w: 390, h: 844 }, "Place.dc.html": { x: 510, y: 0, w: 390, h: 844 } }));
  writeFileSync(join(staged, "Home.dc.html"), "<style>.same { color: red; }</style>Home");
  writeFileSync(join(staged, "Place.dc.html"), "<style>.same { color: red; }</style>Place");
  const result = dedupeCanvas(dir);
  eq("a staged canvas dedupes its staged boards", String(result.styles), "1");
  const html = readFileSync(join(staged, "Home.dc.html"), "utf8");
  ok("the staged board links a stylesheet in its own folder", /<link rel="stylesheet" href="light-design-[0-9a-f]{16}\.css">/.test(html));
} finally {
  rmSync(stagedRoot, { recursive: true, force: true });
}

const buildRoot = temp();
try {
  const dir = join(buildRoot, "design", "mobile");
  mkdirSync(dir, { recursive: true });
  const markup = "<!doctype html><style>.shared { color: red; }</style>";
  writeFileSync(
    join(dir, "build.mjs"),
    `import { writeFileSync } from "node:fs";\nconst board = ${JSON.stringify(markup)};\nwriteFileSync("Home.dc.html", board + "<p>Home</p>");\nwriteFileSync("Detail.dc.html", board + "<p>Detail</p>");\nwriteFileSync("canvas.json", ${JSON.stringify(indexOf({ "Home.dc.html": { x: 0, y: 0, w: 390, h: 844 }, "Detail.dc.html": { x: 510, y: 0, w: 390, h: 844 } }))});\n`,
  );
  const built = buildCanvas(dir);
  eq("light design:build runs the dedupe pass", String(built.ok), "true");
  ok("the built board links its shared stylesheet", readFileSync(join(dir, "Home.dc.html"), "utf8").includes('<link rel="stylesheet" href="light-design-'));
  ok("the preview is written after the dedupe pass", existsSync(join(dir, "preview.html")));
  buildCanvas(dir);
  ok("a rebuild keeps the shared stylesheet", existsSync(join(dir, readdirSync(dir).find((name) => /^light-design-[0-9a-f]{16}\.css$/.test(name)) ?? "")));
} finally {
  rmSync(buildRoot, { recursive: true, force: true });
}
done();
