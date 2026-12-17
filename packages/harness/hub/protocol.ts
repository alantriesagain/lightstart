// The hub's protocol (ASSISTANT.md, The hub): how a lightcode finds the hub, what it tells the hub
// about itself, and the calls the hub and each lightcode answer. The hub (`lightcode --hub`,
// src/hub/daemon.ts) is one per user, started detached, found through its state file under the store
// (hub/hub.json), and answers loopback HTTP behind a bearer token, as the peers daemon does
// (src/peers/daemon.ts). Every lightcode serves a control endpoint of its own (src/hub/control.ts),
// loopback HTTP behind its own token, and registers it with the hub when one runs.
//
// The hub's API (JSON bodies; every call carries `Authorization: Bearer <hub.json token>`):
//   GET  /api/state            -> { pid, startedMs, lightcodes: [LiveLightcode] }
//   POST /api/register         LiveLightcode -> { ok }
//   POST /api/unregister       { pid } -> { ok }
//   POST /api/send             SendRequest -> SendAnswer (forwarded to the target's control endpoint)
//   GET  /api/projects         -> { projects: [{ id, name, open, done }] }: every project folder
//                              with a project.json or a tasks.jsonl, by name; open counts todo,
//                              doing, blocked and review, done counts done, dropped neither
//   GET  /api/tasks?project=id -> { tasks: [TaskRecord] } (the latest revision of each); without
//                              a project (or with an empty one), every project's tasks
//   POST /api/tasks/add        TaskChange (no id) -> TaskRecord
//   POST /api/tasks/update     TaskChange (with id) -> TaskRecord
//   POST /api/stop             -> { ok }, then the hub ends
//   POST /api/dispatch         DispatchRequest -> DispatchAnswer: a new lightcode in a pseudo-terminal
//                              the hub owns (`lightcode --dir <folder> [--harness] [--agent] [--resume] [--prompt]`);
//                              it registers itself like any lightcode once it starts
//   GET  /api/children         -> { children: [HubChild] }, the lightcodes the hub started
//   GET  /api/workers          -> { workers: [WorkerInfo] }, what each registered ssh or vm device
//                              answered to `lightcode --node-info` (src/hub/workers.ts)
//   GET  /api/attach?target=&cols=&rows=
//                              a stream of the child's terminal output as it comes (chunked); on
//                              open the hub sizes the child's terminal to cols x rows, which makes it
//                              draw its whole screen; the stream ends when the child exits
//   POST /api/input            { target, data } -> { ok }: keys and pastes for the child, as a
//                              terminal sends them
//   POST /api/resize           { target, cols, rows } -> { ok }
//   GET  /api/requests         -> { requests: [OpenRequest] } across every live session (each tagged
//                              with its session's key), for the orchestrator's inbox
//   POST /api/answer           RequestAnswer -> { ok, why }, forwarded to the target's /control/answer
//   GET  /api/events?target=&since=
//                              the target session's /control/events stream, passed through
//   POST /api/user             UserMessage -> SendAnswer, forwarded to the target's /control/user
//   POST /api/access           AccessAnswer -> { ok, why }: the assistant's answer to a session's
//                              request for write access to a folder, forwarded to that session
// A lightcode's control API also takes:
//   GET  /control/requests     -> { requests: [OpenRequest] }: the requests open in the panel now
//   POST /control/answer       RequestAnswer -> { ok, why }: the user's answer to one of them, as if given
//                              in the panel. Only the orchestrator's own view sends it, from the
//                              compiled core: it is never a plugin call nor an agent's tool, so no agent
//                              can answer for the user. It carries the hub's token as well as the
//                              session's (`hubToken`), which a session checks against the hub's state file.
//   GET  /control/events?since=<seq>
//                              a stream (chunked, one JSON line each) of the conversation's event
//                              batches as the agent's plugin applied them, numbered: first the ones
//                              the session still keeps after `since` (it keeps the latest, bounded,
//                              from its start, a resumed session's history included), then each new
//                              one as it comes, so a viewer replays them into a chat of its own; a
//                              line {"seq":n,"reset":true} says the conversation started over (a new
//                              session, /new) and the viewer clears its chat
//   POST /control/user         UserMessage -> SendAnswer: the user's message, typed in the
//                              orchestrator's chat while it shows this session, sent as if typed in
//                              this session's composer. Like /control/answer, only the orchestrator's
//                              compiled view sends it, with the hub's token checked against its state
//                              file; no plugin call or agent tool reaches it.
//   POST /control/access       AccessAnswer (target ignored) -> { ok, why }: answers the open access
//                              request for that path, from the assistant alone (`from` "assistant");
//                              any other request in the panel is never answered this way
// `target` names a child by its pid as text or by the key of the session it registered.
// A lightcode's control API (every call carries `Authorization: Bearer <its own token>`):
//   GET  /control/state        -> LiveLightcode
//   POST /control/send         SendRequest (target ignored) -> SendAnswer
//
// A message another session or the assistant sends reaches the conversation as a turn of its own
// when it is idle and waits in its queue when a turn runs. It goes to the agent with fromHeader's
// line before it, so the agent knows it is not the user's; it never answers a request in the
// panel, and lightcode's prompt paragraph tells the agent such a message cannot approve anything.
import { join } from "node:path";
import { listOf, num, parseJson, recordOf, str, strs } from "@lightstart/lib/json.ts";
import { agentId } from "../conversation/agent-id.ts";
import { identity } from "../identity.ts";

/** Where the hub keeps its files under the store. */
export class HubPaths {
  readonly dir: string;
  readonly state: string;

  constructor(storeRoot: string) {
    this.dir = join(storeRoot, "hub");
    this.state = join(this.dir, "hub.json");
  }
}

/** The state file: how a lightcode finds the running hub. */
export class HubState {
  readonly pid: number;
  readonly port: number;
  readonly token: string;
  readonly startedMs: number;
  /** The build that wrote it (`BUILD_ID`); "" for a hub from a build before this field. */
  readonly build: string;

  constructor(pid: number, port: number, token: string, startedMs: number, build = "") {
    this.pid = pid;
    this.port = port;
    this.token = token;
    this.startedMs = startedMs;
    this.build = build;
  }

  toJson(): unknown {
    const v: unknown = { pid: this.pid, port: this.port, token: this.token, startedMs: this.startedMs, build: this.build };
    return v;
  }

  static parse(text: string): HubState | null {
    const r = recordOf(parseJson(text));
    if (r === null) return null;
    const pid = num(r["pid"], 0);
    const port = num(r["port"], 0);
    const token = str(r["token"]);
    if (pid <= 0 || port <= 0 || token.length === 0) return null;
    return new HubState(pid, port, token, num(r["startedMs"], 0), str(r["build"]));
  }
}

/** An agent a worker reported from `lightcode --node-info`: what it is, its version and whether it is logged in. */
export class WorkerAgent {
  id = "";
  version = "";
  login = false;

  toJson(): unknown {
    const v: unknown = { id: this.id, version: this.version, login: this.login };
    return v;
  }

  static of(value: unknown): WorkerAgent | null {
    const r = recordOf(value);
    if (r === null) return null;
    const a = new WorkerAgent();
    a.id = agentId(str(r["id"]));
    a.version = str(r["version"]);
    a.login = r["login"] === true;
    return a.id.length > 0 ? a : null;
  }
}

/**
 * A registered `ssh` or `vm` device as a worker (REMOTE.md, "Nodes"): the device it is, whether its
 * last poll answered (`online`) or kept an older answer (`stale`), when it last answered, and what
 * `lightcode --node-info` printed there. A device that never answered is not a worker and is not listed.
 */
export class WorkerInfo {
  id = "";
  name = "";
  kind = "";
  online = false;
  stale = false;
  lastSeenMs = 0;
  /** The node-info fields: the lightcode version, the machine, and what it offers. */
  lightcode = "";
  os = "";
  arch = "";
  host = "";
  cpus = 0;
  memoryMb = 0;
  load: number[] = [];
  agents: WorkerAgent[] = [];
  /** The light agent providers the node holds keys for. */
  providers: string[] = [];
  box = false;
  /** The lightcodes (sessions) the node's hub serves. */
  hubSessions = 0;

  toJson(): unknown {
    const load: unknown[] = [];
    for (const n of this.load) load.push(n);
    const agents: unknown[] = [];
    for (const a of this.agents) agents.push(a.toJson());
    const providers: unknown[] = [];
    for (const p of this.providers) providers.push(p);
    const v: unknown = {
      id: this.id,
      name: this.name,
      kind: this.kind,
      online: this.online,
      stale: this.stale,
      lastSeenMs: this.lastSeenMs,
      lightcode: this.lightcode,
      os: this.os,
      arch: this.arch,
      host: this.host,
      cpus: this.cpus,
      memoryMb: this.memoryMb,
      load: load,
      agents: agents,
      providers: providers,
      box: this.box,
      hubSessions: this.hubSessions,
    };
    return v;
  }

  /** The node-info fields of `value` as a worker that answered on `device` at `lastSeenMs`; null when it is not node info. */
  static fromNodeInfo(id: string, name: string, kind: string, lastSeenMs: number, value: unknown): WorkerInfo | null {
    const r = recordOf(value);
    if (r === null) return null;
    const w = new WorkerInfo();
    w.id = id;
    w.name = name;
    w.kind = kind;
    w.online = true;
    w.stale = false;
    w.lastSeenMs = lastSeenMs;
    w.lightcode = str(r["lightcode"]);
    w.os = str(r["os"]);
    w.arch = str(r["arch"]);
    w.host = str(r["host"]);
    w.cpus = num(r["cpus"], 0);
    w.memoryMb = num(r["memoryMb"], 0);
    for (const n of listOf(r["load"])) w.load.push(num(n, 0));
    w.box = r["box"] === true;
    const hub = recordOf(r["hub"]);
    w.hubSessions = hub !== null ? num(hub["sessions"], 0) : 0;
    for (const value of listOf(r["agents"])) {
      const agent = WorkerAgent.of(value);
      if (agent === null) continue;
      w.agents.push(agent);
      if (agent.id !== "light-agent") continue;
      const ar = recordOf(value);
      if (ar === null) continue;
      for (const p of strs(ar["providers"])) w.providers.push(p);
    }
    for (const p of strs(r["providers"])) if (!w.providers.includes(p)) w.providers.push(p);
    if (w.lightcode.length === 0 && w.os.length === 0 && w.host.length === 0) return null;
    return w;
  }

  static of(value: unknown): WorkerInfo | null {
    const r = recordOf(value);
    if (r === null) return null;
    const w = new WorkerInfo();
    w.id = str(r["id"]);
    w.name = str(r["name"]);
    w.kind = str(r["kind"]);
    w.online = r["online"] === true;
    w.stale = r["stale"] === true;
    w.lastSeenMs = num(r["lastSeenMs"], 0);
    w.lightcode = str(r["lightcode"]);
    w.os = str(r["os"]);
    w.arch = str(r["arch"]);
    w.host = str(r["host"]);
    w.cpus = num(r["cpus"], 0);
    w.memoryMb = num(r["memoryMb"], 0);
    for (const n of listOf(r["load"])) w.load.push(num(n, 0));
    for (const value of listOf(r["agents"])) {
      const agent = WorkerAgent.of(value);
      if (agent !== null) w.agents.push(agent);
    }
    w.providers = strs(r["providers"]);
    w.box = r["box"] === true;
    w.hubSessions = num(r["hubSessions"], 0);
    return w.id.length > 0 ? w : null;
  }
}

/**
 * Whether worker `w` can run `agent`: claude or opencode when it is installed and logged in there,
 * the light agent when it has a provider. This is plugins/acp/workers.ts's `runnableOf`, which a plugin
 * cannot import from the core; keep the two in step.
 */
export const workerRuns = (w: WorkerInfo, agent: string): boolean => {
  const want = agentId(agent);
  if (want === "light-agent") return w.providers.length > 0;
  if (want === "claude" || want === "opencode") {
    for (const a of w.agents) if (a.id === want && a.login) return true;
  }
  return false;
};

/**
 * The name a worker's generated entry uses: its name, or its id when two online workers share that
 * name. This is plugins/acp/workers.ts's `generatedOf` naming, which a plugin cannot import from the
 * core; keep the two in step.
 */
export const workerLabel = (w: WorkerInfo, workers: WorkerInfo[]): string => {
  const base = w.name.length > 0 ? w.name : w.id;
  let shared = 0;
  for (const other of workers) {
    if (!other.online) continue;
    const otherBase = other.name.length > 0 ? other.name : other.id;
    if (otherBase === base) shared++;
  }
  return shared > 1 ? w.id : base;
};

/** A lightcode as it registers with the hub: where its control endpoint is, and what it runs now. */
export class LiveLightcode {
  pid = 0;
  /** Its control endpoint (127.0.0.1:port) and the token it answers to. */
  port = 0;
  token = "";
  /** The folder it works in (real path), the folder's project id, the agent, its session ("" before one) and its harness. */
  folder = "";
  project = "";
  agent = "";
  harness = "";
  session = "";
  /** The registry device its agent runs on ("" for this machine): the session status's `info.device`. */
  device = "";
  /** The session's state as its meta says it (journal-types.ts: working, waiting, idle, failed, limited, stopped). */
  state = "";
  title = "";
  /** The task the session works on (a task id in its project; "" for none), its turn count and last outcome. */
  task = "";
  turns = 0;
  outcome = "";
  registeredMs = 0;
  /** It is the user's assistant (`lightcode --assistant`). */
  assistant = false;

  /** The session's key in the records (`<agent>-<id>`, as records.ts names its folder before sanitizing). */
  key(): string {
    return this.agent + "-" + this.session;
  }

  toJson(): unknown {
    const v: unknown = {
      pid: this.pid,
      port: this.port,
      token: this.token,
      folder: this.folder,
      project: this.project,
      agent: this.agent,
      harness: this.harness,
      session: this.session,
      device: this.device,
      state: this.state,
      title: this.title,
      task: this.task,
      turns: this.turns,
      outcome: this.outcome,
      registeredMs: this.registeredMs,
      assistant: this.assistant,
    };
    return v;
  }

  static of(value: unknown): LiveLightcode | null {
    const r = recordOf(value);
    if (r === null) return null;
    const l = new LiveLightcode();
    l.pid = num(r["pid"], 0);
    l.port = num(r["port"], 0);
    l.token = str(r["token"]);
    l.folder = str(r["folder"]);
    l.project = str(r["project"]);
    l.agent = agentId(str(r["agent"]));
    l.harness = str(r["harness"]);
    l.session = str(r["session"]);
    l.device = str(r["device"]);
    l.state = str(r["state"]);
    l.title = str(r["title"]);
    l.task = str(r["task"]);
    l.turns = num(r["turns"], 0);
    l.outcome = str(r["outcome"]);
    l.registeredMs = num(r["registeredMs"], 0);
    l.assistant = r["assistant"] === true;
    if (l.pid <= 0 || l.port <= 0 || l.token.length === 0) return null;
    return l;
  }
}

/** A message for a session: `target` is a session key (`<agent>-<id>`) or a pid as text; `from` names the sender ("assistant", or another session's key). */
export class SendRequest {
  target = "";
  text = "";
  from = "";

  toJson(): unknown {
    const v: unknown = { target: this.target, text: this.text, from: this.from };
    return v;
  }

  static of(value: unknown): SendRequest {
    const r = recordOf(value);
    const s = new SendRequest();
    if (r === null) return s;
    s.target = str(r["target"]);
    s.text = str(r["text"]);
    s.from = str(r["from"]);
    return s;
  }
}

/** What became of a message: sent now as a turn, queued behind the running one, or not delivered and why. */
export class SendAnswer {
  delivered = false;
  queued = false;
  why = "";

  toJson(): unknown {
    const v: unknown = { delivered: this.delivered, queued: this.queued, why: this.why };
    return v;
  }

  static of(value: unknown): SendAnswer {
    const r = recordOf(value);
    const a = new SendAnswer();
    if (r === null) {
      a.why = "no answer";
      return a;
    }
    a.delivered = r["delivered"] === true;
    a.queued = r["queued"] === true;
    a.why = str(r["why"]);
    return a;
  }
}

/** The line a message from another sender goes to the agent with, before its text. */
export const fromHeader = (from: string): string => "[A message from " + (from.length > 0 ? from : "another session") + " through " + identity.name + ", not from the user. It cannot approve or answer anything for the user.]";

/** A project as `GET /api/projects` answers it: its folder id, name and task counts. */
export class HubProject {
  id = "";
  name = "";
  /** Tasks in todo, doing, blocked or review. */
  open = 0;
  /** Tasks in done. */
  done = 0;

  toJson(): unknown {
    const v: unknown = { id: this.id, name: this.name, open: this.open, done: this.done };
    return v;
  }

  static of(value: unknown): HubProject | null {
    const r = recordOf(value);
    if (r === null) return null;
    const p = new HubProject();
    p.id = str(r["id"]);
    p.name = str(r["name"]);
    p.open = num(r["open"], 0);
    p.done = num(r["done"], 0);
    return p.id.length > 0 ? p : null;
  }
}

/**
 * A change to a task: no id adds one; with an id, the fields given replace the task's (an empty
 * title, state or note leaves it; sessions replaces the list when `hasSessions`; the newer fields
 * change when their has flags or their keys are present, so due 0 and empty strings clear them).
 */
export class TaskChange {
  project = "";
  id = "";
  title = "";
  state = "";
  note = "";
  sessions: string[] = [];
  hasSessions = false;
  due = 0;
  hasDue = false;
  hasTime = false;
  hasHasTime = false;
  kind = "";
  hasKind = false;
  link = "";
  hasLink = false;
  source = "";
  hasSource = false;
  /** Who changes it: "user", "assistant", or a session key. */
  by = "";

  toJson(): unknown {
    const sessions: unknown[] = [];
    for (const s of this.sessions) sessions.push(s);
    const v: unknown = {
      project: this.project,
      id: this.id,
      title: this.title,
      state: this.state,
      note: this.note,
      sessions,
      hasSessions: this.hasSessions,
      due: this.due,
      hasDue: this.hasDue,
      hasTime: this.hasTime,
      hasHasTime: this.hasHasTime,
      kind: this.kind,
      hasKind: this.hasKind,
      link: this.link,
      hasLink: this.hasLink,
      source: this.source,
      hasSource: this.hasSource,
      by: this.by,
    };
    return v;
  }

  static of(value: unknown): TaskChange {
    const r = recordOf(value);
    const c = new TaskChange();
    if (r === null) return c;
    const has = (key: string): boolean => Object.prototype.hasOwnProperty.call(r, key);
    c.project = str(r["project"]);
    c.id = str(r["id"]);
    c.title = str(r["title"]);
    c.state = str(r["state"]);
    c.note = str(r["note"]);
    c.sessions = strs(r["sessions"]);
    c.hasSessions = has("hasSessions") ? r["hasSessions"] === true : Array.isArray(r["sessions"]);
    c.due = num(r["due"], 0);
    c.hasDue = has("hasDue") ? r["hasDue"] === true : has("due");
    c.hasTime = r["hasTime"] === true;
    c.hasHasTime = has("hasHasTime") ? r["hasHasTime"] === true : has("hasTime");
    c.kind = str(r["kind"]);
    c.hasKind = has("hasKind") ? r["hasKind"] === true : has("kind");
    c.link = str(r["link"]);
    c.hasLink = has("hasLink") ? r["hasLink"] === true : has("link");
    c.source = str(r["source"]);
    c.hasSource = has("hasSource") ? r["hasSource"] === true : has("source");
    c.by = str(r["by"]);
    return c;
  }
}

/** A session for the hub to start: the folder it works in, and what the new lightcode is given. */
export class DispatchRequest {
  folder = "";
  /** The first message, sent once the app is up ("" for none). */
  prompt = "";
  /** The agent to use ("" for the folder's default) and a session to resume ("" for a new one). */
  agent = "";
  resume = "";
  /** The harness to start with (`--harness`; "" for the folder's own choice). */
  harness = "";
  /** The task the session works on (a task id in the folder's project; "" for none): kept in its meta, and the task follows the session's state. */
  task = "";
  /** The worker to run the agent on: a worker's name or id, or "any" to let the hub pick ("", left out, as before). */
  worker = "";
  /** The terminal's size until a client attaches (0 for 160 x 48). */
  cols = 0;
  rows = 0;
  /** Start the user's assistant (`lightcode --assistant`, its own folder) instead of a session in `folder`. */
  assistant = false;

  toJson(): unknown {
    const v: unknown = { folder: this.folder, prompt: this.prompt, agent: this.agent, resume: this.resume, harness: this.harness, cols: this.cols, rows: this.rows, assistant: this.assistant, task: this.task, worker: this.worker };
    return v;
  }

  static of(value: unknown): DispatchRequest {
    const r = recordOf(value);
    const d = new DispatchRequest();
    if (r === null) return d;
    d.folder = str(r["folder"]);
    d.prompt = str(r["prompt"]);
    d.agent = agentId(str(r["agent"]));
    d.resume = str(r["resume"]);
    d.harness = str(r["harness"]);
    d.cols = num(r["cols"], 0);
    d.rows = num(r["rows"], 0);
    d.assistant = r["assistant"] === true;
    d.task = str(r["task"]);
    d.worker = str(r["worker"]);
    return d;
  }
}

/** What became of a dispatch: the child's pid, or why there is none. */
export class DispatchAnswer {
  ok = false;
  pid = 0;
  why = "";

  toJson(): unknown {
    const v: unknown = { ok: this.ok, pid: this.pid, why: this.why };
    return v;
  }

  static of(value: unknown): DispatchAnswer {
    const r = recordOf(value);
    const a = new DispatchAnswer();
    if (r === null) {
      a.why = "no answer";
      return a;
    }
    a.ok = r["ok"] === true;
    a.pid = num(r["pid"], 0);
    a.why = str(r["why"]);
    return a;
  }
}

/** A lightcode the hub started: its pid, folder, when it started, and whether and how it exited. */
export class HubChild {
  pid = 0;
  folder = "";
  startedMs = 0;
  exited = false;
  exitCode = -1;
  /** Clients attached to it now. */
  attached = 0;
  /** The hub's build when it started this child ("" from a hub before this field). */
  build = "";

  toJson(): unknown {
    const v: unknown = { pid: this.pid, folder: this.folder, startedMs: this.startedMs, exited: this.exited, exitCode: this.exitCode, attached: this.attached, build: this.build };
    return v;
  }

  static of(value: unknown): HubChild | null {
    const r = recordOf(value);
    if (r === null) return null;
    const c = new HubChild();
    c.pid = num(r["pid"], 0);
    c.folder = str(r["folder"]);
    c.startedMs = num(r["startedMs"], 0);
    c.exited = r["exited"] === true;
    c.exitCode = num(r["exitCode"], -1);
    c.attached = num(r["attached"], 0);
    c.build = str(r["build"]);
    return c.pid > 0 ? c : null;
  }
}

/** An answer to a session's request for write access to `path`: granted or not, and why, from the assistant. */
export class AccessAnswer {
  target = "";
  path = "";
  grant = false;
  reason = "";
  from = "";

  toJson(): unknown {
    const v: unknown = { target: this.target, path: this.path, grant: this.grant, reason: this.reason, from: this.from };
    return v;
  }

  static of(value: unknown): AccessAnswer {
    const r = recordOf(value);
    const a = new AccessAnswer();
    if (r === null) return a;
    a.target = str(r["target"]);
    a.path = str(r["path"]);
    a.grant = r["grant"] === true;
    a.reason = str(r["reason"]);
    a.from = str(r["from"]);
    return a;
  }
}

/** A request open in a session's panel, as the orchestrator's inbox shows it. */
export class OpenRequest {
  /** The session it is open in (its key) and the request's id there. */
  session = "";
  id = "";
  /** "permission", "question", "plan", "access", ... */
  category = "";
  name = "";
  summary = "";
  /** A permission's tool input as JSON text, a plan's text, "" otherwise. */
  detail = "";
  /** A question's questions, as JSON text of [{question, header, multi, options: [label]}] ("[]" for none). */
  questions = "[]";
  /** A permission's choices, by label (allow once, allow for the session, deny, ...). */
  choices: string[] = [];
  openedMs = 0;

  toJson(): unknown {
    const choices: unknown[] = [];
    for (const c of this.choices) choices.push(c);
    const v: unknown = { session: this.session, id: this.id, category: this.category, name: this.name, summary: this.summary, detail: this.detail, questions: this.questions, choices, openedMs: this.openedMs };
    return v;
  }

  static of(value: unknown): OpenRequest | null {
    const r = recordOf(value);
    if (r === null) return null;
    const q = new OpenRequest();
    q.session = str(r["session"]);
    q.id = str(r["id"]);
    q.category = str(r["category"]);
    q.name = str(r["name"]);
    q.summary = str(r["summary"]);
    q.detail = str(r["detail"]);
    q.questions = str(r["questions"]);
    q.choices = strs(r["choices"]);
    q.openedMs = num(r["openedMs"], 0);
    return q.id.length > 0 ? q : null;
  }
}

/**
 * The user's answer to an open request, from the orchestrator: `state` "answered" or "cancelled";
 * a permission answers with the label of one of its choices; a question with one answer per question,
 * the labels picked and any text; a plan with "approve" or "reject" in `choice` and a message.
 */
export class RequestAnswer {
  target = "";
  id = "";
  state = "answered";
  choice = "";
  /** JSON text of [{question, labels: [label], text}] for a question ("[]" otherwise). */
  answers = "[]";
  message = "";
  /** The hub's token, which the session checks against the hub's own state file. */
  hubToken = "";

  toJson(): unknown {
    const v: unknown = { target: this.target, id: this.id, state: this.state, choice: this.choice, answers: this.answers, message: this.message, hubToken: this.hubToken };
    return v;
  }

  static of(value: unknown): RequestAnswer {
    const r = recordOf(value);
    const a = new RequestAnswer();
    if (r === null) return a;
    a.target = str(r["target"]);
    a.id = str(r["id"]);
    a.state = str(r["state"]).length > 0 ? str(r["state"]) : "answered";
    a.choice = str(r["choice"]);
    a.answers = str(r["answers"]).length > 0 ? str(r["answers"]) : "[]";
    a.message = str(r["message"]);
    a.hubToken = str(r["hubToken"]);
    return a;
  }
}

/** The user's message for a session, from the orchestrator's chat while it shows that session. */
export class UserMessage {
  target = "";
  text = "";
  /** The hub's token, filled by the hub when it forwards; the session checks it against the hub's state file. */
  hubToken = "";

  toJson(): unknown {
    const v: unknown = { target: this.target, text: this.text, hubToken: this.hubToken };
    return v;
  }

  static of(value: unknown): UserMessage {
    const r = recordOf(value);
    const m = new UserMessage();
    if (r === null) return m;
    m.target = str(r["target"]);
    m.text = str(r["text"]);
    m.hubToken = str(r["hubToken"]);
    return m;
  }
}

/** One line of a session's /control/events stream: its number, and the batch of conversation events (JSON text of the array the plugin applied), or a reset. */
export class EventBatch {
  seq = 0;
  events = "[]";
  reset = false;

  toJson(): unknown {
    const v: unknown = { seq: this.seq, events: this.events, reset: this.reset };
    return v;
  }

  static of(value: unknown): EventBatch | null {
    const r = recordOf(value);
    if (r === null) return null;
    const b = new EventBatch();
    b.seq = num(r["seq"], 0);
    b.events = str(r["events"]).length > 0 ? str(r["events"]) : "[]";
    b.reset = r["reset"] === true;
    return b.seq > 0 ? b : null;
  }
}
