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

type Message = Record<string, unknown>;

/** Read the messages of an SSE response until `until` matches one, or the timeout passes. */
const readUntil = async (res: Response, until: (message: Message) => boolean, timeoutMs = 3000): Promise<boolean> => {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timedOut = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  const read = (async (): Promise<boolean> => {
    while (true) {
      const next = await reader.read();
      if (next.done) return false;
      buffer += decoder.decode(next.value, { stream: true });
      let at = buffer.indexOf("\n\n");
      while (at >= 0) {
        const block = buffer.slice(0, at);
        buffer = buffer.slice(at + 2);
        for (const line of block.split("\n")) {
          if (!line.startsWith("data: ")) continue;
          if (until(JSON.parse(line.slice(6)) as Message)) return true;
        }
        at = buffer.indexOf("\n\n");
      }
    }
  })().catch(() => false);
  const matched = await Promise.race([read, timedOut]);
  if (timer !== null) clearTimeout(timer);
  await reader.cancel().catch(() => {});
  return matched;
};

test("updateTools answers the new list and announces it", async () => {
  const cart: Tool = { name: "open_cart", description: "Open the cart.", inputSchema: { type: "object", properties: {} } };
  const checkout: Tool = { name: "checkout", description: "Check out.", inputSchema: { type: "object", properties: {} } };
  const dynamic = await createMcpServer({
    name: "dynamic",
    tools: [cart],
    callTool: async (name) => ({ text: "ran " + name }),
  });
  const send = async (body: unknown): Promise<Response> =>
    await fetch(dynamic.url, { method: "POST", headers: { "content-type": "application/json", ...dynamic.headers }, body: JSON.stringify(body) });
  const names = async (): Promise<string[]> => {
    const body = (await (await send({ jsonrpc: "2.0", id: 2, method: "tools/list" })).json()) as { result: { tools: { name: string }[] } };
    return body.result.tools.map((t) => t.name);
  };
  const controller = new AbortController();
  try {
    const initialized = (await (await send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } })).json()) as {
      result: { capabilities: { tools: { listChanged: boolean } } };
    };
    assert.equal(initialized.result.capabilities.tools.listChanged, true);

    const unauthorized = await fetch(dynamic.url, { method: "GET" });
    assert.equal(unauthorized.status, 401);
    await unauthorized.text();

    const stream = await fetch(dynamic.url, { headers: { accept: "text/event-stream", ...dynamic.headers }, signal: controller.signal });
    assert.equal(stream.headers.get("content-type"), "text/event-stream");
    assert.deepEqual(await names(), ["open_cart"]);

    dynamic.updateTools([cart, checkout]);
    assert.equal(await readUntil(stream, (m) => m["method"] === "notifications/tools/list_changed"), true);
    assert.deepEqual(await names(), ["open_cart", "checkout"]);

    const kept = (await (await send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "checkout", arguments: {} } })).text()).trim();
    assert.match(kept, /"text":"ran checkout"/);

    dynamic.updateTools([checkout]);
    const still = (await (await send({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "checkout", arguments: {} } })).text()).trim();
    assert.match(still, /"text":"ran checkout"/);
    const gone = (await (await send({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "open_cart", arguments: {} } })).json()) as { error: { message: string } };
    assert.match(gone.error.message, /has no tool open_cart/);
  } finally {
    controller.abort();
    dynamic.close();
  }
});

test.after(() => server.close());
