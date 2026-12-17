// The hub (ASSISTANT.md, The hub): one per store, started detached with `lightcode --hub` and found
// through its state file (hub/hub.json, written atomically and readable by the user alone). It
// answers loopback HTTP behind that file's bearer token, keeps the registry of live lightcodes,
// forwards a message to the control endpoint of the one a SendRequest names, and is the only writer
// of each project's tasks file (src/hub/tasks.ts). A second start that finds this one answering
// refuses, as the peers daemon does; stop removes the state file only when it is still this hub's.
import { createServer, request as httpRequest, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { errorMessage, listOf, num, parseJson, recordOf, str } from "@lightstart/lib/json.ts";
import { trail } from "@lightstart/lib/log.ts";
import { agentId } from "../conversation/agent-id.ts";
import { bearerOf, json, listenOn, newToken, plain, processAlive, RequestUrl, writeStateFile } from "../http/http.ts";
import { runningBuild } from "../runtime/build.ts";
import { AccessAnswer, DispatchAnswer, DispatchRequest, HubPaths, HubState, LiveLightcode, OpenRequest, RequestAnswer, SendAnswer, SendRequest, TaskChange, UserMessage } from "./protocol.ts";
import { WorkerInfo, workerLabel, workerRuns } from "./protocol.ts";
import { TASK_BLOCKED, TASK_DOING, TASK_DONE, TASK_DROPPED, TASK_REVIEW, TaskRecord } from "../conversation/journal-types.ts";
import { TaskBook } from "./tasks.ts";
import { HubChildren } from "./children.ts";
import { Workers, WORKERS_INTERVAL_MS } from "./workers.ts";
import { identity } from "../identity.ts";

const MAX_BODY = 1048576;
/** How long one session gets to answer with its open requests; past it, that session is skipped. */
const REQUESTS_TIMEOUT_MS = 750;

export class HubOptions {
  /** Where the task files go ("" for `join(storeRoot, "records")`, the records store's default). */
  recordsRoot = "";
  /** The command a dispatched lightcode is started as (the binary itself, or a test's script). */
  childCommand: string[] = [process.execPath];
  /** The build this hub reports (the running build unless a test gives another). */
  build = runningBuild.current.id();
  /** The store whose device registry the workers come from ("" for the store the hub runs over). */
  storeRoot = "";
  /** How often the workers are polled (0 for 30 s). */
  workerIntervalMs = WORKERS_INTERVAL_MS;
  /** A worker poller a test gives instead of one over the store; null builds one. */
  workers: Workers | null = null;
}

/** The state file the hub writes and a lightcode reads. */
export const readHubState = (paths: HubPaths): HubState | null => (existsSync(paths.state) ? HubState.parse(readFileSync(paths.state, "utf8")) : null);

/** Whether the hub a state file names is there: its process lives and its API answers with the file's token. */
export const hubAnswers = async (state: HubState): Promise<boolean> => {
  if (!processAlive(state.pid)) return false;
  try {
    const res = await fetch("http://127.0.0.1:" + String(state.port) + "/api/state", { headers: { authorization: "Bearer " + state.token } });
    return res.status === 200;
  } catch {
    return false;
  }
};

const readBody = (req: IncomingMessage): Promise<string> =>
  new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size <= MAX_BODY) chunks.push(c);
    });
    req.on("end", () => resolve(size > MAX_BODY ? "" : Buffer.concat(chunks).toString("utf8")));
  });

export class Hub {
  readonly paths: HubPaths;
  readonly tasks: TaskBook;
  readonly children: HubChildren;
  readonly workers: Workers;
  readonly token = newToken();
  readonly startedMs = Date.now();
  readonly build: string;
  port = 0;
  private readonly lightcodes = new Map<number, LiveLightcode>();
  private server: Server | null = null;
  private stateWritten = false;
  /** Hears a line for the log. */
  onLog: ((line: string) => void) | null = null;
  /** Hears that the hub stopped (stop was asked, or its state file went away). */
  onStop: (() => void) | null = null;

  constructor(paths: HubPaths, recordsRoot: string, childCommand: string[], build: string, workers: Workers) {
    this.paths = paths;
    this.build = build;
    this.tasks = new TaskBook(recordsRoot);
    this.children = new HubChildren(childCommand, (key: string) => this.pidOfKey(key), build);
    this.children.onLog = (line: string) => this.note(line);
    this.workers = workers;
  }

  note(line: string): void {
    const fn = this.onLog;
    if (fn !== null) fn(line);
  }

  /** Listen on the loopback, then write the state file. */
  async start(): Promise<string> {
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      void this.request(req, res);
    });
    const port = await listenOn(server, 0, "127.0.0.1");
    if (port === 0) return "cannot listen on the loopback";
    this.server = server;
    this.port = port;
    writeStateFile(this.paths.state, JSON.stringify(new HubState(process.pid, port, this.token, this.startedMs, this.build).toJson(), null, 2) + "\n");
    this.stateWritten = true;
    this.children.start();
    this.workers.start();
    this.note("listening on 127.0.0.1:" + String(port));
    return "";
  }

  /** Whether the state file is still ours (a stop removes it; another hub may have replaced it). */
  ownsState(): boolean {
    const s = readHubState(this.paths);
    return s !== null && s.pid === process.pid && s.token === this.token;
  }

  stop(): void {
    this.workers.stop();
    this.children.stop();
    const server = this.server;
    this.server = null;
    if (server !== null) server.close();
    if (this.stateWritten && this.ownsState()) rmSync(this.paths.state, { force: true });
    this.stateWritten = false;
    const fn = this.onStop;
    if (fn !== null) fn();
  }

  /** An entry whose pid is gone is dropped before the state is answered. */
  private live(): LiveLightcode[] {
    const dead: number[] = [];
    this.lightcodes.forEach((_l: LiveLightcode, pid: number) => {
      if (!processAlive(pid)) dead.push(pid);
    });
    for (const pid of dead) this.lightcodes.delete(pid);
    const out: LiveLightcode[] = [];
    this.lightcodes.forEach((l: LiveLightcode) => out.push(l));
    return out;
  }

  private stateJson(): unknown {
    const lightcodes: unknown[] = [];
    for (const l of this.live()) lightcodes.push(l.toJson());
    const v: unknown = { pid: process.pid, startedMs: this.startedMs, build: this.build, lightcodes };
    return v;
  }

  private register(l: LiveLightcode): void {
    this.lightcodes.set(l.pid, l);
    this.note("registered " + l.key() + " (pid " + String(l.pid) + ")");
    this.followTask(l);
  }

  /**
   * Rewrite a dispatch's agent to the generated entry name for the worker it names (`<agent>@<label>`,
   * the id the ACP plugin builds), or say why it cannot: the worker is unknown, offline or cannot run
   * the agent. With "any" the hub picks, among the online workers that can run the agent, the lowest
   * `load[0] / cpus` plus 0.5 per live session already dispatched there (a session's `device`), ties by
   * name. A request without a worker, or the assistant, is left as it was.
   */
  private resolveWorker(req: DispatchRequest): string {
    if (req.worker.length === 0 || req.assistant) return "";
    const agent = agentId(req.agent.length > 0 ? req.agent : "light-agent");
    const workers = this.workers.list();
    if (req.worker === "any") {
      const live = this.live();
      let best: WorkerInfo | null = null;
      let bestScore = 0;
      for (const w of workers) {
        if (!w.online || !workerRuns(w, agent)) continue;
        let sessions = 0;
        for (const l of live) if (l.device === w.id) sessions++;
        const load = w.load.length > 0 ? w.load[0] : 0;
        const score = (w.cpus > 0 ? load / w.cpus : load) + 0.5 * sessions;
        const name = w.name.length > 0 ? w.name : w.id;
        const bestName = best !== null ? (best.name.length > 0 ? best.name : best.id) : "";
        if (best === null || score < bestScore || (score === bestScore && name < bestName)) {
          best = w;
          bestScore = score;
        }
      }
      if (best === null) return "no online worker can run " + agent;
      req.agent = agent + "@" + workerLabel(best, workers);
      return "";
    }
    let found: WorkerInfo | null = null;
    for (const w of workers) {
      if (w.id === req.worker || w.name === req.worker) {
        found = w;
        break;
      }
    }
    if (found === null) return "no worker " + req.worker;
    const label = found.name.length > 0 ? found.name : found.id;
    if (!found.online) return "worker " + label + " is offline";
    if (!workerRuns(found, agent)) return "worker " + label + " cannot run " + agent;
    req.agent = agent + "@" + workerLabel(found, workers);
    return "";
  }

  /** The state a task takes from its session's state, and the note it takes with it; null leaves it. */
  private taskStateFor(l: LiveLightcode, current: string): TaskRecord | null {
    if (l.state === "working") {
      const t = new TaskRecord();
      t.state = TASK_DOING;
      return t;
    }
    if (l.state === "waiting") {
      const t = new TaskRecord();
      t.state = TASK_BLOCKED;
      t.note = "waiting on the user";
      return t;
    }
    if (l.state === "failed") {
      const t = new TaskRecord();
      t.state = TASK_BLOCKED;
      t.note = l.outcome.length > 0 ? l.outcome : "failed";
      return t;
    }
    if (l.state === "limited") {
      const t = new TaskRecord();
      t.state = TASK_BLOCKED;
      t.note = "rate limited";
      return t;
    }
    if (l.state === "idle" && l.turns >= 1 && (current === TASK_DOING || current === TASK_BLOCKED)) {
      const t = new TaskRecord();
      t.state = TASK_REVIEW;
      return t;
    }
    return null;
  }

  /**
   * A registered session follows its task (ASSISTANT.md, Tasks): its key joins the task's sessions, and
   * its state moves the task as the table in the protocol says, one revision per actual change. A task
   * that is done or dropped is never moved.
   */
  private followTask(l: LiveLightcode): void {
    if (l.task.length === 0 || l.project.length === 0 || l.session.length === 0) return;
    const current = this.tasks.get(l.project, l.task);
    if (current === null) return;
    if (current.state === TASK_DONE || current.state === TASK_DROPPED) return;
    const key = l.key();
    const sessions = current.sessions.slice();
    const hadSession = sessions.includes(key);
    if (!hadSession) sessions.push(key);
    const next = this.taskStateFor(l, current.state);
    const state = next !== null ? next.state : current.state;
    const note = next !== null && next.note.length > 0 ? next.note : current.note;
    if (hadSession && state === current.state && note === current.note) return;
    const change = new TaskChange();
    change.project = l.project;
    change.id = l.task;
    change.state = state;
    change.note = note;
    change.by = identity.name;
    if (!hadSession) {
      change.sessions = sessions;
      change.hasSessions = true;
    }
    this.tasks.update(change, Date.now());
  }

  /** The pid a session key names among the live lightcodes, 0 when none. */
  private pidOfKey(key: string): number {
    const l = this.find(key);
    return l === null ? 0 : l.pid;
  }

  private find(target: string): LiveLightcode | null {
    if (target.length === 0) return null;
    for (const l of this.live()) if (l.key() === target) return l;
    for (const l of this.live()) if (String(l.pid) === target) return l;
    return null;
  }

  /** The SendRequest posted to its target's control endpoint, its answer, or why it was not delivered. */
  private async send(req: SendRequest): Promise<SendAnswer> {
    const target = this.find(req.target);
    if (target === null) {
      const a = new SendAnswer();
      a.why = "no lightcode " + req.target;
      return a;
    }
    try {
      const res = await fetch("http://127.0.0.1:" + String(target.port) + "/control/send", {
        method: "POST",
        headers: { authorization: "Bearer " + target.token, "content-type": "application/json" },
        body: JSON.stringify(req.toJson()),
      });
      const text = await res.text();
      const a = SendAnswer.of(parseJson(text));
      if (res.status !== 200 && a.why.length === 0) a.why = "status " + String(res.status);
      return a;
    } catch (err) {
      const a = new SendAnswer();
      a.why = errorMessage(err, "no answer");
      return a;
    }
  }

  /** The UserMessage posted to its target's control endpoint, its hubToken filled with this hub's own, or why it was not taken. */
  private async user(message: UserMessage): Promise<SendAnswer> {
    const target = this.find(message.target);
    if (target === null) {
      const a = new SendAnswer();
      a.why = "no lightcode " + message.target;
      return a;
    }
    message.hubToken = this.token;
    try {
      const res = await fetch("http://127.0.0.1:" + String(target.port) + "/control/user", {
        method: "POST",
        headers: { authorization: "Bearer " + target.token, "content-type": "application/json" },
        body: JSON.stringify(message.toJson()),
      });
      const a = SendAnswer.of(parseJson(await res.text()));
      if (res.status !== 200 && a.why.length === 0) a.why = "status " + String(res.status);
      return a;
    } catch (err) {
      const a = new SendAnswer();
      a.why = errorMessage(err, "no answer");
      return a;
    }
  }

  /**
   * The AccessAnswer posted to its target's control endpoint, answered as that session answered it
   * (`{ ok, why }`), or why it was not taken.
   */
  private async answerAccess(answer: AccessAnswer): Promise<unknown> {
    const target = this.find(answer.target);
    if (target === null) {
      const v: unknown = { ok: false, why: "no lightcode " + answer.target };
      return v;
    }
    try {
      const res = await fetch("http://127.0.0.1:" + String(target.port) + "/control/access", {
        method: "POST",
        headers: { authorization: "Bearer " + target.token, "content-type": "application/json" },
        body: JSON.stringify(answer.toJson()),
      });
      const r = recordOf(parseJson(await res.text()));
      let ok = r !== null && r["ok"] === true;
      let why = r !== null ? str(r["why"]) : "";
      if (res.status !== 200) {
        ok = false;
        if (why.length === 0) why = "status " + String(res.status);
      }
      const v: unknown = { ok, why };
      return v;
    } catch (err) {
      const v: unknown = { ok: false, why: errorMessage(err, "no answer") };
      return v;
    }
  }

  /** The requests open in every live session, each tagged with its session's key; a session that does not answer in time is skipped. */
  private async allRequests(): Promise<OpenRequest[]> {
    const pending: Promise<OpenRequest[]>[] = [];
    for (const l of this.live()) pending.push(this.requestsFrom(l));
    const out: OpenRequest[] = [];
    for (const p of pending) {
      const list = await p;
      for (const request of list) out.push(request);
    }
    return out;
  }

  /** One session's open requests, or [] when it does not answer within REQUESTS_TIMEOUT_MS. */
  private async requestsFrom(l: LiveLightcode): Promise<OpenRequest[]> {
    const out: OpenRequest[] = [];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUESTS_TIMEOUT_MS);
    let text = "";
    try {
      const res = await fetch("http://127.0.0.1:" + String(l.port) + "/control/requests", {
        headers: { authorization: "Bearer " + l.token },
        signal: controller.signal,
      });
      if (res.ok) text = await res.text();
    } catch {
      return out;
    } finally {
      clearTimeout(timer);
    }
    if (text.length === 0) return out;
    const r = recordOf(parseJson(text));
    if (r === null) return out;
    for (const v of listOf(r["requests"])) {
      const request = OpenRequest.of(v);
      if (request === null) continue;
      request.session = l.key();
      out.push(request);
    }
    return out;
  }

  /**
   * The RequestAnswer posted to its target's control endpoint, its hubToken filled with this hub's
   * own (the caller does not send it), or why it was not taken.
   */
  private async answerRequest(answer: RequestAnswer): Promise<unknown> {
    const target = this.find(answer.target);
    if (target === null) {
      const v: unknown = { ok: false, why: "no lightcode " + answer.target };
      return v;
    }
    answer.hubToken = this.token;
    try {
      const res = await fetch("http://127.0.0.1:" + String(target.port) + "/control/answer", {
        method: "POST",
        headers: { authorization: "Bearer " + target.token, "content-type": "application/json" },
        body: JSON.stringify(answer.toJson()),
      });
      const r = recordOf(parseJson(await res.text()));
      let ok = r !== null && r["ok"] === true;
      let why = r !== null ? str(r["why"]) : "";
      if (res.status !== 200) {
        ok = false;
        if (why.length === 0) why = "status " + String(res.status);
      }
      const v: unknown = { ok, why };
      return v;
    } catch (err) {
      const v: unknown = { ok: false, why: errorMessage(err, "no answer") };
      return v;
    }
  }

  /**
   * A target session's /control/events stream, passed through as it comes: its kept batches after
   * `since`, then each new one, until the session or the client goes away.
   */
  private events(url: RequestUrl, req: IncomingMessage, res: ServerResponse): void {
    const target = this.find(url.param("target"));
    if (target === null) return plain(res, 404, "no lightcode " + url.param("target"));
    const since = url.param("since");
    const path = "/control/events?since=" + encodeURIComponent(since.length > 0 ? since : "0");
    let settled = false;
    const upstream = httpRequest(
      { method: "GET", host: "127.0.0.1", port: target.port, path, headers: { authorization: "Bearer " + target.token } },
      (r) => {
        const status = r.statusCode ?? 0;
        if (status !== 200) {
          r.resume();
          if (!settled) {
            settled = true;
            plain(res, 502, "the session answered " + String(status));
          }
          return;
        }
        res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-cache" });
        res.flushHeaders();
        r.on("data", (c: Buffer) => {
          if (res.destroyed || res.writableEnded) return;
          res.write(c);
          if (res.writableLength > 8 * 1024 * 1024) res.destroy();
        });
        r.on("end", () => {
          if (!res.writableEnded) res.end();
        });
        r.on("error", () => {
          if (!res.writableEnded) res.destroy();
        });
      },
    );
    upstream.on("error", () => {
      if (res.writableEnded) return;
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (settled) return;
      settled = true;
      plain(res, 502, "no answer");
    });
    req.on("error", () => upstream.destroy());
    res.on("close", () => upstream.destroy());
    upstream.end();
  }

  /**
   * A chunked stream of a child's terminal output, until it exits or the client goes away. The
   * open sizes the child to the client's terminal (a resize to one row less and back when it is
   * already that size, so the child redraws everything).
   */
  private attach(url: RequestUrl, req: IncomingMessage, res: ServerResponse): void {
    const target = url.param("target");
    const cols = Number(url.param("cols"));
    const rows = Number(url.param("rows"));
    const stream = this.children.attach(
      target,
      cols,
      rows,
      (text: string) => {
        if (!res.destroyed && !res.writableEnded) res.write(text);
      },
      () => {
        if (!res.writableEnded) res.end();
      },
    );
    if (stream === null) return plain(res, 404, "no child " + target);
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-cache" });
    res.flushHeaders();
    res.on("close", () => stream.close());
    req.on("error", () => stream.close());
  }

  private async request(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const depth = trail.enter("hub", (req.method ?? "") + " " + (req.url ?? "/"));
    try {
      await this.route(req, res);
    } catch (err) {
      json(res, 500, { error: errorMessage(err, "error") });
    } finally {
      trail.leave(depth);
    }
  }

  private async route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (bearerOf(req) !== this.token) return plain(res, 401, "unauthorized");
    const url = new RequestUrl(req.url ?? "/");
    if (req.method === "GET" && url.path === "/api/state") return json(res, 200, this.stateJson());
    if (req.method === "GET" && url.path === "/api/projects") {
      const projects: unknown[] = [];
      for (const p of this.tasks.projects()) projects.push(p.toJson());
      const v: unknown = { projects };
      return json(res, 200, v);
    }
    if (req.method === "GET" && url.path === "/api/tasks") {
      const project = url.param("project");
      const tasks: unknown[] = [];
      for (const t of project.length === 0 ? this.tasks.all() : this.tasks.list(project)) tasks.push(t.toJson());
      const v: unknown = { tasks };
      return json(res, 200, v);
    }
    if (req.method === "GET" && url.path === "/api/children") {
      const children: unknown[] = [];
      for (const c of this.children.list()) children.push(c.toJson());
      const v: unknown = { children };
      return json(res, 200, v);
    }
    if (req.method === "GET" && url.path === "/api/workers") {
      const workers: unknown[] = [];
      for (const w of this.workers.list()) workers.push(w.toJson());
      const v: unknown = { workers };
      return json(res, 200, v);
    }
    if (req.method === "GET" && url.path === "/api/requests") {
      const requests: unknown[] = [];
      for (const request of await this.allRequests()) requests.push(request.toJson());
      const v: unknown = { requests };
      return json(res, 200, v);
    }
    if (req.method === "GET" && url.path === "/api/attach") return this.attach(url, req, res);
    if (req.method === "GET" && url.path === "/api/events") return this.events(url, req, res);
    if (req.method !== "POST") return plain(res, 405, "only POST");
    const body = recordOf(parseJson(await readBody(req))) ?? {};
    const now = Date.now();
    switch (url.path) {
      case "/api/register": {
        const l = LiveLightcode.of(body);
        if (l === null) return json(res, 400, { error: "a lightcode needs a pid, a port and a token" });
        this.register(l);
        return json(res, 200, { ok: true });
      }
      case "/api/unregister": {
        const pid = num(body["pid"], 0);
        this.lightcodes.delete(pid);
        return json(res, 200, { ok: true });
      }
      case "/api/send":
        return json(res, 200, (await this.send(SendRequest.of(body))).toJson());
      case "/api/user":
        return json(res, 200, (await this.user(UserMessage.of(body))).toJson());
      case "/api/access":
        return json(res, 200, await this.answerAccess(AccessAnswer.of(body)));
      case "/api/answer":
        return json(res, 200, await this.answerRequest(RequestAnswer.of(body)));
      case "/api/tasks/add": {
        const r = this.tasks.add(TaskChange.of(body), now);
        if (typeof r === "string") return json(res, 400, { error: r });
        return json(res, 200, r.toJson());
      }
      case "/api/tasks/update": {
        const r = this.tasks.update(TaskChange.of(body), now);
        if (typeof r === "string") return json(res, 400, { error: r });
        return json(res, 200, r.toJson());
      }
      case "/api/dispatch": {
        const request = DispatchRequest.of(body);
        const why = this.resolveWorker(request);
        if (why.length > 0) {
          const refused = new DispatchAnswer();
          refused.why = why;
          return json(res, 200, refused.toJson());
        }
        return json(res, 200, (await this.children.dispatch(request)).toJson());
      }
      case "/api/input": {
        const target = str(body["target"]);
        if (!this.children.input(target, str(body["data"]))) return json(res, 404, { ok: false, error: "no child " + target });
        return json(res, 200, { ok: true });
      }
      case "/api/resize": {
        const target = str(body["target"]);
        if (!this.children.resize(target, num(body["cols"], 0), num(body["rows"], 0))) return json(res, 404, { ok: false, error: "no child " + target });
        return json(res, 200, { ok: true });
      }
      case "/api/stop":
        json(res, 200, { ok: true });
        setTimeout(() => {
          const d = trail.enter("hub", "stop");
          try {
            this.stop();
          } finally {
            trail.leave(d);
          }
        }, 50);
        return;
    }
    plain(res, 404, "not found");
  }
}

/**
 * Start the store's hub over `storeRoot`: the Hub, or why not (another one is running, or nothing
 * could listen). Its tasks go under `options.recordsRoot` (the records store's default otherwise).
 */
export const startHub = async (storeRoot: string, options: HubOptions): Promise<Hub | string> => {
  const paths = new HubPaths(storeRoot);
  const running = readHubState(paths);
  if (running !== null && (await hubAnswers(running))) return "another hub is running (pid " + String(running.pid) + ", port " + String(running.port) + ")";
  const recordsRoot = options.recordsRoot.length > 0 ? options.recordsRoot : join(storeRoot, "records");
  const workersStore = options.storeRoot.length > 0 ? options.storeRoot : storeRoot;
  const workers = options.workers !== null ? options.workers : new Workers(workersStore, options.workerIntervalMs);
  const hub = new Hub(paths, recordsRoot, options.childCommand, options.build, workers);
  const why = await hub.start();
  return why.length > 0 ? why : hub;
};

/** The records root a hub over `storeRoot` uses when its options name none. */
export const hubRecordsRoot = (storeRoot: string): string => join(storeRoot, "records");
