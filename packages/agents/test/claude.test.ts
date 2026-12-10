import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startClaude } from "../claude.ts";
import type { AgentEvent, Tool } from "../types.ts";

const here = dirname(fileURLToPath(import.meta.url));
const fake = join(here, "fixtures", "fake-claude.mjs");

const tools: Tool[] = [{ name: "add", description: "Add two numbers.", inputSchema: { type: "object", properties: { a: { type: "number" }, b: { type: "number" } }, required: ["a", "b"] } }];

test("a claude session starts with only the MCP tools and reads its stream", async () => {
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
  const events: AgentEvent[] = [];
  try {
    for await (const event of session.prompt("Add 2 and 3")) events.push(event);
  } finally {
    await session.close();
  }
  const started = JSON.parse(readFileSync(log, "utf8")) as { argv: string[]; claudecode: unknown; entrypoint: unknown };
  const at = started.argv.indexOf("--tools");
  assert.equal(started.argv[at + 1], "");
  assert.ok(started.argv.includes("--strict-mcp-config"));
  const configAt = started.argv.indexOf("--mcp-config");
  const config = JSON.parse(started.argv[configAt + 1]!) as { mcpServers: Record<string, { url: string }> };
  assert.ok(config.mcpServers["program"]!.url.startsWith("http://127.0.0.1:"));
  const allowedAt = started.argv.indexOf("--allowedTools");
  assert.equal(started.argv[allowedAt + 1], "mcp__program");
  assert.equal(started.claudecode, null);
  assert.equal(started.entrypoint, null);
  assert.equal(called, false);

  const text = events.filter((e) => e.type === "text").map((e) => (e as { text: string }).text).join("");
  assert.equal(text, "5");
  const tool = events.find((e) => e.type === "tool") as { id: string; name: string; input: unknown } | undefined;
  assert.deepEqual(tool, { type: "tool", id: "tool-1", name: "mcp__program__add", input: { a: 2, b: 3 } });
  const result = events.find((e) => e.type === "tool-result") as { id: string; text: string; isError: boolean } | undefined;
  assert.deepEqual(result, { type: "tool-result", id: "tool-1", text: "5", isError: false });
  const done = events.find((e) => e.type === "done") as { stop: string } | undefined;
  assert.equal(done?.stop, "end_turn");
  rmSync(dir, { recursive: true, force: true });
});
