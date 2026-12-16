// What this machine offers as a worker (REMOTE.md, "Nodes"), gathered in-process for
// `lightcode --node-info`: the OS and architecture, the load, the agents installed and their logins,
// the light agent's providers with keys, whether a box is available, and the hub with the sessions it
// serves. Each probe is bounded and a failure leaves that field out or false, so the command always
// prints valid JSON.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { arch, cpus, homedir, hostname, loadavg, platform, totalmem } from "node:os";
import { join } from "node:path";
import { listOf, parseJson, recordOf } from "@lightstart/lib/json.ts";
import { runningBuild } from "../../runtime/build.ts";
import { Auth } from "../../light-agent/auth.ts";
import { LightAgentConfig } from "../../light-agent/config.ts";
import { ModelRegistry } from "../../light-agent/model/registry.ts";
import { LightAgentPaths } from "../../light-agent/paths.ts";
import { readHubState } from "../../hub/control.ts";
import { Store } from "../store.ts";

const PROBE_TIMEOUT_MS = 5000;
const MB = 1048576;

/** The facts a probe needs: where this machine's files and programs are. */
export interface NodeInfoOptions {
  storeRoot: string;
  /** The PATH a program is found on. */
  searchPath: string;
  /** The home folder whose agent installers and logins are read. */
  home: string;
}

/** The defaults of this run: the store, the environment's PATH and the user's home. */
export const defaultNodeInfoOptions = (): NodeInfoOptions => ({
  storeRoot: Store.defaultRoot(),
  searchPath: process.env["PATH"] ?? "",
  home: homedir(),
});

/** An agent installed here: what it is, where, its version and whether it is logged in. */
export class AgentInfo {
  readonly id: string;
  readonly path: string;
  readonly version: string;
  readonly login: boolean;

  constructor(id: string, path: string, version: string, login: boolean) {
    this.id = id;
    this.path = path;
    this.version = version;
    this.login = login;
  }

  toJson(): unknown {
    const v: unknown = { id: this.id, path: this.path, version: this.version, login: this.login };
    return v;
  }
}

/** The node's description as the mode prints it. */
export class NodeInfo {
  version = runningBuild.current.line();
  os = "";
  arch = "";
  host = "";
  cpus = 0;
  memoryMb = 0;
  load: number[] = [];
  claude: AgentInfo | null = null;
  opencode: AgentInfo | null = null;
  providers: string[] = [];
  box = false;
  hubRunning = false;
  hubSessions = 0;

  /** The agents installed, in the order claude, opencode, light-agent. */
  agentsJson(): unknown[] {
    const out: unknown[] = [];
    if (this.claude !== null) out.push(this.claude.toJson());
    if (this.opencode !== null) out.push(this.opencode.toJson());
    const providers: unknown[] = [];
    for (const p of this.providers) providers.push(p);
    const lightAgent: unknown = { id: "light-agent", providers: providers };
    out.push(lightAgent);
    return out;
  }

  toJson(): unknown {
    const load: unknown[] = [];
    for (const n of this.load) load.push(n);
    const agents = this.agentsJson();
    const hub: unknown = { running: this.hubRunning, sessions: this.hubSessions };
    const v: unknown = {
      v: 1,
      lightcode: this.version,
      os: this.os,
      arch: this.arch,
      host: this.host,
      cpus: this.cpus,
      memoryMb: this.memoryMb,
      load: load,
      agents: agents,
      box: this.box,
      hub: hub,
    };
    return v;
  }
}

/** `name` on PATH, else "" (an empty entry is skipped, as it is not a folder to look in). */
const onPath = (name: string, searchPath: string): string => {
  for (const dir of searchPath.split(":")) {
    if (dir.length === 0) continue;
    const candidate = join(dir, name);
    if (existsSync(candidate)) return candidate;
  }
  return "";
};

/** The first line a program prints for `--version`, "" when it does not answer. */
const versionOf = (program: string): string => {
  try {
    const run = spawnSync(program, ["--version"], { encoding: "utf8", timeout: PROBE_TIMEOUT_MS });
    if (typeof run.stdout !== "string") return "";
    return run.stdout.split("\n")[0].trim();
  } catch {
    return "";
  }
};

/** Whether `program auth status` exits 0. */
const authStatusOf = (program: string): boolean => {
  try {
    const run = spawnSync(program, ["auth", "status"], { stdio: "ignore", timeout: PROBE_TIMEOUT_MS });
    return run.status === 0;
  } catch {
    return false;
  }
};

/** `claude` as the prepare check finds it: on PATH, then `~/.local/bin/claude`. */
const findClaude = (options: NodeInfoOptions): string => {
  const found = onPath("claude", options.searchPath);
  if (found.length > 0) return found;
  const local = join(options.home, ".local", "bin", "claude");
  return existsSync(local) ? local : "";
};

/** `opencode` as the prepare check finds it: on PATH, then `~/.opencode/bin/opencode`. */
const findOpencode = (options: NodeInfoOptions): string => {
  const found = onPath("opencode", options.searchPath);
  if (found.length > 0) return found;
  const local = join(options.home, ".opencode", "bin", "opencode");
  return existsSync(local) ? local : "";
};

/** The provider ids the light agent can reach: a key in the store or the environment, or an API with no key. */
const providersOf = (storeRoot: string): string[] => {
  const paths = new LightAgentPaths(storeRoot);
  const registry = ModelRegistry.builtIn();
  LightAgentConfig.read(paths.configPath()).addProviders(registry);
  const auth = new Auth(paths.authPath());
  const out: string[] = [];
  for (const p of registry.providers) if (auth.usable(p)) out.push(p.id);
  return out;
};

/** Whether a box can run here: bubblewrap (or sandbox-exec on macOS) or the box script. */
const boxAvailable = (options: NodeInfoOptions): boolean => {
  if (platform() === "darwin") {
    if (existsSync("/usr/bin/sandbox-exec")) return true;
  } else if (onPath("bwrap", options.searchPath).length > 0 || existsSync("/usr/bin/bwrap")) {
    return true;
  }
  return existsSync(join(process.cwd(), "box", "box.mjs"));
};

/** The architecture as the JSON names it. */
const archName = (): string => {
  const a = arch();
  if (a === "x64") return "x86_64";
  if (a === "arm64") return "aarch64";
  return a;
};

/** The hub as it stands: whether it answers and how many lightcodes (sessions) it serves. */
const gatherHub = async (info: NodeInfo, storeRoot: string): Promise<void> => {
  const state = readHubState(storeRoot);
  if (state === null) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  let text = "";
  try {
    const res = await fetch("http://127.0.0.1:" + String(state.port) + "/api/state", {
      headers: { authorization: "Bearer " + state.token },
      signal: controller.signal,
    });
    if (!res.ok) return;
    text = await res.text();
  } catch {
    return;
  } finally {
    clearTimeout(timer);
  }
  const r = recordOf(parseJson(text));
  if (r === null) return;
  info.hubRunning = true;
  info.hubSessions = listOf(r["lightcodes"]).length;
};

/** The node's description, with every probe bounded and a failure leaving its field out or false. */
export const gatherNodeInfo = async (options: NodeInfoOptions): Promise<NodeInfo> => {
  const info = new NodeInfo();
  info.os = platform();
  info.arch = archName();
  info.host = hostname();
  info.cpus = cpus().length;
  info.memoryMb = Math.round(totalmem() / MB);
  info.load = loadavg();

  const claudePath = findClaude(options);
  if (claudePath.length > 0) info.claude = new AgentInfo("claude", claudePath, versionOf(claudePath), authStatusOf(claudePath));

  const opencodePath = findOpencode(options);
  if (opencodePath.length > 0) {
    const auth = join(options.home, ".local", "share", "opencode", "auth.json");
    info.opencode = new AgentInfo("opencode", opencodePath, versionOf(opencodePath), existsSync(auth));
  }

  info.providers = providersOf(options.storeRoot);
  info.box = boxAvailable(options);
  await gatherHub(info, options.storeRoot);
  return info;
};
