// node-only
/**
 * @file A package installed while `light serve --watch` runs: the next page has it in its
 * importmap, a module's import of it is rewritten, the reload clients hear of the install, and
 * what an extension put in the map stays.
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { done, eq, ok } from "@lightstart/test/assert.ts";
import { importmapFromHtml } from "../importmap.ts";
import { updateImportMap } from "../node/live-importmap.ts";

const repoRoot = resolve(join(process.cwd(), "..", ".."));
const cliPath = join(repoRoot, "packages", "cli", "bin", "light.js");
const sleep = (ms: number): Promise<void> => new Promise((settle) => setTimeout(settle, ms));
const until = async (check: () => boolean, ms = 10000): Promise<boolean> => {
  const start = Date.now();
  while (!check() && Date.now() - start < ms) await sleep(25);
  return check();
};
const freePort = (): Promise<number> =>
  new Promise((settle: (port: number) => void, reject: (error: Error) => void) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      probe.close(() => settle(port));
    });
  });

const map: Record<string, string> = { a: "/a.js", b: "/extension-b.js", gone: "/gone.js", mine: "/mine.js" };
ok("a changed map says so", updateImportMap(map, { a: "/a.js", b: "/b.js", gone: "/gone.js" }, { a: "/a2.js", b: "/b2.js", added: "/added.js" }));
eq("new and moved entries are taken, removed ones dropped, an extension's kept", JSON.stringify(map), JSON.stringify({ a: "/a2.js", b: "/extension-b.js", mine: "/mine.js", added: "/added.js" }));
ok("the same map is no change", !updateImportMap(map, { a: "/a2.js" }, { a: "/a2.js" }));

const manifest = (dependencies: Record<string, string>): string => JSON.stringify({ name: "live-map", type: "module", dependencies });
const install = (project: string, name: string): void => {
  const dir = join(project, "node_modules", name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name, exports: { ".": { import: "./main.js" }, "./addons/*": "./jsm/*" } }));
};

const main = async (): Promise<void> => {
  const project = mkdtempSync(join(tmpdir(), "dev-live-map-"));
  writeFileSync(join(project, "index.html"), "<!doctype html><html><head></head><body></body></html>");
  writeFileSync(join(project, "app.ts"), 'import "late";\nimport "late/addons/x.js";\n');
  writeFileSync(join(project, "package.json"), manifest({ early: "1.0.0" }));
  install(project, "early");
  const port = await freePort();
  const child = spawn(process.execPath, ["--no-warnings", cliPath, "serve", project, "--ephemeral", "--watch", "--no-check", "--port", String(port)], {
    cwd: repoRoot,
    env: { ...process.env, NO_COLOR: "1" },
  });
  let output = "";
  child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString("utf8")));
  child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString("utf8")));
  const origin = `http://127.0.0.1:${port}`;
  const pageMap = async (): Promise<Record<string, string>> => importmapFromHtml(await (await fetch(`${origin}/`)).text());
  let socket: WebSocket | null = null;
  try {
    ok("the server listens", await until(() => output.includes("Watching"), 20000));
    const before = await pageMap();
    eq("the page starts with what is installed", `${before["early"] ?? ""} ${before["late"] ?? "none"}`, "/node_modules/early/main.js none");

    const heard: string[] = [];
    socket = new WebSocket(`ws://127.0.0.1:${port}`);
    socket.addEventListener("message", (event) => heard.push(String(event.data)));
    await new Promise<void>((settle, reject) => {
      socket?.addEventListener("open", () => settle());
      socket?.addEventListener("error", () => reject(new Error("no websocket")));
    });

    writeFileSync(join(project, "package.json"), manifest({ early: "1.0.0", late: "1.0.0" }));
    ok("a change to package.json reloads", await until(() => heard.length > 0));
    const between = await pageMap();
    ok("a package declared and not installed yet is not mapped", between["late"] === undefined);
    await sleep(300);
    heard.length = 0;
    install(project, "late");
    writeFileSync(join(project, "node_modules", ".modules.yaml"), "installed: true\n");
    ok("the install itself reloads", await until(() => heard.some((message) => message.includes("package.json"))));
    const after = await pageMap();
    eq("the new package is in the page's map", after["late"] ?? "", "/node_modules/late/main.js");
    eq("and its pattern", after["late/addons/"] ?? "", "/node_modules/late/jsm/");
    const module = await (await fetch(`${origin}/app.ts`)).text();
    eq("a module's imports of it are rewritten", module.trim(), 'import "/node_modules/late/main.js";\nimport "/node_modules/late/jsm/x.js";');

    writeFileSync(join(project, "package.json"), manifest({ late: "1.0.0" }));
    ok("a removed dependency leaves the map", (await pageMap())["early"] === undefined);
  } finally {
    socket?.close();
    child.kill("SIGKILL");
    rmSync(project, { recursive: true, force: true });
  }
  done();
};

await main();
