// Each lightcode's control endpoint (ASSISTANT.md, The hub): a loopback HTTP server on a port the
// system picks, behind a token of its own, as the app's MCP server is (src/agent/mcp.ts). It answers
// this lightcode as a LiveLightcode (GET /control/state) and takes a message from another session
// or the assistant (POST /control/send), which reaches the conversation as a turn of its own, or
// waits in the agent's queue while one runs. It registers with the hub when one runs, again when
// what it reports changes, and leaves on quit. Every hub failure is quiet: a line in the log at most.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { listOf, parseJson, recordOf, str, strs } from "@lightstart/lib/json.ts";
import { log, trail } from "@lightstart/lib/log.ts";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Conversation } from "../conversation/conversation.ts";
import type { EventBatchRecord } from "../conversation/event-ring.ts";
import type { Item } from "../conversation/model.ts";
import { Answer, Question, Reply } from "../conversation/requests.ts";
import { AccessAnswer, EventBatch, fromHeader, HubPaths, HubState, LiveLightcode, OpenRequest, RequestAnswer, SendAnswer, SendRequest, UserMessage } from "./protocol.ts";

const MAX_BODY = 1048576;
/** How much an events stream may hold unwritten before a slow viewer is dropped. */
const MAX_STREAM_BACKLOG = 8 * 1024 * 1024;
/** How often a lightcode looks for the hub and reports what changed, and how often it reports anyway. */
const REGISTER_MS = 1000;
const REPORT_MS = 60000;

/** Whether the process a state file names is alive. */
const processAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** Plain text, as the MCP server answers. */
const plain = (res: ServerResponse, status: number, text: string): void => {
  res.writeHead(status, { "content-type": "text/plain" });
  res.end(text);
};

/** A JSON body. */
const json = (res: ServerResponse, text: string): void => {
  res.writeHead(200, { "content-type": "application/json" });
  res.end(text);
};

/** The hub's state file under `root`, or null when there is none or it cannot be read. */
export const readHubState = (root: string): HubState | null => {
  if (root.length === 0) return null;
  const paths = new HubPaths(root);
  if (!existsSync(paths.state)) return null;
  try {
    return HubState.parse(readFileSync(paths.state, "utf8"));
  } catch {
    return null;
  }
};

/** Whether the hub a state file names is there: its process lives and its API answers with the file's token. */
export const hubAnswers = async (state: HubState): Promise<boolean> => {
  if (!processAlive(state.pid)) return false;
  try {
    const res = await fetch("http://127.0.0.1:" + String(state.port) + "/api/state", { headers: { authorization: "Bearer " + state.token } });
    return res.ok;
  } catch {
    return false;
  }
};

/** Tell the hub about this lightcode; false when it could not be told. */
export const registerLightcode = async (state: HubState, live: LiveLightcode): Promise<boolean> => {
  try {
    const res = await fetch("http://127.0.0.1:" + String(state.port) + "/api/register", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + state.token },
      body: JSON.stringify(live.toJson()),
    });
    return res.ok;
  } catch {
    return false;
  }
};

/** Tell the hub that pid `pid` is gone; false when it could not be told. */
export const unregisterLightcode = async (state: HubState, pid: number): Promise<boolean> => {
  try {
    const res = await fetch("http://127.0.0.1:" + String(state.port) + "/api/unregister", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + state.token },
      body: JSON.stringify({ pid: pid }),
    });
    return res.ok;
  } catch {
    return false;
  }
};

/** A request's questions, as JSON text of [{question, header, multi, options: [label]}]. */
const questionsJson = (item: Item): string => {
  const questions: unknown[] = [];
  for (const q of item.questions) {
    const options: unknown[] = [];
    for (const o of q.options) options.push({ label: o.label });
    questions.push({ question: q.question, header: q.header, multi: q.multi, options: options });
  }
  return JSON.stringify(questions);
};

/**
 * The reply the request panel would give for `item` from `a`: a permission's choice by label, a
 * question's answers by question with labels and text, a plan's approve or reject with a message,
 * or cancelled for any kind; a string says why the answer is malformed.
 */
const replyFor = (item: Item, a: RequestAnswer): Reply | string => {
  if (a.state === "cancelled") return new Reply("cancelled");
  if (a.state.length > 0 && a.state !== "answered") return "state " + a.state;
  if (item.permission || item.category === "permission") {
    if (a.choice.length === 0) return "a permission needs a choice";
    for (const q of item.questions) {
      for (const o of q.options) {
        if (o.label !== a.choice) continue;
        const reply = new Reply("answered");
        const answer = new Answer(q.question, q.multi);
        answer.labels.push(o.label);
        reply.answers.push(answer);
        return reply;
      }
    }
    return "no choice " + a.choice;
  }
  if (item.category === "plan") {
    if (a.choice === "approve") return new Reply("approved");
    if (a.choice === "reject") {
      const reply = new Reply("declined");
      reply.message = a.message;
      return reply;
    }
    return "a plan needs approve or reject";
  }
  if (item.category === "question" || item.questions.length > 0) {
    const entries = listOf(parseJson(a.answers));
    if (entries.length === 0) return "a question needs answers";
    const reply = new Reply("answered");
    for (let i = 0; i < entries.length; i++) {
      const r = recordOf(entries[i]);
      if (r === null) return "malformed answer";
      const text = str(r["question"]);
      let question: Question | null = null;
      for (let j = 0; j < item.questions.length; j++) {
        const candidate = item.questions[j];
        if (text.length > 0 ? candidate.question === text : j === i) {
          question = candidate;
          break;
        }
      }
      if (question === null) return "no question " + text;
      const answer = new Answer(question.question, question.multi);
      for (const label of strs(r["labels"])) answer.labels.push(label);
      answer.text = str(r["text"]);
      reply.answers.push(answer);
    }
    return reply;
  }
  return "no open request " + a.id;
};

/** This lightcode's control endpoint: what it is as a registered lightcode, and the messages it takes. */
export class ControlServer {
  /** The token every call carries (`Authorization: Bearer <token>`). */
  readonly token = randomBytes(24).toString("hex");
  /** The port it listens on (0 until it does). */
  port = 0;
  private server: Server | null = null;
  private listening: Promise<string> | null = null;
  private readonly conversation: Conversation;
  /** The part of the live lightcode the session knows: folder, project, agent, session, state and title. */
  private readonly stateOf: () => LiveLightcode;
  /** The store whose hub state file names the hub this session registers with ("" for none). */
  private readonly hubRoot: string;

  constructor(conversation: Conversation, stateOf: () => LiveLightcode, hubRoot = "") {
    this.conversation = conversation;
    this.stateOf = stateOf;
    this.hubRoot = hubRoot;
  }

  /** This lightcode now: what the session reports with the endpoint's own pid, port and token. */
  live(): LiveLightcode {
    const base = this.stateOf();
    const l = new LiveLightcode();
    l.pid = process.pid;
    l.port = this.port;
    l.token = this.token;
    l.folder = base.folder;
    l.project = base.project;
    l.agent = base.agent;
    l.harness = base.harness;
    l.session = base.session;
    l.device = base.device.length > 0 ? base.device : this.conversation.info.device;
    l.state = base.state;
    l.title = base.title;
    l.task = base.task;
    l.turns = base.turns;
    l.outcome = base.outcome;
    l.registeredMs = Date.now();
    return l;
  }

  /** Listen, once: answers the URL ("" when it cannot). It does not keep the program running. */
  start(): Promise<string> {
    const started = this.listening;
    if (started !== null) return started;
    const p = new Promise<string>((resolve) => {
      const server = createServer((req: IncomingMessage, res: ServerResponse) => this.request(req, res));
      server.on("error", (_e: Error) => resolve(""));
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        const port = address !== null && typeof address === "object" ? address.port : 0;
        this.port = port;
        resolve(port > 0 ? "http://127.0.0.1:" + String(port) : "");
      });
      server.unref();
      this.server = server;
    });
    this.listening = p;
    return p;
  }

  close(): void {
    const server = this.server;
    if (server !== null) server.close();
    this.server = null;
  }

  private request(req: IncomingMessage, res: ServerResponse): void {
    const auth = req.headers["authorization"];
    if (typeof auth !== "string" || !auth.startsWith("Bearer ") || auth.slice(7) !== this.token) return plain(res, 401, "unauthorized");
    const url = req.url ?? "";
    const path = url.split("?")[0];
    if (path === "/control/state") {
      if (req.method !== "GET") return plain(res, 405, "only GET");
      return json(res, JSON.stringify(this.live().toJson()));
    }
    if (path === "/control/requests") {
      if (req.method !== "GET") return plain(res, 405, "only GET");
      const requests: unknown[] = [];
      for (const request of this.openRequests()) requests.push(request.toJson());
      const out: unknown = { requests };
      return json(res, JSON.stringify(out));
    }
    if (path === "/control/events") {
      if (req.method !== "GET") return plain(res, 405, "only GET");
      return this.streamEvents(req, res, url);
    }
    if (path !== "/control/send" && path !== "/control/access" && path !== "/control/answer" && path !== "/control/user") return plain(res, 404, "not found");
    if (req.method !== "POST") return plain(res, 405, "only POST");
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size <= MAX_BODY) chunks.push(c);
    });
    req.on("end", () => {
      if (size > MAX_BODY) return plain(res, 413, "too large");
      const text = Buffer.concat(chunks).toString("utf8");
      if (path === "/control/access") this.access(text, res);
      else if (path === "/control/answer") this.answer(text, res);
      else if (path === "/control/user") this.user(text, res);
      else this.message(text, res);
    });
  }

  /**
   * A chunked stream of the conversation's event batches: the kept ones after `since`, then each
   * new one as it comes, until the viewer leaves. A viewer that falls far behind is dropped
   * rather than holding the app.
   */
  private streamEvents(req: IncomingMessage, res: ServerResponse, url: string): void {
    const since = Number(url.split("?")[1]?.split("&").find((pair: string) => pair.startsWith("since="))?.slice(6) ?? "");
    const from = Number.isFinite(since) ? since : 0;
    res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-cache" });
    res.flushHeaders();
    const ring = this.conversation.events;
    let closed = false;
    let primed = false;
    let last = from;
    const pending: EventBatchRecord[] = [];
    const send = (batch: EventBatchRecord): void => {
      if (closed || res.destroyed || res.writableEnded || batch.seq <= last) return;
      last = batch.seq;
      const line = new EventBatch();
      line.seq = batch.seq;
      line.events = batch.events;
      line.reset = batch.reset;
      res.write(JSON.stringify(line.toJson()) + "\n");
      if (res.writableLength > MAX_STREAM_BACKLOG) {
        closed = true;
        res.destroy();
      }
    };
    const listener = ring.follow((batch: EventBatchRecord) => {
      const at = trail.enter("hub", "events stream");
      try {
        if (primed) send(batch);
        else pending.push(batch);
      } finally {
        trail.leave(at);
      }
    });
    const stop = (): void => {
      if (closed) return;
      closed = true;
      ring.unfollow(listener);
    };
    res.on("close", stop);
    req.on("error", stop);
    for (const batch of ring.since(from)) send(batch);
    primed = true;
    for (const batch of pending) send(batch);
    pending.length = 0;
  }

  /** The requests open in the panel now, as the orchestrator's inbox sees them. */
  private openRequests(): OpenRequest[] {
    const out: OpenRequest[] = [];
    for (const item of this.conversation.model.openRequests()) {
      const request = new OpenRequest();
      request.id = item.requestId;
      request.category = item.category;
      request.name = item.name;
      request.summary = item.summary;
      if (item.permission) {
        if (item.input !== null && item.input !== undefined) {
          const text = JSON.stringify(item.input);
          request.detail = typeof text === "string" ? text : "";
        }
      } else if (item.category === "plan") request.detail = item.text;
      request.questions = questionsJson(item);
      if (item.permission) {
        for (const q of item.questions) for (const o of q.options) request.choices.push(o.label);
      }
      request.openedMs = item.startedAt;
      out.push(request);
    }
    return out;
  }

  /** The hub's token as its state file says it now ("" when there is no hub state file). */
  private currentHubToken(): string {
    const state = readHubState(this.hubRoot);
    return state !== null ? state.token : "";
  }

  /** Take the user's answer to an open request, from the orchestrator; the hub's token must match. */
  private answer(text: string, res: ServerResponse): void {
    let value: unknown = null;
    try {
      value = JSON.parse(text) as unknown;
    } catch {
      value = null;
    }
    const answer = RequestAnswer.of(value);
    const token = this.currentHubToken();
    if (token.length === 0 || answer.hubToken.length === 0 || answer.hubToken !== token) return plain(res, 401, "unauthorized");
    const at = trail.within("hub", "control answer");
    let why: string;
    try {
      why = this.takeAnswer(answer);
    } finally {
      trail.leave(at);
    }
    const out: unknown = { ok: why.length === 0, why: why };
    json(res, JSON.stringify(out));
  }

  /** Answer the open request `answer` names as the panel would; "" or why not. */
  private takeAnswer(answer: RequestAnswer): string {
    let found: Item | null = null;
    for (const item of this.conversation.model.openRequests()) {
      if (item.requestId === answer.id) {
        found = item;
        break;
      }
    }
    if (found === null) return "no open request " + answer.id;
    const reply = replyFor(found, answer);
    if (typeof reply === "string") return reply;
    this.conversation.respond(found, reply);
    return "";
  }

  /** Answer the open access request `text` names: the assistant alone, and only an access request. */
  private access(text: string, res: ServerResponse): void {
    let value: unknown = null;
    try {
      value = JSON.parse(text) as unknown;
    } catch {
      value = null;
    }
    const answer = AccessAnswer.of(value);
    const at = trail.within("hub", "control access");
    let why: string;
    try {
      why = answer.from.trim() === "assistant" ? this.conversation.answerAccess(answer.path, answer.grant, answer.reason, "assistant") : "only the assistant may answer access";
    } finally {
      trail.leave(at);
    }
    const out: unknown = { ok: why.length === 0, why: why };
    json(res, JSON.stringify(out));
  }

  /** Take the user's message from the orchestrator's chat, as if typed in this composer; the hub's token must match. */
  private user(text: string, res: ServerResponse): void {
    let value: unknown = null;
    try {
      value = JSON.parse(text) as unknown;
    } catch {
      value = null;
    }
    const message = UserMessage.of(value);
    const token = this.currentHubToken();
    if (token.length === 0 || message.hubToken.length === 0 || message.hubToken !== token) return plain(res, 401, "unauthorized");
    const at = trail.within("hub", "control user");
    let answer: SendAnswer;
    try {
      answer = this.sendAsUser(message);
    } finally {
      trail.leave(at);
    }
    json(res, JSON.stringify(answer.toJson()));
  }

  /** Send `message` as the user's own, now when idle and queued behind a running turn as the composer would. */
  private sendAsUser(message: UserMessage): SendAnswer {
    const answer = new SendAnswer();
    const text = message.text;
    if (text.trim().length === 0) {
      answer.why = "empty text";
      return answer;
    }
    const conversation = this.conversation;
    if (conversation.agent.id().length === 0) {
      answer.why = "no agent to take it";
      return answer;
    }
    const queued = conversation.running;
    const error = conversation.send(text, [], "");
    if (error.length > 0) {
      answer.why = error;
      return answer;
    }
    answer.delivered = !queued;
    answer.queued = queued;
    return answer;
  }

  private message(text: string, res: ServerResponse): void {
    let value: unknown = null;
    try {
      value = JSON.parse(text) as unknown;
    } catch {
      value = null;
    }
    const request = SendRequest.of(value);
    const at = trail.within("hub", "control send");
    let answer: SendAnswer;
    try {
      answer = this.send(request);
    } finally {
      trail.leave(at);
    }
    json(res, JSON.stringify(answer.toJson()));
  }

  /** Take `request` into the conversation: now when idle, queued behind a running turn, or refused. */
  private send(request: SendRequest): SendAnswer {
    const answer = new SendAnswer();
    const from = request.from.trim();
    const text = request.text;
    if (text.trim().length === 0) {
      answer.why = "empty text";
      return answer;
    }
    if (from.length === 0) {
      answer.why = "from is empty";
      return answer;
    }
    if (from === "user") {
      answer.why = "only another sender may use this endpoint";
      return answer;
    }
    const conversation = this.conversation;
    if (conversation.agent.id().length === 0) {
      answer.why = "no agent to take it";
      return answer;
    }
    const queued = conversation.running;
    const error = conversation.send(fromHeader(from) + "\n\n" + text, [], from);
    if (error.length > 0) {
      answer.why = error;
      return answer;
    }
    answer.delivered = !queued;
    answer.queued = queued;
    return answer;
  }
}

/** What identifies a lightcode to the hub, to tell whether what it reports moved. */
const liveKey = (live: LiveLightcode): string => [live.folder, live.project, live.agent, live.harness, live.session, live.device, live.state, live.title, live.task, String(live.turns), live.outcome].join("\u0000");

/**
 * Registers this lightcode with the hub found under `root`, again when what it reports changes (at
 * most once a second, so on the next look) and every minute (a hub started later finds it), and
 * takes it back out on quit. Without a root (a test, a selftest, --ephemeral) it does nothing.
 */
export class HubRegistrar {
  private readonly liveOf: () => LiveLightcode;
  private readonly root: string;
  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = false;
  private stopped = false;
  private lastKey = "";
  private lastAt = 0;
  private lastHub: HubState | null = null;

  constructor(liveOf: () => LiveLightcode, root: string) {
    this.liveOf = liveOf;
    this.root = root;
  }

  start(): void {
    if (this.root.length === 0) return;
    const tick = (): void => {
      void this.tick().catch((err: unknown) => {
        this.busy = false;
        log("hub: registration failed: " + (err instanceof Error ? err.message : String(err)));
      });
    };
    tick();
    const timer = setInterval(tick, REGISTER_MS);
    timer.unref();
    this.timer = timer;
  }

  /**
   * One look, each second: the state file read (cheap), and the network used only when the hub is
   * new, what this lightcode reports moved, or a minute passed. The look is on the trail; the calls
   * it starts run after it, off the trail, their failures logged.
   */
  private async tick(): Promise<void> {
    if (this.busy || this.stopped || this.root.length === 0) return;
    const trailAt = trail.within("hub", "registration");
    const hub = readHubState(this.root);
    const live = hub !== null ? this.liveOf() : null;
    trail.leave(trailAt);
    if (hub === null || live === null) {
      this.lastHub = null;
      return;
    }
    const known = this.lastHub;
    const sameHub = known !== null && known.pid === hub.pid && known.token === hub.token && known.port === hub.port;
    const key = liveKey(live);
    const now = Date.now();
    if (sameHub && key === this.lastKey && now - this.lastAt < REPORT_MS) return;
    this.busy = true;
    try {
      if (!sameHub && !(await hubAnswers(hub))) return;
      if (this.stopped) return;
      if (!(await registerLightcode(hub, live))) {
        log("hub: could not register with the hub at 127.0.0.1:" + String(hub.port));
        this.lastHub = null;
        return;
      }
      this.lastKey = key;
      this.lastAt = now;
      this.lastHub = hub;
    } finally {
      this.busy = false;
    }
  }

  /** Stop looking, and take this lightcode out of the hub it last registered with. */
  stop(): Promise<void> {
    this.stopped = true;
    const timer = this.timer;
    if (timer !== null) {
      clearInterval(timer);
      this.timer = null;
    }
    const hub = this.lastHub;
    if (hub === null) return Promise.resolve();
    this.lastHub = null;
    return unregisterLightcode(hub, process.pid).then(
      () => {},
      (err: unknown) => {
        log("hub: could not unregister: " + (err instanceof Error ? err.message : String(err)));
      },
    );
  }
}
