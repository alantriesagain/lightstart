// node-only
/**
 * @file The explorer's local server: static files with the reload script injected only when
 * served, JSON content type, traversal refusal and missing files, the event stream, and watching
 * that rebuilds on a part change but not on writes under `blueprints/site/`.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { serveBlueprint } from "../serve.ts";
import type { Finding } from "../types.ts";

const write = (root: string, rel: string, text: string): void => {
  const path = join(root, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

const roots: string[] = [];
try {
  const root = mkdtempSync(join(tmpdir(), "light-blueprint-serve-"));
  roots.push(root);
  write(root, "package.json", JSON.stringify({ name: "tmp-project", type: "module" }));
  const page = "<!doctype html><html><body></body></html>\n";
  write(root, "blueprints/site/index.html", page);
  write(root, "blueprints/site/blueprint.json", JSON.stringify({ v: 1, title: "T" }));

  const server = await serveBlueprint(root, { port: 0, watch: false });
  try {
    const base = server.url;

    const slash = await fetch(base);
    eq("/ answers 200", String(slash.status), "200");
    const html = await slash.text();
    ok("/ injects the reload script before </body>", html.includes('new EventSource("__reload")') && html.indexOf("EventSource") < html.indexOf("</body>"));
    eq("the file on disk keeps no reload script", readFileSync(join(root, "blueprints/site/index.html"), "utf8"), page);

    const json = await fetch(new URL("blueprint.json", base));
    eq("/blueprint.json answers 200", String(json.status), "200");
    ok("/blueprint.json has a JSON content type", (json.headers.get("content-type") ?? "").includes("application/json"));

    const packageText = readFileSync(join(root, "package.json"), "utf8");
    for (const path of ["/../package.json", "/%2e%2e/package.json"]) {
      const response = await fetch(`${base}${path.slice(1)}`);
      eq(`${path} is refused`, String([403, 404].includes(response.status)), "true");
      const body = await response.text();
      ok(`${path} never answers the file`, !body.includes(packageText.trim()));
    }

    const missing = await fetch(new URL("nope.txt", base));
    eq("a missing file answers 404", String(missing.status), "404");

    const controller = new AbortController();
    const stream = await fetch(new URL("__reload", base), { signal: controller.signal });
    ok("/__reload answers an event stream", (stream.headers.get("content-type") ?? "").startsWith("text/event-stream"));
    controller.abort();
    await stream.body?.cancel().catch(() => undefined);
  } finally {
    await server.close();
  }
} finally {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

try {
  const root = mkdtempSync(join(tmpdir(), "light-blueprint-serve-watch-"));
  roots.push(root);
  write(root, "package.json", JSON.stringify({ name: "tmp-project", type: "module" }));
  const partPath = "blueprints/model/a.js";
  write(root, "blueprints/blueprint.js", 'export default { title: "T" };\n');
  write(root, partPath, 'export default { nodes: { a: { kind: "system", summary: "A" } } };\n');

  const results: Array<{ ok: boolean; findings: Finding[] }> = [];
  let notify: (() => void) | null = null;
  const witness = new Promise<void>((resolve) => {
    notify = resolve;
  });
  const server = await serveBlueprint(root, {
    port: 0,
    watch: true,
    onBuild: (result) => {
      results.push(result);
      if (result.ok) notify?.();
    },
  });
  try {
    write(root, partPath, 'export default { nodes: { a: { kind: "system", summary: "B" } } };\n');
    const timeout = sleep(5000).then(() => "timeout");
    const outcome = await Promise.race([witness.then(() => "built"), timeout]);
    eq("a part change rebuilds", outcome, "built");
    ok("the rebuild reported ok with no errors", results.some((result) => result.ok && !result.findings.some((finding) => finding.severity === "error")));

    await sleep(300);
    const before = results.length;
    write(root, "blueprints/site/extra.txt", "not a source file\n");
    await sleep(600);
    eq("a write under blueprints/site/ triggers no build", String(results.length), String(before));
  } finally {
    await server.close();
  }
} finally {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
}

done();
