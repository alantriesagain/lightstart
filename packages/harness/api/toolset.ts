// The plugin API's `toolset` calls, answered for the runtime (runtime.ts dispatches by namespace):
// lightcode's own file and shell tools, the light agent's Read, Write, Edit, Bash, BashOutput,
// BashStop, Grep, Glob and LS, run in the session's folder for a plugin. The namespace runs what it
// is asked; it asks the user nothing. A plugin that serves them to an agent on another machine
// opens a request in the panel for each call that needs one, then calls this.
import { PreludePart } from "@lightstart/plugins/prelude.ts";
import type { JsRuntime } from "../runtime/runtime.ts";
import { HostAnswer } from "@lightstart/plugins/engine.ts";
import { Abort } from "../light-agent/loop/abort.ts";
import { LightAgentPaths } from "../light-agent/paths.ts";
import { BashJobs } from "../light-agent/tools/proc.ts";
import { ToolContext, ToolOutcome, ToolSet, builtInTools } from "../light-agent/tools/tool.ts";
import { Scope, scopeSettingOf } from "../services/scope.ts";
import { Store, orchestratorAt } from "../services/store.ts";
import { readTextOr } from "@lightstart/lib/fs.ts";
import { parseJson, recordOf, str } from "@lightstart/lib/json.ts";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { answer, answerText, json, listText, num, objectText, str as valueStr } from "./values.ts";

/** The tools this namespace runs: the light agent's file and shell tools, never Skill, Web or Task. */
const NAMES = ["Read", "Write", "Edit", "Bash", "BashOutput", "BashStop", "Grep", "Glob", "LS"];

const toolset = (): ToolSet => new ToolSet(builtInTools()).only(NAMES);

/** The box's script and proxy port from config.json's `plugins.acp.tasks.box` ("" and 8888 for none). */
const boxOf = (store: Store | null): { script: string; proxyPort: number } => {
  const out = { script: "", proxyPort: 8888 };
  if (store === null) return out;
  const root = recordOf(parseJson(readTextOr(store.configPath, "")));
  const plugins = root !== null ? recordOf(root["plugins"]) : null;
  const acp = plugins !== null ? recordOf(plugins["acp"]) : null;
  const tasks = acp !== null ? recordOf(acp["tasks"]) : null;
  const box = tasks !== null ? recordOf(tasks["box"]) : null;
  if (box === null) return out;
  out.script = str(box["script"]);
  const port = box["proxyPort"];
  if (typeof port === "number" && port >= 1 && port <= 65535) out.proxyPort = Math.floor(port);
  return out;
};

/** The box script as `cwd` resolves it. */
const boxScriptAt = (script: string, cwd: string): string => (script.length > 0 ? resolve(cwd, script) : "");

/**
 * Why Bash may not run under the orchestrator profile ("" when the box is there): no script named,
 * bubblewrap missing, or the script not found. Without the profile, always "".
 */
export const bashBoxRefusal = (store: Store | null, cwd: string): string => {
  if (store === null || !orchestratorAt(store.configPath)) return "";
  const box = boxOf(store);
  if (box.script.length === 0) return "the orchestrator profile runs Bash in the box, but config.json names no box script (plugins.acp.tasks.box.script)";
  if (!existsSync("/usr/bin/bwrap")) return "the orchestrator profile runs Bash in the box, but bubblewrap is not installed (/usr/bin/bwrap)";
  if (!existsSync(boxScriptAt(box.script, cwd))) return "the orchestrator profile runs Bash in the box, but its script is missing (" + boxScriptAt(box.script, cwd) + ")";
  return "";
};

/**
 * What wraps Bash's argv under the orchestrator profile: the box's jail, its proxy port and the
 * session's folder as the one project (null without the profile).
 */
export const bashWrap = (store: Store | null, cwd: string): ((argv: string[]) => string[]) | null => {
  if (store === null || !orchestratorAt(store.configPath)) return null;
  const box = boxOf(store);
  return (argv: string[]): string[] => ["node", box.script, "jail", "--proxy-port", String(box.proxyPort), "--project", cwd, "--", ...argv];
};

/** One session's tools: the context made on first use, with its folder, reads and Bash jobs, and what resets it. */
class ToolsetState {
  readonly rt: JsRuntime;
  readonly model: unknown;
  readonly cwd: string;
  readonly ctx: ToolContext;

  constructor(rt: JsRuntime, model: unknown, cwd: string, ctx: ToolContext) {
    this.rt = rt;
    this.model = model;
    this.cwd = cwd;
    this.ctx = ctx;
  }
}

let current: ToolsetState | null = null;

/** The context for `rt`'s session, made on first use and remade when the session resets (its model) or its first folder changes. */
const contextOf = (rt: JsRuntime): ToolContext => {
  const h = rt.host;
  const conversation = h.conversation;
  const cwd = conversation.folders.length > 0 ? conversation.folders[0] : conversation.folder;
  if (current !== null && current.rt === rt && current.model === conversation.model && current.cwd === cwd) return current.ctx;
  const ctx = new ToolContext(cwd, "build", new Set<string>());
  const store = h.session.store;
  const sessionId = conversation.sessionId;
  ctx.outputDir = store !== null ? new LightAgentPaths(store.root).outputDir(sessionId.length > 0 ? sessionId : "toolset") : "";
  ctx.jobs = new BashJobs();
  ctx.trusted = h.session.trusted.peek();
  ctx.home = new LightAgentPaths(store !== null ? store.root : "").userHome;
  current = new ToolsetState(rt, conversation.model, cwd, ctx);
  return ctx;
};

/** What the API answers for a call: the outcome's text and error, and the change when it edited a file. */
const resultText = (o: ToolOutcome): string => {
  const keys = ["text", "isError"];
  const values = [json(o.text), o.isError ? "true" : "false"];
  if (o.created || o.diffPath.length > 0 || o.patch.length > 0 || o.oldText.length > 0 || o.newText.length > 0) {
    keys.push("path", "oldText", "newText", "patch");
    values.push(json(o.diffPath), json(o.oldText), json(o.newText), json(o.patch));
  }
  return objectText(keys, values);
};

/** Run `name` with `inputJson` in the session's context; answers the result as JSON text. */
const runTool = async (rt: JsRuntime, name: string, inputJson: string): Promise<string> => {
  const ctx = contextOf(rt);
  const store = rt.host.session.store;
  // The Bash command runs in the box under the orchestrator profile, else under the session's scope
  // when the user's config turns it on. Read, Write and the rest have no folder notion of their own,
  // so they are not limited here (the scope's writable paths are what a locked Bash may write in).
  ctx.wrap = null;
  if (store !== null && orchestratorAt(store.configPath)) {
    if (name === "Bash") {
      const why = bashBoxRefusal(store, ctx.cwd);
      if (why.length > 0) {
        const o = new ToolOutcome();
        o.text = why;
        o.isError = true;
        return resultText(o);
      }
    }
    ctx.wrap = bashWrap(store, ctx.cwd);
  } else if (store !== null && scopeSettingOf(store).mode === "on") {
    const scope = new Scope(scopeSettingOf(store));
    const folders = rt.host.conversation.folders;
    ctx.wrap = (argv: string[]): string[] => scope.wrap(argv, folders, ctx.cwd);
  }
  const set = toolset();
  const why = set.checkInput(name, inputJson);
  if (why.length > 0) {
    const o = new ToolOutcome();
    o.text = why;
    o.isError = true;
    return resultText(o);
  }
  const o = await set.run(name, inputJson, ctx, new Abort(), null);
  return resultText(o);
};

/** Plugin call `name` with its arguments `a`, answered; null for a call of another namespace. */
export const answerToolset = (rt: JsRuntime, name: string, a: unknown[]): HostAnswer | null => {
  switch (name) {
    case "toolset.list": {
      const out: string[] = [];
      for (const t of toolset().tools) out.push(objectText(["name", "description", "input"], [json(t.name), json(t.description), t.schemaJson]));
      return answerText(listText(out));
    }
    case "toolset.run":
      return rt.settled(valueStr(a[0]), num(a[3]), runTool(rt, valueStr(a[1]), a[2] === undefined ? "{}" : JSON.stringify(a[2])));
  }
  return answer(null);
};

/** The `toolset` namespace of the plugin API, its JS side: the calls these answers take. */
export const NAMESPACE_TOOLSET = new PreludePart("toolset", `        list: () => call("toolset.list", id),
        run: (name, input) => later("toolset.run", id, String(name), input ?? {}),
`);
