/**
 * @file Measure a tiny local page end to end: a static HTML string served by
 * node:http, one step that adds a thousand elements, and the counters, frames
 * and timing a measurement answers.
 */

import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { done, eq, eqn, ok } from "@lightstart/test/assert.ts";
import { compare } from "../compare.ts";
import { measure } from "../measure.ts";

const available = spawnSync("chromium", ["--version"], { stdio: "ignore" }).status === 0;

const HTML = `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><title>perf</title></head>
  <body><h1>perf</h1><div id="app"></div></body>
</html>`;

const STEP = `const host = document.getElementById("app");
for (let i = 0; i < 1000; i++) {
  const node = document.createElement("div");
  node.textContent = String(i);
  host.appendChild(node);
}`;

const check = async (): Promise<void> => {
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(HTML);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the test server has no port");
  const url = `http://127.0.0.1:${address.port}/`;
  try {
    const result = await measure({
      url,
      chromium: "chromium",
      runs: 1,
      settle: 100,
      timeout: 20000,
      viewport: { width: 360, height: 780, deviceScaleFactor: 2, mobile: true },
      steps: [{ name: "add", script: STEP, wait: 250 }],
    });
    ok("a measurement names its page", result.url === url);
    eq("and its viewport", JSON.stringify(result.viewport), '{"width":360,"height":780,"deviceScaleFactor":2,"mobile":true}');
    eqn("and its runs", result.runs, 1);
    ok("the load counts the page's nodes", result.load.metrics.nodes > 0);
    ok("the load is timed", (result.load.timing.load ?? 0) > 0);
    eq("each step is measured", result.steps.map((step) => step.name).join(","), "add");
    ok("a step counts the nodes it added", result.steps[0].metrics.nodes >= 1000);
    ok("a step counts its frames", result.steps[0].frames.frames > 0);
    eqn("the raw runs are kept", result.raw.length, 1);
    const rows = compare(result, result);
    ok("a measurement lines up with itself, unchanged", rows.length > 0 && rows.every((row) => row.change === 0));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
};

if (available) await check();
else console.log("skipped: chromium is not on PATH");
done();
