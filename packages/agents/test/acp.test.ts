import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { startAcp } from "../acp.ts";
import type { AgentEvent, Tool } from "../types.ts";

const folder = dirname(fileURLToPath(import.meta.url));
const fake = join(folder, "fixtures", "fake-acp.mjs");
const recording = join(folder, "fixtures", "acp-opencode.ndjson");

const tools: Tool[] = [{ name: "add", description: "Add two numbers.", inputSchema: { type: "object", properties: { a: { type: "number" }, b: { type: "number" } }, required: ["a", "b"] } }];

test("an ACP session replays opencode's recorded exchange", async () => {
  let called = false;
  const session = startAcp({
    command: [process.execPath, fake, "--replay", recording],
    tools,
    callTool: async () => {
      called = true;
      return { text: "5" };
    },
  });
  const events: AgentEvent[] = [];
  try {
    for await (const event of session.prompt("Reply with exactly the word PONG and not")) events.push(event);
  } finally {
    await session.close();
  }
  const text = events.filter((e) => e.type === "text").map((e) => (e as { text: string }).text).join("");
  assert.match(text, /PONG/);
  const done = events.find((e) => e.type === "done") as { stop: string } | undefined;
  assert.equal(done?.stop, "end_turn");
  assert.equal(called, false);
});
