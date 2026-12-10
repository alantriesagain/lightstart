import { test } from "node:test";
import assert from "node:assert/strict";
import { createMcpServer } from "../mcp.ts";
import type { Tool } from "../types.ts";

const tools: Tool[] = [
  { name: "echo", description: "Say it back.", inputSchema: { type: "object", properties: { text: { type: "string" } } } },
  { name: "slow", description: "Wait until cancelled.", inputSchema: { type: "object", properties: {} } },
];

let aborted = false;

const server = await createMcpServer({
  name: "test",
  tools,
  callTool: async (name, input, signal) => {
    if (name === "echo") return { text: "echo:" + String((input as { text?: unknown }).text ?? "") };
    if (name === "slow") {
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
      aborted = signal.aborted;
      return { text: "stopped" };
    }
    throw new Error("no such tool");
  },
});

const auth = server.headers;

const post = async (body: unknown, headers: Record<string, string> = auth): Promise<Response> =>
  await fetch(server.url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

/** The messages of an SSE answer (one per `data:` line). */
const messagesOf = (text: string): Record<string, unknown>[] => {
  const out: Record<string, unknown>[] = [];
  for (const block of text.split("\n\n")) {
    for (const line of block.split("\n")) {
      if (!line.startsWith("data: ")) continue;
      out.push(JSON.parse(line.slice(6)) as Record<string, unknown>);
    }
  }
  return out;
};

test("the server rejects a request without its token", async () => {
  const res = await post({ jsonrpc: "2.0", id: 1, method: "initialize" }, {});
  assert.equal(res.status, 401);
});

test("initialize names the server and the protocol", async () => {
  const res = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
  const body = (await res.json()) as { result: { serverInfo: { name: string }; protocolVersion: string } };
  assert.equal(body.result.serverInfo.name, "test");
  assert.equal(body.result.protocolVersion, "2025-06-18");
});

test("tools/list lists the program's tools", async () => {
  const res = await post({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  const body = (await res.json()) as { result: { tools: { name: string }[] } };
  assert.deepEqual(
    body.result.tools.map((t) => t.name),
    ["echo", "slow"],
  );
});

test("a tool call answers its text", async () => {
  const res = await post({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "echo", arguments: { text: "hi" } } });
  const [message] = messagesOf(await res.text());
  const result = message!.result as { content: { text: string }[]; isError: boolean };
  assert.equal(result.content[0]!.text, "echo:hi");
  assert.equal(result.isError, false);
});

test("a tool that throws is an error result", async () => {
  const res = await post({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "nope", arguments: {} } });
  const body = (await res.json()) as { error: { message: string } };
  assert.match(body.error.message, /has no tool nope/);
});

test("a cancelled call aborts its signal", async () => {
  const pending = post({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "slow", arguments: {} } });
  await new Promise((resolve) => setTimeout(resolve, 100));
  await post({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 5 } });
  const res = await pending;
  await res.text();
  assert.equal(aborted, true);
});

test("configFor names the server and carries the token", () => {
  const config = JSON.parse(server.configFor("mine")) as { mcpServers: Record<string, { url: string; headers: Record<string, string> }> };
  const entry = config.mcpServers["mine"];
  assert.equal(entry!.url, server.url);
  assert.equal(entry!.headers["Authorization"], server.headers["Authorization"]);
});

test.after(() => server.close());
