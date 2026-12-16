// The benchmark's tool server: the light agent's own file and shell tools (Read, Write, Edit, Bash,
// BashOutput, BashStop, Grep, Glob, LS) served over MCP from the bench's own process, so a light agent
// run on a worker (`lightcode --serve-agent light-agent`) gets them from a client that has no MCP
// server of its own. Each call runs on the light agent's tools in one context rooted at the task's
// folder: one reads set and one set of background jobs for the run, its Bash output under a temp
// folder. The bench is unattended, so a call is approved without asking, as the local light agent's own
// tools are. The answer is the toolset plugin's: the tool's text, and after an edit the same JSON
// block (path, oldText, newText, patch) the remote light agent turns into its ACP diff.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { McpCall, McpServer, McpTool } from "../../agent/mcp.ts";
import { Abort } from "../loop/abort.ts";
import { BashJobs } from "../tools/proc.ts";
import { ToolContext, ToolOutcome, ToolSet, builtInTools } from "../tools/tool.ts";

/** The tools served: the light agent's file and shell tools, never Skill, Web or Task. */
export const BENCH_TOOLS = ["Read", "Write", "Edit", "Bash", "BashOutput", "BashStop", "Grep", "Glob", "LS"];

/** The plugin API's category of a tool's call, as the views draw it. */
const CATEGORY: Record<string, string> = {
  Read: "read",
  Write: "edit",
  Edit: "edit",
  Bash: "run",
  BashOutput: "read",
  BashStop: "run",
  Grep: "search",
  Glob: "search",
  LS: "read",
};

/** One call as the report keeps it: the tool's name, how long it ran, whether it failed. */
export class BenchToolCall {
  readonly name: string;
  readonly ms: number;
  readonly isError: boolean;

  constructor(name: string, ms: number, isError: boolean) {
    this.name = name;
    this.ms = ms;
    this.isError = isError;
  }
}

/** What `start` answers: where it listens, and the header that lets an agent in. */
export interface BenchToolAddress {
  port: number;
  url: string;
  headers: { name: string; value: string }[];
}

/**
 * What a call answers, in the toolset plugin's format: the outcome's text, and after an edit (or a
 * write) the change as a JSON block the agent plugins draw. It differs from the plugin only in what
 * it does not do before this: no permission is asked, no path outside the folder is refused, since
 * the bench runs unattended on a task's own temp folder.
 */
export const toolAnswer = (o: ToolOutcome): string => {
  if (o.isError) return o.text;
  const path = o.diffPath;
  const patch = o.patch;
  if (path.length === 0 && patch.length === 0 && o.oldText.length === 0 && o.newText.length === 0) return o.text;
  const diff = JSON.stringify({ path: path, oldText: o.oldText, newText: o.newText, patch: patch });
  return o.text + "\n\n```json\n" + diff + "\n```";
};

export class BenchToolServer {
  readonly name = "lightcode";
  /** Every call served, in order, for the report. */
  calls: BenchToolCall[] = [];
  private server: McpServer | null = null;
  private ctx: ToolContext | null = null;
  private tools: ToolSet | null = null;
  private outputDir = "";
  private address: BenchToolAddress | null = null;
  private readonly aborts = new Map<number, Abort>();

  /** Listen on the loopback with the nine tools rooted at `folder`; answers the address, or throws when it cannot listen. */
  async start(folder: string): Promise<BenchToolAddress> {
    const before = this.address;
    if (before !== null) return before;
    const tools = new ToolSet(builtInTools()).only(BENCH_TOOLS);
    const ctx = new ToolContext(folder, "build", new Set<string>());
    this.outputDir = mkdtempSync(join(tmpdir(), "bench-tools-output-"));
    ctx.outputDir = this.outputDir;
    ctx.jobs = new BashJobs();
    this.tools = tools;
    this.ctx = ctx;
    const server = new McpServer(this.name);
    for (const t of tools.tools) server.tools.push(new McpTool(t.name, t.description, t.schemaJson, CATEGORY[t.name] ?? "", "bench", 0, []));
    server.onToolCall = (call: McpCall) => {
      void this.run(call);
    };
    server.onToolCancel = (call: McpCall) => {
      const abort = this.aborts.get(call.id);
      if (abort !== undefined) abort.fire();
    };
    this.server = server;
    const url = await server.start();
    if (url.length === 0) {
      server.close();
      this.cleanup();
      throw new Error("the bench tool server cannot listen on the loopback");
    }
    const port = Number(url.slice(url.lastIndexOf(":") + 1, url.lastIndexOf("/")));
    const token = server.tokenFor("bench");
    const address: BenchToolAddress = { port: port, url: url, headers: [{ name: "Authorization", value: "Bearer " + token }] };
    this.address = address;
    return address;
  }

  /** Close the server: its waiting calls fail and its port goes, and the temp output folder with it. */
  stop(): void {
    const server = this.server;
    if (server !== null) server.close();
    this.cleanup();
  }

  private cleanup(): void {
    this.server = null;
    this.ctx = null;
    this.tools = null;
    this.address = null;
    this.aborts.clear();
    if (this.outputDir.length > 0) {
      try {
        rmSync(this.outputDir, { recursive: true, force: true });
      } catch {
        // The folder is gone already.
      }
      this.outputDir = "";
    }
  }

  /** Run one call: validated as the toolset plugin's API validates it, then run and answered in the plugin's format. */
  private async run(call: McpCall): Promise<void> {
    const started = Date.now();
    const server = this.server;
    const tools = this.tools;
    const ctx = this.ctx;
    if (server === null || tools === null || ctx === null) {
      this.calls.push(new BenchToolCall(call.tool.name, Date.now() - started, true));
      return;
    }
    const name = call.tool.name;
    const why = tools.checkInput(name, call.args);
    if (why.length > 0) {
      const o = new ToolOutcome();
      o.text = why;
      o.isError = true;
      this.calls.push(new BenchToolCall(name, Date.now() - started, true));
      server.answer(call.id, toolAnswer(o), true);
      return;
    }
    ctx.callId = "call-" + String(call.id);
    const abort = new Abort();
    this.aborts.set(call.id, abort);
    let outcome: ToolOutcome;
    try {
      outcome = await tools.run(name, call.args, ctx, abort, null);
    } catch (e) {
      const o = new ToolOutcome();
      o.text = e instanceof Error ? e.message : String(e);
      o.isError = true;
      outcome = o;
    }
    this.aborts.delete(call.id);
    this.calls.push(new BenchToolCall(name, Date.now() - started, outcome.isError));
    server.answer(call.id, toolAnswer(outcome), outcome.isError);
  }
}
