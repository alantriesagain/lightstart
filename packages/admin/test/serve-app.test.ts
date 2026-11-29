// node-only
/**
 * @file A real `light serve` over the fixture project: `/admin` and
 * `/admin/tool` answer the admin app's page with the merged importmap, `/`
 * answers the project's own page, and the guarded `/__admin/session` still
 * answers.
 */

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { rmSync } from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { done, eq, eqn, ok } from "@lightstart/test/assert.ts";
import { createAdminProject } from "./fixture.ts";

const cli = fileURLToPath(new URL("../../cli/bin/light.js", import.meta.url));

const freePort = (): Promise<number> =>
  new Promise((settle, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      probe.close(() => settle(port));
    });
  });

const sleep = (ms: number): Promise<void> => new Promise((settle) => setTimeout(settle, ms));

const fetchUntil = async (url: string): Promise<Response> => {
  let last: unknown = null;
  for (let i = 0; i < 100; i++) {
    try {
      return await fetch(url, { redirect: "manual" });
    } catch (error) {
      last = error;
      await sleep(100);
    }
  }
  throw last instanceof Error ? last : new Error("no response from " + url);
};

const main = async (): Promise<void> => {
  const project = createAdminProject();
  const port = await freePort();
  const env = { ...process.env, LIGHT_PROJECT_DIR: project, NO_COLOR: "1" };
  const child: ChildProcessWithoutNullStreams = spawn(process.execPath, ["--no-warnings", cli, "serve", "--port", String(port), "--ephemeral"], { cwd: project, env });
  let output = "";
  child.stdout.on("data", (chunk: Buffer) => {
    output += chunk.toString("utf8");
  });
  child.stderr.on("data", (chunk: Buffer) => {
    output += chunk.toString("utf8");
  });
  try {
    const origin = `http://127.0.0.1:${String(port)}`;
    const admin = await fetchUntil(`${origin}/admin`);
    eqn("GET /admin answers the admin app", admin.status, 200);
    const adminHtml = await admin.text();
    ok("the admin page carries the merged importmap", adminHtml.includes('type="importmap"'));
    ok("and maps a tool's own dependency", adminHtml.includes('"chart-fixture":"/node_modules/chart-fixture/index.js"'));
    ok("the admin page loads the generated admin entry", adminHtml.includes("/.light/admin/main.ts"));
    ok("the admin page mounts the admin root", adminHtml.includes("<app-root>"));

    const tool = await fetchUntil(`${origin}/admin/tool`);
    eqn("GET /admin/tool answers the admin app too", tool.status, 200);
    ok("the tool path gets the admin page", (await tool.text()).includes('type="importmap"'));

    const projectTool = await fetchUntil(`${origin}/admin/project`);
    eqn("GET /admin/project, a project tool's route, answers the admin app", projectTool.status, 200);
    ok("the project tool's path gets the admin page", (await projectTool.text()).includes('type="importmap"'));

    const styles = await fetchUntil(`${origin}/admin/assets/styles.css`);
    eqn("the admin stylesheet is served under /admin/assets", styles.status, 200);
    ok("it imports the generated components stylesheet", (await styles.text()).includes("/.light/admin/components.css"));

    const site = await fetchUntil(`${origin}/`);
    eqn("GET / answers the project's own page", site.status, 200);
    ok("with the project's own page", (await site.text()).includes("Fixture site"));

    const session = await fetchUntil(`${origin}/__admin/session`);
    eqn("the dev file API still answers its session", session.status, 200);
    const data = (await session.json()) as { title?: unknown; folders?: unknown; token?: unknown; serverTools?: unknown };
    eq("the session carries the project's admin title", String(data.title), "Fixture admin");
    eq("and its allowed folders", JSON.stringify(data.folders), JSON.stringify(["content"]));
    eq("and the tools with a server", JSON.stringify(data.serverTools), JSON.stringify(["project-tool", "tool"]));

    const toolHeaders = { origin, "x-light-admin-token": String(data.token) };
    const ping = await fetch(`${origin}/__admin/tools/tool/ping`, { headers: toolHeaders });
    eqn("a package tool's server route answers on the dev server", ping.status, 200);
    eq("with its app's reply", await ping.text(), "pong from tool");
    const hello = await fetch(`${origin}/__admin/tools/project-tool/hello`, { headers: toolHeaders });
    eq("a project tool's server route answers too", await hello.text(), "hello from project-tool");
  } finally {
    child.kill("SIGTERM");
    await new Promise<void>((settle) => {
      child.once("close", () => settle());
      setTimeout(settle, 3000);
    });
    if (output.includes("Error")) console.log(output);
    rmSync(project, { recursive: true, force: true });
  }
  done();
};

await main();
