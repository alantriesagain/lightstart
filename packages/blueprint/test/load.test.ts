// node-only
/**
 * @file Loading a blueprint from disk: sources before parts, origins, notes, load errors, fresh
 * imports after an edit, and the build's blueprint.json, MODEL.md and refusal to write.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { buildBlueprint } from "../build.ts";
import { loadBlueprint } from "../load.ts";

const write = (root: string, rel: string, text: string): void => {
  const path = join(root, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

const project = (): string => {
  const root = mkdtempSync(join(tmpdir(), "light-blueprint-load-"));
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "tmp-project", type: "module" }));
  return root;
};

const roots: string[] = [];

try {
  const root = project();
  roots.push(root);
  write(root, "version.txt", "v1\n");
  write(root, "src/a.md", "# A\n");
  write(root, "src/n/b.md", "# B\n");
  write(root, "blueprints/blueprint.js", 'export default { title: "Loaded", sources: ["sources/source.js"] };\n');
  write(
    root,
    "blueprints/sources/source.js",
    [
      "export default {",
      '  name: "demo-source",',
      "  run(ctx) {",
      "    return {",
      "      nodes: {",
      '        fromSource: { kind: "system", summary: ctx.read("version.txt").trim(), source: ["version.txt"] },',
      '        dup: { kind: "system", name: "Source", summary: "From source" },',
      '        meta: { kind: "system", summary: String(ctx.readJson("package.json").name), source: ctx.glob("src/**/*.md") },',
      "      },",
      "    };",
      "  },",
      "};",
      "",
    ].join("\n"),
  );
  write(
    root,
    "blueprints/model/a.js",
    'export default { nodes: { dup: { kind: "system", name: "Part", summary: "From part" }, partOnly: { kind: "component", summary: "Part only" } } };\n',
  );
  write(root, "blueprints/model/nested/b.js", 'export default { nodes: { nested: { kind: "component", parent: "partOnly", summary: "Nested" } } };\n');
  write(root, "blueprints/notes/fromSource.md", "  Source notes.  \n");

  const loaded = await loadBlueprint(root);
  ok("a valid config loads a blueprint", loaded.blueprint !== undefined);
  const blueprint = loaded.blueprint!;
  eq("the title comes from the config", blueprint.title, "Loaded");
  eq("a source reads through its context", blueprint.nodes["fromSource"]!.summary ?? "", "v1");
  eq("the source origin names its module and source", JSON.stringify(blueprint.nodes["fromSource"]!.origin), '{"file":"blueprints/sources/source.js","source":"demo-source"}');
  eq("the source context reads JSON and globs sorted paths", JSON.stringify([blueprint.nodes["meta"]!.summary, blueprint.nodes["meta"]!.source]), '["tmp-project",["src/a.md","src/n/b.md"]]');
  eq("a part origin is project-relative", JSON.stringify(blueprint.nodes["partOnly"]!.origin), '{"file":"blueprints/model/a.js"}');
  eq("a nested part is found by the glob", blueprint.nodes["nested"]!.origin.file, "blueprints/model/nested/b.js");
  eq("sources run before parts, so the source's duplicate wins", blueprint.nodes["dup"]!.name, "Source");
  const duplicate = loaded.findings.find((finding) => finding.rule === "duplicate-id");
  ok("a duplicate between a source and a part names both files", (duplicate?.message ?? "").includes("blueprints/sources/source.js") && (duplicate?.message ?? "").includes("blueprints/model/a.js"));
  eq("a notes file sets the node's trimmed notes", blueprint.nodes["fromSource"]!.notes ?? "", "Source notes.");
  eq("a clean part's node keeps its summary", blueprint.nodes["nested"]!.summary ?? "", "Nested");
} finally {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
}

{
  const root = project();
  write(root, "blueprints/blueprint.js", "export default {};\n");
  write(root, "blueprints/blueprint.ts", "export default {};\n");
  try {
    const loaded = await loadBlueprint(root);
    eq("both configs answer no blueprint", String(loaded.blueprint === undefined), "true");
    const finding = loaded.findings.find((item) => item.rule === "load");
    ok("both configs name both files", (finding?.message ?? "").includes("blueprints/blueprint.ts") && (finding?.message ?? "").includes("blueprints/blueprint.js"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

{
  const root = project();
  try {
    const loaded = await loadBlueprint(root);
    eq("a missing config answers no blueprint", String(loaded.blueprint === undefined), "true");
    eq("a missing config is a load error", loaded.findings[0]?.rule ?? "none", "load");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

{
  const root = project();
  write(root, "blueprints/blueprint.js", 'export default { title: "Throws" };\n');
  write(root, "blueprints/model/bad.js", 'throw new Error("boom");\n');
  write(root, "blueprints/model/good.js", 'export default { nodes: { good: { kind: "system", summary: "Good" } } };\n');
  try {
    const loaded = await loadBlueprint(root);
    ok("a throwing part still lets the other parts load", loaded.blueprint?.nodes["good"] !== undefined);
    const finding = loaded.findings.find((item) => item.rule === "load");
    ok("a throwing part is a load error with its message", (finding?.message ?? "").includes("boom"));
    eq("a throwing part's error names its file", finding?.at ?? "", "blueprints/model/bad.js");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

{
  const root = project();
  write(root, "blueprints/blueprint.js", 'export default { title: "Edit" };\n');
  write(root, "blueprints/model/a.js", 'export default { nodes: { a: { kind: "system", summary: "One" } } };\n');
  try {
    const first = await loadBlueprint(root);
    eq("the first load sees the original part", first.blueprint?.nodes["a"]?.summary ?? "", "One");
    write(root, "blueprints/model/a.js", 'export default { nodes: { a: { kind: "system", summary: "Two" } } };\n');
    const second = await loadBlueprint(root);
    eq("a re-import sees the edited part", second.blueprint?.nodes["a"]?.summary ?? "", "Two");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

{
  const root = project();
  write(root, "blueprints/blueprint.js", 'export default { title: "Built" };\n');
  write(root, "blueprints/model/a.js", 'export default { nodes: { a: { kind: "system", summary: "A" }, b: { kind: "component", parent: "a", summary: "B" } } };\n');
  write(root, "blueprints/site/svg/old.light.svg", "<svg/>\n");
  write(root, "blueprints/site/views/old.svg", "<svg/>\n");
  write(root, "blueprints/site/svg/keep.txt", "keep\n");
  try {
    const built = await buildBlueprint(root);
    eq("a clean build succeeds", String(built.ok), "true");
    eq(
      "a build writes blueprint.json, MODEL.md, each view's SVGs and the explorer",
      JSON.stringify(built.written),
      JSON.stringify([
        "blueprints/site/blueprint.json",
        "blueprints/MODEL.md",
        "blueprints/site/svg/map.light.svg",
        "blueprints/site/svg/map.dark.svg",
        "blueprints/site/views/map.svg",
        "blueprints/site/svg/map.a.light.svg",
        "blueprints/site/svg/map.a.dark.svg",
        "blueprints/site/views/map.a.svg",
        "blueprints/site/index.html",
        "blueprints/site/explorer.css",
        "blueprints/site/explorer.js",
        "blueprints/site/icons.json",
      ]),
    );
    eq(
      "a build counts every record type and the views",
      JSON.stringify(built.counts),
      '{"nodes":2,"links":0,"flows":0,"machines":0,"decisions":0,"milestones":0,"tours":0,"views":2}',
    );
    ok("blueprint.json holds the model", readFileSync(join(root, "blueprints/site/blueprint.json"), "utf8").includes('"title": "Built"'));
    const markdown = readFileSync(join(root, "blueprints/MODEL.md"), "utf8");
    ok("MODEL.md holds the tree and generated line", markdown.includes("`a`") && markdown.includes("light blueprint:build"));
    ok(
      "the build writes the light, dark and bare SVGs",
      existsSync(join(root, "blueprints/site/svg/map.light.svg")) &&
        existsSync(join(root, "blueprints/site/svg/map.dark.svg")) &&
        existsSync(join(root, "blueprints/site/views/map.svg")),
    );
    ok(
      "the build removes stale SVGs and keeps other files",
      !existsSync(join(root, "blueprints/site/svg/old.light.svg")) &&
        !existsSync(join(root, "blueprints/site/views/old.svg")) &&
        existsSync(join(root, "blueprints/site/svg/keep.txt")),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

{
  const root = project();
  write(root, "blueprints/blueprint.js", 'export default { title: "Broken" };\n');
  write(root, "blueprints/model/bad.js", 'throw new Error("broken");\n');
  try {
    const built = await buildBlueprint(root);
    eq("a build with an error fails", String(built.ok), "false");
    eq("a failed build writes nothing", JSON.stringify(built.written), "[]");
    ok("a failed build leaves no blueprint.json", !existsSync(join(root, "blueprints/site/blueprint.json")));
    ok("a failed build leaves no MODEL.md", !existsSync(join(root, "blueprints/MODEL.md")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

done();
