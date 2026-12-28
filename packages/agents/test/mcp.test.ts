import { done, eq, eqn, ok } from "@lightstart/test/assert.ts";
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

const check1 = async (): Promise<void> => {
  const res = await post({ jsonrpc: "2.0", id: 1, method: "initialize" }, {});
  eqn("the server rejects a request without its token", res.status, 401);
};

const check2 = async (): Promise<void> => {
  const res = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
  const body = (await res.json()) as { result: { serverInfo: { name: string }; protocolVersion: string } };
  eq("initialize names the server", body.result.serverInfo.name, "test");
  eq("and the protocol the client speaks", body.result.protocolVersion, "2025-06-18");
};

const check3 = async (): Promise<void> => {
  const res = await post({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  const body = (await res.json()) as { result: { tools: { name: string }[] } };
  eq("tools/list lists the program's tools", body.result.tools.map((t) => t.name).join(","), "echo,slow");
};

const check4 = async (): Promise<void> => {
  const res = await post({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "echo", arguments: { text: "hi" } } });
  const [message] = messagesOf(await res.text());
  const result = message!.result as { content: { text: string }[]; isError: boolean };
  eq("a tool call answers its text", result.content[0]!.text, "echo:hi");
  ok("and no error", !result.isError);
};

const check5 = async (): Promise<void> => {
  const res = await post({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "nope", arguments: {} } });
  const body = (await res.json()) as { error: { message: string } };
  ok("a tool that is not there is an error", body.error.message.includes("has no tool nope"));
};

const check6 = async (): Promise<void> => {
  const pending = post({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "slow", arguments: {} } });
  await new Promise((resolve) => setTimeout(resolve, 100));
  await post({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 5 } });
  const res = await pending;
  await res.text();
  ok("a cancelled call aborts its signal", aborted);
};

const check7 = async (): Promise<void> => {
  const config = JSON.parse(server.configFor("mine")) as { mcpServers: Record<string, { url: string; headers: Record<string, string> }> };
  const entry = config.mcpServers["mine"];
  ok("configFor names the server", entry!.url === server.url);
  ok("and carries the token", entry!.headers["Authorization"] === server.headers["Authorization"]);
};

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

const check8 = async (): Promise<void> => {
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
    ok("the server says its tools may change", initialized.result.capabilities.tools.listChanged);

    const unauthorized = await fetch(dynamic.url, { method: "GET" });
    eqn("a stream needs the token too", unauthorized.status, 401);
    await unauthorized.text();

    const stream = await fetch(dynamic.url, { headers: { accept: "text/event-stream", ...dynamic.headers }, signal: controller.signal });
    eq("a stream of events opens", stream.headers.get("content-type") ?? "", "text/event-stream");
    eq("the first tools are listed", (await names()).join(","), "open_cart");

    dynamic.updateTools([cart, checkout]);
    ok("updateTools announces the new list", await readUntil(stream, (m) => m["method"] === "notifications/tools/list_changed"));
    eq("and answers it", (await names()).join(","), "open_cart,checkout");

    const kept = (await (await send({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "checkout", arguments: {} } })).text()).trim();
    ok("an added tool runs", kept.includes('"text":"ran checkout"'));

    dynamic.updateTools([checkout]);
    const still = (await (await send({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "checkout", arguments: {} } })).text()).trim();
    ok("a tool kept by the next update still runs", still.includes('"text":"ran checkout"'));
    const gone = (await (await send({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "open_cart", arguments: {} } })).json()) as { error: { message: string } };
    ok("a removed tool is gone", gone.error.message.includes("has no tool open_cart"));
  } finally {
    controller.abort();
    dynamic.close();
  }
};

await check1();
await check2();
await check3();
await check4();
await check5();
await check6();
await check7();
await check8();
server.close();
done();
