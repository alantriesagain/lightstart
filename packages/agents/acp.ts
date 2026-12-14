/**
 * @file opencode over ACP (the Agent Client Protocol) as an agent session: one `opencode acp`
 * process, one session on it, kept alive across turns. The program's tools are the session's only
 * MCP server; opencode's built-in tools are turned off in the configuration the process starts with
 * (`OPENCODE_CONFIG_CONTENT`), and every `session/request_permission` is answered by this file: an
 * allow option for the program's tools, a reject option for anything else. CLAUDECODE and
 * CLAUDE_CODE_ENTRYPOINT are removed from the child's environment.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listOf, recordOf, str } from "@lightstart/lib/json.ts";
import { LineSplitter } from "@lightstart/lib/ndjson.ts";
import { createMcpServer, type McpServer } from "./mcp.ts";
import { EventChannel } from "./events.ts";
import type { AgentEvent, AgentSession, CallTool, Tool } from "./types.ts";

/** What `startAcp` takes. */
export interface AcpOptions {
  /** The agent command (default `["opencode", "acp"]`). */
  command?: string[];
  /** Accepted for the caller's own bookkeeping; the process runs in an empty temporary folder. */
  cwd?: string;
  model?: string;
  tools: Tool[];
  callTool: CallTool;
  systemPrompt?: string;
  /** The MCP server's name (default `program`). */
  serverName?: string;
  /** Told how many open server-to-client streams a tools-list change reached (the tests use it). */
  onListChanged?: (delivered: number) => void;
}

/** The built-in tools opencode has, turned off for a session that may use the program's alone. */
const BUILTIN_TOOLS = [
  "bash",
  "read",
  "edit",
  "write",
  "glob",
  "grep",
  "list",
  "webfetch",
  "websearch",
  "task",
  "todowrite",
  "todoread",
  "patch",
  "skill",
  "invalid",
];

const configContent = (): string => {
  const tools: Record<string, boolean> = {};
  const permission: Record<string, string> = {};
  for (const name of BUILTIN_TOOLS) {
    tools[name] = false;
    permission[name] = "deny";
  }
  return JSON.stringify({ $schema: "https://opencode.ai/config.json", tools, permission });
};

const childEnv = (): Record<string, string> => {
  const env: Record<string, string> = {};
  for (const key of Object.keys(process.env)) {
    const value = process.env[key];
    if (typeof value !== "string") continue;
    if (key === "CLAUDECODE" || key === "CLAUDE_CODE_ENTRYPOINT") continue;
    env[key] = value;
  }
  env["OPENCODE_CONFIG_CONTENT"] = configContent();
  return env;
};

interface Waiting {
  resolve(value: unknown): void;
  reject(error: Error): void;
}

interface ToolCallState {
  name: string;
  input: unknown;
  emitted: boolean;
  result: boolean;
}

const resultText = (update: Record<string, unknown>): string => {
  let text = "";
  for (const part of listOf(update["content"])) {
    const block = recordOf(part);
    if (block === null) continue;
    if (str(block["type"]) === "content") {
      const inner = recordOf(block["content"]);
      if (inner !== null && typeof inner["text"] === "string") text += (text.length > 0 ? "\n" : "") + inner["text"];
    } else if (str(block["type"]) === "text" && typeof block["text"] === "string") {
      text += (text.length > 0 ? "\n" : "") + block["text"];
    }
  }
  if (text.length > 0) return text;
  const raw = recordOf(update["rawOutput"]);
  if (raw !== null && typeof raw["output"] === "string") return raw["output"];
  return "";
};

class AcpSession implements AgentSession {
  private readonly options: AcpOptions;
  private readonly serverName: string;
  private readonly prefix: string;
  private ready: Promise<void> | null = null;
  private proc: ChildProcess | null = null;
  private server: McpServer | null = null;
  private dir = "";
  private seq = 0;
  private readonly waiting = new Map<number, Waiting>();
  private sessionId = "";
  private turn: EventChannel | null = null;
  private readonly calls = new Map<string, ToolCallState>();
  private startError = "";
  private firstPrompt = true;
  private tools: Tool[];
  private closed = false;

  constructor(options: AcpOptions) {
    this.options = options;
    this.tools = options.tools.slice();
    this.serverName = options.serverName !== undefined && options.serverName.length > 0 ? options.serverName : "program";
    this.prefix = this.serverName + "_";
  }

  private start(): Promise<void> {
    if (this.ready !== null) return this.ready;
    this.ready = this.begin();
    return this.ready;
  }

  private async begin(): Promise<void> {
    this.server = await createMcpServer({
      name: this.serverName,
      tools: this.tools,
      callTool: this.options.callTool,
      ...(this.options.onListChanged === undefined ? {} : { onListChanged: this.options.onListChanged }),
    });
    this.dir = mkdtempSync(join(tmpdir(), "light-agents-"));
    const command = this.options.command !== undefined && this.options.command.length > 0 ? this.options.command : ["opencode", "acp"];
    const proc = spawn(command[0], command.slice(1), { cwd: this.dir, env: childEnv(), stdio: ["pipe", "pipe", "pipe"] });
    this.proc = proc;
    const splitter = new LineSplitter();
    proc.stdout?.on("data", (chunk: Buffer) => {
      for (const line of splitter.push(chunk)) this.line(line);
    });
    proc.stdout?.on("end", () => {
      for (const line of splitter.flush()) this.line(line);
    });
    proc.stderr?.on("data", () => {
      // Diagnostics are not the turn's answer.
    });
    proc.on("error", (error: Error) => this.fail("opencode: " + error.message));
    proc.on("close", () => {
      if (this.turn !== null) this.fail("opencode exited");
    });

    const initialized = recordOf(
      await this.request("initialize", {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: "light-agents", version: "1" },
      }),
    );
    const capabilities = initialized === null ? null : recordOf(initialized["agentCapabilities"]);
    const mcp = capabilities === null ? null : recordOf(capabilities["mcpCapabilities"]);
    const servers = mcp !== null && mcp["http"] === true ? [{ type: "http", name: this.serverName, url: this.server.url, headers: headerList(this.server.headers) }] : [];
    const session = recordOf(await this.request("session/new", { cwd: this.dir, mcpServers: servers }));
    this.sessionId = session === null ? "" : str(session["sessionId"]);
    if (this.sessionId.length === 0) {
      this.startError = "opencode made no session";
      return;
    }
    if (this.options.model !== undefined && this.options.model.length > 0) {
      const modelOption = findOption(session, "model");
      if (modelOption !== null) {
        try {
          await this.request("session/set_config_option", { sessionId: this.sessionId, configId: modelOption, value: this.options.model });
        } catch (error: unknown) {
          this.startError = error instanceof Error ? error.message : String(error);
        }
      }
    }
  }

  private fail(message: string): void {
    if (this.turn !== null) this.turn.finish({ type: "error", message });
    this.turn = null;
  }

  private write(value: unknown): void {
    const proc = this.proc;
    if (proc === null || proc.stdin === null || proc.stdin.destroyed) return;
    proc.stdin.write(JSON.stringify(value) + "\n");
  }

  private request(method: string, params: Record<string, unknown>): Promise<unknown> {
    const id = ++this.seq;
    return new Promise<unknown>((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.write({ jsonrpc: "2.0", id, method, params });
    });
  }

  private notify(method: string, params: Record<string, unknown>): void {
    this.write({ jsonrpc: "2.0", method, params });
  }

  private respond(id: unknown, result: unknown): void {
    this.write({ jsonrpc: "2.0", id, result });
  }

  private respondError(id: unknown, code: number, message: string): void {
    this.write({ jsonrpc: "2.0", id, error: { code, message } });
  }

  private agentRequest(id: unknown, method: string, params: Record<string, unknown>): void {
    if (method !== "session/request_permission") {
      this.respondError(id, -32601, "light-agents offers no " + method);
      return;
    }
    const call = recordOf(params["toolCall"]);
    const title = call === null ? "" : str(call["title"]);
    const allowed = title === this.serverName || title.startsWith(this.prefix);
    const options = listOf(params["options"]);
    const wanted = allowed ? ["allow_once", "allow_always"] : ["reject_once", "reject_always"];
    let chosen = "";
    for (const kind of wanted) {
      for (const value of options) {
        const option = recordOf(value);
        if (option === null || str(option["kind"]) !== kind) continue;
        chosen = str(option["optionId"]);
        break;
      }
      if (chosen.length > 0) break;
    }
    if (chosen.length === 0) {
      this.respond(id, { outcome: { outcome: "cancelled" } });
      return;
    }
    this.respond(id, { outcome: { outcome: "selected", optionId: chosen } });
  }

  private toolName(title: string): string {
    return title.startsWith(this.prefix) ? title.slice(this.prefix.length) : title;
  }

  private seenCall(id: string, update: Record<string, unknown>): void {
    let state = this.calls.get(id);
    if (state === undefined) {
      state = { name: titleOf(update), input: {}, emitted: false, result: false };
      this.calls.set(id, state);
    }
    if (update["title"] !== undefined) state.name = titleOf(update);
    if (update["rawInput"] !== undefined && recordOf(update["rawInput"]) !== null && Object.keys(update["rawInput"] as Record<string, unknown>).length > 0) state.input = update["rawInput"];
    const status = str(update["status"]);
    const hasInput = recordOf(state.input) !== null && Object.keys(state.input as Record<string, unknown>).length > 0;
    if (!state.emitted && (hasInput || status === "completed" || status === "failed")) {
      state.emitted = true;
      this.emit({ type: "tool", id, name: this.toolName(state.name), input: state.input });
    }
    if (!state.result && (status === "completed" || status === "failed")) {
      state.result = true;
      this.emit({ type: "tool-result", id, text: resultText(update), isError: status === "failed" });
    }
  }

  private emit(event: AgentEvent): void {
    if (this.turn !== null) this.turn.push(event);
  }

  private line(line: string): void {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(line);
    } catch {
      return;
    }
    const message = recordOf(parsed);
    if (message === null) return;
    const method = str(message["method"]);
    const id = message["id"];
    if (method.length > 0) {
      if (id !== undefined && id !== null) {
        this.agentRequest(id, method, recordOf(message["params"]) ?? {});
        return;
      }
      this.notification(method, recordOf(message["params"]) ?? {});
      return;
    }
    if (typeof id !== "number") return;
    const waiting = this.waiting.get(id);
    if (waiting === undefined) return;
    this.waiting.delete(id);
    const error = recordOf(message["error"]);
    if (error !== null) {
      waiting.reject(new Error(str(error["message"]) || "the agent refused"));
      return;
    }
    waiting.resolve(message["result"]);
  }

  private notification(method: string, params: Record<string, unknown>): void {
    if (method !== "session/update") return;
    const update = recordOf(params["update"]);
    if (update === null) return;
    const kind = str(update["sessionUpdate"]);
    if (kind === "agent_message_chunk") {
      const content = recordOf(update["content"]);
      if (content !== null && str(content["type"]) === "text" && typeof content["text"] === "string") this.emit({ type: "text", text: content["text"] });
      return;
    }
    if (kind === "tool_call" || kind === "tool_call_update") {
      const id = str(update["toolCallId"]);
      if (id.length > 0) this.seenCall(id, update);
    }
  }

  prompt(text: string): AsyncIterable<AgentEvent> {
    const channel = new EventChannel();
    const run = async (): Promise<void> => {
      await this.start();
      if (this.closed) {
        channel.finish({ type: "error", message: "the session is closed" });
        return;
      }
      if (this.startError.length > 0) {
        channel.finish({ type: "error", message: this.startError });
        return;
      }
      if (this.sessionId.length === 0) {
        channel.finish({ type: "error", message: "opencode made no session" });
        return;
      }
      if (this.turn !== null) {
        channel.finish({ type: "error", message: "a turn is already running" });
        return;
      }
      this.turn = channel;
      this.calls.clear();
      let sent = text;
      if (this.firstPrompt && this.options.systemPrompt !== undefined && this.options.systemPrompt.length > 0) {
        sent = this.options.systemPrompt + "\n\n" + text;
      }
      this.firstPrompt = false;
      this.request("session/prompt", { sessionId: this.sessionId, prompt: [{ type: "text", text: sent }] }).then(
        (result) => {
          const stop = recordOf(result) === null ? "end_turn" : str((result as Record<string, unknown>)["stopReason"]) || "end_turn";
          if (this.turn === channel) this.turn = null;
          channel.finish({ type: "done", stop });
        },
        (error: unknown) => {
          if (this.turn === channel) this.turn = null;
          channel.finish({ type: "error", message: error instanceof Error ? error.message : String(error) });
        },
      );
    };
    void run().catch((error: unknown) => channel.finish({ type: "error", message: error instanceof Error ? error.message : String(error) }));
    return channel.iterate();
  }

  async updateTools(tools: Tool[]): Promise<void> {
    this.tools = tools.slice();
    if (this.ready === null) return;
    await this.ready;
    if (this.server !== null) this.server.updateTools(this.tools);
  }

  cancel(): void {
    if (this.turn === null || this.sessionId.length === 0) return;
    this.notify("session/cancel", { sessionId: this.sessionId });
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    const proc = this.proc;
    if (proc !== null) {
      if (proc.stdin !== null) proc.stdin.end();
      await new Promise<void>((resolve) => {
        if (proc.exitCode !== null) {
          resolve();
          return;
        }
        const timer = setTimeout(() => {
          try {
            proc.kill("SIGTERM");
          } catch {
            // It is gone already.
          }
          resolve();
        }, 2000);
        proc.once("close", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    this.proc = null;
    for (const waiting of this.waiting.values()) waiting.reject(new Error("the session closed"));
    this.waiting.clear();
    if (this.server !== null) this.server.close();
    this.server = null;
    if (this.dir.length > 0) {
      try {
        rmSync(this.dir, { recursive: true, force: true });
      } catch {
        // A cleaner took it already.
      }
      this.dir = "";
    }
  }
}

const headerList = (headers: Record<string, string>): { name: string; value: string }[] =>
  Object.keys(headers).map((name) => ({ name, value: headers[name] }));

const titleOf = (update: Record<string, unknown>): string => {
  const title = str(update["title"]);
  if (title.length > 0) return title;
  const raw = recordOf(update["rawInput"]);
  return raw === null ? "" : str(raw["name"]);
};

/** The id of the config option of category `category`, from session/new's answer; null when it offers none. */
const findOption = (session: Record<string, unknown> | null, category: string): string | null => {
  if (session === null) return null;
  for (const value of listOf(session["configOptions"])) {
    const option = recordOf(value);
    if (option === null) continue;
    if (str(option["category"]) === category || str(option["id"]) === category) {
      const id = str(option["id"]);
      if (id.length > 0) return id;
    }
  }
  return null;
};

/** Start an ACP session (the process starts on the first prompt). */
export const startAcp = (options: AcpOptions): AgentSession => new AcpSession(options);
