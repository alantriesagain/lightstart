import { done, eq, ok } from "@lightstart/test/assert.ts";
import { chmodSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startClaude } from "../claude.ts";
import type { Tool } from "../types.ts";

const here = dirname(fileURLToPath(import.meta.url));
const fake = join(here, "fixtures", "fake-claude.mjs");

const tools: Tool[] = [{ name: "add", description: "Add two numbers.", inputSchema: { type: "object", properties: { a: { type: "number" }, b: { type: "number" } }, required: ["a", "b"] } }];

interface Started {
  argv: string[];
  claudecode: unknown;
  entrypoint: unknown;
}

chmodSync(fake, 0o755);
const dir = mkdtempSync(join(tmpdir(), "light-agents-test-"));
const log = join(dir, "argv.json");
process.env.FAKE_CLAUDE_LOG = log;
let called = false;
const session = startClaude({
  executable: fake,
  tools,
  callTool: async () => {
    called = true;
    return { text: "5" };
  },
  serverName: "program",
});
let text = "";
let stop = "";
const seen: string[] = [];
try {
  for await (const event of session.prompt("Add 2 and 3")) {
    if (event.type === "text") text += event.text;
    else if (event.type === "done") stop = event.stop;
    else if (event.type === "tool") seen.push(["tool", event.id, event.name, JSON.stringify(event.input)].join(" "));
    else if (event.type === "tool-result") seen.push(["result", event.id, event.text, String(event.isError)].join(" "));
  }
} finally {
  await session.close();
}

const started = JSON.parse(readFileSync(log, "utf8")) as Started;
const after = (flag: string): string => started.argv[started.argv.indexOf(flag) + 1] ?? "missing";
eq("claude starts with none of its own tools", after("--tools"), "");
ok("and only the MCP servers it is given", started.argv.includes("--strict-mcp-config"));
const config = JSON.parse(after("--mcp-config")) as { mcpServers: Record<string, { url: string }> };
ok("the program's server is on this machine", (config.mcpServers["program"]?.url ?? "").startsWith("http://127.0.0.1:"));
eq("the program's tools are allowed", after("--allowedTools"), "mcp__program");
ok("claude does not see that it runs inside claude", started.claudecode === null && started.entrypoint === null);
ok("the recorded stream called no tool here", !called);
eq("the text of the stream", text, "5");
eq("the tool call and its result", seen.join("; "), 'tool tool-1 mcp__program__add {"a":2,"b":3}; result tool-1 5 false');
eq("the turn's end", stop, "end_turn");
rmSync(dir, { recursive: true, force: true });

done();
