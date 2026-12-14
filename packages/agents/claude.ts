/**
 * @file Claude Code as an agent session: `claude -p` over stream-json, one process kept alive
 * across turns, run in an empty temporary folder. The only tools it may use are the program's,
 * served by a local MCP server: every built-in tool is turned off, only that server's config is
 * read, and every permission prompt is answered by this file (the server's tools allowed, anything
 * else denied). Login is the person's subscription, so `--bare` is never used. CLAUDECODE and
 * CLAUDE_CODE_ENTRYPOINT are removed from the child's environment.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { listOf, recordOf, str } from "@lightstart/lib/json.ts";
import { LineSplitter } from "@lightstart/lib/ndjson.ts";
import { createMcpServer, type McpServer } from "./mcp.ts";
import { EventChannel } from "./events.ts";
import type { AgentEvent, AgentSession, CallTool, Tool } from "./types.ts";

/** What `startClaude` takes. */
export interface ClaudeOptions {
  /** Accepted for the caller's own bookkeeping; the process runs in an empty temporary folder. */
  cwd?: string;
  model?: string;
  tools: Tool[];
  callTool: CallTool;
  systemPrompt?: string;
  /** The CLI to run (default `claude`). */
  executable?: string;
  /** The MCP server's name (default `program`). */
  serverName?: string;
  /** Told how many open server-to-client streams a tools-list change reached (the tests use it). */
  onListChanged?: (delivered: number) => void;
}

const safeName = (name: string): string => name.replace(/[^A-Za-z0-9_-]/g, "_");

/** The text of a tool_result's content. */
const contentText = (content: unknown): string => {
  if (typeof content === "string") return content;
  let text = "";
  for (const part of listOf(content)) {
    const block = recordOf(part);
    if (block === null || block["type"] !== "text") continue;
    text += (text.length > 0 ? "\n" : "") + str(block["text"]);
  }
  return text;
};

const childEnv = (): Record<string, string> => {
  const env: Record<string, string> = {};
  for (const key of Object.keys(process.env)) {
    const value = process.env[key];
    if (typeof value !== "string") continue;
    if (key === "CLAUDECODE" || key === "CLAUDE_CODE_ENTRYPOINT") continue;
    env[key] = value;
  }
  return env;
};

class ClaudeSession implements AgentSession {
  private readonly options: ClaudeOptions;
  private readonly serverName: string;
  private readonly allowedPrefix: string;
  private ready: Promise<void> | null = null;
  private proc: ChildProcess | null = null;
  private server: McpServer | null = null;
  private dir = "";
  private turn: EventChannel | null = null;
  private turnText = false;
  private readonly toolsSeen = new Set<string>();
  private tools: Tool[];
  private closed = false;

  constructor(options: ClaudeOptions) {
    this.options = options;
    this.tools = options.tools.slice();
    this.serverName = options.serverName !== undefined && options.serverName.length > 0 ? options.serverName : "program";
    this.allowedPrefix = "mcp__" + safeName(this.serverName) + "__";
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
    const command = [
      this.options.executable !== undefined && this.options.executable.length > 0 ? this.options.executable : "claude",
      "-p",
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--include-partial-messages",
      "--verbose",
      "--tools",
      "",
      "--strict-mcp-config",
      "--mcp-config",
      this.server.configFor(this.serverName),
      "--setting-sources",
      "",
      "--allowedTools",
      "mcp__" + safeName(this.serverName),
      "--permission-mode",
      "manual",
      "--permission-prompt-tool",
      "stdio",
      "--no-session-persistence",
      "--disable-slash-commands",
    ];
    if (this.options.model !== undefined && this.options.model.length > 0) command.push("--model", this.options.model);
    if (this.options.systemPrompt !== undefined && this.options.systemPrompt.length > 0) {
      command.push("--append-system-prompt", this.options.systemPrompt, "--system-prompt-snapshot", "off");
    }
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
      // The CLI's diagnostics are not the turn's answer.
    });
    proc.on("error", (error: Error) => this.fail("claude: " + error.message));
    proc.on("close", () => {
      if (this.turn !== null) this.fail("claude exited");
    });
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

  private answerPermission(requestId: string, tool: string, input: unknown): void {
    const allowed = tool.startsWith(this.allowedPrefix) || tool === "mcp__" + safeName(this.serverName);
    const response = allowed
      ? { behavior: "allow", updatedInput: input === undefined ? {} : input }
      : { behavior: "deny", message: "Only the program's tools are available here." };
    this.write({ type: "control_response", response: { subtype: "success", request_id: requestId, response } });
  }

  private line(line: string): void {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(line);
    } catch {
      return;
    }
    const record = recordOf(parsed);
    if (record === null) return;
    const type = str(record["type"]);
    if (type === "control_request") {
      const request = recordOf(record["request"]);
      if (request !== null && str(request["subtype"]) === "can_use_tool") {
        this.answerPermission(str(record["request_id"]), str(request["tool_name"]), request["input"]);
      }
      return;
    }
    if (type === "stream_event") {
      const event = recordOf(record["event"]);
      if (event === null || str(event["type"]) !== "content_block_delta") return;
      const delta = recordOf(event["delta"]);
      if (delta === null || str(delta["type"]) !== "text_delta") return;
      const text = str(delta["text"]);
      if (text.length === 0) return;
      this.turnText = true;
      if (this.turn !== null) this.turn.push({ type: "text", text });
      return;
    }
    if (type === "assistant") {
      const message = recordOf(record["message"]);
      if (message === null) return;
      for (const part of listOf(message["content"])) {
        const block = recordOf(part);
        if (block === null || str(block["type"]) !== "tool_use") continue;
        const id = str(block["id"]);
        if (id.length === 0 || this.toolsSeen.has(id)) continue;
        this.toolsSeen.add(id);
        if (this.turn !== null) this.turn.push({ type: "tool", id, name: str(block["name"]), input: block["input"] === undefined ? {} : block["input"] });
      }
      return;
    }
    if (type === "user") {
      const message = recordOf(record["message"]);
      if (message === null) return;
      for (const part of listOf(message["content"])) {
        const block = recordOf(part);
        if (block === null || str(block["type"]) !== "tool_result") continue;
        const id = str(block["tool_use_id"]);
        if (id.length === 0) continue;
        if (this.turn !== null) this.turn.push({ type: "tool-result", id, text: contentText(block["content"]), isError: block["is_error"] === true });
      }
      return;
    }
    if (type === "result") {
      const stop = str(record["terminal_reason"]) || str(record["subtype"]) || "end_turn";
      if (!this.turnText) {
        const text = str(record["result"]);
        if (text.length > 0 && this.turn !== null) this.turn.push({ type: "text", text });
      }
      const isError = record["is_error"] === true;
      if (this.turn !== null) {
        if (isError && str(record["result"]).length === 0) this.turn.finish({ type: "error", message: "claude: " + stop });
        else this.turn.finish({ type: "done", stop });
      }
      this.turn = null;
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
      if (this.turn !== null) {
        channel.finish({ type: "error", message: "a turn is already running" });
        return;
      }
      this.turn = channel;
      this.turnText = false;
      this.write({
        type: "user",
        session_id: "",
        uuid: randomUUID(),
        message: { role: "user", content: [{ type: "text", text }] },
        parent_tool_use_id: null,
      });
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
    if (this.turn === null || this.proc === null) return;
    this.write({ type: "control_request", request_id: "cancel-" + randomUUID(), request: { subtype: "interrupt" } });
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

/** Start a Claude Code session (the process starts on the first prompt). */
export const startClaude = (options: ClaudeOptions): AgentSession => new ClaudeSession(options);
