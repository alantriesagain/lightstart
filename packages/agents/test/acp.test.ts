import { done, eq, ok } from "@lightstart/test/assert.ts";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { startAcp } from "../acp.ts";
import type { Tool } from "../types.ts";

const folder = dirname(fileURLToPath(import.meta.url));
const fake = join(folder, "fixtures", "fake-acp.mjs");
const recording = join(folder, "fixtures", "acp-opencode.ndjson");

const tools: Tool[] = [{ name: "add", description: "Add two numbers.", inputSchema: { type: "object", properties: { a: { type: "number" }, b: { type: "number" } }, required: ["a", "b"] } }];

let called = false;
const session = startAcp({
  command: ["node", fake, "--replay", recording],
  tools,
  callTool: async () => {
    called = true;
    return { text: "5" };
  },
});
let text = "";
let stop = "";
try {
  for await (const event of session.prompt("Reply with exactly the word PONG and not")) {
    if (event.type === "text") text += event.text;
    else if (event.type === "done") stop = event.stop;
  }
} finally {
  await session.close();
}
ok("an ACP session replays opencode's recorded exchange", text.includes("PONG"));
eq("the turn ends as the recording did", stop, "end_turn");
ok("no tool was called", !called);

done();
