// A lightcode's side of the hub (ASSISTANT.md, The hub): the state file says where it listens and
// with which token; a typed call goes to its API; `ensure` starts it detached when none answers (the
// peers client's recipe: setsid where there is one, a subshell elsewhere, every stream closed), a
// bounded number of times, and only when given the program to start. A call to a hub that is not
// there answers null (or a SendAnswer with why), never throws.
import { request as httpRequest, type ClientRequest } from "node:http";
import { StringDecoder } from "node:string_decoder";
import { spawnCapped, SpawnOptions } from "@lightstart/lib/process.ts";
import { listOf, num, parseJson, recordOf, str } from "@lightstart/lib/json.ts";
import { trail } from "@lightstart/lib/log.ts";
import { TaskRecord } from "../conversation/journal-types.ts";
import { hubAnswers, readHubState } from "./daemon.ts";
import { processAlive } from "../http/http.ts";
import { AccessAnswer, DispatchAnswer, DispatchRequest, EventBatch, HubChild, HubPaths, HubProject, HubState, LiveLightcode, OpenRequest, RequestAnswer, SendAnswer, SendRequest, TaskChange, UserMessage, WorkerInfo } from "./protocol.ts";
import { taskOf } from "./tasks.ts";

export class HubAnswer {
  readonly status: number;
  readonly text: string;

  constructor(status: number, text: string) {
    this.status = status;
    this.text = text;
  }

  get ok(): boolean {
    return this.status === 200;
  }
}

/** What `GET /api/state` answers: this hub and the lightcodes it knows. */
export class HubStatus {
  pid = 0;
  startedMs = 0;
  /** The build the hub reports ("" from a hub before this field). */
  build = "";
  lightcodes: LiveLightcode[] = [];

  static of(value: unknown): HubStatus {
    const r = recordOf(value);
    const s = new HubStatus();
    if (r === null) return s;
    s.pid = num(r["pid"], 0);
    s.startedMs = num(r["startedMs"], 0);
    s.build = str(r["build"]);
    for (const v of listOf(r["lightcodes"])) {
      const l = LiveLightcode.of(v);
      if (l !== null) s.lightcodes.push(l);
    }
    return s;
  }
}

const q = (s: string): string => "'" + s.replace(/'/g, "'\\''") + "'";

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(() => resolve(), ms);
  });

/** How long a started hub gets to answer, and how long before another start is tried. */
export const HUB_LAUNCH_POLL_MS = 5000;
export const HUB_LAUNCH_WAIT_MS = 30000;
/** How many times one client starts a hub in its life. */
export const HUB_LAUNCHES_MAX = 3;

/** An open stream of a child's terminal output: `close()` ends it; it ends on its own when the child exits. */
export class AttachHandle {
  private req: ClientRequest | null = null;
  private closed = false;
  private finished = false;
  private readonly onChunk: (text: string) => void;
  private readonly onDone: () => void;

  constructor(onChunk: (text: string) => void, onDone: () => void) {
    this.onChunk = onChunk;
    this.onDone = onDone;
  }

  /** Stop reading: the stream's connection is dropped. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    const req = this.req;
    this.req = null;
    if (req !== null) req.destroy();
  }

  /** Whether `close()` was called (the open must not start then). */
  wasClosed(): boolean {
    return this.closed;
  }

  /** Keep the request the stream runs on, or drop it when the handle is already closed. */
  takeRequest(req: ClientRequest): void {
    if (this.closed) {
      req.destroy();
      return;
    }
    this.req = req;
  }

  /** Hand a piece of output to the client. */
  push(text: string): void {
    if (this.closed || text.length === 0) return;
    this.onChunk(text);
  }

  /** The stream ended (the child exited, or the connection went away). */
  end(): void {
    if (this.closed) return;
    this.closed = true;
    this.finished = true;
    this.req = null;
    this.onDone();
  }

  /** Whether `end()` was already called. */
  didEnd(): boolean {
    return this.finished;
  }
}

/** An open stream of a session's event batches: `close()` ends it; it ends on its own when the session goes away. */
export class EventsHandle {
  private req: ClientRequest | null = null;
  private closed = false;
  private finished = false;
  private buffer = "";
  private readonly onBatch: (batch: EventBatch) => void;
  private readonly onDone: () => void;

  constructor(onBatch: (batch: EventBatch) => void, onDone: () => void) {
    this.onBatch = onBatch;
    this.onDone = onDone;
  }

  /** Stop reading: the stream's connection is dropped. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    const req = this.req;
    this.req = null;
    if (req !== null) req.destroy();
  }

  /** Whether `close()` was called (the open must not start then). */
  wasClosed(): boolean {
    return this.closed;
  }

  /** Keep the request the stream runs on, or drop it when the handle is already closed. */
  takeRequest(req: ClientRequest): void {
    if (this.closed) {
      req.destroy();
      return;
    }
    this.req = req;
  }

  /** Hand a piece of the stream to the handle; each complete line is one batch. */
  push(text: string): void {
    if (this.closed || text.length === 0) return;
    this.buffer += text;
    let nl = this.buffer.indexOf("\n");
    while (nl >= 0) {
      const line = this.buffer.slice(0, nl);
      this.buffer = this.buffer.slice(nl + 1);
      if (line.trim().length > 0) {
        const batch = EventBatch.of(parseJson(line));
        if (batch !== null) this.onBatch(batch);
      }
      nl = this.buffer.indexOf("\n");
    }
  }

  /** The stream ended (the session went away, or the connection did). */
  end(): void {
    if (this.closed) return;
    if (this.buffer.trim().length > 0) {
      const batch = EventBatch.of(parseJson(this.buffer));
      if (batch !== null) this.onBatch(batch);
    }
    this.buffer = "";
    this.closed = true;
    this.finished = true;
    this.req = null;
    this.onDone();
  }

  /** Whether `end()` was already called. */
  didEnd(): boolean {
    return this.finished;
  }
}

export class HubClient {
  readonly paths: HubPaths;
  current: HubState | null = null;
  /** How many hubs this client started, and when the last one was. */
  launches = 0;
  launchedMs = 0;
  /** How long `ensure` waits for a started hub (tests shorten it). */
  pollMs = HUB_LAUNCH_POLL_MS;
  /** Hears a line for the log. */
  onLog: ((line: string) => void) | null = null;
  /** Starts the hub detached from this process; null uses spawnCapped (a test gives a stand-in). */
  onSpawn: ((executable: string, extra: string[]) => Promise<boolean>) | null = null;

  constructor(storeRoot: string) {
    this.paths = new HubPaths(storeRoot);
  }

  private note(line: string): void {
    const fn = this.onLog;
    if (fn !== null) fn(line);
  }

  /** Read the state file and ask the hub it names; false when none answers. */
  async probe(): Promise<boolean> {
    const s = readHubState(this.paths);
    this.current = s;
    return s !== null && (await hubAnswers(s));
  }

  /** The shell line that starts the hub detached from this process. */
  static launchLine(executable: string, extra: string[]): string {
    const run = [executable, "--hub", ...extra].map(q).join(" ") + " </dev/null >/dev/null 2>&1";
    return "if command -v setsid >/dev/null 2>&1; then setsid -f " + run + "; else (" + run + " &); fi";
  }

  /**
   * A hub answering: the one running, or one started now (`executable --hub`) and waited for. With
   * no `executable` nothing is started. A start is tried at most HUB_LAUNCHES_MAX times in this
   * client's life and never twice within HUB_LAUNCH_WAIT_MS.
   */
  async ensure(executable: string, extra: string[] = []): Promise<boolean> {
    if (await this.probe()) return true;
    if (executable.length === 0) return false;
    const now = Date.now();
    if (this.launches >= HUB_LAUNCHES_MAX) {
      this.note("hub: it was started " + String(this.launches) + " times and never answered; not trying again");
      return false;
    }
    if (now - this.launchedMs < HUB_LAUNCH_WAIT_MS) return false;
    this.launches++;
    this.launchedMs = now;
    const spawn = this.onSpawn;
    if (spawn !== null) {
      const started = await spawn(executable, extra);
      if (!started) {
        this.note("hub: could not start it");
        return false;
      }
    } else {
      const o = new SpawnOptions();
      o.timeoutMs = 5000;
      const run = await spawnCapped("sh", ["-c", HubClient.launchLine(executable, extra)], o);
      if (!run.ok) {
        this.note("hub: could not start it: " + (run.error.length > 0 ? run.error : run.err));
        return false;
      }
    }
    const steps = Math.max(1, Math.round(this.pollMs / 200));
    for (let i = 0; i < steps; i++) {
      await wait(200);
      if (await this.probe()) return true;
    }
    this.note("hub: the one started from " + executable + " did not answer within " + String(this.pollMs) + " ms");
    return false;
  }

  /** `method` `path` on the API, with `body` as JSON when given. */
  async request(method: string, path: string, body: unknown | null): Promise<HubAnswer> {
    const s = this.current;
    if (s === null) return new HubAnswer(0, "no hub");
    try {
      const res = await fetch("http://127.0.0.1:" + String(s.port) + path, {
        method,
        headers: { authorization: "Bearer " + s.token, "content-type": "application/json" },
        body: body === null ? undefined : JSON.stringify(body),
      });
      return new HubAnswer(res.status, await res.text());
    } catch (err) {
      return new HubAnswer(0, err instanceof Error ? err.message : "no answer");
    }
  }

  private async call(method: string, path: string, body: unknown | null): Promise<HubAnswer> {
    if (!(await this.probe())) return new HubAnswer(0, "no hub");
    return this.request(method, path, body);
  }

  /** The hub and its live lightcodes; an empty status when none answers. */
  async state(): Promise<HubStatus> {
    const a = await this.call("GET", "/api/state", null);
    return a.ok ? HubStatus.of(parseJson(a.text)) : new HubStatus();
  }

  /** Add or replace this lightcode's entry; false when it was not registered. */
  async register(l: LiveLightcode): Promise<boolean> {
    const a = await this.call("POST", "/api/register", l.toJson());
    return a.ok;
  }

  /** Remove a lightcode's entry; false when it was not. */
  async unregister(pid: number): Promise<boolean> {
    const v: unknown = { pid };
    const a = await this.call("POST", "/api/unregister", v);
    return a.ok;
  }

  /** Post a message through the hub; its answer, or one with why it was not delivered. */
  async send(req: SendRequest): Promise<SendAnswer> {
    const a = await this.call("POST", "/api/send", req.toJson());
    if (!a.ok) {
      const answer = new SendAnswer();
      answer.why = a.status === 0 ? a.text : "status " + String(a.status);
      return answer;
    }
    return SendAnswer.of(parseJson(a.text));
  }

  /** Send the assistant's answer to a session's access request; `{ ok, why }` from that session, or why it did not take it. */
  async answerAccess(answer: AccessAnswer): Promise<{ ok: boolean; why: string }> {
    const a = await this.call("POST", "/api/access", answer.toJson());
    if (!a.ok) return { ok: false, why: a.status === 0 ? a.text : "status " + String(a.status) };
    const r = recordOf(parseJson(a.text));
    return { ok: r !== null && r["ok"] === true, why: r !== null ? str(r["why"]) : "" };
  }

  /**
   * The open requests across every live session, each tagged with its session's key; empty when
   * none answers. Only the compiled orchestrator view calls this: no plugin call and no agent tool
   * reaches it.
   */
  async requests(): Promise<OpenRequest[]> {
    const a = await this.call("GET", "/api/requests", null);
    const out: OpenRequest[] = [];
    if (!a.ok) return out;
    const r = recordOf(parseJson(a.text));
    if (r === null) return out;
    for (const v of listOf(r["requests"])) {
      const request = OpenRequest.of(v);
      if (request !== null) out.push(request);
    }
    return out;
  }

  /**
   * Answer an open request through the hub (which adds its own token); `{ ok, why }` from the
   * session. Only the compiled orchestrator view calls this: no plugin call and no agent tool
   * reaches it, so an agent can never answer for the user.
   */
  async answer(answer: RequestAnswer): Promise<{ ok: boolean; why: string }> {
    const a = await this.call("POST", "/api/answer", answer.toJson());
    if (!a.ok) return { ok: false, why: a.status === 0 ? a.text : "status " + String(a.status) };
    const r = recordOf(parseJson(a.text));
    return { ok: r !== null && r["ok"] === true, why: r !== null ? str(r["why"]) : "" };
  }

  /** The project's tasks, latest revision of each, oldest first; project "" for every project's; empty when none answers. */
  async tasks(project: string): Promise<TaskRecord[]> {
    const a = await this.call("GET", project.length === 0 ? "/api/tasks" : "/api/tasks?project=" + encodeURIComponent(project), null);
    const out: TaskRecord[] = [];
    if (!a.ok) return out;
    const r = recordOf(parseJson(a.text));
    if (r === null) return out;
    for (const v of listOf(r["tasks"])) {
      const t = taskOf(v);
      if (t !== null) out.push(t);
    }
    return out;
  }

  /** Every project with a project.json or a tasks.jsonl, by name, with its open and done task counts; empty when none answers. */
  async projects(): Promise<HubProject[]> {
    const a = await this.call("GET", "/api/projects", null);
    const out: HubProject[] = [];
    if (!a.ok) return out;
    const r = recordOf(parseJson(a.text));
    if (r === null) return out;
    for (const v of listOf(r["projects"])) {
      const p = HubProject.of(v);
      if (p !== null) out.push(p);
    }
    return out;
  }

  /** A new task; null when the hub refused it. */
  async addTask(change: TaskChange): Promise<TaskRecord | null> {
    return this.taskCall("/api/tasks/add", change);
  }

  /** A task's next revision; null when the hub refused it. */
  async updateTask(change: TaskChange): Promise<TaskRecord | null> {
    return this.taskCall("/api/tasks/update", change);
  }

  /**
   * Add (`add` true) or update a task, starting a hub first when none answers and `executable`
   * names the program to start (`""` starts none: a test, a selftest, --ephemeral). A started hub
   * is waited for a few seconds, then the call is tried once more.
   */
  async taskOnDemand(change: TaskChange, add: boolean, executable: string): Promise<TaskRecord | null> {
    if (!(await this.probe())) {
      if (executable.length === 0) return null;
      if (!(await this.ensure(executable))) return null;
    }
    return add ? this.addTask(change) : this.updateTask(change);
  }

  private async taskCall(path: string, change: TaskChange): Promise<TaskRecord | null> {
    const a = await this.call("POST", path, change.toJson());
    if (!a.ok) return null;
    return taskOf(parseJson(a.text));
  }

  /** Start a lightcode for `request`; its answer says the pid or why there is none. */
  async dispatch(request: DispatchRequest): Promise<DispatchAnswer> {
    const a = await this.call("POST", "/api/dispatch", request.toJson());
    if (!a.ok) {
      const answer = new DispatchAnswer();
      answer.why = a.status === 0 ? a.text : "status " + String(a.status);
      return answer;
    }
    return DispatchAnswer.of(parseJson(a.text));
  }

  /** The lightcodes the hub started, live and exited; empty when none answers. */
  async children(): Promise<HubChild[]> {
    const a = await this.call("GET", "/api/children", null);
    const out: HubChild[] = [];
    if (!a.ok) return out;
    const r = recordOf(parseJson(a.text));
    if (r === null) return out;
    for (const v of listOf(r["children"])) {
      const c = HubChild.of(v);
      if (c !== null) out.push(c);
    }
    return out;
  }

  /** The workers the hub polls, with what each last answered; empty when none answers. */
  async workers(): Promise<WorkerInfo[]> {
    const a = await this.call("GET", "/api/workers", null);
    const out: WorkerInfo[] = [];
    if (!a.ok) return out;
    const r = recordOf(parseJson(a.text));
    if (r === null) return out;
    for (const v of listOf(r["workers"])) {
      const w = WorkerInfo.of(v);
      if (w !== null) out.push(w);
    }
    return out;
  }

  /** Write keys or a paste to a child's terminal; false when the hub did not take it. */
  async input(target: string, data: string): Promise<boolean> {
    const v: unknown = { target, data };
    const a = await this.call("POST", "/api/input", v);
    return a.ok;
  }

  /** Resize a child's terminal; false when the hub did not take it. */
  async resize(target: string, cols: number, rows: number): Promise<boolean> {
    const v: unknown = { target, cols, rows };
    const a = await this.call("POST", "/api/resize", v);
    return a.ok;
  }

  /**
   * Read a child's terminal output as it comes, until it exits or `close()` is called. Its open
   * sizes the child to `cols` x `rows`, so it draws its whole screen; `onChunk` gets each piece,
   * `onDone` is called once when the stream ends.
   */
  attach(target: string, cols: number, rows: number, onChunk: (text: string) => void, onDone: () => void): AttachHandle {
    const handle = new AttachHandle(onChunk, onDone);
    void this.openAttach(handle, target, cols, rows);
    return handle;
  }

  private async openAttach(handle: AttachHandle, target: string, cols: number, rows: number): Promise<void> {
    if (handle.wasClosed()) return;
    if (!(await this.probe())) {
      handle.end();
      return;
    }
    const s = this.current;
    if (s === null || handle.wasClosed()) {
      handle.end();
      return;
    }
    const path = "/api/attach?target=" + encodeURIComponent(target) + "&cols=" + String(cols) + "&rows=" + String(rows);
    const decoder = new StringDecoder("utf8");
    let req: ClientRequest;
    try {
      req = httpRequest(
        { method: "GET", host: "127.0.0.1", port: s.port, path, headers: { authorization: "Bearer " + s.token } },
        (res) => {
          const status = res.statusCode ?? 0;
          if (status !== 200) {
            res.resume();
            handle.end();
            return;
          }
          res.on("data", (c: Buffer) => {
            const depth = trail.enter("hub", "attach stream");
            try {
              handle.push(decoder.write(c));
            } finally {
              trail.leave(depth);
            }
          });
          res.on("end", () => {
            const depth = trail.enter("hub", "attach end");
            try {
              handle.push(decoder.end());
            } finally {
              trail.leave(depth);
            }
            handle.end();
          });
          res.on("error", () => handle.end());
        },
      );
    } catch {
      handle.end();
      return;
    }
    req.on("error", () => handle.end());
    req.on("socket", (socket) => socket.on("error", () => {}));
    handle.takeRequest(req);
    req.end();
  }

  /**
   * Follow a session's event batches through the hub, after `since`, until it goes away or
   * `close()` is called. Only the orchestrator's compiled view calls this: no plugin call and no
   * agent tool reaches it.
   */
  events(target: string, since: number, onBatch: (batch: EventBatch) => void, onEnd: () => void): EventsHandle {
    const handle = new EventsHandle(onBatch, onEnd);
    void this.openEvents(handle, target, since);
    return handle;
  }

  private async openEvents(handle: EventsHandle, target: string, since: number): Promise<void> {
    if (handle.wasClosed()) return;
    if (!(await this.probe())) {
      handle.end();
      return;
    }
    const s = this.current;
    if (s === null || handle.wasClosed()) {
      handle.end();
      return;
    }
    const path = "/api/events?target=" + encodeURIComponent(target) + "&since=" + String(since);
    const decoder = new StringDecoder("utf8");
    let req: ClientRequest;
    try {
      req = httpRequest(
        { method: "GET", host: "127.0.0.1", port: s.port, path, headers: { authorization: "Bearer " + s.token } },
        (res) => {
          const status = res.statusCode ?? 0;
          if (status !== 200) {
            res.resume();
            handle.end();
            return;
          }
          res.on("data", (c: Buffer) => {
            const depth = trail.enter("hub", "events stream");
            try {
              handle.push(decoder.write(c));
            } finally {
              trail.leave(depth);
            }
          });
          res.on("end", () => {
            const depth = trail.enter("hub", "events end");
            try {
              handle.push(decoder.end());
            } finally {
              trail.leave(depth);
            }
            handle.end();
          });
          res.on("error", () => handle.end());
        },
      );
    } catch {
      handle.end();
      return;
    }
    req.on("error", () => handle.end());
    req.on("socket", (socket) => socket.on("error", () => {}));
    handle.takeRequest(req);
    req.end();
  }

  /**
   * Send the user's message to a session through the hub (which adds its own token), as if typed
   * in that session's composer. Only the orchestrator's compiled view calls this: no plugin call
   * and no agent tool reaches it.
   */
  async user(target: string, text: string): Promise<SendAnswer> {
    const message = new UserMessage();
    message.target = target;
    message.text = text;
    const a = await this.call("POST", "/api/user", message.toJson());
    if (!a.ok) {
      const answer = new SendAnswer();
      answer.why = a.status === 0 ? a.text : "status " + String(a.status);
      return answer;
    }
    return SendAnswer.of(parseJson(a.text));
  }

  /** Ask the hub to stop; false when none answered or it could not. */
  async stop(): Promise<boolean> {
    const a = await this.call("POST", "/api/stop", {});
    return a.ok;
  }

  /** Stop the hub and wait (bounded) for it to go: its state file removed or its pid gone. */
  async stopAndWait(ms: number): Promise<boolean> {
    if (!(await this.stop())) return false;
    const until = Date.now() + ms;
    while (Date.now() < until) {
      const s = readHubState(this.paths);
      if (s === null || !processAlive(s.pid)) {
        this.current = s;
        return true;
      }
      await wait(50);
    }
    return false;
  }
}
