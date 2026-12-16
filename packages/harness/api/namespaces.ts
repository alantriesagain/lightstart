// The plugin API's core namespaces: the prelude parts and answer groups the kit holds, each beside
// its answers (@lightstart/harness's api/<namespace>.ts), in the order the api object lists them. An app builds
// its own list from these plus its namespaces.
import { PreludePart } from "@lightstart/plugins/prelude.ts";
import { HostAnswer } from "@lightstart/plugins/engine.ts";
import type { JsRuntime } from "../runtime/runtime.ts";
import { NAMESPACE_AGENTS, NAMESPACE_CONVERSATION, NAMESPACE_AGENT } from "./agent.ts";
import { NAMESPACE_AGENT_PART } from "./agent-part.ts";
import { NAMESPACE_FOLDERS, answerFolders } from "./folders.ts";
import { NAMESPACE_FS } from "./fs.ts";
import { NAMESPACE_HUB } from "./hub.ts";
import { NAMESPACE_DEVICES } from "./devices.ts";
import { NAMESPACE_PLUGINS, NAMESPACE_HARNESS } from "./plugins.ts";
import { NAMESPACE_PROCESS } from "./process.ts";
import { NAMESPACE_SCOPE, answerScope } from "./scope.ts";
import { NAMESPACE_RECORDS, answerRecords } from "./records.ts";
import { NAMESPACE_SESSIONS, NAMESPACE_STORE, NAMESPACE_TITLES } from "./sessions.ts";
import { NAMESPACE_SETTINGS, NAMESPACE_STATE } from "./state.ts";
import { NAMESPACE_TOOLS } from "./tools.ts";
import { NAMESPACE_TOOLSET, answerToolset } from "./toolset.ts";
import { NAMESPACE_COMMANDS, NAMESPACE_KEYS, NAMESPACE_UI, NAMESPACE_CLIPBOARD } from "./ui.ts";
import { NAMESPACE_COMPOSER, NAMESPACE_CHAT, NAMESPACE_WIDGETS } from "./widgets.ts";
import { answerAgent } from "./agent.ts";
import { answerAgentPart } from "./agent-part.ts";
import { answerSessions } from "./sessions.ts";
import { answerWidgets } from "./widgets.ts";
import { answerUi } from "./ui.ts";
import { answerState } from "./state.ts";
import { answerHub } from "./hub.ts";
import { answerDevices } from "./devices.ts";
import { answerProcess } from "./process.ts";
import { answerFs } from "./fs.ts";
import { answerTools } from "./tools.ts";
import { answerPlugins } from "./plugins.ts";
import { NAMESPACE_DETAIL, answerDetail } from "./detail.ts";

/** The `actions` namespace of the plugin API, its JS side: the calls the runtime answers itself. */
export const NAMESPACE_ACTIONS = new PreludePart("actions", `        focus: (column) => call("focus", String(column)),
        showPanel: (panel) => call("showPanel", String(panel)),
        quit: () => call("quit"),
        openFolder: (path) => call("openFolder", String(path)),
        loadFiles: () => later("loadFiles", id),
        loadStatus: () => later("loadStatus", id),
        setBase: (base, kind, name) => call("setBase", String(base), String(kind), String(name)),
        relative: (path) => call("relative", String(path)),
`);

const PART_ON_TELL_NOTE = new PreludePart("", `      on: (hook, f) => call("on", id, String(hook), fn((...args) => { f(...args); })),
      tell: (text) => call("tell", String(text)),
      note: (text) => call("note", String(text)),
`);

const PART_EVERY_AFTER = new PreludePart("", `      every: (ms, f) => call("every", id, Number(ms), fn(() => { f(); })),
      after: (ms, f) => call("after", id, Number(ms), once(() => { f(); })),
`);

/** The core's prelude parts, in the order they appear among all of lightcode's. */
export const CORE_PARTS: PreludePart[] = [
  NAMESPACE_COMMANDS,
  NAMESPACE_KEYS,
  PART_ON_TELL_NOTE,
  NAMESPACE_SETTINGS,
  NAMESPACE_UI,
  NAMESPACE_PROCESS,
  NAMESPACE_SCOPE,
  NAMESPACE_AGENTS,
  NAMESPACE_FS,
  NAMESPACE_FOLDERS,
  NAMESPACE_CONVERSATION,
  NAMESPACE_TOOLS,
  NAMESPACE_TOOLSET,
  PART_EVERY_AFTER,
  NAMESPACE_STATE,
  NAMESPACE_PLUGINS,
  NAMESPACE_HARNESS,
  NAMESPACE_ACTIONS,
  NAMESPACE_COMPOSER,
  NAMESPACE_CHAT,
  NAMESPACE_CLIPBOARD,
  NAMESPACE_WIDGETS,
  NAMESPACE_HUB,
  NAMESPACE_DEVICES,
  NAMESPACE_RECORDS,
  NAMESPACE_SESSIONS,
  NAMESPACE_STORE,
  NAMESPACE_TITLES,
  NAMESPACE_AGENT,
  NAMESPACE_AGENT_PART,
  NAMESPACE_DETAIL,
];

/** One namespace group and the file that answers it; a namespace not here is answered by the runtime itself. */
export class ApiNamespace {
  readonly names: string[];
  readonly answer: (rt: JsRuntime, name: string, a: unknown[]) => HostAnswer | null;

  constructor(names: string[], answer: (rt: JsRuntime, name: string, a: unknown[]) => HostAnswer | null) {
    this.names = names;
    this.answer = answer;
  }
}

/** Every namespace a core file answers; runtime.ts walks these to dispatch calls. */
export const CORE_NAMESPACES: ApiNamespace[] = [
  new ApiNamespace(["agent", "agents", "conversation"], answerAgent),
  new ApiNamespace(["agentPart"], answerAgentPart),
  new ApiNamespace(["sessions", "store", "titles"], answerSessions),
  new ApiNamespace(["chat", "composer", "widgets"], answerWidgets),
  new ApiNamespace(["ui", "keys", "commands", "clipboard"], answerUi),
  new ApiNamespace(["state", "settings"], answerState),
  new ApiNamespace(["hub"], answerHub),
  new ApiNamespace(["detail"], answerDetail),
  new ApiNamespace(["devices"], answerDevices),
  new ApiNamespace(["records"], answerRecords),
  new ApiNamespace(["process"], answerProcess),
  new ApiNamespace(["scope"], answerScope),
  new ApiNamespace(["fs"], answerFs),
  new ApiNamespace(["folders"], answerFolders),
  new ApiNamespace(["tools"], answerTools),
  new ApiNamespace(["toolset"], answerToolset),
  new ApiNamespace(["plugins", "harness"], answerPlugins),
];
