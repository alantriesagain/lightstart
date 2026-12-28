/**
 * @file A program's own tools, served to a coding agent over MCP (the Model Context Protocol,
 * streamable HTTP transport): JSON-RPC POSTed to 127.0.0.1 at a port the system picks, with a token
 * made for the server. It answers initialize, ping, tools/list and tools/call; a call is answered
 * when the program's `callTool` answers, as an event stream that carries a progress notification
 * every few seconds meanwhile, so the agent keeps waiting. A call cancelled with
 * `notifications/cancelled`, or whose agent goes away, aborts the signal it was given.
 *
 * The tools may change while the server runs: `updateTools` replaces them and announces the new
 * list on the server-to-client stream (`notifications/tools/list_changed`), a GET request that
 * stays open as an event stream beside the POSTs. No sessions, resources or prompts.
 */
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { isRecord, recordOf, str } from "@lightstart/lib/json.ts";
import type { CallTool, Tool } from "./types.ts";

/** The protocol versions it speaks: the client's when it is one of them, else the first. */
const VERSIONS = ["2025-06-18", "2025-11-25", "2025-03-26"];
const MAX_BODY = 1048576;

/** What `createMcpServer` answers: where to reach it, the header that proves the caller, and a close. */
export interface McpServer {
  /** The server's name: the config key an agent sees its tools under. */
  readonly name: string;
  /** The address it listens on (`http://127.0.0.1:<port>/mcp`). */
  readonly url: string;
  /** The request headers a client sends: `Authorization: Bearer <token>`. */
  readonly headers: Record<string, string>;
  /**
   * The `mcpServers` configuration an agent takes (the shape of Claude Code's `--mcp-config`), as
   * JSON text. `name` names the entry; the server's own name when omitted.
   */
  configFor(name?: string): string;
  /**
   * Replace the tools `tools/list` answers, and tell the connected client the list changed with
   * `notifications/tools/list_changed`. A tool that is gone answers a tool error when called.
   */
  updateTools(tools: Tool[]): void;
  /** Stop listening, end the server-to-client streams, and abort the calls still waiting. */
  close(): void;
}

/** One open server-to-client stream. */
interface Stream {
  res: ServerResponse;
}

/** One call waiting on the program: its JSON-RPC id, its response stream, and its abort signal. */
interface Call {
  rpcId: string;
  res: ServerResponse;
  controller: AbortController;
  progressToken: string;
  progress: number;
  done: boolean;
}

const event = (data: string): string => "event: message\ndata: " + data + "\n\n";
const failure = (id: string, code: number, message: string): string =>
  '{"jsonrpc":"2.0","id":' + id + ',"error":{"code":' + String(code) + ',"message":' + JSON.stringify(message) + "}}";

/** Start a server on a random 127.0.0.1 port, with a random token. */
export const createMcpServer = async (options: {
  name: string;
  tools: Tool[];
  callTool: CallTool;
  /** Told how many open server-to-client streams a `notifications/tools/list_changed` reached. */
  onListChanged?: (delivered: number) => void;
}): Promise<McpServer> => {
  const { name, callTool, onListChanged } = options;
  let listed = options.tools.slice();
  const token = randomBytes(24).toString("hex");
  const calls: Call[] = [];
  let streams: Stream[] = [];
  const server: Server = createServer((req, res) => request(req, res));

  const url = await new Promise<string>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = address !== null && typeof address === "object" ? address.port : 0;
      resolve(port > 0 ? "http://127.0.0.1:" + String(port) + "/mcp" : "");
    });
  });
  server.unref();

  const stopCall = (call: Call): void => {
    if (call.done) return;
    call.done = true;
    call.controller.abort();
    const at = calls.indexOf(call);
    if (at >= 0) calls.splice(at, 1);
  };

  const keepAlive = (call: Call): void => {
    const timer = setTimeout(() => {
      if (call.done) return;
      call.progress++;
      call.res.write(
        event(
          '{"jsonrpc":"2.0","method":"notifications/progress","params":{"progressToken":' + call.progressToken + ',"progress":' + String(call.progress) + "}}",
        ),
      );
      keepAlive(call);
    }, 10000);
    timer.unref();
  };

  const answerCall = (call: Call, result: { text: string; isError?: boolean }): void => {
    if (call.done) return;
    call.done = true;
    const at = calls.indexOf(call);
    if (at >= 0) calls.splice(at, 1);
    const body = '{"content":[{"type":"text","text":' + JSON.stringify(result.text) + '}],"isError":' + String(result.isError === true) + "}";
    call.res.write(event('{"jsonrpc":"2.0","id":' + call.rpcId + ',"result":' + body + "}"));
    call.res.end();
  };

  const cancelled = (requestId: string): void => {
    for (const call of calls.slice()) if (call.rpcId === requestId) {
      stopCall(call);
      call.res.end();
    }
  };

  const call = (rpcId: string, params: Record<string, unknown>, res: ServerResponse): void => {
    const requested = str(params["name"]);
    const tool = listed.find((t) => t.name === requested);
    if (tool === undefined) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(failure(rpcId, -32602, name + " has no tool " + requested));
      return;
    }
    const meta = recordOf(params["_meta"]);
    const rawToken = meta !== null ? meta["progressToken"] : undefined;
    const progressToken = typeof rawToken === "string" || typeof rawToken === "number" ? JSON.stringify(rawToken) : "";
    const input = params["arguments"] === undefined ? {} : params["arguments"];
    const controller = new AbortController();
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    const c: Call = { rpcId, res, controller, progressToken, progress: 0, done: false };
    calls.push(c);
    res.on("close", () => {
      if (!c.done) stopCall(c);
    });
    if (progressToken.length > 0) keepAlive(c);
    void callTool(requested, input, controller.signal).then(
      (result) => answerCall(c, result),
      (error: unknown) => answerCall(c, { text: error instanceof Error ? error.message : String(error), isError: true }),
    );
  };

  const message = (text: string, res: ServerResponse): void => {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    const m = recordOf(parsed);
    if (m === null) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(failure("null", -32700, "one JSON-RPC message, not a batch"));
      return;
    }
    const method = str(m["method"]);
    const params = recordOf(m["params"]) ?? {};
    if (m["id"] === undefined || m["id"] === null) {
      if (method === "notifications/cancelled") cancelled(JSON.stringify(params["requestId"]));
      res.writeHead(202);
      res.end();
      return;
    }
    const id = JSON.stringify(m["id"]);
    if (method === "initialize") {
      const asked = str(params["protocolVersion"]);
      const version = VERSIONS.includes(asked) ? asked : VERSIONS[0];
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        '{"jsonrpc":"2.0","id":' + id + ',"result":{"protocolVersion":' + JSON.stringify(version) + ',"capabilities":{"tools":{"listChanged":true}},"serverInfo":{"name":' + JSON.stringify(name) + ',"version":"1"}}}',
      );
      return;
    }
    if (method === "ping") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"jsonrpc":"2.0","id":' + id + ',"result":{}}');
      return;
    }
    if (method === "tools/list") {
      const described = listed.map(
        (t) => '{"name":' + JSON.stringify(t.name) + ',"description":' + JSON.stringify(t.description) + ',"inputSchema":' + JSON.stringify(t.inputSchema) + "}",
      );
      res.writeHead(200, { "content-type": "application/json" });
      res.end('{"jsonrpc":"2.0","id":' + id + ',"result":{"tools":[' + described.join(",") + "]}}");
      return;
    }
    if (method === "tools/call") {
      call(id, params, res);
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(failure(id, -32601, name + " offers no " + method));
  };

  /** Tell every open server-to-client stream that the tool list changed. */
  const listChanged = (): void => {
    const message = event('{"jsonrpc":"2.0","method":"notifications/tools/list_changed"}');
    let delivered = 0;
    for (const stream of streams) {
      if (stream.res.writableEnded || stream.res.destroyed) continue;
      stream.res.write(message);
      delivered++;
    }
    if (onListChanged !== undefined) onListChanged(delivered);
  };

  const request = (req: IncomingMessage, res: ServerResponse): void => {
    if (req.url !== "/mcp") {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
      return;
    }
    if (req.headers["authorization"] !== "Bearer " + token) {
      res.writeHead(401, { "content-type": "text/plain" });
      res.end("unauthorized");
      return;
    }
    if (req.method === "GET") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
      res.write(": connected\n\n");
      const stream: Stream = { res };
      streams.push(stream);
      const drop = (): void => {
        streams = streams.filter((open) => open !== stream);
      };
      res.on("close", drop);
      req.on("close", drop);
      return;
    }
    if (req.method !== "POST") {
      res.writeHead(405, { "content-type": "text/plain" });
      res.end("only GET and POST");
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size <= MAX_BODY) chunks.push(chunk);
    });
    req.on("end", () => {
      if (size > MAX_BODY) {
        res.writeHead(413, { "content-type": "text/plain" });
        res.end("too large");
        return;
      }
      message(Buffer.concat(chunks).toString("utf8"), res);
    });
  };

  return {
    name,
    url,
    headers: { Authorization: "Bearer " + token },
    configFor(entryName?: string): string {
      const key = entryName !== undefined && entryName.length > 0 ? entryName : name;
      return JSON.stringify({
        mcpServers: {
          [key]: { type: "http", url, headers: { Authorization: "Bearer " + token } },
        },
      });
    },
    updateTools(next: Tool[]): void {
      listed = next.slice();
      listChanged();
    },
    close(): void {
      for (const c of calls.slice()) stopCall(c);
      calls.length = 0;
      for (const stream of streams) {
        if (!stream.res.writableEnded) stream.res.end();
      }
      streams = [];
      server.close();
    },
  };
};

/** Whether a value is a plain record (re-exported so callers need not import lib's helper). */
export const asRecord = (value: unknown): Record<string, unknown> | null => (isRecord(value) ? (value as Record<string, unknown>) : null);
