/**
 * @file Measure a tiny local page end to end: a static HTML string served by
 * node:http, one step that adds a thousand elements, and the counters, frames
 * and timing a measurement answers.
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import test from "node:test";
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

test("measure runs a step on a local page and compare lines it up with itself", { skip: available ? false : "chromium is not on PATH", timeout: 120000 }, async () => {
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
    assert.equal(result.url, url);
    assert.deepEqual(result.viewport, { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
    assert.equal(result.runs, 1);
    assert.ok(result.load.metrics.nodes > 0);
    assert.ok((result.load.timing.load ?? 0) > 0);
    assert.equal(result.steps.length, 1);
    assert.equal(result.steps[0].name, "add");
    assert.ok(result.steps[0].metrics.nodes >= 1000);
    assert.ok(result.steps[0].frames.frames > 0);
    assert.equal(result.raw.length, 1);
    const rows = compare(result, result);
    assert.ok(rows.length > 0);
    assert.ok(rows.every((row) => row.change === 0));
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});
