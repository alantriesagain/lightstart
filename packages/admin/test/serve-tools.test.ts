// node-only
/**
 * @file A tool's own server routes: discovery of a package's `adminServer` and
 * a project tool's `<name>.server`, loading with its context, mounting behind
 * the file API's guards, a throwing module answering 500, `env` reading `.env`
 * after `process.env`, and `resolve` refusing `..`.
 */

import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { done, eq, eqn, ok } from "@lightstart/test/assert.ts";
import { toFetch } from "@lightstart/server/fetch";
import { createAdminApp } from "../node/serve.ts";
import { adminServerContext, discoverToolServers, loadToolServer, toolServerErrorApp } from "../node/tools.ts";
import type { LoadedToolServer } from "../node/tools.ts";
import { createAdminProject } from "./fixture.ts";

const main = async (): Promise<void> => {
  const project = createAdminProject();
  try {
    writeFileSync(join(project, "content", "note.txt"), "hi");

    const discovered = discoverToolServers(project);
    eq("both a package tool and a project tool name their server", discovered.map((entry) => entry.name).join(","), "project-tool,tool");
    ok("a package tool's server is its adminServer path", discovered.some((entry) => entry.name === "tool" && entry.path.endsWith("server.js")));
    ok("a project tool's server is its sibling .server file", discovered.some((entry) => entry.name === "project-tool" && entry.path.endsWith("project-tool.server.ts")));

    const token = "token-for-tool-routes-0123456789abcdef";
    const folders = ["content"];
    const loaded: LoadedToolServer[] = [];
    for (const entry of discovered) loaded.push({ name: entry.name, app: await loadToolServer({ projectDir: project, folders, name: entry.name, path: entry.path, config: { greeting: "hi" } }) });

    const handle = toFetch(createAdminApp({ projectDir: project, folders, title: "Tools", token, toolServers: loaded }));
    const send = (path: string, init: RequestInit = {}): Promise<Response> => handle(new Request(new URL(path, "http://localhost:4321"), init));
    const origin = "http://localhost:4321";
    const headers = { origin, "x-light-admin-token": token };

    const session = await send("/__admin/session", { headers: { origin } });
    const data = (await session.json()) as { serverTools?: unknown };
    eq("the session lists the tools with a server", JSON.stringify(data.serverTools), JSON.stringify(["project-tool", "tool"]));

    const ping = await send("/__admin/tools/tool/ping", { headers });
    eqn("a package tool's route answers through the guards", ping.status, 200);
    eq("and its app's reply is the answer", await ping.text(), "pong from tool");

    const hello = await send("/__admin/tools/project-tool/hello", { headers });
    eq("a project tool's route answers too", await hello.text(), "hello from project-tool");

    eqn("a tool route without the token is refused", (await send("/__admin/tools/tool/ping")).status, 403);
    eqn("a tool route with a foreign host is refused", (await send("http://evil.example/__admin/tools/tool/ping", { headers })).status, 403);
    eqn("a tool route with a cross-site fetch metadata is refused", (await send("/__admin/tools/tool/ping", { headers: { ...headers, "sec-fetch-site": "cross-site" } })).status, 403);
    eqn("a tool route with a cross-origin Origin is refused", (await send("/__admin/tools/tool/ping", { headers: { ...headers, origin: "http://evil.example" } })).status, 403);

    const file = await send("/__admin/files?path=content/note.txt", { headers });
    eqn("the file API keeps working beside tool routes", file.status, 200);
    eq("with the file's content", await file.text(), "hi");

    writeFileSync(join(project, "src", "admin", "bad.server.ts"), 'export default () => {\n  throw new Error("tool boom");\n};\n');
    const bad = discoverToolServers(project).find((entry) => entry.name === "bad");
    ok("a throwing tool's server is still discovered", bad !== undefined);
    let failed: unknown = null;
    try {
      if (bad !== undefined) await loadToolServer({ projectDir: project, folders, name: bad.name, path: bad.path, config: {} });
    } catch (error) {
      failed = error;
    }
    ok("loading it reports its message", failed instanceof Error && failed.message.includes("tool boom"));

    const badHandle = toFetch(createAdminApp({ projectDir: project, folders, title: "Tools", token, toolServers: [{ name: "bad", app: toolServerErrorApp(failed) }] }));
    const badSend = (path: string): Promise<Response> => badHandle(new Request(new URL(path, "http://localhost:4321"), { headers: { origin, "x-light-admin-token": token } }));
    const broken = await badSend("/__admin/tools/bad/anything");
    eqn("its routes answer 500", broken.status, 500);
    ok("with the message", (await broken.text()).includes("tool boom"));
    eqn("while the file API still works", (await badSend("/__admin/files?path=content/note.txt")).status, 200);

    writeFileSync(join(project, ".env"), "TOOL_ENV=from-file\nTOOL_BOTH=file\n");
    const previous = process.env.TOOL_BOTH;
    process.env.TOOL_BOTH = "process";
    try {
      const ctx = adminServerContext(project, folders, "tool", { greeting: "hi" });
      eq("env reads a value from .env", ctx.env("TOOL_ENV") ?? "", "from-file");
      eq("and process.env wins over the file", ctx.env("TOOL_BOTH") ?? "", "process");
      eq("and a missing key is undefined", String(ctx.env("TOOL_MISSING")), "undefined");
      eq("the context names the tool and its settings", `${ctx.name}:${String(ctx.config.greeting)}`, "tool:hi");
      eq("resolve answers an absolute path inside the folder", ctx.resolve("content/note.txt"), join(project, "content", "note.txt"));
      const escaped = (() => {
        try {
          ctx.resolve("../outside.txt");
          return "";
        } catch (error) {
          return error instanceof Error ? error.message : String(error);
        }
      })();
      ok("resolve refuses ..", escaped.includes("not allowed"));
    } finally {
      if (previous === undefined) delete process.env.TOOL_BOTH;
      else process.env.TOOL_BOTH = previous;
    }
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
  done();
};

await main();
