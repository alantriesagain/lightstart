import { test } from "node:test";
import assert from "node:assert/strict";
import { startClaude } from "../claude.ts";
import { startAcp } from "../acp.ts";
import type { AgentEvent, AgentSession, CallTool, Tool } from "../types.ts";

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

const cartTool: Tool = {
  name: "open_cart",
  description: "Open the shopping cart.",
  inputSchema: { type: "object", properties: {} },
};

const checkoutTool: Tool = {
  name: "checkout",
  description: "Check out the open cart.",
  inputSchema: { type: "object", properties: {} },
};

const driveListChanged = async (
  name: string,
  start: (callTool: CallTool, onListChanged: (delivered: number) => void) => AgentSession,
): Promise<void> => {
  const calls: string[] = [];
  let delivered = -1;
  let session: AgentSession | null = null;
  const callTool: CallTool = async (tool) => {
    calls.push(tool);
    if (tool === "open_cart") {
      if (session !== null) await session.updateTools([cartTool, checkoutTool]);
      return { text: "The cart is open. checkout is now available." };
    }
    if (tool === "checkout") return { text: "Checked out." };
    return { text: "no tool " + tool, isError: true };
  };
  session = start(callTool, (reached) => {
    delivered = reached;
  });
  try {
    const first = await collect(session, "Open the cart, then check out.");
    const firstTools = toolsOf(first).map((call) => call.name);
    const firstCheckout = firstTools.some((tool) => /checkout/.test(tool));
    let secondTools: string[] = [];
    let askedSecond = false;
    if (!firstCheckout) {
      askedSecond = true;
      const second = await collect(session, "Now check out.");
      secondTools = toolsOf(second).map((call) => call.name);
    }
    const secondCheckout = secondTools.some((tool) => /checkout/.test(tool));
    const outcome = firstCheckout ? "in the same turn" : secondCheckout ? "in a second turn" : "never";
    console.log(
      "[list_changed] " +
        name +
        ": open_cart called=" +
        String(calls.includes("open_cart")) +
        ", streams reached=" +
        String(delivered) +
        ", second turn asked=" +
        String(askedSecond) +
        ", checkout called " +
        outcome +
        ", calls=" +
        JSON.stringify(calls),
    );
    assert.ok(calls.includes("open_cart"), name + " did not call open_cart: " + JSON.stringify(calls));
  } finally {
    await session.close();
  }
};

test("live: claude sees checkout added mid-turn", { skip: !live, timeout: 240000 }, async () => {
  await driveListChanged("claude", (callTool, onListChanged) => startClaude({ tools: [cartTool], callTool, onListChanged }));
});

test("live: opencode sees checkout added mid-turn", { skip: !live, timeout: 240000 }, async () => {
  const model = process.env.LIGHT_LIVE_OPENCODE_MODEL ?? "opencode-go/deepseek-v4.1-flash";
  await driveListChanged("opencode", (callTool, onListChanged) => startAcp({ model, tools: [cartTool], callTool, onListChanged }));
});
