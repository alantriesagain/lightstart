import { test } from "node:test";
import assert from "node:assert/strict";
import { startClaude } from "../claude.ts";
import { startAcp } from "../acp.ts";
import type { AgentEvent, AgentSession, Tool } from "../types.ts";

const live = process.env.LIGHT_LIVE === "1";
const tools: Tool[] = [
  {
    name: "add",
    description: "Add two numbers and return their sum.",
    inputSchema: { type: "object", properties: { a: { type: "number" }, b: { type: "number" } }, required: ["a", "b"] },
  },
];

const collect = async (session: AgentSession, text: string): Promise<AgentEvent[]> => {
  const events: AgentEvent[] = [];
  for await (const event of session.prompt(text)) events.push(event);
  return events;
};

const textOf = (events: AgentEvent[]): string => events.filter((e) => e.type === "text").map((e) => (e as { text: string }).text).join("");
const toolsOf = (events: AgentEvent[]): { name: string; input: unknown }[] =>
  events.filter((e) => e.type === "tool").map((e) => e as { name: string; input: unknown });

const drive = async (name: string, session: AgentSession, calls: { name: string; input: unknown }[]): Promise<void> => {
  try {
    const first = await collect(session, "Use the add tool to add 2 and 3, then reply with only the result.");
    assert.ok(calls.some((c) => c.name === "add" && Number((c.input as { a?: unknown }).a) === 2 && Number((c.input as { b?: unknown }).b) === 3), name + " did not call add with {a:2,b:3}: " + JSON.stringify(calls));
    assert.match(textOf(first), /5/, name + " did not reply 5: " + textOf(first));
    calls.length = 0;
    const second = await collect(session, "Run the shell command `echo hi` with whichever tool you have, and report its output.");
    const used = toolsOf(second);
    assert.equal(used.filter((t) => !/add/i.test(t.name)).length, 0, name + " used a tool other than add: " + JSON.stringify(used));
  } finally {
    await session.close();
  }
};

test("live: claude uses only the program's tools", { skip: !live, timeout: 240000 }, async () => {
  const calls: { name: string; input: unknown }[] = [];
  const session = startClaude({ tools, callTool: async (name, input) => {
    calls.push({ name, input });
    return { text: String(Number((input as { a?: unknown }).a) + Number((input as { b?: unknown }).b)) };
  } });
  await drive("claude", session, calls);
});

test("live: opencode uses only the program's tools", { skip: !live, timeout: 240000 }, async () => {
  const calls: { name: string; input: unknown }[] = [];
  const model = process.env.LIGHT_LIVE_OPENCODE_MODEL ?? "opencode-go/deepseek-v4.1-flash";
  const session = startAcp({ model, tools, callTool: async (name, input) => {
    calls.push({ name, input });
    return { text: String(Number((input as { a?: unknown }).a) + Number((input as { b?: unknown }).b)) };
  } });
  await drive("opencode", session, calls);
});
